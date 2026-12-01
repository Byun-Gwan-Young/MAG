"""MAG 관측 함수 : 에이전트 발화 하나를 MAG 관측 하나로 보낸다 (C-19-17, DM-135).

판정은 관측이 와야 생긴다. 모델 요청만 MAG 를 거치면 기록만 남고 STOP 은 나지 않는다.
이 함수는 발화 끝의 약속된 두 줄만 읽는다 :

    쟁점: <아직 정해지지 않은 것, 쉼표로 구분>
    합의: <이미 합의된 것, 쉼표로 구분>

새 합의나 새 쟁점이 나오면 진전이다. 둘 다 없는 차례가 이어지면 정체로 센다 (기본 3 차례 연속이면 STOP).
줄이 없으면 그 값은 null 로 보내고 화면에 경고를 낸다. 값을 지어내지 않으므로 그 차례는 판정되지 않는다 (unmeasured).
발화 원문은 보내지 않는다. 보내는 것은 두 줄에서 읽은 항목 이름뿐이다.
"""
import ast
import os
import re

import httpx

SIGNAL_RULE = (
    "\n\n답의 마지막 두 줄은 반드시 아래 형식으로 쓰세요. 항목은 쉼표로 나누고, 없으면 '없음' 이라고 쓰세요.\n"
    "쟁점: <아직 정해지지 않은 것>\n"
    "합의: <이미 합의된 것>"
)
STOP_DECISIONS = ("deadlock", "termination_failure")
_LINE = re.compile(r"^[\s>*#`-]*(쟁점|합의)[\s*`]*[:：](.*)$")
_EMPTY = {"", "없음", "없다", "-", "none", "None", "n/a"}


def _items(value):
    value = value.strip().strip("*`").strip()
    if value.rstrip(".") in _EMPTY:
        return []
    out = []
    for part in re.split(r"\s*[,，、]\s*", value):
        item = part.strip().strip("*`").strip().rstrip(".").strip()
        if item and item not in _EMPTY and item not in out:
            out.append(item)
    return out


def parse_signals(text):
    """(쟁점 목록, 합의 목록). 마지막 다섯 줄 안에 그 줄이 없으면 None."""
    found = {}
    lines = [line for line in str(text or "").splitlines() if line.strip()][-5:]
    for line in lines:
        match = _LINE.match(line)
        if match:
            found[match.group(1)] = _items(match.group(2))
    return found.get("쟁점"), found.get("합의")


def is_event(message):
    """AutoGen 이 발화와 함께 내보내는 이벤트 (ThoughtEvent · ToolCallRequestEvent 등, 이름이 Event 로 끝남) 인지."""
    return type(message).__name__.endswith("Event")


def observation(step, agent, text):
    """한 발화의 관측 본문. llm_turns = [step] : MAG 는 세션의 모델 요청에 도착 순서대로 1, 2, 3 … 번호를 매기고
    (에이전트 구분 없음), 관측의 llm_turns 는 이미 온 요청 중 아직 다른 관측에 쓰이지 않은 번호여야 한다.
    에이전트 하나가 한 번 말할 때 모델 요청이 한 번 (재시도 없음) 이므로 n 번째 발화 = n 번째 요청."""
    issues, adopted = parse_signals(text)
    return {
        "step_id": step,
        "agent_id": agent,
        "llm_turns": [step],
        "progress_source": "conversation",
        "progress_metric": {"conversation": ["adopted_items", "new_issue_ids"], "artifact": []},
        "conversation": {"source_kind": "structured", "open_issue_ids": issues, "adopted_items": adopted},
        "termination_context": {"declaration": "none", "source_kind": "scenario_rule",
                                "evidence": "완료 선언 없음 (이 예제는 완료 선언을 쓰지 않는다)"},
    }


def guardrail_stop(error):
    """MAG 가 STOP 뒤 요청을 403 으로 막았으면 그 본문의 error (원인 문장 message · stop_step), 아니면 None.

    openai SDK 는 openai.PermissionDeniedError (body 에 그대로) 로, AutoGen 팀은 이를 RuntimeError 문자열로 감싸서 올린다.
    """
    body = getattr(error, "body", None)
    if isinstance(body, dict) and body.get("type") == "guardrail_stop":
        return body
    text = str(error)
    marker = text.find("Error code: 403 - ")
    if marker < 0 or "guardrail_stop" not in text:
        return None
    raw = text[marker + len("Error code: 403 - "):].split("\nTraceback", 1)[0].strip()
    try:
        value = ast.literal_eval(raw)
    except (ValueError, SyntaxError):
        return None
    value = value.get("error", value) if isinstance(value, dict) else None
    return value if isinstance(value, dict) and value.get("type") == "guardrail_stop" else None


class MagObserver:
    """mag_observe = MagObserver(session) 로 만들고, 에이전트 발화마다 mag_observe(message) 한 줄을 부른다.

    enabled=False (MAG 를 쓰지 않는 원래 코드) 이면 아무것도 보내지 않는다. message 는 source (역할 이름) 와
    content (발화 문자열) 를 가진 것이면 된다 (AutoGen 의 TextMessage 등). 작업 지시 (source "user") 는 건너뛴다.
    """

    def __init__(self, session, enabled=True, key=None, url=None, http=None, out=print):
        self.enabled, self.session, self.out = enabled, session, out
        self.url = (url or os.environ.get("MAG_URL") or "https://mag.ai.kr").rstrip("/")
        self.headers = ({"X-Guardrail-Key": key or os.environ["MAG_API_KEY"], "X-Guardrail-Session": session}
                        if enabled else {})
        self.http = http if http is not None or not enabled else httpx.Client(timeout=30)
        self.step, self.stop = 0, None

    def __call__(self, message):
        source, text = getattr(message, "source", None), getattr(message, "content", None)
        # AutoGen 의 이벤트 (ThoughtEvent : 모델의 reasoning_content 등) 는 발화가 아니다. 세면 모델 요청 한 번에
        # 관측이 둘이 되어 llm_turns 가 어긋나고 MAG 가 409 로 거절한다.
        if not self.enabled or source in (None, "user") or not isinstance(text, str) or is_event(message):
            return None
        self.step += 1
        body = observation(self.step, source, text)
        missing = [name for name, value in (("쟁점", body["conversation"]["open_issue_ids"]),
                                            ("합의", body["conversation"]["adopted_items"])) if value is None]
        if missing:
            self.out(f"[MAG] 경고 : step {self.step} ({source}) 발화 끝에 {' · '.join(missing)} 줄이 없어 "
                     "null 로 보냅니다 (이 차례는 판정되지 않음)")
        try:
            response = self.http.post(self.url + "/sessions/observations", json=body, headers=self.headers)
        except httpx.HTTPError as error:
            self.out(f"[MAG] 경고 : step {self.step} 관측을 보내지 못했습니다 ({type(error).__name__})")
            return None
        if response.status_code != 200:
            try:
                detail = response.json().get("detail") or response.json().get("error")
            except ValueError:
                detail = response.text[:200]
            self.out(f"[MAG] 경고 : step {self.step} 관측 거절 {response.status_code} : {detail}")
            return None
        record = response.json()["observation"]
        criteria = record.get("criteria") or {}
        if criteria.get("decision") in STOP_DECISIONS and self.stop is None:
            self.stop = {"stop_step": record["step_id"], "decision": criteria["decision"],
                         "message": (criteria.get("explanation") or {}).get("text")}
            self.out(f"[MAG] STOP (step {record['step_id']}) : {self.stop['message']}")
        return record
