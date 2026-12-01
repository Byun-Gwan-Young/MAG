# 에이전트 연결 — OpenAI SDK · AutoGen · LangChain · curl

에이전트의 OpenAI 호환 `base_url` 을 `https://mag.ai.kr/v1` 로 바꾸고 헤더 두 개를 더하면 MAG 를 거칩니다. 판정을 받으려면 단계마다 관측도 보냅니다.

## 무엇을 바꾸나

| 항목 | 값 |
|---|---|
| `base_url` | `https://mag.ai.kr/v1` |
| `X-Guardrail-Key` | 발급받은 MAG API 키 (`gk_…`) — [시작하기](getting-started.md) 3 |
| `X-Guardrail-Session` | 세션 이름 (영문 · 숫자 · `_` · `-`, 1~128 자). 한 작업 실행에 하나 |
| `Authorization` (= SDK 의 `api_key`) | **프로젝트에서 고른 제공자의 LLM 키** 그대로. MAG 는 저장하지 않고 전달만 합니다 |
| `model` | 그 제공자의 모델 이름 그대로. 한 세션은 처음 쓴 모델로 고정됩니다 (다른 모델은 409) |

`X-Guardrail-Session` 이 없으면 첫 메시지의 해시로 세션을 정합니다. 같은 첫 메시지로 여러 번 돌리면 섞이므로 **세션 이름을 꼭 넣으세요**.

## 판정은 관측이 있어야 납니다

모델 요청만 보내면 **기록만 남고 STOP 은 나지 않습니다.** 판정 (진전 · 정체 · STOP) 은 에이전트 코드가 단계마다 `POST /sessions/observations` 로 보내는 **관측** (쟁점 · 합의 항목 · 파일 해시 · 통과 테스트 수 등) 을 읽고 냅니다. 판정기는 모델 발화를 읽지 않습니다 — [판정 기준](../concepts/judgement.md). 관측 본문은 [API 레퍼런스](api-reference.md#관측-보내기) 에 있습니다.

그래서 연결로 바뀌는 줄은 세 줄입니다 : **주소 · 헤더 · 관측 호출.** 대화형 에이전트는 다음처럼 합니다 (전체 예제 · 오프라인 테스트 : [`examples/autogen/`](../../examples/autogen/README.md)).

1. 에이전트의 system message 에 "답의 마지막 두 줄은 `쟁점: …` / `합의: …`" 약속을 붙입니다 (`SIGNAL_RULE`).
2. 발화가 나올 때마다 관측 함수 `mag_observe(message)` 를 한 줄 부릅니다. 이 함수는 두 줄을 읽어 `open_issue_ids` · `adopted_items` 로 보냅니다. 줄이 없으면 그 값은 `null` 로 보내고 경고를 출력합니다 (그 차례는 `unmeasured`).
3. 관측마다 **`termination_context`** (`{"declaration": "none", "source_kind": "scenario_rule", "evidence": "…"}`) 를 함께 보냅니다. 이 값이 없으면 진전 상태는 계산되지만 판정은 계속 `unmeasured` 이고, STOP 이 나지 않습니다.

```python
async for message in team.run_stream(task=TASK):
    mag_observe(message)          # 발화 하나 = 관측 하나 (step 1, 2, 3 …, llm_turns = [step])
```

역할이 둘이면 각 역할의 첫 발화가 기준점이고, 그 뒤로 새 합의 · 새 쟁점이 없는 발화가 3 번 이어지면 STOP 입니다 (5 번째 발화 뒤 STOP, 6 번째 모델 요청이 차단 프로젝트에서 403). 관측 값은 **발화에서 읽은 것이어야 합니다.** 대화와 상관없는 값 (예 : 늘 빈 목록) 을 보내도 STOP 이 나는데, 그것은 교착을 잡은 것이 아니라 차례 수로 끊은 것입니다.

## OpenAI SDK (Python)

```python
from openai import OpenAI

client = OpenAI(base_url="https://mag.ai.kr/v1", api_key=LLM_KEY,
                default_headers={"X-Guardrail-Key": MAG_KEY, "X-Guardrail-Session": "run-001"})
reply = client.chat.completions.create(model="gpt-4.1-mini", messages=[{"role": "user", "content": "..."}])
```

키는 코드에 쓰지 말고 환경 변수에서 읽으세요 (`LLM_KEY = os.environ[...]`).

## AutoGen (autogen-ext 0.7.5)

```python
from autogen_ext.models.openai import OpenAIChatCompletionClient
from mag_observe import MagObserver, SIGNAL_RULE, guardrail_stop

client = OpenAIChatCompletionClient(
    model="glm-5.3-flash", base_url="https://mag.ai.kr/v1", api_key=LLM_KEY,
    default_headers={"X-Guardrail-Key": MAG_KEY, "X-Guardrail-Session": SESSION},
    model_info={"vision": False, "function_calling": False, "json_output": False,
                "structured_output": False, "family": "unknown"},
    max_retries=0)
mag_observe = MagObserver(SESSION)

try:
    async for message in team.run_stream(task=TASK):
        mag_observe(message)
except Exception as error:
    stop = guardrail_stop(error)          # MAG 의 STOP 이면 403 본문, 아니면 None
    if stop is None:
        raise
    print("MAG 차단 :", stop["message"])
```

- OpenAI 가 아닌 제공자의 모델이면 AutoGen 이 모델 정보를 모르므로 `model_info` 를 함께 넘깁니다.
- `max_retries=0` 으로 둡니다. openai 클라이언트가 다시 보낸 요청도 MAG 는 새 차례로 셉니다. 그러면 관측의 `llm_turns` 가 어긋나 관측이 409 로 거절됩니다.
- MAG 는 세션의 모델 요청에 도착 순서대로 1, 2, 3 … 번호를 매깁니다 (에이전트 구분 없음). AutoGen 을 쓰면 `ThoughtEvent` 같은 이벤트는 관측하지 않습니다 — 발화 (`TextMessage`) 만 하나씩 보내야 n 번째 관측의 `llm_turns = [n]` 이 n 번째 요청과 맞습니다.
- 여러 에이전트가 이 클라이언트 하나를 같이 쓰면 한 세션으로 기록됩니다. 에이전트 system message 끝에 `SIGNAL_RULE` 을 붙입니다.
- AutoGen 은 403 을 `RuntimeError` 로 감싸 올립니다. `guardrail_stop` 이 그 안의 MAG 본문을 찾습니다.
- 전체 코드 : [`examples/autogen/team.py`](../../examples/autogen/team.py).

## LangChain

```python
from langchain_openai import ChatOpenAI

llm = ChatOpenAI(model="gpt-4.1-mini", base_url="https://mag.ai.kr/v1", api_key=LLM_KEY,
                 default_headers={"X-Guardrail-Key": MAG_KEY, "X-Guardrail-Session": "run-001"})
```

## curl

```bash
curl https://mag.ai.kr/v1/chat/completions \
  -H "Authorization: Bearer $LLM_KEY" -H "X-Guardrail-Key: $MAG_KEY" -H "X-Guardrail-Session: run-001" \
  -H "Content-Type: application/json" \
  -d '{"model": "gpt-4.1-mini", "messages": [{"role": "user", "content": "hello"}]}'
```

## 차단 모드에서 STOP 이 나면

차단 프로젝트에서 STOP 이 난 뒤의 모델 요청은 제공자로 가지 않고 **403** 으로 돌아옵니다. 본문의 `error.message` 가 원인 문장입니다.

```json
{"error": {"type": "guardrail_stop", "code": "guardrail_stop",
           "message": "최근 3 step 동안 기획·개발·검토 모두 산출물 변경·테스트 증가·새 쟁점이 없습니다. 통과 테스트 14/15.",
           "stop_step": 18, "decision": "deadlock", "template_id": "E1", "...": "..."}}
```

에이전트 쪽에서는 이 403 을 "작업 중단" 으로 처리하고, 같은 세션 이름으로 다시 보내지 마세요 (`x-should-retry: false`).

## 확인

- 사이트의 **실시간** 화면에 세션이 2.5 초마다 갱신되어 보입니다 — [화면 사용법](screens.md)
- 401 이면 MAG 키, 403 `upstream_not_allowed` 이면 프로젝트의 제공자 설정을 확인합니다 — [응답 코드](api-reference.md#응답-코드)

## 저장소 안의 실행기

이 저장소의 시나리오 실행기 (`experiments/run_scenario.py`, `tools/run_batch.py`) 는 위의 모든 것 (세션 시작 · 관측 · 종료) 을 자동으로 합니다. 사용법은 [`tools/README.md`](../../tools/README.md).
