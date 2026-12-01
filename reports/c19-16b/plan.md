# C-19-16b 파트 0 — 개요 지표 실시간 전환 · 2 차 섀도우 표시 : 조사와 계획

DM-130 대로. 브랜치 `live-metrics` (main `8de167c`, PR #8 합친 뒤). **이 파일만 커밋하고 멈춘다. 코드 변경 없음.**

## 0. 시작 확인 — C-19-16 배포 상태 (2026-12-01 확인)

| 항목 | 결과 |
| --- | --- |
| main = origin/main | 같다 (`8de167c Merge pull request #8`) |
| Actions Deploy (run 46498258838, 8de167c) | **success** (4 분 8 초) — 프론트 빌드 · 테스트, 오프라인 테스트 · 동결 검사, 묶음, OIDC, 보내기 · 슬롯 전환 모두 success |
| `POST https://mag.ai.kr/api/gateway/healthz` (로그인 없음) | **303 → https://mag.ai.kr/login** (forward_auth 가 먼저 막는다, 기대대로) |
| `GET /api/gateway/healthz` (로그인 없음) | 303 → /login |
| 로그인한 상태의 `GET /api/gateway/healthz` | **null — unmeasured** (이 PC 에 로그인 쿠키 없음. PM 확인 방법은 1 절 끝) |
| `final_freeze.py check` | ok, differences [] |

## 1. "섀도우 · 기록만" 이 안 보이는 이유

### 1-1. 코드 경로

- 화면 : `frontend/src/screens.jsx` `Pipeline` (개요 아래쪽 오른쪽 카드) 과 `Policy` (판정 정책) 가 `useGateway` → `GET /api/gateway/healthz` 를 읽고 `secondStageLine` 으로 한 줄을 만든다.
  - `ctx.preview` (`?preview=1`) → "미리보기는 서버 상태를 읽지 않습니다" (요청 자체를 안 한다)
  - 읽는 중 → "서버 상태를 읽는 중" / 실패 또는 `second_stage` 없음 → **"서버 상태를 읽지 못했습니다"** (이미 숨기지 않고 보인다)
  - `mode == "shadow"` → "섀도우 · 기록만, 결과 반영 안 함" / `on` → 켜짐 / 그 밖 → "꺼짐 · <reason>"
- 패널은 **로그인 상태면 데모 보기 · 프로젝트 보기 모두에서 항상 그려진다** (조건 없음). 조건은 위의 preview 하나뿐.
- 서버 : Caddy `handle /api/gateway/healthz` (GET 만, 다른 방법 405, `@gated` 안이라 로그인 필요) → `rewrite /healthz` → 지금 슬롯의 게이트웨이. 게이트웨이 `/healthz` 는 `second_stage: SecondStage.status()` = `{mode, configured_mode, model, state, reason, threshold, max_cancels, sessions_held}`. 모델 파일이 없거나 sha256 이 다르면 `mode: off, reason: …` → 화면은 "꺼짐 · …".
- Caddy 정렬 : `handle` 끼리는 "경로 하나짜리 matcher" 끼리만 길이로 정렬되고, 여러 경로의 이름 matcher (`@backend` · `@api`) 와는 적힌 순서가 유지된다. `/api/gateway/healthz` 는 `@api (/api/*)` 보다 먼저 적혀 있으므로 게이트웨이로 간다 (같은 모양인 `/api/frontend/reference` 가 운영에서 동작 중인 것과 같다). 로그인 없이 303 이 나오는 것까지는 확인.

### 1-2. 보이지 않은 원인 후보 (로그인 상태 측정 전이라 확정 못 함)

| # | 후보 | 근거 | 확인 |
| --- | --- | --- | --- |
| A | **PR #8 화면 캡처가 전부 미리보기 (`?preview=1`)** | `reports/c19-16/screens/overview-1440.webp` 의 2 차 줄이 "미리보기는 서버 상태를 읽지 않습니다". 캡처로는 섀도우 문구를 볼 수 없다 | 확인됨 |
| B | 패널이 개요 맨 아래 (1440 폭에서 첫 화면 밖, 390 폭은 더 아래) | 캡처 기준 y ≈ 860 ~ 1180 | 확인됨 (배치 문제) |
| C | DM-130 지적 시각 (04 : 50) 이 배포 완료 (04 : 47 쯤) 직후 — 옛 묶음 · 옛 슬롯을 봤을 수 | Deploy run 시작 19:43Z + 4 분 | PM 확인 필요 |
| D | 서버에서 2 차 모델이 꺼짐 (`mode: off`) → "꺼짐 · …" 로 보였을 수 | 새 슬롯이 `/opt/guardrail/models/…` 를 sha256 으로 다시 읽는다 | 아래 측정으로 확인 |
| E | 섀도우는 **모드 한 줄** 뿐, 2 차가 실제로 무엇을 했는지 (불렀는지 · 취소했을지) 는 개요에 숫자로 없다 | `Metrics` (프로젝트 보기) 는 세션 · 교착 · 차단 · 토큰 4 개 | 확인됨 — 파트 3 에서 지표로 |

**PM 확인 (로그인한 브라우저 주소창에 그대로)** : `https://mag.ai.kr/api/gateway/healthz` — JSON 의 `second_stage.mode` · `state` · `reason` 를 보고에 붙여 주면 D 를 닫는다. 405 · HTML 이면 Caddy 경로 문제.

### 1-3. 고칠 것 (파트 3)

- 2 차 줄은 그대로 두되, `second_stage.mode == "off"` 일 때 `reason` 을 사람이 읽는 말로 ("모델 파일 없음" 등), `state` 도 같이.
- 개요의 지표 블록에 **"2 차 · 섀도우"** 지표 (불린 수 · 취소했을 수) 를 넣어 첫 화면에서 보이게 (E). 파이프라인 카드도 지표 바로 옆 (위) 으로 올리는 안 — PM 결정 2.
- 캡처는 **로그인 상태 (프로젝트 보기) 기준** 으로, 가짜 API (Playwright 의 route) 로 섀도우 · off · 읽기 실패 세 경우를 모두 찍는다.

## 2. 지금 서버에 쌓이는 값 (게이트웨이 → `storage/live.py` → PostgreSQL)

`service/gateway.py` `LiveRepository.save` 가 요청마다 새로 생긴 것만 쓴다. 발화 원문 · 키는 `storage.live` 가 거부 (예외 : opt-in 발화 기록 `utterances`, 7 일).

| 값 | 어디에 | 있음? | 비고 |
| --- | --- | --- | --- |
| 세션 시작 · 모드 · 모델 · 시나리오 키 | `sessions` (`source='live'`, `guardrail_mode`, `model`, `started_at`) + `scenarios.scenario_key` (`X-Guardrail-Scenario`, 없으면 `live`) | 있음 | **시나리오 키는 화면 API 로 안 나온다** (`_view` 의 `scenario: None`) |
| 세션 끝 · 종료 사유 · 첫 STOP | `sessions.status/ended_at/termination_reason/first_stop_step` | **`POST /sessions/end` 를 부른 세션만** | 러너는 부르지만, 평범한 AutoGen 코드는 안 부른다 → 계속 `running` |
| 차례별 판정 (decision · 상태 · 이유 · 설명) | `judgements` (+ `result_data.criteria/progress`) | 있음 | 관찰 (`POST /sessions/observations`) 이 온 차례만 |
| **1 차 판정 지연** | `judgements.judgement_ns` (`engine/observation_api.py` 가 잰 progress + criteria 시간) | 있음 | 집계만 없다 |
| 2 차 판정 결과 | `judgements.result_data.second_stage` = `{mode, called, reason, probability, pairs_scored, would_cancel, cancelled, cancels_used, ms}` | 있음 (STOP 차례만) | **2 차 지연 = `ms`** (called 일 때). 집계만 없다 |
| 차단 (403) | `llm_calls.status_code = 403` (proxy 가 거절한 요청도 turn 으로 저장, 토큰 0) | 있음 | 지금 화면의 `blocked_step` 은 이 값이 아니라 "block 모드 + `guardrail_stop` 종료" 에서 **추정** → 끝내지 않은 세션은 차단이 0 으로 보인다 |
| LLM 지연 · 토큰 | `llm_calls.upstream_ms`, 토큰 | 있음 | |
| 정답 (정상 / 교착) | — | **없음** | 3 절 |

**결론** : 새로 *수집* 해야 할 측정값은 없다 (지연 · 2 차 · 차단 모두 이미 DB 에 있다). 모자란 것은 ① 집계 API ② 정답 표시 저장 ③ 차단을 403 기록에서 세는 것 ④ 시나리오 키를 API 로 내보내는 것. 게이트웨이 · `storage/live.py` 의 쓰기 경로는 **바꿀 필요가 없다** (판정 · 2 차 동작도 그대로).

**지금 화면 집계의 한계** : 프로젝트 보기 개요는 `GET /api/live/sessions?limit=50` (전 프로젝트 합쳐 최근 50 개) 를 브라우저에서 기간으로 거른다 → 50 개가 넘으면 숫자가 잘린다. 집계는 서버 SQL 로 옮긴다.

## 3. 정답 있는 세션 가리기

1. **시나리오 키 규칙** (자동) : `scenarios.scenario_key` 가 `^DEMO-[A-Z]+-(normal|stall)-v[0-9]+$` 이면 `normal` → 정상, `stall` → 교착. 러너 (`experiments/run_scenario.py` · `dialogue_runner.py`) 는 이미 `X-Guardrail-Scenario` 를 보낸다. 리허설의 `rehearsal-` 접두는 세션 이름에 붙고 시나리오 키는 그대로라 같은 규칙에 걸린다. 그 밖 키 (`live`, `DEMO-CT-N-v1` 등) 는 정답 없음.
2. **사용자 표시** : 세션 상세 (오른쪽 패널 · 세션 상세 화면) 에 "이 세션의 정답 : 정상 / 교착 / 표시 안 함" 세 버튼. 저장은 숫자 (값) 하나와 누가 · 언제.
3. 둘이 겹치면 — PM 결정 3 (권장 : 시나리오 키가 정한 세션은 버튼을 잠그고 "시나리오 ID 로 정해짐" 이라고 보인다).

지표 정의 (정답 있는 세션만, 분모와 출처를 같이 적는다) :

| 지표 | 분모 | 분자 |
| --- | --- | --- |
| 정상 작업 보존 | 정상 정답 세션 중 **끝났거나 STOP 이 난** 것 (아직 도는 STOP 없는 세션은 결과 미정이라 뺀다) | 그중 STOP (2 차가 취소한 것 제외) 없이 끝난 것 |
| 정상판 오탐 | 위와 같은 분모 | STOP 이 난 것 |
| 교착 판정 | 교착 정답 세션 중 끝났거나 STOP 이 난 것 | STOP 이 난 것 |

0 개면 숫자 대신 "아직 정답 있는 세션 없음". 데모 기록의 보존율 (`(정상 성공 − 오탐) / 정상 성공`) 은 수락 테스트 성공을 아는 기록이라 정의가 다르다 → 연구 결과 쪽에 그 정의 그대로 둔다.

## 4. 새 API · DB (덧붙이기만)

### DB — 새 테이블 하나 (`storage/schema.sql` 끝, `CREATE TABLE IF NOT EXISTS`)

```sql
CREATE TABLE IF NOT EXISTS session_labels (
    session_id VARCHAR(200) PRIMARY KEY REFERENCES sessions(id),
    expected   VARCHAR(10) NOT NULL CHECK (expected IN ('normal', 'stall')),
    marked_by  BIGINT REFERENCES users(id),
    marked_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

기존 열 · 데모 기록은 그대로. 표시 지우기 = 행 삭제. **계정 탈퇴 · 프로젝트 삭제 경로** (`storage/accounts.py` 의 `DELETE FROM sessions` 앞) 에 `DELETE FROM session_labels` 한 줄씩 덧붙인다 (안 하면 FK 때문에 삭제가 실패) — 테스트 추가.

### API (backend, `/api/live/*` — Caddy `@backend` 에 이미 들어 있어 Caddy 변경 없음)

- `GET /api/live/metrics?project_id=<id>&period=1h|24h|7d` (로그인, 자기 프로젝트만, 아니면 404) :

```json
{
  "version": "service-live-metrics-v1", "now": "…", "project_id": 3, "period": "24h",
  "sessions": {"total": 12, "running": 2, "ended": 10},
  "stops": {"sessions": 4},
  "blocked": {"sessions": 2, "refused_requests": 5},
  "latency_ms": {
    "rule":   {"n": 140, "p50": 0.21, "p99": 0.47},
    "second": {"n": 6,   "p50": 38.2, "p99": 61.0}
  },
  "second_stage": {"stop_steps": 7, "called": 6, "would_cancel": 2, "cancelled": 0},
  "answered": {
    "sessions": 3, "normal": 2, "stall": 1, "by": {"scenario": 3, "user": 0},
    "kept": {"num": 2, "den": 2}, "false_positive": {"num": 0, "den": 2}, "stall_detected": {"num": 1, "den": 1}
  }
}
```

  p50 · p99 는 PostgreSQL `percentile_cont` 로, n = 0 이면 `null`. 숫자 · 판정 · 시각만 (`_guarded` 그대로 통과).
- `PUT /api/live/sessions/{id}/label` `{"expected": "normal"|"stall"|null, "csrf_token": "…"}` — 다른 쓰기 API 와 같은 CSRF 검사, 소유자만, 시나리오 키로 정해진 세션은 409 (PM 결정 3 이 권장안일 때).
- `GET /api/live/sessions` · `/{id}` 응답에 **덧붙이기만** : `scenario_key`, `expected` (`normal|stall|null`), `expected_by` (`scenario|user|null`), `refused_requests`. `blocked_step` 은 403 기록이 있으면 그 차례로 (없으면 지금처럼 추정) — 기존 키 · 모양 그대로.

## 5. 파트 1 ~ (PM 확인 뒤) 순서

| 파트 | 내용 | 바뀌는 곳 | 테스트 |
| --- | --- | --- | --- |
| 1 수집 | `session_labels` 테이블 · 삭제 경로 · `storage/live.py` 에 `set_session_label` / 집계 쿼리 함수 | `storage/` | 테이블 생성 멱등, 삭제 경로, 키 · 원문 거부 |
| 2 집계 API | `GET /api/live/metrics`, `PUT …/label`, 목록 · 상세 덧붙임 필드, 403 기반 차단 | `backend/routers/live.py` (+ 저장소 쿼리) | 남의 프로젝트 404, 0 세션, 정답 0 개, p99, CSRF |
| 3 화면 | 개요 · 알림 · 세션의 기본 보기를 실시간 (로그인 사용자의 프로젝트) 으로. 지표마다 "최근 24 시간 · 세션 N 개 기준" / "정답 있는 세션 N 개 기준". 2 차 섀도우 지표 · 파이프라인 문구. 세션 상세에 정답 표시 버튼. 데모 67 세션 숫자는 **문서 › 연구 결과** 로 "2026-10 데모 기록 67 세션" 출처와 함께 | `frontend/src` | 단위 (model · screens), Playwright (0 세션 · 있음 · healthz 실패 · off), 캡처 1440 · 390 |

**기본 보기 (DM-130 ①) 의 뜻** — 로그인 사용자에게 프로젝트가 있으면 처음 열 때 그 프로젝트 (가장 최근 세션이 있는 것) 를 고른다. 프로젝트가 없으면 개요는 "아직 프로젝트가 없습니다 — 연동 · SDK" 빈 상태, 데모 기록은 문서 › 연구 결과와 "전체 기록" 에서만. 미리보기 (`?preview=1`, 로그인 전) 는 지금처럼 데모 기록 — PM 결정 1.

**바꾸지 않는 것** : 판정 규칙 · 임계값 · 2 차 동작 (섀도우) · 동결 62 파일 · `proxy.py` · `engine/` · 게이트웨이 쓰기 경로 · Caddy. 발화 원문 · reasoning · 키 저장 없음. 화면 숫자는 API 값만.

## 6. 얽힘

- **C-19-17 (DM-131 ~ 134)** : 판정은 `POST /sessions/observations` 가 와야 생긴다 (`engine/observation_api.py`). proxy 는 채팅 응답만으로 판정하지 않는다 (`extract_conversation` 은 기록만). 그래서 **주소 + 헤더만 바꾼 평범한 AutoGen 코드는 세션 · LLM 호출 기록은 남아도 판정 · STOP 이 생기지 않는다** — 이 단위의 실시간 지표에도 "교착 0" 으로만 보인다. C-19-17 에서 "헤더만으로 교착을 보여 준다" 가 지금 게이트웨이로 되는지 먼저 확인이 필요 (이 단위에서는 고치지 않는다).
- 같은 이유로 그런 세션은 `/sessions/end` 도 안 불러 계속 `running` 이다 → 3 절 정의에서 "아직 도는 STOP 없는 세션" 은 정답 지표 분모에서 빠진다. "running" 을 몇 분 idle 뒤 끝난 것으로 볼지 — PM 결정 4.
- DM-96 (숫자 · 판정 · 시각만) : 새 테이블 · API 는 숫자와 열거값만.

## 7. PM 결정 필요

1. **로그인 사용자의 첫 화면** — (권장) 프로젝트가 있으면 그 프로젝트의 실시간 보기, 없으면 빈 상태 + 연동 안내 / 또는 지금처럼 "캡스톤 데모" 를 고르게 두되 기본값만 바꾼다.
2. **파이프라인 카드 위치** — (권장) 개요 지표 바로 아래로 올림 + 2 차 섀도우 지표를 지표 블록에 추가 / 위치는 그대로, 지표만 추가.
3. **시나리오 키 정답 vs 사용자 표시** — (권장) 시나리오 키가 이기고 버튼 잠금 / 사용자 표시가 덮어씀.
4. **끝내지 않은 세션** — (권장) 지금 단위에서는 "running" 그대로 두고 정답 지표 분모에서 뺀다 (화면에 "진행 중 N 개 제외" 표기) / 마지막 요청 뒤 N 분 idle 이면 끝난 것으로 본다 (서버 쪽 판단이 추가됨).
5. 로그인 상태 `https://mag.ai.kr/api/gateway/healthz` 결과 (1-2 의 D) — 측정값을 보고에 붙여 주기.

## 8. PM 결정 (2026-12-01)

1 ~ 4 모두 권장안. 5 (로그인 상태 healthz 값) 는 PM 이 따로 확인.

1. 로그인 사용자의 첫 화면 : 프로젝트가 있으면 그 프로젝트의 실시간 보기, 없으면 빈 상태 + 연동 안내
2. 파이프라인 카드를 지표 바로 아래로 올리고, 2 차 섀도우 지표를 지표 블록에 추가
3. 시나리오 키 정답이 이기고, 그 세션의 표시 버튼은 잠금 (API 는 409)
4. 끝내지 않은 세션은 `running` 그대로, STOP 없이 도는 세션은 정답 지표 분모에서 빼고 "진행 중 N 개 제외" 표기

구현 중 바뀐 점 : `session_labels` 의 삭제는 `ON DELETE CASCADE` (발화 `utterances` 와 같은 방식) 로 해서 `storage/accounts.py` 삭제 경로는 고치지 않는다. `marked_by` 는 `ON DELETE SET NULL`.
