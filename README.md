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
![tests](https://img.shields.io/badge/offline%20tests-1%2C424%20run%20%C2%B7%200%20failed-2E7D32)

</div>

---

## 무엇을 하나

멀티에이전트의 실패는 조용합니다. 예외도 없이 HTTP 200 이 돌아오고 에이전트들은 계속 대화하며 토큰을 씁니다. MAG 는 에이전트와 LLM 사이에 서서 **매 단계 상태가 실제로 바뀌었는지** 를 보고 :

- **교착 판정** — 파일 · 통과 테스트 · 새 쟁점 · 채택 항목 · 처리 상태 중 아무것도 나아지지 않은 단계가 3 번 이어지면 `STOP` ([판정 기준](docs/concepts/judgement.md))
- **원인 설명** — STOP 마다 판정 신호값으로 채운 한국어 문장 하나. 모델이 쓴 글이 아닙니다 ([원인 문장 8 종](docs/concepts/explanations.md))
- **차단** — 차단 모드 프로젝트는 STOP 뒤의 모델 요청을 LLM 으로 보내지 않고 403 + 원인 문장으로 돌려줍니다

```mermaid
flowchart LR
    A["에이전트들"] -->|"모델 요청<br/>MAG 키 + 세션 이름"| G
    R["실행기"] -->|"단계마다 관측<br/>파일 · 테스트 · 쟁점 · 상태"| G
    subgraph G["MAG 게이트웨이 · mag.ai.kr"]
        direction TB
        J{"규칙 판정<br/>deadlock-v0.3"} -->|"대화 과제 STOP"| S["2 차 판정<br/>작은 모델 · 그림자"]
    end
    G -->|"계속"| L[("고른 LLM 제공자")]
    G -->|"STOP"| X["관측 : 기록 + 원인 문장<br/>차단 : 403 + 원인 문장"]
```

---

## 핵심 숫자

**데모 본 실행 — 유효 67 세션, 규칙 판정만** ([최종 보고](reports/c19/final-report.md) · [평가 결과](docs/research/evaluation.md))

| 교착 탐지 | 절감 (관측 추정) | 절감 (차단 실측) | 정상 작업 보존 | 판정 지연 p99 |
|---|---|---|---|---|
| **8 / 9** | **60.8 %** | CL 66.7 % · CT 59.0 % | **20 / 24** (83.3 %) | **0.41 ms** |

<sub>교착을 일부러 유도한 코딩 · 대화 과제 11 종, 모델 하나 (`glm-5.3-flash`), 시나리오당 관측 5 회. 데이터셋 성능이 아닙니다. 탐지 · 절감은 코딩 과제 값입니다 (대화 과제 교착판은 교착에 닿지 않음).</sub>

**대화 업무 — 2 차 판정 (서버 탑재, 그림자 모드)** ([모델 트랙](docs/research/model-track.md))

| 사람 라벨 일치도 | 시험셋 대화 쌍 정확도 | 재생 보존 (데모 67 + 대화 업무 39) | 모델 |
|---|---|---|---|
| Fleiss κ **0.928** (498 쌍) | **0.907** (INT8, 108 쌍) | 31/39 → **37/39**, 감지 그대로 | 106.8 MB · 쌍 p99 16.0 ms |

<sub>재생 106 세션 중 51 세션은 학습에 쓴 세션이라 재생 값은 동작 확인용입니다. 일반화 숫자는 시험셋입니다.</sub>

---

## 3 단계로 연결하기

1. [mag.ai.kr](https://mag.ai.kr) 에 구글 계정으로 가입하고 **프로젝트**를 만듭니다 (관측 · 차단, LLM 제공자 선택)
2. **API 키** 메뉴에서 MAG 키 (`gk_…`) 를 발급합니다 — 원문은 한 번만 보입니다
3. 에이전트 코드에서 세 줄을 바꿉니다 : `base_url`, 헤더, 그리고 발화마다 관측 한 줄. LLM 키는 그대로 넘기고, MAG 는 저장하지 않습니다

```python
client = OpenAIChatCompletionClient(model=MODEL, api_key=LLM_KEY,
    base_url="https://mag.ai.kr/v1",                                             # ① 주소
    default_headers={"X-Guardrail-Key": MAG_KEY, "X-Guardrail-Session": SESSION}, # ② 헤더
    model_info=MODEL_INFO, max_retries=0)
...
async for message in team.run_stream(task=TASK):
    mag_observe(message)                                                         # ③ 관측
```

**판정은 관측이 있어야 납니다.** 모델 요청만 MAG 를 거치면 기록만 남고 STOP 은 나지 않습니다. `mag_observe` 는 에이전트 발화 끝의 두 줄 (`쟁점: …` / `합의: …`) 을 읽어 `POST /sessions/observations` 로 보냅니다. 이때 `termination_context` 를 함께 보내야 판정됩니다. 차단 프로젝트에서는 STOP 뒤 모델 요청이 403 으로 돌아오고, 예제는 그 원인 문장을 출력합니다. 전체 예제 (AutoGen · openai SDK) 와 오프라인 테스트 : [`examples/autogen/`](examples/autogen/README.md). LangChain · curl 과 관측 본문 : [에이전트 연결](docs/guide/connect-agents.md).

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
