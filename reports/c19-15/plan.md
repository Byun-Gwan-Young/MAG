# C-19-15 파트 0 — 최상위 파일 정리 계획 (옮기기 전)

DM-128 ① · 부록 C-19-15. 브랜치 `root-layout` (main `5bddf43` 에서). 이 커밋은 계획 문서 하나이고, 아직 아무것도 옮기지 않았다.

## 0. 요약

- **옮기는 것 — 파이썬 모듈 20 개 → `engine/`** : 판정 · 관측 · 스키마 · 실행기 도우미. 모두 `git mv` 만 해서 바이트가 같다. 동결 4 · 보호 5 · 나머지 11.
- **못 옮기는 것 — 4 개, 그대로 둔다** : `proxy.py` · `experiment_config.py` · `guardrail.yaml` · `demo-conditions.yaml`.
  - 코드가 **자기 파일 위치 (`__file__`)** 를 기준으로 다른 파일을 찾는다.
  - 동결된 시나리오 · 설정이 저장소 루트 기준 경로로 이 파일들을 가리킨다.
  - 그래서 바이트를 바꾸지 않고는 옮길 수 없다 (절대 규칙 : 바이트를 바꿔야만 옮길 수 있는 파일은 옮기지 않는다).
- **PM 확인 대상 — 판정 설정 yaml 4 개** : 코드가 경로 문자열로 연다. 권장은 **그대로**다 (§ 2-D).
- **검색 경로** : venv 의 `.pth` 한 줄 하나 (`engine/mag-engine.pth`). 로컬 · CI · 서버가 같은 파일을 같은 명령으로 설치한다 (§ 3).
- **동결 검사** : `tools/final_freeze.py` 는 동결 대상이 아니다. 그래서 별도 검사를 만들지 않고 `final_freeze.py check` 가 대응표를 거쳐 읽게 고친다. 동결 기록 `demo-final-freeze.json` 은 고치지 않는다 (§ 4).
- **결과** : 최상위 파일이 32 → 12 개가 된다.

| | 지금 | 옮긴 뒤 |
|---|---|---|
| `.py` | 22 | 2 (`proxy.py` · `experiment_config.py`) |
| `.yaml` | 6 | 6 (D 를 옮기면 2) |
| 그 밖 | `README.md` · `requirements.txt` · `.gitattributes` · `.gitignore` | 그대로 |

## 1. 조사 방법

- **대상** : 최상위 추적 파일 (`git ls-files`) 하나하나.
- **센 것** : 저장소 안의 참조. 기록 폴더 (`runs/` · `reports/` · `docs/decisions/` · `archive/` · `logs/`) 는 고치지 않으므로 세지 않았다.
  - **import** : 파이썬 AST 의 `import X` · `from X import`.
  - **경로 문자열** : `.md` 를 뺀 파일 안의 `X.py` · `X.yaml` 문자열.
  - **서버 묶음** : `deploy/aws/bundle.py` 의 INCLUDE 목록.
- **따로 확인한 것** : 각 모듈 안의 `__file__` · `ROOT` · 파일 열기. 옮긴 뒤 동작이 바뀌는지 보려고 했다.
- **스크립트** : 세션 작업 폴더의 `refs.py`. 커밋하지 않았다.

## 2. 파일별 표

**동결** = `docs/criteria/demo-final-freeze.json` 의 62 파일에 든 것. **보호** = `tests/fixtures/c17-1-protected-files.json` 에 든 것.

### 2-A. `engine/` 으로 옮김 — 위치에 기대지 않는 모듈 (16)

| 파일 | 동결 | 부르는 곳 | 옮길 곳 | 이유 |
|---|---|---|---|---|
| `scenario_schema.py` | — | import 55 (실행기 · 테스트 · tools), 서버 묶음 | `engine/` | import 이름으로만 쓴다 |
| `progress_schema.py` | — | import 20, 서버 묶음 | `engine/` | 〃 |
| `progress_signal.py` | 보호 | import 17 (progress_signal_v3 · observation_api 등) | `engine/` | 〃. 보호 목록은 경로로 읽으므로 대응표로 잇는다 (§ 4) |
| `progress_signal_v1.py` | 보호 | import 3 (progress_signal · progress_signal_v3) | `engine/` | 〃 |
| `deadlock_policy.py` | 보호 | import 14 (criteria_policy · proxy · tools · 테스트) | `engine/` | 〃 |
| `deadlock_policy_v01.py` | 보호 | import 1 (deadlock_policy) | `engine/` | 〃 |
| `deadlock_policy_v02.py` | 보호 | import 1 (deadlock_policy) | `engine/` | 〃 |
| `criteria_policy.py` | — | import 10 (observation_api · session_store · tools) | `engine/` | 〃 |
| `json_subset.py` | **동결** | import 4. `final_freeze.SCHEMA_FILES` 경로 · `.gitattributes` | `engine/` | 동결 기록 경로는 대응표로 잇는다 |
| `conversation_extract.py` | — | import 5 (proxy · observation_api · artifact_hook) | `engine/` | import 이름으로만 쓴다 |
| `observation_api.py` | — | import 1 (proxy). `tools/demo_ui.py` 가 경로로 읽음 (시스템 구조 화면) | `engine/` | demo_ui 의 읽기 경로 1 줄을 고친다 |
| `session_store.py` | — | import 3 (proxy · observation_api) | `engine/` | import 이름으로만 쓴다 |
| `health.py` | — | import 1 (proxy). 테스트 1 개가 경로로 읽음 | `engine/` | 테스트 경로 1 줄을 고친다 |
| `artifact_hook.py` | — | import 11 (실행기 `run_scenario` · 테스트) | `engine/` | import 이름으로만 쓴다 |
| `scenario_checks.py` | — | import 2 (`run_scenario` · 테스트) | `engine/` | 〃 |
| `suite_identity.py` | — | import 4 (`run_scenario` · scenario_checks · tools) | `engine/` | 〃 |

### 2-B. `engine/` 으로 함께 옮김 — v0.3 동결 계산 4 개 (한 묶음)

| 파일 | 동결 | 부르는 곳 | 옮길 곳 |
|---|---|---|---|
| `criteria_freeze.py` | — | import 9 (proxy · tools · 테스트). `ROOT = Path(__file__).parent` 기준으로 아래 3 파일을 이름으로 읽음 | `engine/` |
| `deadlock_policy_v03.py` | **동결** | import 4. 동결 기록 · `criteria_freeze.V03_IMPLEMENTATION` · `.gitattributes` | `engine/` |
| `explain_v1.py` | **동결** | import 11 (deadlock_policy_v03 · proxy · gateway · 테스트) | `engine/` |
| `progress_signal_v3.py` | **동결** | import 5 | `engine/` |

**함께 옮기는 이유** : `criteria_freeze` 는 자기 폴더를 기준으로 세 구현 파일을 찾는다. 넷이 같은 폴더에 있으면 기본 동작이 그대로이고, 프록시가 세션마다 남기는 `criteria_freeze` 값 (파일 이름이 키) 도 같다.

**고쳐야 하는 곳** : 저장소 루트를 직접 넘기는 호출 3 곳.
- `tools/final_freeze.py`
- `tools/run_batch.py:186`
- `tools/write_criteria_snapshot.py`

이 셋이 `engine/` 을 넘기게 고친다. 옮기는 파일이 아니라 부르는 쪽의 줄이다 (PM 확인 ②).

### 2-C. 그대로 둠 — 옮기려면 바이트를 바꿔야 함 (4)

| 파일 | 동결 | 부르는 곳 | 옮기지 못하는 까닭 |
|---|---|---|---|
| `proxy.py` | — | import 27 (gateway · 테스트), `uvicorn proxy:app`, 서버 묶음 | `ROOT = Path(__file__).parent` 로 **데모 로그 폴더 `logs/demo/`** 를 정한다 (DM-2 · DM-34 의 로그 경계). 옮기면 `engine/logs/demo/` 로 바뀐다 |
| `experiment_config.py` | — | import 22 (proxy · gateway · 실행기 · tools · 테스트) | 기본 설정이 `Path(__file__).with_name("guardrail.yaml")`. `run_conditions` 경로도 자기 폴더 기준이다. 옮기면 프록시가 `engine/demo-conditions.yaml` 을 찾는다 |
| `demo-conditions.yaml` | **동결** | 동결 시나리오 11 개와 동결 프록시 설정 2 개 안의 `run_conditions: demo-conditions.yaml`. 실행기는 저장소 루트 기준, 프록시는 `experiment_config` 폴더 기준으로 연다 | 동결 파일이 이 경로를 담고 있다 |
| `guardrail.yaml` | — | `experiment_config` 기본값, 테스트 6 | `experiment_config.py` 옆에 있어야 한다 |

### 2-D. PM 확인 — 코드가 경로 문자열로 여는 설정 yaml (4)

| 파일 | 동결 | 경로로 여는 곳 (기록 제외) | 권장 |
|---|---|---|---|
| `guardrail-deadlock-v0.3-kmu.yaml` | **동결** | `service/gateway.py` (`DEMO_CONFIGS`), `tools/demo_ui.py` 2, `tools/final_freeze.py`, `tools/recompute_v03.py` · `scenario_preflight.py` · `c17_8_evidence.py`, 테스트 11, `remote-install.sh` 주석. 동결 파일 자신의 주석 `GUARDRAIL_CONFIG=guardrail-deadlock-v0.3-kmu.yaml` | **그대로** |
| `guardrail-deadlock-v0.3-kmu-block.yaml` | **동결** | 위와 비슷함 (gateway · demo_ui · final_freeze · 테스트 9) | **그대로** |
| `guardrail-deadlock-v0.2-kmu.yaml` | 보호 | 테스트 12 · tools 2 · v0.3 설정 주석 · 시나리오 A-1-v3/v4 | **그대로** |
| `guardrail-deadlock-v0.2.yaml` | — | 테스트 5 · 시나리오 A-1-v2 | **그대로** |

**그대로를 권하는 이유** :
- 옮기려면 서버 게이트웨이 코드 · 데모 화면 빌더 · 테스트 20 여 개의 경로를 고쳐야 한다. "이름 바꾸기 + 설정 줄" 범위를 넘는다.
- 동결 파일 안의 실행 안내 주석 (`GUARDRAIL_CONFIG=<루트 경로>`) 은 고칠 수 없어서 틀린 안내로 남는다.
- 프록시가 세션에 남기는 `config_file` 값이 새 세션부터 바뀐다. 리허설 기록이 데모 기록과 이 칸에서 달라진다.

옮기기로 하면 `configs/` 로 보내고, 위 경로를 모두 대응표를 거쳐 새 경로로 고친다.

### 2-E. 그대로 — 저장소 설정 (4)

`README.md` · `requirements.txt` · `.gitignore` · `.gitattributes`.

`.gitattributes` 는 동결 파일의 LF 줄을 새 경로로 고친다 (`/engine/deadlock_policy_v03.py` 등 4 줄). Windows 에서 받아도 바이트가 같게 하는 장치라, 옛 경로로 두면 보호가 사라진다.

## 3. 검색 경로를 더하는 방법

**고른 방법 : venv 의 `.pth` 파일 하나.** 커밋할 파일은 `engine/mag-engine.pth` 한 줄이다.

```
import os, sys; d = os.path.join(os.getcwd(), 'engine'); os.path.isfile(os.path.join(d, 'criteria_policy.py')) and sys.path.append(d)
```

파이썬은 시작할 때 venv 의 `site-packages/*.pth` 를 읽는다. 이 줄은 **실행한 폴더 (저장소 루트) 의 `engine/`** 를 모듈 검색 경로 끝에 더한다. 설치는 `python engine/install_path.py` 하나로 한다 (작은 스크립트, 실행 중인 파이썬의 `site-packages` 에 위 파일을 복사). 쓰는 곳 :

| 환경 | 설치 | 실행 폴더 |
|---|---|---|
| 로컬 (PM · 팀원 venv) | `venv/bin/python engine/install_path.py`, venv 마다 한 번 (`docs/operations/local-development.md` 에 적음) | 저장소 루트 (지금도 모든 명령의 약속) |
| CI `ci.yml` | `pip install` 다음 단계 1 줄 | 체크아웃 루트 |
| 배포 `deploy.yml` (묶음 빌드) | 같은 1 줄 | 체크아웃 루트. 묶음 빌드가 부르는 `export_reference.py` · `demo_ui.py` 는 `cwd=full` (임시 전체 사본) |
| 서버 `remote-install.sh` | "서비스 가상환경 갱신" 단계에 1 줄 : `"$PY" "$release/engine/install_path.py"` | systemd `WorkingDirectory=/opt/guardrail/slots/%i` (슬롯 폴더) |

**`.pth` 를 고른 이유** :
- **서버 venv 는 두 슬롯이 같이 쓴다** (`/opt/guardrail/venv`). 그래서 절대 경로를 적는 방식 (`.pth` 에 경로 적기, editable 설치) 은 쓸 수 없다. 한 슬롯만 가리키게 되고, 옛 슬롯 게이트웨이가 새 릴리스 코드를 읽게 된다.
- 실행 폴더 기준이면 슬롯마다 자기 릴리스의 `engine/` 을 읽는다.
- `engine/` 이 없는 옛 릴리스로 되돌려도 줄이 아무것도 하지 않는다 (`isfile` 확인). 되돌림 (`slots.sh rollback`) 과 함께 쓸 수 있다.
- `engine/` 이라는 경로가 **이 한 줄에만** 있다. systemd 단위 · `slots.sh` · 테스트 실행기 · 실험 실행기 · `tools/` 는 고치지 않는다. 이들은 이미 저장소 루트를 검색 경로에 넣고 있다 (`-m` 은 실행 폴더, 스크립트 82 개는 `sys.path.insert(0, ROOT)`).

**이 PC 에서 확인 (Python 3.14.10, 임시 venv)** :
- 저장소 루트에서 `import` 성공. `-E -s` · `-I` 에서도 성공 — 묶음 검사 테스트가 `-E -s` 로 돈다.
- 다른 폴더에서는 `ModuleNotFoundError`. 아래 위험 ①.

**쓰지 않은 방법** :
- **`PYTHONPATH=engine`** : CI 두 워크플로 · systemd 단위 3 개 (또는 슬롯 env) · 로컬 셸에 따로 적어야 한다. 로컬은 venv 를 활성화하지 않고 `venv/bin/python` 으로 부르는 문서라 빠뜨리기 쉽다.
- **루트 시작 파일** : 파이썬이 저장소 파일을 자동으로 읽지 않는다. 모든 진입점이 그 파일을 import 해야 해서 여러 곳이 된다.

**위험** :
1. 저장소 루트가 아닌 폴더에서 `tools/*.py` 를 부르면 `engine` 모듈을 못 찾는다.
   - 지금 문서 · CI · 서버 · 배치 실행기 (`run_batch` 의 `Popen(cwd=ROOT)`) 는 모두 루트에서 부른다.
   - 실행기가 작업 폴더에서 돌리는 하위 프로세스 (`acceptance_runner` 등) 는 `engine` 모듈을 import 하지 않는다.
   - 파트 1 에서 실험 실행기 dry-run 으로 확인한다.
2. 팀원 venv 는 설치 명령을 한 번 돌려야 한다. 안 하면 바로 `ModuleNotFoundError` 로 드러난다 (조용히 틀리지 않음). PR 본문과 `local-development.md` 에 적는다.
3. `.pth` 의 `import` 줄은 3.14 에서 동작한다. 앞으로 파이썬이 이 기능을 줄이면 이 한 줄만 바꾸면 된다.

## 4. 동결 검사를 잇는 방법

- **`tools/final_freeze.py` 는 동결 대상이 아니다.**
  - 62 파일 목록에 없고, 보호 목록에도 없다.
  - 그래서 부록의 "별도 검사 `tools/freeze_check_moved.py`" 는 만들지 않는다. `final_freeze.py check` 자체가 대응표를 거쳐 읽게 고친다. CI 단계도 그대로다.
- **대응표 `docs/criteria/path-moves-c19-15.json`** : 옮긴 20 파일 각각 `{옛 경로: {"path": 새 경로, "sha256": …}}`.
- **check 동작** :
  - 기록의 파일 이름 (옛 경로) 을 그대로 키로 쓰고, 읽을 때만 대응표의 새 경로를 연다.
  - 대응표의 sha256 이 새 파일과 다르면 그 자체를 차이로 보고한다.
  - 그러면 기록 · 기록 파일 sha256 · 전체 `sha256` 이 모두 **옛 기록과 같은 값**으로 맞아야 `ok` 가 된다. 62 파일 해시가 같다는 것이 그대로 증명된다.
- **`criteria_freeze` 값** : 같은 이유로 같다. 파일 이름 키, `engine/` 에서 읽는다.
- **보호 목록 2 개 (`c17-1` · `p0-2-protected-files.json`)** : 고치지 않는다. 이를 읽는 테스트 2 개가 같은 대응표를 거쳐 새 경로를 연다.
- **고치지 않는 것** : `docs/criteria/deadlock-v0.3.json` · `explain-v1.json` (파일 이름만 담음), 실행 기록 · `reports/` · `docs/decisions/` 의 옛 경로.
- **대응표 문서** : 사람이 읽을 대응표는 `engine/README.md` 에 둔다 (`archive/README.md` 와 같은 방식).

## 5. 서버 · 배포에서 바뀌는 줄

| 파일 | 바뀌는 것 |
|---|---|
| systemd `guardrail-{api,backend,gateway}@.service` | **없음** (`WorkingDirectory` 슬롯 폴더 · `-m service.…` 그대로) |
| `deploy/aws/slots.sh` | **없음** (되돌림도 그대로. `.pth` 가 옛 릴리스에서 아무것도 안 함) |
| `deploy/aws/remote-install.sh` | "서비스 가상환경 갱신" 에 `.pth` 설치 1 줄. `storage init` 보다 먼저 |
| `deploy/aws/bundle.py` | INCLUDE 의 최상위 모듈 17 줄 → `engine/…` 같은 17 파일 + `engine/mag-engine.pth` · `engine/install_path.py`. 묶음 파일 수 936 → 938 예상 (옮긴 파일은 이름만 바뀜). 설명 주석의 경로 |
| `.github/workflows/ci.yml` | `pip install` 다음에 1 단계 |
| `.github/workflows/deploy.yml` | 같은 1 단계 |
| `service/gateway.py` | **없음** (D 를 그대로 둘 때) |

## 6. 파트 1 에서 할 일 (PM 확인 뒤)

**커밋 1 — `git mv` 20 개만**

- `git diff -M100% --stat` 으로 20 개 모두 100 % 이름 바꾸기인지 본다.
- 이 커밋만으로는 import 가 깨지므로 테스트는 커밋 2 와 함께 본다. 부록의 "커밋마다 전체 테스트" 에서는 커밋 1 을 예외로 보고한다.

**커밋 2 — 경로 · 지도**

- `engine/mag-engine.pth` · `engine/install_path.py` · `engine/README.md`
- 대응표 JSON
- `final_freeze.py` · `run_batch.py` · `write_criteria_snapshot.py` 의 `criteria_freeze` 루트
- `tools/demo_ui.py` 의 `observation_api.py` 읽기 경로
- 묶음 INCLUDE · 워크플로 2 · `remote-install.sh`
- `.gitattributes` 4 줄
- 테스트의 경로 문자열 (`test_c18_3_part3` · 보호 목록 테스트 2 · `test_storage_live_hardening`)
- README 트리 · 지도 README 와 docs 의 링크 (docs 3 파일 6 링크 등)

**검증**

- 전체 오프라인 테스트 : 1,424 실행 · 실패 0 이 목표. 테스트는 늘리지 않을 계획이고, 달라지면 이유를 적는다.
- `final_freeze.py check` ok, 옛 기록 기준 해시가 같은지.
- `git diff -M100% --stat main`.
- 실험 실행기 dry-run.
- 묶음 검사 : React 빌드를 뺀 것은 이 PC, 전체는 CI.
- 시스템 구조 화면 참고 데이터 (`export_reference`) 가 옮기기 전과 같은 바이트인지.
- 초안 PR CI 초록. PR 본문에 "Generated with" 줄 없음.

## 7. PM 확인 필요

1. **폴더 이름** : `engine/` (권장, 경로 한 단계) 또는 부록 예시의 `mag/engine/`.
2. **B 묶음 (v0.3 동결 계산 4 개)** : 옮기면 부르는 쪽 3 곳 (`final_freeze` · `run_batch` · `write_criteria_snapshot`) 의 루트 인자를 고친다. 권장은 옮기기. 안 옮기면 최상위 `.py` 가 6 개 남는다.
3. **D (판정 설정 yaml 4 개)** : 그대로 (권장) 또는 `configs/` 로 옮기고 게이트웨이 · 화면 빌더 · 테스트 20 여 곳 경로를 고치기.
4. **검색 경로 방법** : `.pth` (권장) 또는 `PYTHONPATH`.
5. **알림 (결정 아님)** : `proxy.py` · `experiment_config.py` · `guardrail.yaml` · `demo-conditions.yaml` 은 규칙상 옮기지 않는다 (§ 2-C).
