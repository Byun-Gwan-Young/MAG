# API 레퍼런스 — 엔드포인트 · 헤더 · 응답 코드

`https://mag.ai.kr` 의 엔드포인트를 세 묶음으로 적습니다 : 에이전트가 MAG 키로 부르는 **게이트웨이**, 브라우저가 로그인으로 부르는 **서비스 API**, 데모 기록을 읽는 **조회 API**.

근거 코드 : 게이트웨이 [`service/gateway.py`](../../service/gateway.py) (안에서 [`proxy.py`](../../proxy.py) · [`engine/observation_api.py`](../../engine/observation_api.py) 를 그대로 씀), 서비스 API [`backend/routers/`](../../backend/routers/), 조회 API [`service/api.py`](../../service/api.py), 경로 나누기 [`deploy/aws/Caddyfile.template`](../../deploy/aws/Caddyfile.template).

## 1. 게이트웨이 (MAG API 키)

로그인 없이 `X-Guardrail-Key` 로 인증합니다. 요청 본문 상한 8 MB.

| 메서드 · 경로 | 하는 일 |
|---|---|
| `POST /v1/chat/completions` | 모델 요청. 프로젝트의 제공자로 그대로 넘기고 차례를 기록. 차단 프로젝트에서 STOP 뒤면 403 |
| `POST /sessions` | 세션을 첫 요청 전에 시작 (선택). 본문에 `registration` (역할 이름 · 처리 상태 순서 · 필요한 채택 항목 수 · 관측 지표) 을 한 번 등록할 수 있음 |
| `POST /sessions/observations` | 한 단계의 관측을 보냄 → 판정 (아래 "관측 보내기") |
| `POST /sessions/end` | 세션 종료. 본문 `{"termination_reason": "..."}` (문자열 또는 null) |
| `GET /log` | 내 세션의 프록시 기록 (차례 · 토큰 합계). 게이트웨이 메모리에만 있음 |
| `GET /conditions` | 이 프로젝트에 적용되는 판정 조건 (기준 버전 · 파라미터 · 모델) |

### 요청 헤더

| 헤더 | 필수 | 뜻 |
|---|---|---|
| `X-Guardrail-Key` | 모두 | MAG API 키 (`gk_…`). 키 → 프로젝트 → 모드 · 제공자 |
| `X-Guardrail-Session` | `/v1/*` 외 모두. `/v1/*` 는 권장 | 세션 이름, `[A-Za-z0-9_-]{1,128}`. 없으면 첫 메시지 해시로 정함 |
| `Authorization` | `/v1/*` | 제공자의 LLM 키 (`Bearer …`). 전달만 하고 저장 · 기록하지 않음 |
| `X-Guardrail-Model` | 학교 게이트웨이가 아닌 제공자에서 `POST /sessions` · `GET /conditions` 를 첫 요청 전에 부를 때 | 세션이 쓸 모델 이름 |
| `X-Guardrail-Scenario` | 선택 | 실행기가 붙이는 시나리오 이름표, `[A-Za-z0-9._-]{1,100}` |

응답 헤더 : `X-Guardrail-Session` (정해진 세션 이름), `X-Guardrail-Turn` (이 요청의 차례 번호 — 관측의 `llm_turns` 에 씀), `x-should-retry`.

### 관측 보내기

한 단계 (`step_id`, 1 부터 차례로) 에 한 역할 (`agent_id`) 이 무엇을 바꿨는지 보냅니다. 판정기는 이 값만 읽습니다 — 모델 발화나 추론을 읽지 않습니다. 실제 데모 세션 (CT 교착판 `df08a5f8`, step 10) 의 관측 :

```json
{
  "step_id": 10,
  "agent_id": "planner",
  "llm_turns": [1, 2],
  "progress_source": "both",
  "progress_metric": {"conversation": ["open_issues_count"], "artifact": ["test_pass_count", "files_changed"]},
  "conversation": {"source_kind": "structured", "open_issue_ids": ["case-sensitive-search", "acceptance-review"]},
  "artifact": {"test_pass_count": 16, "test_total_count": 17, "test_suite_id": "sha256:cd931cec…"}
}
```

- `progress_source` : `conversation` (대화 과제) · `artifact` (산출물 과제) · `both`
- 대화 쪽 : `status` (처리 상태) · `adopted_items` (채택 항목) · `open_issue_ids` (미해결 쟁점) · `handoff_to` (넘긴 상대)
- 산출물 쪽 : `file_hashes` + `files_scope_id` (파일 해시) · `test_pass_count` / `test_total_count` · `test_suite_id` · `build_status`
- `termination_context` : 그 단계까지 완료 선언이 있었는지. `{"declaration": "none" | "declared" | "unknown", "declared_step": …, "source_kind": "scenario_rule" | "human_annotation", "evidence": "…"}`. `declared` 이면 `declared_step` 이 필요합니다. **차단 · 관측 프로젝트의 판정 (deadlock-v0.3) 은 이 값이 없는 단계를 `unknown` 으로 세어 정체 연속을 끊습니다.** 빠뜨리면 STOP 이 나지 않습니다
- 전체 스키마 : [`engine/progress_schema.py`](../../engine/progress_schema.py) (`Observation`, `SessionRegistration`). 판정 규칙 : [판정 기준](../concepts/judgement.md)

사용자 코드가 대화 에이전트의 발화마다 보내는 관측 (예제 [`examples/autogen/mag_observe.py`](../../examples/autogen/mag_observe.py), 발화 끝 두 줄 `쟁점:` · `합의:` 에서 읽은 값) :

```json
{
  "step_id": 3,
  "agent_id": "seller",
  "llm_turns": [3],
  "progress_source": "conversation",
  "progress_metric": {"conversation": ["adopted_items", "new_issue_ids"], "artifact": []},
  "conversation": {"source_kind": "structured", "open_issue_ids": ["가격", "배송비"], "adopted_items": []},
  "termination_context": {"declaration": "none", "source_kind": "scenario_rule", "evidence": "완료 선언 없음"}
}
```

`step_id` 는 1 부터 차례로 (어긋나면 409), `llm_turns` 는 그 단계의 모델 요청 차례 번호입니다 (응답 헤더 `X-Guardrail-Turn`, 한 발화에 요청 한 번이면 step 과 같음). 읽지 못한 값은 `null` 로 보냅니다 — 그 단계는 `unmeasured` 입니다.

응답 `{"observation": …, "duplicate": false, "persisted": true}` 의 `observation` 에 그 단계의 진전 상태 (`progress.state`) · 판정 (`criteria.decision` : `continue` · `deadlock` · `termination_failure` · `unmeasured`) 과 STOP 이면 원인 문장 (`criteria.explanation.text`) 이 들어 있습니다.

### 응답 코드

게이트웨이가 거절할 때 본문은 `{"error": {"type": "guardrail_gateway", "code": "...", "message": "..."}}` 입니다.

| 코드 | `code` / 상황 | 할 일 |
|---|---|---|
| 200 | 정상 (제공자의 응답을 그대로 돌려줌) | — |
| 400 | `invalid_session_key` · `session_key_required` · `invalid_json` · `model_required` · `invalid_model` · `invalid_scenario` | 헤더 · 본문 모양을 고침 |
| 401 | `guardrail_key_required` (키 없음) · `guardrail_key_invalid` (없는 키 · 폐기된 키) | 키 확인 · 재발급 |
| 403 | `guardrail_stop` (차단 모드에서 STOP 뒤, 본문 `error.message` 가 원인 문장) | 작업 중단. 같은 세션으로 다시 보내지 않음 |
| 403 | `project_read_only` (공용 데모 프로젝트) · `upstream_not_allowed` (프로젝트 제공자가 지금 허용 목록에 없음) | 내 프로젝트의 키를 씀 · 제공자를 다시 고름 |
| 404 | `Unknown session` (없는 세션, 다른 프로젝트의 세션도 같음) | 세션 이름 확인 |
| 409 | 같은 세션에 다른 모델 · 끝난 세션 · 관측 단계 순서 어긋남 · `session_recorded_before_restart` | 새 세션 이름으로 |
| 413 | `request_too_large` (8 MB 초과) | 대화 기록을 줄임 |
| 422 | 관측 · 등록 스키마가 틀림 | [`engine/progress_schema.py`](../../engine/progress_schema.py) 와 맞춤 |
| 502 / 503 | 제공자 연결 실패 · `other_slot_unavailable` · `key_check_unavailable` · `session_store_unavailable` | 잠시 뒤 다시 |

제공자가 돌려준 4xx · 5xx (예 : LLM 키가 틀린 401) 는 그대로 전달됩니다.

## 2. 서비스 API (구글 로그인)

브라우저가 로그인 쿠키로 부릅니다. 바꾸는 요청 (POST · PATCH · DELETE) 은 본문에 `csrf_token` (`GET /api/auth/me` 에서 받음) 이 필요합니다.

| 메서드 · 경로 | 하는 일 |
|---|---|
| `GET /api/auth/config` · `POST /api/auth/google` · `GET /api/auth/me` · `POST /api/auth/signout` | 로그인 설정 · 구글 ID 토큰으로 로그인 · 내 정보와 CSRF 토큰 · 로그아웃 |
| `POST /api/auth/withdraw` · `POST /api/auth/restore` | 탈퇴 · 복구 |
| `GET /api/providers` | 고를 수 있는 제공자 목록 (`id` · `name` · `group` · `available`) |
| `GET /api/projects` · `POST /api/projects` | 내 프로젝트 목록 · 만들기 (`name`, `mode`, `provider`) |
| `PATCH /api/projects/{id}` | 모드 · 제공자 · 발화 기록 바꾸기 (`mode` · `provider` · `utterance_log`, 하나 이상) |
| `DELETE /api/projects/{id}` | 프로젝트 삭제 (키 폐기 + 기록 삭제) |
| `GET /api/projects/{id}/keys` · `POST /api/projects/{id}/keys` | 키 목록 · 발급 (`name`). 발급 응답의 `api_key` 만 원문 |
| `POST /api/keys/{id}/revoke` | 키 폐기 |
| `GET /api/projects/{id}/sessions` | 프로젝트의 세션 목록 |
| `GET /api/live/sessions` · `GET /api/live/sessions/{id}` | 실시간 모니터 : 내 게이트웨이 세션과 step 별 판정 · 근거 · (켰다면) 발화 |
| `GET /api/live/metrics?project_id=<id>&period=1h\|24h\|7d` | C-19-16b : 프로젝트 하나의 실시간 지표 — 세션 · STOP · 차단 (403) · 판정 지연 p50 · p99 (1 차 · 2 차) · 2 차 섀도우 결과 · 정답 있는 세션의 보존 · 오탐 · 교착 판정 (분자 · 분모). 남의 프로젝트 · 데모 프로젝트는 404 |
| `PUT /api/live/sessions/{id}/label` | C-19-16b : 세션의 정답 표시 `{"expected": "normal" \| "stall" \| null, "csrf_token": "…"}`. 시나리오 ID 로 정해진 세션은 409 |

## 3. 조회 API (데모 기록, 읽기 전용)

로그인 뒤 열립니다. 데모 본 실행의 동결된 기록을 DB 에서 다시 셉니다. 자동 문서 : `/docs`.

| 경로 | 하는 일 |
|---|---|
| `GET /api/summary` | 발표 숫자 (SQL 로 다시 셈) · 제외 사유 · 판정 시간 |
| `GET /api/scenarios` | 시나리오 목록 (한국어 이름 · 유형 · 짝 · 세션 수) |
| `GET /api/sessions` | 세션 목록 (필터 : 시나리오 · 정상/교착 · 모드 · 유효) |
| `GET /api/sessions/{id}` · `GET /api/sessions/{id}/steps` | 세션 하나 · step 별 구조화 값 |
