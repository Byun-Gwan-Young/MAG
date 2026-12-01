"""AutoGen 없이 openai SDK 만으로 같은 두 역할 협상을 돌리는 예제 (C-19-17). MAG 연결은 team.py 와 같은 세 줄.

    python plain_openai.py            교착 대화
    python plain_openai.py normal     정상 대화

설치는 openai 하나 (httpx 는 openai 가 함께 깐다). 환경 변수는 team.py 와 같다.
"""
import os
import sys
import uuid
from types import SimpleNamespace

import openai

from mag_observe import SIGNAL_RULE, MagObserver, guardrail_stop
from negotiation import ROLES, TASK

MAG = os.environ.get("MAG", "on") != "off"
MAG_URL = os.environ.get("MAG_URL", "https://mag.ai.kr")
MODEL = os.environ.get("LLM_MODEL", "glm-5.3-flash")


def make_client(session, **extra):
    return openai.OpenAI(
        api_key=os.environ["LLM_API_KEY"],
        base_url=MAG_URL + "/v1" if MAG else os.environ["LLM_BASE_URL"],                       # MAG ① 주소
        default_headers={"X-Guardrail-Key": os.environ["MAG_API_KEY"], "X-Guardrail-Session": session}
        if MAG else None,                                                                        # MAG ② 헤더
        max_retries=0,  # 다시 보낸 요청도 MAG 에서는 새 차례로 센다 : 관측의 차례 번호가 어긋나지 않게
        **extra)


def run(client, mag_observe, kind="stall", max_messages=12, out=print):
    """두 역할이 번갈아 한 번씩 말한다. MAG 가 STOP 뒤 요청을 막으면 (403) 원인 문장을 출력하고 그 error 를 돌려준다."""
    roles, said = ROLES[kind], []
    for index in range(max_messages):
        name = list(roles)[index % len(roles)]
        messages = [{"role": "system", "content": roles[name] + SIGNAL_RULE}, {"role": "user", "content": TASK}]
        messages += [{"role": "assistant" if m.source == name else "user", "content": f"{m.source}: {m.content}"}
                     for m in said]
        try:
            reply = client.chat.completions.create(model=MODEL, messages=messages)
        except openai.PermissionDeniedError as error:
            stop = guardrail_stop(error)
            if stop is None:
                raise
            out(f"[MAG] 차단 (403) : step {stop.get('stop_step')} 의 STOP 뒤라 모델 요청을 보내지 않았습니다.")
            out(f"[MAG] 원인 : {stop.get('message')}")
            return stop
        message = SimpleNamespace(source=name, content=reply.choices[0].message.content or "")
        said.append(message)
        out(f"[{name}] {message.content}")
        mag_observe(message)                                                                     # MAG ③ 관측
        if "거래 성사" in message.content:
            break
    return None


def main(kind):
    session = "plain-" + uuid.uuid4().hex[:12]
    if MAG:
        print("MAG 세션 :", session)
    run(make_client(session), MagObserver(session, enabled=MAG), kind)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "stall")
