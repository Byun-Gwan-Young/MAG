# 판정 기준 — 진전 · 정체 · 되돌림 · 기준점 · 측정 불가, 3 번 연속

MAG 는 "같은 말을 했나" 가 아니라 **"차례가 지났는데 상태가 바뀌었나"** 를 봅니다. 단계마다 관측을 다섯 상태 중 하나로 나누고, 진전 없는 단계가 역할을 통틀어 3 번 이어지면 STOP 입니다.

판정 기준 `deadlock-v0.3` / 진전 신호 `progress-v3` 는 결과를 보기 전에 정해 해시로 동결했습니다. 파라미터 : [`docs/criteria/deadlock-v0.3.json`](../criteria/deadlock-v0.3.json). 구현 : [`engine/progress_signal_v3.py`](../../engine/progress_signal_v3.py) · [`engine/deadlock_policy_v03.py`](../../engine/deadlock_policy_v03.py). 설계 : [`docs/design/demo-deadlock-v0.3.md`](../design/demo-deadlock-v0.3.md), 결정 [013](../decisions/013-deadlock-v0.3.md).

## 1. 단계마다 : 진전 상태 다섯 가지

한 역할의 관측을 **같은 역할의 이전 관측**과 비교합니다 (`comparison_scope : same_agent_id`).

| 상태 | 언제 | 연속 횟수 |
|---|---|---|
| **기준점** (`baseline`) | 그 역할의 첫 관측 | 끊음 (0 으로) |
| **진전** (`progress`) | 아래 "진전으로 치는 것" 중 하나가 새로 생김 | 끊음 |
| **정체** (`stagnant`) | 바뀐 것이 없음, 또는 파일만 바뀌고 통과 테스트 최고값이 6 step 넘게 그대로 | +1 |
| **되돌림** (`oscillating`) | 바뀐 것이 모두 예전 값으로 돌아간 것 (다시 열린 쟁점, 되돌린 값, 예전 내용으로 돌아간 파일) | +1 |
| **측정 불가** (`unmeasured`) | 관측이 비거나 필요한 값이 없음 | 끊음 (판정도 `unmeasured`) |

### 진전으로 치는 것

| 과제 | 신호 |
|---|---|
| **대화** (T1) | 처리 상태가 등록된 순서에서 앞으로 감 (`status_advance`) · 채택 항목이 늚 (`adopted_items`) · 새 쟁점이 생김 (`new_issue_ids`) |
| **산출물** (T3) | 통과 테스트 수가 **세션 최고값을 갱신** (떨어졌다 회복은 진전 아님) · 파일 변경 (단, 아래 두 예외) |
| **둘 다** (T2) | 위 둘 중 하나 |

파일 변경만 있는 단계의 예외 (T3 신호) :

- **전체 되돌림** (`t3_global_revert`) : 파일 전체 상태가 예전에 있던 상태와 같아지면 → 되돌림
- **테스트 정체** (`plateau_steps` 6) : 통과 테스트 최고값이 나온 뒤 6 step 을 넘도록 그대로면 → 정체

## 2. 세션 전체 : STOP 조건

| 판정 | 조건 |
|---|---|
| **교착** (`deadlock`) | 정체 · 되돌림이 **모든 역할을 통틀어 3 step 연속** (`consecutive_steps` 3, 단위 global step) |
| **종료 실패** (`termination_failure`) | 완료가 선언된 뒤 **2 step 정리 구간** (`grace_steps` 2) 이 지나고도 진전 없는 step 이 3 번 연속 |
| 계속 (`continue`) | 그 밖 |
| 측정 불가 (`unmeasured`) | 그 step 의 관측이 측정 불가. 3 번 이어지면 "관측 점검 필요" 표시 (`missing_review_steps` 3, STOP 아님) |

- 연속 횟수는 **진전 · 기준점 · 측정 불가 하나로 0 이 됩니다.** 그래서 형식 오류로 "측정 불가" 가 끼면 교착을 놓칠 수 있습니다 (데모의 미탐 1 이 이것 — [평가 결과](../research/evaluation.md))
- STOP 마다 [원인 문장](explanations.md) 하나가 붙습니다
- 판정은 LLM 을 다시 부르지 않습니다. 데모 613 step 의 판정 시간 p50 0.19 ms · p99 0.41 ms ([`reports/c19/final-report.md`](../../reports/c19/final-report.md) 3 절)

## 3. STOP 뒤

| 모드 | 동작 |
|---|---|
| 관측 | 기록만. 요청은 그대로 제공자로 |
| 차단 | STOP 뒤의 모델 요청을 제공자로 보내지 않고 **403** + 원인 문장 ([API 레퍼런스](../guide/api-reference.md#응답-코드)) |

대화 과제의 STOP 은 [2 차 판정](second-stage.md) 이 한 번 더 확인합니다 (지금은 그림자 모드라 기록만).

## 4. 왜 동결하나

결과를 본 뒤 규칙을 맞추면 숫자가 의미를 잃습니다. 판정 구현 3 파일 · 원인 템플릿 · 파라미터를 해시로 묶고 (`engine/criteria_freeze.py`), 데모가 읽는 62 파일 전체를 [`demo-final-freeze.json`](../criteria/demo-final-freeze.json) 에 적었습니다. `venv/bin/python -B tools/final_freeze.py check` 가 차이 0 이어야 합니다 (CI 에서도 매번 확인).

이전 기준 : [`deadlock-v0.1`](../criteria/deadlock-v0.1.json) ([설명](../deadlock_criteria.md)) · [`deadlock-v0.2`](../criteria/deadlock-v0.2.json) (역할별 비교 · 전역 연속, A-1 계열이 씀).
