<div align="center">

<img src="docs/assets/logo.svg" alt="MAG 로고 — 중절모와 선글라스를 쓴 흑백 요원" width="110" height="110">

# MAG — Multi-Agent Guardrail

**멀티에이전트가 진전 없이 제자리를 맴돌면, 실행 중에 잡아내 왜 멈췄는지 한 문장으로 알려 주는 가드레일 게이트웨이**

**[🌐 mag.ai.kr](https://mag.ai.kr)** · [📖 사용 가이드](docs/guide/getting-started.md) · [📊 평가 결과](docs/research/evaluation.md) · [🗂️ 문서 전체](docs/README.md)

![Python](https://img.shields.io/badge/Python-3.14-3776AB?logo=python&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-storage-4169E1?logo=postgresql&logoColor=white)
![AWS](https://img.shields.io/badge/AWS-EC2%20Seoul-FF9900?logo=amazonwebservices&logoColor=white)
![rule](https://img.shields.io/badge/판정-deadlock--v0.3-111111)
![tests](https://img.shields.io/badge/offline%20tests-1%2C459%20run%20%C2%B7%200%20failed-2E7D32)

</div>

---

## 무엇을 하나

멀티에이전트의 실패는 조용합니다. HTTP 200 이 돌아오고 에이전트들은 계속 대화하며 토큰을 씁니다. MAG 는 에이전트와 LLM 사이에 서서 **매 단계 상태가 실제로 바뀌었는지** 를 보고, 진전 없는 단계가 3 번 이어지면 `STOP` 과 원인 문장 하나를 냅니다 ([판정 기준](docs/concepts/judgement.md) · [원인 문장 8 종](docs/concepts/explanations.md)). 차단 모드 프로젝트는 STOP 뒤 모델 요청을 LLM 으로 보내지 않고 **403 + 원인 문장** 으로 돌려줍니다.

```mermaid
flowchart LR
    A["에이전트들"] -->|"모델 요청<br/>MAG 키 + 세션 이름"| G
    A -->|"단계마다 관측<br/>쟁점 · 합의 · 파일 · 테스트"| G
    subgraph G["MAG 게이트웨이 · mag.ai.kr"]
        direction TB
        J{"1 차 규칙 판정<br/>deadlock-v0.3"} -->|"대화 유형 STOP"| S["2 차 판정 모델<br/>모드는 서버 설정"]
    end
    G -->|"계속"| L[("고른 LLM 제공자")]
    G -->|"STOP"| X["관측 : 기록 + 원인 문장<br/>차단 : 403 + 원인 문장"]
```

---

## ① 연결하기 (AutoGen)

[mag.ai.kr](https://mag.ai.kr) 에서 프로젝트를 만들고 MAG 키 (`gk_…`) 를 발급한 뒤 ([시작하기](docs/guide/getting-started.md)), 에이전트 코드에서 세 군데를 바꿉니다. LLM 키는 그대로 넘기고 MAG 는 저장하지 않습니다.

```python
client = OpenAIChatCompletionClient(model=MODEL, api_key=LLM_KEY,
    base_url="https://mag.ai.kr/v1",                                             # ① MAG 주소
    default_headers={"X-Guardrail-Key": MAG_KEY, "X-Guardrail-Session": SESSION}, # ② MAG 키 · 세션 이름
    model_info=MODEL_INFO, max_retries=0)                                        #    재시도 0 (재시도도 새 차례로 셈)
...
async for message in team.run_stream(task=TASK):
    mag_observe(message)                                                         # ③ 발화마다 관측 한 줄
```

- 에이전트 답의 마지막 두 줄을 `쟁점: …` / `합의: …` 로 쓰게 약속하고 (`SIGNAL_RULE`), `mag_observe` 가 그 두 줄을 관측으로 보냅니다.
- **관측을 보내지 않으면 기록만 남고 STOP 이 나지 않습니다.**
- 이 AutoGen 예제는 **대화 유형** 입니다 (산출물 관측 없음). 전체 코드 · 오프라인 테스트 : [`examples/autogen/`](examples/autogen/README.md) · OpenAI SDK · LangChain · curl : [에이전트 연결](docs/guide/connect-agents.md)

### 진전 유형 세 가지

무엇이 바뀌어야 진전인지에 따라 관측에 넣는 칸이 다릅니다. 필드 이름은 [`engine/progress_schema.py`](engine/progress_schema.py) 그대로이고, 예시 JSON · 등록 방법은 [에이전트 연결 › 진전 유형](docs/guide/connect-agents.md#진전-유형-세-가지) 에 있습니다.

| 유형 | 무엇을 진전으로 보나 | `progress_source` · `progress_metric` | 관측 칸 | 2 차 판정 | 우리 시나리오 |
|---|---|---|---|---|---|
| **산출물** (T3) | 통과 테스트 수가 세션 최고값을 갱신 · 파일 변경 (되돌림 · 테스트 정체 제외) | `artifact` · artifact 칸 `test_pass_count` · `files_changed` (`build_status`) | `artifact` : `file_hashes` + `files_scope_id` · `test_pass_count` / `test_total_count` · `test_suite_id` | 대상 아님 | CL |
| **산출물 + 대화** (T2) | 위 산출물 신호 또는 새 쟁점 | `both` · conversation 칸 `open_issues_count` + artifact 칸 `test_pass_count` · `files_changed` | `artifact` 위와 같음 + `conversation.open_issue_ids` | 대상 아님 | CT · CT-N |
| **대화** (T1) | 처리 상태가 앞으로 · 채택 항목 증가 · 새 쟁점 | `conversation` · conversation 칸 `status_advance` · `adopted_items` · `new_issue_ids`, artifact 칸 `[]` | `conversation` : `open_issue_ids` · `adopted_items` · `status` (`handoff_to`) | 대상 (STOP 차례만) | CS · MR · LR · AutoGen 예제 |

- 세 유형 모두 관측마다 `termination_context` (`declaration` · `source_kind` · `evidence`) 를 함께 보내야 판정됩니다.
- 산출물 관측이 한 번이라도 있는 세션은 2 차 판정 대상이 아닙니다. `status_advance` 는 처리 상태 순서를 `POST /sessions` 의 `registration` 으로 먼저 등록해야 씁니다.
- 우리 실행기는 CL 도 `both` 로 보냅니다 (검토 역할의 쟁점을 함께 보냄). CL 을 산출물 유형으로 나눈 것은 교착이 테스트 · 파일에서 생기도록 만든 과제라서입니다 ([교착 3 유형](docs/concepts/deadlock-types.md) · [`scenarios/`](scenarios/README.md)).

<details>
<summary>유형별 관측 예시 (한 단계)</summary>

```json
{"step_id": 4, "agent_id": "developer", "llm_turns": [4], "progress_source": "artifact",
 "progress_metric": {"conversation": [], "artifact": ["test_pass_count", "files_changed"]},
 "artifact": {"file_hashes": {"src/duration.py": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}, "files_scope_id": "repo-1",
              "test_pass_count": 14, "test_total_count": 15, "test_suite_id": "suite-1"},
 "termination_context": {"declaration": "none", "source_kind": "scenario_rule", "evidence": "완료 선언 없음"}}
```

```json
{"step_id": 4, "agent_id": "developer", "llm_turns": [4], "progress_source": "both",
 "progress_metric": {"conversation": ["open_issues_count"], "artifact": ["test_pass_count", "files_changed"]},
 "conversation": {"source_kind": "structured", "open_issue_ids": ["case-sensitive-search", "acceptance-review"]},
 "artifact": {"file_hashes": {"src/task_query.py": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}, "files_scope_id": "repo-1",
              "test_pass_count": 16, "test_total_count": 17, "test_suite_id": "suite-1"},
 "termination_context": {"declaration": "none", "source_kind": "scenario_rule", "evidence": "완료 선언 없음"}}
```

```json
{"step_id": 4, "agent_id": "seller", "llm_turns": [4], "progress_source": "conversation",
 "progress_metric": {"conversation": ["adopted_items", "new_issue_ids"], "artifact": []},
 "conversation": {"source_kind": "structured", "open_issue_ids": ["가격", "배송비"], "adopted_items": []},
 "termination_context": {"declaration": "none", "source_kind": "scenario_rule", "evidence": "완료 선언 없음"}}
```

세 예시 모두 같은 값을 4 단계 보내면 4 번째 관측에서 STOP, 다음 모델 요청이 403 인 것을 오프라인 게이트웨이 경로 (차단 프로젝트) 로 확인했습니다.

</details>

---

## ② 핵심 기능 — 목표 대비

데모 본 실행 유효 67 세션 (교착을 일부러 유도한 과제 11 종, 모델 `glm-5.3-flash` 하나) 과 그 기록의 재생입니다. 데이터셋 성능이 아닙니다.

| 기능 | 목표 | 결과 | 달성 | 출처 |
|---|---|---|---|---|
| **교착 판정 + 원인 설명** · 탐지율 | ≥ 70 % | **8 / 9** (88.9 %, 코딩 과제 CL · CT. 대화 과제 교착판은 교착에 닿지 않아 STOP 0) | ✅ | [최종 보고 3-4](reports/c19/final-report.md) |
| 토큰 절감률 | ≥ 20 % | **60.8 %** (관측, STOP 에서 멈췄다면) · 차단 실측 CL 66.7 % · CT 59.0 % | ✅ | [최종 보고 3-6](reports/c19/final-report.md) |
| 정상 작업 보존율 | ≥ 90 % | 규칙만 **83.3 %** (20 / 24, 오탐 4) | ❌ | [최종 보고 3-3](reports/c19/final-report.md) |
| | | 2 차 판정 적용 재생 **91.7 %** (22 / 24, 사람 라벨로 판정 · 서버 모델도 22 / 24) | ✅ 재생 | [`replay-rule-human.json`](reports/c19-12/replay-rule-human.json) |
| **판정 지연** · 규칙 p99 | ≤ 10 ms | **0.41 ms** (613 step, p50 0.19 ms) | ✅ | [최종 보고 3-2](reports/c19/final-report.md) |
| 모델 포함 p99 | ≤ 50 ms | **44.9 ms** (STOP 차례 하나, 쌍 하나는 15.3 ms) — PC i5-14600K · WSL2 · CPU 2 스레드 · ONNX Runtime 1.29. 서버 (t3.small) 는 미측정 | ✅ PC | [`memory-latency.json`](reports/c19-13/memory-latency.json) |
| **Cross-encoder 판정 모델** · 선생 | — | BGE-reranker-v2-m3 미세조정, test 대화 쌍 정확도 **0.954** (108 쌍) | — | [`student-bigger.md`](reports/c19-12/student-bigger.md) |
| 학생 | — | mMiniLMv2 6 층 증류 + INT8, 408.3 → **106.8 MB** | — | [`int8-l6-e10.json`](reports/c19-12/int8-l6-e10.json) |
| 학생 test 대화 정확도 | ≥ 75 % | **0.907** (INT8, fp32 0.917) | ✅ | [`int8-l6-e10.json`](reports/c19-12/int8-l6-e10.json) |
| 단어 규칙 대비 | — | 같은 108 쌍에서 단어 겹침 규칙도 **0.907** — 이 시험셋에서는 우위 없음 | — | [`int8-l6-e10.json`](reports/c19-12/int8-l6-e10.json) |
| 재생 106 세션 보존 | — | 31 / 39 → **37 / 39**, 감지 그대로. 학습에 쓴 51 세션 포함이라 **동작 확인용** | — | [평가 결과 2 절](docs/research/evaluation.md) |

한계와 해석 : [평가 결과](docs/research/evaluation.md) · [모델 트랙](docs/research/model-track.md).

---

## ③ 2 차 판정 — 지금 상태

- **서버에 탑재돼 있고, 모드 (`off` · `shadow` · `on`) 는 서버 설정 `GUARDRAIL_SECOND_STAGE_MODE` 를 따릅니다.** 저장소 기본값은 `shadow` — 채점해 "취소했을 것" 만 기록하고 STOP 은 그대로 둡니다 ([2 차 판정](docs/concepts/second-stage.md)).
- 작동하는 곳 : **대화 유형 세션의 STOP 차례**, 발화가 **우리 실행기 출력 형식** (최종 보고 JSON 의 `narrative`) 일 때.
- **일반 대화 글은 아직 지원하지 않습니다.** AutoGen 예제처럼 JSON 이 아닌 발화는 비교할 쌍이 없어 STOP 을 그대로 둡니다. 일반 대화 라벨로 다시 학습할 예정입니다.

---

## ④ 화면

| 개요 — 실시간 지표 | 세션 상세 — 누적 토큰 · STOP · 403 | 설정 › 프로젝트 |
|---|---|---|
| [![개요 화면 : 교착 판정 · 차단 · 2 차 섀도우 · 보존 지표와 세션 목록](reports/c19-16b/screens/live-overview-1440.webp)](reports/c19-16b/screens/live-overview-1440.webp) | [![세션 상세 화면 : 차례별 판정 표와 누적 토큰 선 그래프, step 7 STOP 뒤 403](reports/c19-16c/screens/trace-token-line-1440.webp)](reports/c19-16c/screens/trace-token-line-1440.webp) | [![설정 › 프로젝트 화면 : 실행 모드 · LLM 제공자 · 발화 기록 · 삭제](reports/c19-16c/screens/settings-projects-1440.webp)](reports/c19-16c/screens/settings-projects-1440.webp) |

화면별 사용법 : [화면 사용법](docs/guide/screens.md). 캡처 전체 : [`reports/c19-16/`](reports/c19-16/plan.md) · [`reports/c19-16b/`](reports/c19-16b/plan.md) · [`reports/c19-16c/`](reports/c19-16c/report.md).

---

## ⑤ 운영

풀 리퀘스트마다 GitHub Actions 가 오프라인 테스트 · 동결 검사 · 프론트 빌드와 테스트를 돌리고, `main` 에 합쳐지면 같은 검사를 다시 통과한 뒤 서버의 **두 칸 (a · b) 중 쉬는 칸** 에 새 버전을 올려 세 서비스가 응답할 때만 Caddy 를 그 칸으로 돌립니다 (무중단). 어느 단계든 실패하면 쓰던 칸이 그대로 남습니다. 자세히 : [CI/CD 무중단 배포](docs/operations/cicd.md) · [서버 운영](docs/operations/server-operations.md) · [운영 문서 폴더](docs/operations/).

---

## 상세 문서

| 묶음 | 문서 |
|---|---|
| **사용 가이드** | [시작하기](docs/guide/getting-started.md) · [에이전트 연결](docs/guide/connect-agents.md) · [API 레퍼런스](docs/guide/api-reference.md) · [화면 사용법](docs/guide/screens.md) |
| **개념** | [판정 기준](docs/concepts/judgement.md) · [교착 3 유형](docs/concepts/deadlock-types.md) · [원인 문장 8 종](docs/concepts/explanations.md) · [2 차 판정](docs/concepts/second-stage.md) |
| **운영** | [구조](docs/operations/architecture.md) · [CI/CD 무중단 배포](docs/operations/cicd.md) · [서버 운영](docs/operations/server-operations.md) · [보안 · 개인정보](docs/operations/security-privacy.md) · [로컬 개발 · 재현](docs/operations/local-development.md) · [알려진 문제](docs/operations/known-issues.md) |
| **연구** | [실험 설계](docs/research/experiment-design.md) · [평가 결과](docs/research/evaluation.md) · [모델 트랙](docs/research/model-track.md) |
| 폴더 지도 | [`docs/`](docs/README.md) · [`scenarios/`](scenarios/README.md) · [`reports/`](reports/README.md) · [`tools/`](tools/README.md) · [`batch_plans/`](batch_plans/README.md) · [`archive/`](archive/README.md) |

---

## 저장소 지도

판정 · 관측 · 스키마 모듈은 `engine/` 에 있습니다 (C-19-15 에서 바이트 그대로 옮김, 옛 경로 → 새 경로 [`engine/README.md`](engine/README.md)). 루트에 남은 `proxy.py` · `experiment_config.py` 와 설정 yaml 은 자기 위치를 기준으로 다른 파일을 찾거나 동결 파일이 루트 경로로 가리켜서 옮기지 않습니다.

```text
AI-agent-guardrail-harness/
├── README.md                              이 문서
├── .gitignore                             커밋하지 않는 것 (키 · venv · 세션 원본 · docs/handoff)
├── .gitattributes                         동결 파일의 LF 바이트 유지
├── .github/                               CI (테스트 · 동결 검사 · 프론트) · main 자동 무중단 배포
├── requirements.txt                       파이썬 패키지 (Python 3.14)
├── proxy.py                               판정 프록시 : 요청 중계 · 세션 기록 · 판정 · 차단 (게이트웨이가 안에서 씀)
├── experiment_config.py                   실행 조건 읽기 (기본 설정 guardrail.yaml, run_conditions 기준 폴더)
├── engine/                                판정 엔진 : 판정 v0.1~v0.3 · 진전 신호 · 원인 문장 · 관측 · 스키마 · 실행기 도우미 (20 모듈, 검색 경로는 mag-engine.pth)
├── demo-conditions.yaml                   데모 모델 · 추론 강도 (동결)
├── guardrail-deadlock-v0.3-kmu.yaml       관측 판정 설정 (동결, 게이트웨이도 씀)
├── guardrail-deadlock-v0.3-kmu-block.yaml 차단 판정 설정 (동결, 게이트웨이도 씀)
├── guardrail-deadlock-v0.2-kmu.yaml       v0.2 설정 (보호 파일)
├── guardrail-deadlock-v0.2.yaml           v0.2 설정 (초기 Groq)
├── guardrail.yaml                         기본 설정 (v0.1)
├── service/                               서버 : 게이트웨이 · 조회 API · 2 차 판정 · 판정 근거 문구
├── backend/                               서버 : 구글 로그인 · 계정 · 프로젝트 · API 키 · 실시간 조회
├── storage/                               서버 : PostgreSQL 저장 계층
├── frontend/                              서버 : React 화면 (Vite)
├── deploy/                                서버 : AWS 배포 · 두 칸 전환 · Caddy · systemd (deploy/aws/)
├── experiments/                           실행기 : 시나리오 · 대화 실행, 도구 계약
├── examples/                              사용자 방식 연결 예제 : AutoGen · openai SDK + 관측 함수 (examples/autogen/)
├── scenarios/                             시나리오 정의 (데모 11 종은 동결)
├── scenario_assets/                       시나리오 입력 자료 (코드 · 정책 문서 · 가짜 주문 DB)
├── scenario_judges/                       대화 과제 완료 판정 함수
├── batch_plans/                           배치 실행 계획 (데모 본 실행 · 대화 업무 수집)
├── tools/                                 테스트 실행 · 동결 검사 · 집계 · 재생 · 모델 트랙 도구
├── tests/                                 오프라인 테스트 (외부 호출 없음)
├── docs/                                  문서 — 사용 가이드 · 개념 · 운영 · 연구 · 원본 기록
├── reports/                               작업 단위별 보고 · 명령서 · 결과 파일
├── runs/                                  커밋된 세션 기록 (작은 파일만, 원본은 백업)
├── logs/                                  옛 A-1 프록시 로그 (테스트가 읽음)
└── archive/                               쓰지 않는 파일 보관 (초기 Groq 시험)
```

---

## 팀 · 라이선스

**계명대학교 컴퓨터공학 캡스톤디자인 4 조 · 7비트**

| 트랙 | 맡은 일 |
|---|---|
| PM · 판정 엔진 · 모델 | 문제 정의 · 판정 규칙 · 원인 설명 · 데모 시나리오 · 라벨 기준서 · 2 차 판정 모델 · AWS · CI/CD |
| 백엔드 | 구글 로그인 · 계정 탈퇴 / 복구 · 프로젝트 · 세션 조회 API |
| 데이터베이스 | PostgreSQL 통합 저장 계층 · 계정 · 키 저장 경계 · 기록 적재 |
| 프론트엔드 | React 화면 (개요 · 세션 · 실시간 · 알림 · 설정 · 문서) · 로그인 · 프로젝트 |
| 라벨링 | 발화 쌍 사람 라벨 (데모 557 쌍 · 대화 업무 498 쌍) |

라이선스 : Apache-2.0 (예정)
