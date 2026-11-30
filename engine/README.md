# engine/ — 판정 엔진 모듈

판정 규칙 (v0.1 · v0.2 · v0.3), 진전 신호, STOP 원인 문장, 관측 · 시나리오 스키마, 실행기 도우미. 원래 저장소 루트에 있던 파이썬 모듈 20 개를 **C-19-15 (DM-128 ①)** 에서 `git mv` 로만 옮겼습니다 — 바이트 · sha256 이 옮기기 전과 같고, import 줄도 그대로입니다 (`import deadlock_policy` 처럼 최상위 이름으로 부릅니다).

## 어떻게 찾나 — `mag-engine.pth`

파이썬이 시작할 때 venv 의 `site-packages/mag-engine.pth` 한 줄이 **실행한 폴더의 `engine/`** 을 모듈 검색 경로에 더합니다. 그래서 명령은 저장소 루트에서 실행합니다 (서버 단위는 슬롯 폴더에서 돕니다). `engine/` 이 없는 폴더에서는 아무것도 하지 않습니다.

venv 마다 한 번 설치합니다 (로컬 · CI · 서버 `remote-install.sh` 가 같은 명령) :

```bash
venv/bin/python engine/install_path.py
```

```bash
venv/bin/python -I engine/install_path.py check
```

`check` 는 옮긴 모듈을 하나씩 import 해 `__file__` 이 이 폴더인지 봅니다 (같은 이름의 다른 파일이 먼저 잡히면 실패). 테스트 [`tests/test_engine_paths.py`](../tests/test_engine_paths.py) 가 CI 에서 같은 확인을 하고, 서버는 칸 전환 전에 한 번 돌립니다.

## 옛 경로 → 새 경로

기계가 읽는 표 : [`docs/criteria/path-moves-c19-15.json`](../docs/criteria/path-moves-c19-15.json). 동결 기록 [`demo-final-freeze.json`](../docs/criteria/demo-final-freeze.json) 과 보호 목록은 옛 경로를 그대로 두고, [`tools/final_freeze.py`](../tools/final_freeze.py) 와 테스트가 이 표를 거쳐 새 경로를 읽습니다. 실행 기록 (`runs/`) · `reports/` · `docs/decisions/` 안의 옛 경로는 기록이라 고치지 않았습니다.

| 옛 경로 | 새 경로 | | 하는 일 | sha256 (옮기기 전 = 후) |
|---|---|---|---|---|
| `artifact_hook.py` | [`engine/artifact_hook.py`](artifact_hook.py) |  | 실행기 : 산출물 관측 도우미 | `7f8fb137d3f9…` |
| `conversation_extract.py` | [`engine/conversation_extract.py`](conversation_extract.py) |  | 대화 문장 규칙 추출기 | `9d1bf6445574…` |
| `criteria_freeze.py` | [`engine/criteria_freeze.py`](criteria_freeze.py) |  | v0.3 동결 해시 계산 (구현 3 파일 · 원인 문장 기록) | `eee47a4651f2…` |
| `criteria_policy.py` | [`engine/criteria_policy.py`](criteria_policy.py) |  | 판정 기준 버전 고르기 (v0.3 먼저) | `2845abb6d5b0…` |
| `deadlock_policy.py` | [`engine/deadlock_policy.py`](deadlock_policy.py) | 보호 | 판정 v0.1 · v0.2 고르기 | `e51e269056a8…` |
| `deadlock_policy_v01.py` | [`engine/deadlock_policy_v01.py`](deadlock_policy_v01.py) | 보호 | 판정 v0.1 | `b7d7775876f3…` |
| `deadlock_policy_v02.py` | [`engine/deadlock_policy_v02.py`](deadlock_policy_v02.py) | 보호 | 판정 v0.2 | `2f2864cf8923…` |
| `deadlock_policy_v03.py` | [`engine/deadlock_policy_v03.py`](deadlock_policy_v03.py) | 동결 | 판정 v0.3 | `794f65e26211…` |
| `explain_v1.py` | [`engine/explain_v1.py`](explain_v1.py) | 동결 | STOP 원인 문장 | `1d01fc8428f3…` |
| `health.py` | [`engine/health.py`](health.py) |  | 프록시 /healthz | `905a30d1cd9a…` |
| `json_subset.py` | [`engine/json_subset.py`](json_subset.py) | 동결 | 산출물 JSON 스키마 부분집합 | `52e7c7ac7d6b…` |
| `observation_api.py` | [`engine/observation_api.py`](observation_api.py) |  | 단계 관측 받기 → 판정 | `aada2c9bcb54…` |
| `progress_schema.py` | [`engine/progress_schema.py`](progress_schema.py) |  | 관측 입력 스키마 | `b0a31932efd6…` |
| `progress_signal.py` | [`engine/progress_signal.py`](progress_signal.py) | 보호 | 진전 신호 v1 · v2 고르기 | `6503029fbd83…` |
| `progress_signal_v1.py` | [`engine/progress_signal_v1.py`](progress_signal_v1.py) | 보호 | 진전 신호 v1 | `718499bc38ed…` |
| `progress_signal_v3.py` | [`engine/progress_signal_v3.py`](progress_signal_v3.py) | 동결 | 진전 신호 v3 | `dc727697e083…` |
| `scenario_checks.py` | [`engine/scenario_checks.py`](scenario_checks.py) |  | 실행기 : 인수 판정 | `4f3bfee9729a…` |
| `scenario_schema.py` | [`engine/scenario_schema.py`](scenario_schema.py) |  | 시나리오 v1 · v2 스키마 | `884f594dc9a6…` |
| `session_store.py` | [`engine/session_store.py`](session_store.py) |  | 프록시 세션 저장 | `3f16ca7fc237…` |
| `suite_identity.py` | [`engine/suite_identity.py`](suite_identity.py) |  | 실행기 : 테스트 묶음 식별자 | `344c11cd68d5…` |

## 루트에 남긴 것

- `proxy.py` : 자기 위치 기준으로 데모 로그 폴더 `logs/demo/` 를 정합니다
- `experiment_config.py` : 자기 위치 기준으로 기본 설정 `guardrail.yaml` 과 `run_conditions` 경로를 찾습니다
- `demo-conditions.yaml` · `guardrail*.yaml` : 동결 파일 · 게이트웨이 · 테스트가 루트 경로로 가리킵니다

옮기려면 바이트를 바꿔야 해서 옮기지 않았습니다 ([계획](../reports/c19-15/plan.md) 2-C · 2-D 절).
