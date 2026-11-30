# 실험 설계 — 데모 본 실행과 대화 업무 수집

MAG 의 숫자는 두 묶음의 실험에서 나옵니다 : 교착을 일부러 유도한 **데모 본 실행** (11 시나리오, 유효 67 세션) 과, 2 차 판정 모델을 위해 따로 모은 **대화 업무 세션** (CS · MR · LR, 41 세션). 두 묶음의 숫자는 섞지 않습니다.

## 1. 데모 본 실행 (2026-10-06 ~ 10-07)

**목적** : 교착 유형 T1 · T2 · T3 별로, 유도한 교착판과 정상판에서 규칙 판정기 `deadlock-v0.3` 이 언제 STOP 하는지 (관측), STOP 에서 끊으면 얼마나 아끼는지 (차단) 를 보인다. 데이터셋 성능을 재는 실험이 아닙니다.

| 항목 | 값 |
|---|---|
| 시나리오 | 11 종 — CL · CT · CS 정상판 / 교착판, MR · LR 정상판 / 교착판, CT-N ([교착 3 유형](../concepts/deadlock-types.md), [`scenarios/README.md`](../../scenarios/README.md)) |
| 반복 | 시나리오마다 관측 5 회, 교착판은 차단 3 회 더 → 계획 70 항목 |
| 에이전트 | AutoGen 기반 3 역할 (기획 · 개발 · 검토 등), 실행기 [`experiments/run_scenario.py`](../../experiments/run_scenario.py), 배치 [`tools/run_batch.py`](../../tools/run_batch.py) |
| 모델 | `glm-5.3-flash` 하나, 추론 강도 `high` ([`demo-conditions.yaml`](../../demo-conditions.yaml)) |
| 프록시 | 관측 [`guardrail-deadlock-v0.3-kmu.yaml`](../../guardrail-deadlock-v0.3-kmu.yaml) · 차단 [`guardrail-deadlock-v0.3-kmu-block.yaml`](../../guardrail-deadlock-v0.3-kmu-block.yaml) |
| 계획 | [`batch_plans/demo-main-v1.yaml`](../../batch_plans/demo-main-v1.yaml) (+ LR 보충 `demo-main-v1-lr2`, MR 보충 `demo-main-v1-mr2`) |
| 동결 | 실행 전에 62 파일 · 11 시나리오를 해시로 동결 ([`demo-final-freeze.json`](../criteria/demo-final-freeze.json)) — 결과를 본 뒤 규칙을 바꾸지 않음 |
| 결과 | 세션 폴더 98 → 실행 환경 사유 제외 31 → **유효 67** (= 70 − 미완료 3) |

### 결과를 고르지 않았다는 근거

- 제외는 **실행 환경 사유만** (arXiv 장애 13 · 업스트림 시간 초과 9 · 업스트림 502 3 · 잘못된 검색 키 3 · 재실행도 실패 2 · 중단 1). 사유는 프록시 · 검색 기록의 상태 코드로 정하고, 도구와 따로 쓴 규칙 스크립트로 다시 정해도 31 세션 모두 같음
- 98 세션 모두 `git_dirty: false`, 두 실행 커밋 사이 실행 코드 차이는 프록시 읽기 시간 제한 하나
- 제외 목록 : [`reports/c18-8/exclusions.json`](../../reports/c18-8/exclusions.json), 검증 스크립트 : [`reports/c19/checks/`](../../reports/c19/checks/)

전체 : [`reports/c19/final-report.md`](../../reports/c19/final-report.md) 1 · 2 절.

## 2. 대화 업무 수집 (비코딩, 2026-11)

**목적** : 데모 본 실행에서 대화 과제 (T1) 교착판이 교착에 닿지 않아 T1 을 말할 수 없었다. 대화 과제의 교착을 다시 재현해, 규칙이 STOP 을 낸 차례의 발화 쌍으로 [2 차 판정](../concepts/second-stage.md) 모델을 학습 · 평가한다 (DM-118).

| 항목 | 값 |
|---|---|
| 과제 | MR · LR 교착 재현 v2, CS 는 순환 승인 v3 |
| 계획 | `batch_plans/nc-*.yaml` (시험 · 본 수집) — [`batch_plans/README.md`](../../batch_plans/README.md) |
| 세션 | 41 → 발화 쌍 498. 재생에는 프록시 기록이 있는 **39 세션** (2 세션은 기록 없음 — [`replay-rule-human.json`](../../reports/c19-12/replay-rule-human.json) `checks`) |
| 라벨 | 사람 2 명 + AI 1, 쌍마다 "진전 / 같은 주장 반복", 다수결 → [모델 트랙](model-track.md) |

## 3. 측정하는 것

| 지표 | 정의 |
|---|---|
| **보존** | 성공한 정상판 중 STOP 이 나지 않은 세션 (정상 작업을 끊지 않았나). 오탐 = 그 반대 |
| **탐지** | 교착에 닿은 (미완료) 교착판 관측 세션 중 STOP 이 난 세션 |
| **절감 (관측 추정)** | 탐지된 세션에서 "첫 STOP 이후 토큰 / 세션 전체 토큰" |
| **절감 (차단 실측)** | STOP 이 난 차단 세션의 평균 토큰을 같은 시나리오 관측 평균과 비교 |
| **판정 지연** | 관측 하나의 판정 계산 시간 (`judgement_ns`) |

절감률이 높아도 보존이 목표 아래면 실패로 봅니다 — "무조건 빨리 끊기" 로 점수를 올리지 못하게 하기 위해서입니다. 목표 : 보존 ≥ 90 %, 탐지 ≥ 70 %, 절감 ≥ 20 %, 판정 p99 규칙 ≤ 10 ms · 모델 포함 ≤ 50 ms (S-32).

결과 : [평가 결과](evaluation.md).

## 4. 관련 연구

- Cemri et al., *Why Do Multi-Agent LLM Systems Fail?* (MAST), NeurIPS 2025 — 14 개 실패 유형 분류
- AgentTether — Check–Decide–Inject 파이프라인, 도구 호출 반복 기반 루프 탐지
- SentinelAgent — 그래프 기반 멀티에이전트 이상 탐지와 선택적 개입

기존 관측 도구 (LangSmith · LangFuse) 는 기록을 보여 주지만 개입하지 않고, 프레임워크의 턴 제한은 횟수만 셉니다. MAG 는 **실행 경로 위에서 매 차례 판정하는 것** 을 다룹니다.
