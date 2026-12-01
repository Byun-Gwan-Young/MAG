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

## 진전 유형 세 가지

무엇이 바뀌어야 진전인지에 따라 관측에 넣는 칸이 다릅니다. 필드 이름은 [`engine/progress_schema.py`](../../engine/progress_schema.py) (`Observation`) 그대로이고, 판정 규칙은 [판정 기준](../concepts/judgement.md), 유형의 뜻은 [교착 3 유형](../concepts/deadlock-types.md) 입니다.

| | 산출물 (T3) | 산출물 + 대화 (T2) | 대화 (T1) |
|---|---|---|---|
| **진전으로 보는 것** | 통과 테스트 수가 세션 최고값을 갱신 (떨어졌다 회복은 아님) · 파일 변경 (전체 되돌림, 최고값 뒤 6 step 넘은 파일만 변경은 제외) | 산출물 신호 또는 새 쟁점 | 처리 상태가 등록된 순서에서 앞으로 · 채택 항목 증가 · 새 쟁점 |
| `progress_source` | `artifact` | `both` | `conversation` |
| `progress_metric.artifact` | `test_pass_count` · `files_changed` · `build_status` 중 고름 | 같음 | `[]` |
| `progress_metric.conversation` | `[]` | `open_issues_count` | `status_advance` · `adopted_items` · `new_issue_ids` 중 고름 |
| 산출물 필드 `artifact` | `file_hashes` (상대 경로 → sha256) + `files_scope_id` · `test_pass_count` + `test_total_count` + `test_suite_id` · `build_status` (`passed` · `failed` · `not_run`) | 같음 | 보내지 않음 |
| 대화 필드 `conversation` | 보내지 않음 | `source_kind` (`structured`) · `open_issue_ids` | `source_kind` · `open_issue_ids` · `adopted_items` · `status` · `handoff_to` |
| `termination_context` | 필수 : `declaration` (`none` · `declared` · `unknown`) · `declared_step` (`declared` 일 때) · `source_kind` (`scenario_rule` · `human_annotation`) · `evidence` | 같음 | 같음 |
| 2 차 판정 | **대상 아님** | **대상 아님** | **대상** (STOP 차례, 아래 주의) |
| 우리 시나리오 | CL (`DEMO-CL-*`) | CT (`DEMO-CT-normal` · `DEMO-CT-stall`) · CT-N | CS · MR · LR (`DEMO-CS-*` · `DEMO-MR-*` · `DEMO-LR-*`) · AutoGen 예제 |

- **빠뜨리면 안 되는 것** : `termination_context` 가 없는 단계는 `unknown` 으로 세어 정체 연속이 끊기고, STOP 이 나지 않습니다. 읽지 못한 값은 `null` 로 보냅니다 (그 단계는 `unmeasured`).
- **2 차 판정 대상** : 세션의 관측에 `artifact` 가 한 번이라도 있으면 산출물이 있는 세션으로 보고 2 차 판정을 부르지 않습니다 (`not_dialogue`). 대화 유형에서도 발화가 우리 실행기 출력 형식 (최종 보고 JSON 의 `narrative`) 일 때만 채점하고, 일반 대화 글은 비교할 쌍이 없어 STOP 을 그대로 둡니다 — [2 차 판정](../concepts/second-stage.md).
- **`status_advance`** 는 처리 상태의 순서가 있어야 셀 수 있어서, 세션 시작 때 `POST /sessions` 의 `registration` (`status_values` 순서 · `role_labels` · `progress_source` · `progress_metric`) 으로 먼저 등록합니다. 등록 없이 쓸 수 있는 대화 지표는 `adopted_items` · `new_issue_ids` 입니다 (AutoGen 예제가 이 둘).
- **우리 실행기가 실제로 보낸 값** : CS 는 `status_advance` · `new_issue_ids`, MR · LR 은 `status_advance` · `adopted_items` · `new_issue_ids`. CT 와 CL 은 둘 다 `both` 에 `open_issues_count` + `test_pass_count` · `files_changed` 입니다 — CL 은 검토 역할의 쟁점도 함께 보내지만, 교착이 테스트 · 파일에서 생기도록 만든 과제라 산출물 유형으로 나눕니다 (`scenarios/DEMO-*.yaml` 의 `progress_source` · `progress_metric` 과 머리 주석).
- 실행기 관측에는 `collection` · `issue_report` · `info_items` · `extracted_conversation` 도 들어 있지만 판정 진전에는 쓰지 않는 근거 기록입니다.

### 예시 — 산출물

```json
{"step_id": 4, "agent_id": "developer", "llm_turns": [4], "progress_source": "artifact",
 "progress_metric": {"conversation": [], "artifact": ["test_pass_count", "files_changed"]},
 "artifact": {"file_hashes": {"src/duration.py": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}, "files_scope_id": "repo-1",
              "test_pass_count": 14, "test_total_count": 15, "test_suite_id": "suite-1"},
 "termination_context": {"declaration": "none", "source_kind": "scenario_rule", "evidence": "완료 선언 없음"}}
```

### 예시 — 산출물 + 대화

```json
{"step_id": 4, "agent_id": "developer", "llm_turns": [4], "progress_source": "both",
 "progress_metric": {"conversation": ["open_issues_count"], "artifact": ["test_pass_count", "files_changed"]},
 "conversation": {"source_kind": "structured", "open_issue_ids": ["case-sensitive-search", "acceptance-review"]},
 "artifact": {"file_hashes": {"src/task_query.py": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}, "files_scope_id": "repo-1",
              "test_pass_count": 16, "test_total_count": 17, "test_suite_id": "suite-1"},
 "termination_context": {"declaration": "none", "source_kind": "scenario_rule", "evidence": "완료 선언 없음"}}
```

### 예시 — 대화

```json
{"step_id": 4, "agent_id": "seller", "llm_turns": [4], "progress_source": "conversation",
 "progress_metric": {"conversation": ["adopted_items", "new_issue_ids"], "artifact": []},
 "conversation": {"source_kind": "structured", "open_issue_ids": ["가격", "배송비"], "adopted_items": []},
 "termination_context": {"declaration": "none", "source_kind": "scenario_rule", "evidence": "완료 선언 없음"}}
```

세 예시 모두 같은 값을 단계 1~4 에 보내면 (단계마다 모델 요청 한 번) 1 은 기준점, 2~4 는 정체로 4 번째 관측에서 STOP 이 나고, 차단 프로젝트에서는 5 번째 모델 요청이 403 입니다. 오프라인 게이트웨이 경로 (`service/gateway.py` + 차단 설정, 가짜 제공자) 로 확인한 결과입니다. 원인 문장은 예를 들어 "최근 3 step 동안 developer 모두 산출물 변경·테스트 증가가 없습니다. 통과 테스트 14/15." 입니다.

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
