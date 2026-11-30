# 구조 — Caddy · 백엔드 · 조회 API · 게이트웨이 · DB

`mag.ai.kr` 은 AWS 서울 EC2 한 대에서 Caddy 뒤에 파이썬 서비스 세 개와 PostgreSQL 이 도는 구조입니다. 에이전트 요청은 게이트웨이, 브라우저 요청은 백엔드 · 조회 API 로 갑니다.

자세한 파일별 설명 : [`deploy/aws/README.md`](../../deploy/aws/README.md). 경로 나누기 원본 : [`deploy/aws/Caddyfile.template`](../../deploy/aws/Caddyfile.template).

```mermaid
flowchart TB
    U["브라우저"] -->|"HTTPS · 구글 로그인 먼저"| C
    A["고객 에이전트"] -->|"HTTPS /v1/* · /sessions*<br/>X-Guardrail-Key"| C
    subgraph EC2["AWS 서울 · EC2 t3.small · Ubuntu 24.04"]
        C["Caddy<br/>인증서 자동 · 보안 헤더"] --> B["백엔드 · 8030<br/>로그인 · 프로젝트 · 키 · 실시간"]
        C --> Q["조회 API · 8020<br/>데모 기록 (읽기 전용)"]
        C --> G["게이트웨이 · 8050<br/>판정 프록시 · 2 차 판정"]
        C --> S["React 화면<br/>정적 파일"]
        B --> D[("PostgreSQL")]
        Q --> D
        G --> D
    end
    G -->|"고객 LLM 키 그대로"| L[("고른 LLM 제공자")]
```

## 구성 요소

| 구성 | 코드 | 포트 (칸 a / b) | 하는 일 |
|---|---|---|---|
| Caddy | [`Caddyfile.template`](../../deploy/aws/Caddyfile.template) | 80 · 443 | HTTPS (Let's Encrypt 자동), 보안 헤더, 경로 나누기, 로그인 검사 (`forward_auth` → 백엔드 `/api/auth/check`) |
| 서비스 백엔드 | [`backend/`](../../backend/) (`backend.main:app`) | 8030 / 8031 | 구글 로그인 · 계정 탈퇴 / 복구 · 프로젝트 · API 키 · 제공자 목록 · 실시간 세션 조회 |
| 조회 API | [`service/api.py`](../../service/api.py) | 8020 / 8021 | 데모 본 실행 기록 (요약 · 시나리오 · 세션 · step) 읽기 전용 |
| 서비스 게이트웨이 | [`service/gateway.py`](../../service/gateway.py) | 8050 / 8051 | MAG 키 확인 → 프로젝트의 모드 · 제공자 → 판정 프록시 ([`proxy.py`](../../proxy.py)) 를 프로세스 안에서 그대로 돌림 → 기록을 DB 로 |
| DB | [`storage/`](../../storage/) · [`service/schema.sql`](../../service/schema.sql) | 소켓만 | PostgreSQL `guardrail_demo`. 유닉스 소켓 · peer 인증 (비밀번호 없음), 외부 포트 없음 |
| 화면 | [`frontend/`](../../frontend/) | — | React 19 + Vite 빌드 결과를 Caddy 가 정적 파일로. 단일 페이지 앱 |

세 서비스는 systemd 템플릿 유닛 (`guardrail-api@` · `guardrail-backend@` · `guardrail-gateway@`) 으로 칸마다 하나씩 뜹니다. 칸 두 개는 [무중단 배포](cicd.md) 를 위한 것입니다.

## 경로

| 경로 | 가는 곳 | 인증 |
|---|---|---|
| `/v1/*` · `/sessions` · `/sessions/*` · `/log` · `/conditions` | 게이트웨이 | MAG API 키 (게이트웨이가 직접 확인). Caddy 는 기다림 660 초, 본문 8 MB |
| `/api/auth/*` · `/api/projects*` · `/api/keys/*` · `/api/providers` · `/api/live/*` | 백엔드 | 구글 로그인 (`/api/auth/*` 일부는 로그인 전) |
| `/api/frontend/reference` | 묶음 안의 동결 참고 데이터 (`site/reference.json`) | 로그인 |
| `/api/*` · `/docs` · `/redoc` · `/openapi.json` | 조회 API | 로그인 |
| `/assets/*` | React 빌드 JS · CSS (해시 이름) | 없음 (데이터 없음) |
| 나머지 (`/`, `/login`, …) | React `index.html` | 로그인 (`/login` 만 로그인 전) |

## 게이트웨이 안에서 일어나는 일

1. `X-Guardrail-Key` 확인 (없음 · 모름 · 폐기 = 401) → 프로젝트 → 모드 (관측 · 차단) · 제공자
2. 제공자 주소가 **서버 허용 목록**에 있을 때만 진행 (요청으로 바꿀 수 없음)
3. (프로젝트, 모드, 제공자, 모델) 마다 프록시 하나를 프로세스 안에 만들어, 맥에서 데모를 돌린 것과 **같은 판정 설정** (동결 YAML) 으로 처리. 다른 프로젝트의 세션은 섞이지 않음 (보이지도 않음 : 404)
4. 차례 · 관측 · 판정 · STOP 문장을 PostgreSQL 에 바로 씀 (`storage/live`, 원문 · 키는 거절). 서버에 세션 JSON 파일을 만들지 않음
5. 대화 과제의 STOP 차례에 [2 차 판정](../concepts/second-stage.md)

판정 상태 (연속 횟수) 는 프로세스 메모리에 있습니다 → [알려진 문제](known-issues.md) 2.

## 서버로 가는 것

묶음 ([`deploy/aws/bundle.py`](../../deploy/aws/bundle.py)) 은 커밋된 파일 중 `INCLUDE` 목록만 싣고 `EXCLUDE` (프록시 원본 로그 · 실행기 · 키 파일 · 세션 원본 · `docs/handoff`) 를 뺍니다. 모든 파일을 키 패턴 · 모델 발언 필드 · 1 MiB 초과로 검사해 하나라도 걸리면 묶음을 만들지 않습니다. 서버에는 Node 를 깔지 않고 React 빌드 결과만 보냅니다. 2 차 판정 모델은 묶음이 아니라 [따로](server-operations.md#2-차-판정-모델) 올립니다.
