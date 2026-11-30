# C-19-14 파트 0 — 최상위 목록과 옮길 계획 (옮기기 전)

> 브랜치 `cleanup` (main `d0e1a21` 에서). 읽기만 했고 아무것도 옮기지 않았다. 참조 수는 `git grep` 으로 셈 (추적 파일 전체, `docs/handoff/` 제외).
> **이 문서의 8 절 계획을 PM 이 확인하기 전에는 파트 1~4 를 시작하지 않는다.**

## 1. 시작 확인

| 조건 | 결과 |
|---|---|
| main = origin/main | 같음 (`d0e1a21`) |
| 전체 오프라인 테스트 | 1,424 실행 · 1,396 통과 · 실패 0 · 오류 0 · 건너뜀 28 (기준선 202/202), `network_attempts 0`, `ci_check` 통과 |
| `final_freeze.py check` | ok, `differences: []` |
| `bundle.py build` problems | **이 PC 에서는 못 돌림** — Node.js 가 없어 `frontend/dist` 를 만들 수 없다 (묶음이 React 빌드를 요구). 대신 같은 커밋 `d0e1a21` 의 GitHub Deploy 실행에서 `Server bundle (committed files only, checked)` 단계 성공 (problems 가 있으면 실패하는 단계). 프론트 빌드 · 테스트도 같은 실행의 CI 에서 성공 |

## 2. 분류 기준

- **동결** : 최종 동결 62 파일 (`docs/criteria/demo-final-freeze.json`) 이 들어 있는 것, 또는 C-17-1 바이트 보호 (`tests/fixtures/c17-1-protected-files.json`)
- **서버 실행** : 서버 묶음 (`deploy/aws/bundle.py` INCLUDE) 에 들어가 서버가 읽거나 import 하는 것
- **실험 실행기** : 맥/PC 에서 시나리오 · 배치를 돌리는 코드와 그 입력 (서버에는 안 감)
- **도구 / 테스트 / 설정 / 문서** : 이름 그대로. 커밋된 실행 기록 · 보고 결과물은 "문서 (기록)" 로 둠
- **쓰이지 않음** : 코드 · 테스트 · 워크플로 · 묶음 어디서도 쓰지 않음 (보고서 · 옛 문서에 이름만 나옴)

한 항목이 여러 분류에 걸치면 **가장 강한 제약** (동결 > 서버 실행 > 나머지) 을 먼저 적었다.

## 3. 최상위 파일

| 경로 | 무엇인지 | 분류 | 누가 참조하나 (코드 기준. 보고 · 문서는 수만) |
|---|---|---|---|
| `.gitattributes` | 동결 파일의 줄바꿈 고정 (`-text`) | 설정 | git. README 1 |
| `.gitignore` | git 제외 목록 (`docs/handoff/`, `runs/`·`logs/` 원본, `.env`, `target.env` 등) | 설정 | git. tests 2 · tools 1 · storage 1 |
| `README.md` | 저장소 소개 · 폴더 트리 · 숫자 | 문서 | `tests/test_repository_maps.py` (링크 · 코드 경로 · **트리가 최상위 추적 항목을 모두 나열하는지** 검사) |
| `requirements.txt` | 파이썬 패키지 고정 버전 | 설정 | CI (`ci.yml`, `deploy.yml`), 서버 설치 (`service/`, `storage/`) |
| `proxy.py` | 판정 프록시 (게이트웨이가 프로세스 안에서 돌림) | 서버 실행 | 묶음, `service/gateway.py`, storage 2, tests 28 |
| `session_store.py` | 프록시 세션 저장 경계 | 서버 실행 | 묶음, `proxy.py`, `observation_api.py`, storage 1, tests 5 |
| `health.py` | 프록시 healthz 스냅샷 | 서버 실행 | 묶음, `proxy.py`, backend 1, tests 1 |
| `observation_api.py` | 실행기 관측 붙이기 API | 서버 실행 | 묶음, `proxy.py` |
| `experiment_config.py` | 실험 조건 로딩 (기본 설정 `guardrail.yaml` 을 **같은 폴더에서** 찾음) | 서버 실행 | 묶음, `proxy.py`, `service/`, `scenario_schema.py`, experiments 1, tests 12, tools 6 |
| `conversation_extract.py` | 대화 텍스트 규칙 추출 | 서버 실행 | 묶음, `proxy.py`, `observation_api.py`, `artifact_hook.py`, tests 1 |
| `criteria_policy.py` | 판정 버전 분기 (v0.3 포함) | 서버 실행 | 묶음, `observation_api.py`, `session_store.py`, tests 4, tools 4 |
| `criteria_freeze.py` | v0.3 구현 파일 해시 (동결 기준) | 서버 실행 | 묶음, `proxy.py`, `service/`, tests 5, tools 6, runs 기록 115 |
| `progress_schema.py` | 관측 입력 스키마 | 서버 실행 | 묶음, 루트 모듈 5 · experiments 2 · tests 10 · tools 3 |
| `scenario_schema.py` | 시나리오 v1/v2 계약 | 서버 실행 | 묶음, experiments 2, tests 39, tools 13 |
| `deadlock_policy.py` · `deadlock_policy_v01.py` · `deadlock_policy_v02.py` | 판정 v0.1 · v0.2 와 버전 분기 | 동결 (C-17-1) · 서버 실행 | 묶음, `proxy.py`, `criteria_policy.py`, tests 8/2/2 |
| `progress_signal.py` · `progress_signal_v1.py` | 진전 신호 v1 과 분기 | 동결 (C-17-1) · 서버 실행 | 묶음, `criteria_freeze.py`, `observation_api.py`, tests 11/2 |
| `deadlock_policy_v03.py` · `progress_signal_v3.py` · `explain_v1.py` · `json_subset.py` | 판정 v0.3 · 진전 v3 · 원인 문장 explain-v1 · 산출물 스키마 부분집합 | **동결 62** · 서버 실행 | 묶음, `criteria_freeze.py`, `proxy.py`, runs 기록 115 |
| `demo-conditions.yaml` · `guardrail-deadlock-v0.3-kmu.yaml` · `guardrail-deadlock-v0.3-kmu-block.yaml` | 데모 조건 · v0.3 관측 / 차단 설정 | **동결 62** · 서버 실행 | 묶음, `service/` (게이트웨이 내부 프록시), runs 기록 230/184/46 |
| `guardrail-deadlock-v0.2-kmu.yaml` | v0.2 + 학교 게이트웨이 설정 | 동결 (C-17-1) | tests 14, scenarios 2, tools 2 |
| `guardrail-deadlock-v0.2.yaml` | v0.2 Groq 설정 | 설정 (옛 실험) | tests 5 (`test_block_mode` 가 설정 파일 모양 비교), scenarios 1 |
| `guardrail.yaml` | 기본 설정 (deadlock-v0.1) | 설정 | `experiment_config.py` 기본값 (`Path(__file__).with_name`), tests 6 |
| `artifact_hook.py` | 실행기 쪽 산출물 관측 도우미 | 실험 실행기 | `experiments/run_scenario.py`, tests 10 (`t2_harness` 등) |
| `scenario_checks.py` | 시나리오 수락 검사 | 실험 실행기 | `experiments/run_scenario.py`, tests 1 |
| `suite_identity.py` | 테스트 묶음 식별 해시 | 실험 실행기 | `run_scenario.py`, `scenario_checks.py`, `tools/scenario_preflight.py`, tests 1 |
| `test.py` | Groq 시절 수동 호출 시험 (`GROQ_API_KEY`, localhost:8000) | **쓰이지 않음** | 코드 0. `tools/c17_8_evidence.py` 의 기록 분류표에 경로 이름만 |
| `models.py` | Groq 모델 목록 조회 스크립트 | **쓰이지 않음** | 코드 0 |
| `deadlock_test.py` | Groq 시절 AutoGen 교착 수동 시험 | **쓰이지 않음** | 코드 0. `c17_8_evidence.py` 분류표에 이름만 |
| `deadlock_log.json` | `deadlock_test.py` 의 대화 로그 19 턴 | **쓰이지 않음** | 코드 0. README 1 · docs 2 · reports 3 (문제 절 "초기 Groq 2 세션" 값의 출처) |
| `termination_failure.json` | 같은 시기 Groq 대화 로그 | **쓰이지 않음** | 코드 0. README 1 · docs 1 · reports 3 |

## 4. 최상위 폴더

| 경로 | 무엇인지 | 분류 | 누가 참조하나 |
|---|---|---|---|
| `.github/` | CI (`ci.yml` : 오프라인 테스트 · 동결 · 프론트) · 배포 (`deploy.yml` : 묶음 → OIDC → 두 칸 전환) | 설정 | GitHub Actions |
| `backend/` (29) | 구글 로그인 · 계정 · 프로젝트 · 키 API (FastAPI, `backend.main:app`) | 서버 실행 | systemd `guardrail-backend@`, 묶음, tests, CI |
| `service/` (13) | 조회 API (`-m service.api`) · 게이트웨이 (`-m service.gateway`) · 2 차 판정 · 근거 문구 · DB 스키마 | 서버 실행 | systemd `guardrail-api@` · `guardrail-gateway@`, 묶음, tests |
| `storage/` (20) | DB 저장 계층 (계정 · 키 · 세션 · 마이그레이션) | 서버 실행 | `service/` · `backend/` import, 묶음, tests |
| `frontend/` (28) | React 화면 (Vite), 빌드 결과 `dist/` 는 git 제외 | 서버 실행 | CI · `deploy.yml` (빌드), 묶음 (`frontend/dist` → site) |
| `deploy/` (21) | `deploy/aws/` : 묶음 · 서버 설치 · 두 칸 전환 · `remote.sh` · systemd 단위 · Caddy | 서버 실행 | `deploy.yml`, tests (`test_deploy_aws` 등). `target.env` 는 git 제외 |
| `experiments/` (16) | 시나리오 실행기 (`run_scenario.py`) · 대화 실행기 · 도구 계약 | 실험 실행기 (3 파일은 서버 실행 : `step_execution` · `issue_contract` · `output_contract`) | `tools/run_batch.py`, 묶음 3, tests |
| `scenarios/` (26) | 시나리오 YAML 과 목록 README | 동결 (11 파일) · 실험 실행기 | 동결 기록, `batch_plans/`, runs 기록, `service/load_demo` (README 의 한국어 이름) |
| `scenario_assets/` (51) | 시나리오 작업 폴더 원본 (SPEC · 코드 · 테스트) | 동결 (37 파일) · 실험 실행기 | 동결 기록, scenarios, tests |
| `scenario_judges/` (5) | 시나리오 판정 함수 | 동결 (4 파일) · 실험 실행기 | 동결 기록, scenarios |
| `batch_plans/` (17) | 배치 실행 계획 (데모 본 실행 · 리허설 · 비코딩 수집) | 동결 (`demo-main-v1.yaml`) · 서버 실행 (폴더 전체가 묶음에) | 묶음, `tools/run_batch.py`, tests, 동결 기록 |
| `tools/` (54) | 테스트 실행기 · 동결 검사 · CI 검사 · 집계 · 재생 · 모델 트랙 (`ce_*`) · 단위별 증거 스크립트 | 도구 (2 파일은 서버 실행 : `analyze_session` · `gateway_prices`) | CI (`run_offline_tests` · `ci_check` · `final_freeze`), 묶음 2, tests (`from tools import …`) |
| `tests/` (164) | 오프라인 테스트 (unittest) · fixtures | 테스트 | CI, `tools/run_offline_tests.py` |
| `docs/` (89 추적) | 설계 · 결정 기록 (`decisions/`) · 판정 기준 (`criteria/`) · 발견 · 로고 · 화면 · 바로 아래 문서 18 개 (README 제외) | 문서 · 동결 (`criteria/deadlock-v0.3.json` · `explain-v1.json`) · 서버 실행 (`criteria/demo-final-freeze.json`) | 묶음 3, 동결 기록, `test_repository_maps` (`docs/README.md`). `docs/handoff/` 는 git 제외 (이 PC 에서 6.3 GB, 모델 트랙 데이터) |
| `reports/` (314) | 단위별 보고 · 명령서 · 검증 출력 (`c15` ~ `c19-13`, `p0-*`, `g0-*`) | 문서 (기록) · 서버 실행 (3 파일 : `c19/aggregate-main.json` · `c18-8/exclusions.json` · `c18-8/account-corrections.json`) | 묶음 3, README · 가이드라인 링크, `test_repository_maps` (`reports/README.md`) |
| `runs/` (1,449 추적) | 커밋된 실행 기록 : `demo/` 158 세션 요약 · 기록, `demo-batches/`, `gateway-probes/`, `search-probes/`, `strict-probes/`, 옛 A-1 v2~v4 | 문서 (기록) · 서버 실행 (`runs/demo/*` 요약 · 조건 · 기록) | 묶음, `service/load_demo`, tests (A-1 v2/v3/v4 · probes), `docs/design/*.py`. 원본은 git 제외 |
| `logs/` (9 추적) | 옛 A-1 프록시 세션 로그 (나머지는 git 제외) | 문서 (기록) | tests 2 (`test_preserved_replay`, `test_provider_switch`), 묶음은 제외 |
| `venv/` · `__pycache__/` | 로컬 가상환경 · 캐시 | — (git 제외, 로컬만) | — |

## 5. 옮길 수 없는 것 (C-19-14 절대 규칙 · DM-84 ①)

- **동결 62 파일과 그 폴더 안 위치** : 루트 4 모듈 · 3 YAML, `scenarios/` · `scenario_assets/` · `scenario_judges/` · `batch_plans/demo-main-v1.yaml` · `docs/criteria/` 2 개
- **C-17-1 바이트 보호 7 파일** : `deadlock_policy.py` · `_v01` · `_v02`, `progress_signal.py` · `_v1`, `guardrail-deadlock-v0.2-kmu.yaml`, `docs/criteria/deadlock-v0.2.json`
- **서버가 읽는 경로** : `service/` · `backend/` · `storage/` · `deploy/aws/` · `frontend/`, 그리고 묶음 INCLUDE 의 루트 모듈 전부 — 서버 코드가 `import proxy` 처럼 **루트 이름으로** import 하므로, 하나만 옮겨도 서버 import 가 바뀐다
- **커밋된 실행 기록과 계획** : `runs/` · `logs/` · `reports/` · `batch_plans/` — 테스트 · 동결 기록 · 보고서 재현 경로가 이 경로를 가리킨다
- `guardrail.yaml` : `experiment_config.py` 가 자기 옆에서 찾는다

## 6. 같이 알게 된 것

1. **`tools/c17_8_evidence.py` 의 `gpt_oss_evidence()` 는 지금도 실패한다** (`StopIteration`). 분류표에 없는 경로 (`tools/c18_1_evidence.py` · `tools/gateway_prices.py`) 가 생겨서다. 테스트는 이 함수가 아니라 `model_evidence()` 만 부르므로 CI 와는 무관. 옮기기와 상관없이 원래 깨져 있다 → 파트 4 에서 분류표를 보충할지 PM 판단 (기록용 도구라 그대로 둬도 됨)
2. `README.md` 트리가 최상위 추적 항목을 **모두** 나열해야 테스트가 통과한다 → 최상위에 `archive/` 를 만들면 같은 커밋에서 README 트리에도 넣어야 한다
3. DM-86 ② 에서 미뤄 둔 일이 있다 : 초기 메모 8 개 → `docs/early/`, 한글 이름 사본 `docs/S3-C-기존로그적용결과.md` **삭제** (영문본과 바이트가 같은지 다시 확인함 : 같음), `.DS_Store` 를 `.gitignore` 에 (지금은 추적 0)
4. `tools/test_account_lifecycle_postgres.py` 는 윈도우용 PostgreSQL 수동 테스트 실행기다 (코드 참조 0). 테스트 실행기가 모으지 않는 `tools/` 안 `test_` 파일이라 헷갈릴 수 있음
5. `docs/design/` 안에 파이썬 스크립트 5 개 (`budget_v9.py` · `stage1_values.py` · `demo_budget.py` · `demo_v03_inputs.py` · `metrics_v1_check.py`) — 설계 문서의 숫자를 다시 계산하는 스크립트이고 설계 문서가 가리킨다

## 7. 파트 2 (상세 문서) 와의 관계

파트 2 는 `docs/guide/` · `docs/concepts/` · `docs/operations/` · `docs/research/` 를 **새로 만들고**, 기존 문서는 내용을 옮기거나 링크한다. `docs/decisions/` · `docs/criteria/` · `docs/design/` · `docs/findings/` · `docs/assets/` 는 경로를 그대로 둔다 (동결 · 묶음 · 다른 문서의 링크). 아래 계획은 파일 위치만 다룬다.

## 8. 옮길 계획 — PM 확인 필요

| # | 무엇을 | 어디로 | 왜 | 함께 고칠 곳 |
|---|---|---|---|---|
| P1 | `test.py` · `models.py` · `deadlock_test.py` · `deadlock_log.json` · `termination_failure.json` (5) | `archive/groq-early/` (`git mv`, 삭제 아님) | Groq 시절 수동 스크립트와 로그. 코드 참조 0, 루트에서 실행 코드와 섞여 처음 보는 사람이 헷갈림. 두 로그는 README 문제 절 값의 출처라 지우지 않고 보관 | README 트리 · 링크 (파트 1 과 같은 커밋), `docs/` · `reports/` 의 링크 (보고서는 과거 기록이라 **고치지 않고** `archive/groq-early/README.md` 에 옛 경로 → 새 경로 표), `tools/c17_8_evidence.py` 분류표의 두 경로 |
| P2 | `docs/` 바로 아래 초기 메모 8 개 (DM-86 ② 목록 그대로 : `A-1-review` · `A1-revision2-budget` · `A1-tool-failure-recovery` · `P0-2-replay-protocol` · `S1-session-isolation` · `S3-B-runner-review` · `S3-C-legacy-results` · `scenario_schema`) | `docs/early/` | DM-86 ② (b) 에서 "발표 뒤 재배치 단위" 로 미뤄 둔 일. 경로 참조 0, 상대 링크 없음 | `docs/README.md` 링크 8 개 |
| P3 | `docs/S3-C-기존로그적용결과.md` | **삭제** (DM-86 ②) 또는 `archive/` | 영문본과 바이트 같은 사본. DM-86 은 삭제로 정했고, C-19-14 는 "쓰이지 않는 파일은 지우지 않고 `archive/`" 라 둘이 어긋남 → **PM 이 하나 고름** (추천 : DM-86 대로 삭제, 같은 내용이 남으므로) | `docs/README.md` 에 링크가 있으면 제거 |
| P4 | 나머지 `docs/` 바로 아래 문서 9 개 (`A1-preflight` · `A1-strict-implementation` · `A1-strict-preflight-and-fallback` · `P0-1-replay-protocol` · `S2-experiment-recording` · `S3-A-progress` · `deadlock_criteria` · `discrepancies` · `management-api`) | **이번에는 그대로**, 파트 2 에서 새 문서가 링크 | 9 개 모두 다른 파일 3~5 곳이 경로로 가리키고 `S3-A-progress` 는 상대 링크도 있어 옮기면 깨진다 (DM-84 ① · DM-86 표) | — |
| P5 | `.gitignore` | 줄 추가 : `.DS_Store` | DM-86 ②. 결과물 · 임시 파일은 이미 제외되어 있고 (`runs/` · `logs/` 원본, `frontend/dist`, `__pycache__`), 루트의 `*.json` 로그는 P1 로 사라진다 | — |
| P6 | 실험 실행기 루트 모듈 3 개 (`artifact_hook.py` · `scenario_checks.py` · `suite_identity.py`) | **옮기지 않음 (추천)**. 다른 안 : `experiments/` 로 옮기고 import 9 곳 수정 | 서버 경로는 아니지만 `run_scenario.py` · `tools/scenario_preflight.py` · 테스트 7 개가 루트 이름으로 import 한다. 옮기면 실행기 코드가 바뀌어 발표용 실시간 실행 조건과 기록의 코드가 달라진다 (DM-84 ① 의 이유와 같음). 얻는 것은 루트 3 줄 | — |
| P7 | `tools/` 54 개 (단위별 증거 · 모델 트랙 `ce_*` · 탐침) | **옮기지 않음 (추천)**. `tools/README.md` 를 묶음별 표로 다시 써서 찾기 쉽게 | tests 가 `from tools import X` 로, CI 가 경로로, 묶음이 2 개를 경로로 쓴다. 하위 폴더로 나누면 이 모두와 보고서 재현 명령이 바뀐다 | `tools/README.md` (파트 2) |
| P8 | `reports/` 루트의 낱개 파일 (`A-1-initial-tests.json` · `A-1-token-estimate.json` · `legacy-criteria-results.json` · `strict-probe-…/`) | **옮기지 않음** | 기록 (DM-84 ①). `legacy-criteria-results.json` 과 `strict-probe-…` 는 문서 · `run_scenario.py` · 테스트가 가리킨다 | — |

**정리하면** : 옮기는 것은 P1 (5 파일 → `archive/groq-early/`) 과 P2 (8 파일 → `docs/early/`), 지우는 것은 P3 1 파일 (PM 선택), `.gitignore` 한 줄. 서버 경로 · 동결 · 실행 기록 · 실행기 · 도구는 그대로 두고, 대신 README (파트 1) · `docs/` 새 구조 (파트 2) · 폴더 README 로 찾기 쉽게 한다.

**PM 결정 필요**
1. P1 · P2 를 이대로 할지
2. P3 : 삭제 (DM-86) 냐 `archive/` (C-19-14 규칙) 냐
3. P6 · P7 : 옮기지 않는 추천을 받을지 (받지 않으면 import · 테스트 수정 범위가 커진다)
4. 6 절 1 : `c17_8_evidence.py` 의 이미 깨진 분류표를 파트 4 에서 고칠지
