# 로컬 개발 · 재현 — 설치 · 오프라인 테스트 · 데모 숫자 다시 만들기

이 저장소를 받아 키 없이 테스트와 동결 검사를 돌리고, 커밋된 세션 기록에서 데모 숫자를 다시 만들고, 필요하면 판정 프록시를 로컬에서 띄우는 방법입니다. (옛 README 의 Quick Start 를 옮긴 것)

명령은 모두 저장소 루트에서 실행합니다. 키는 실행 창에서만 클립보드로 넣고 화면에 찍지 않습니다 (길이만 확인, 창을 닫기 전에 `unset`).

## 설치 — Python 3.14

```bash
python3.14 -m venv venv
```

```bash
venv/bin/pip install -r requirements.txt
```

판정 모듈은 `engine/` 에 있고, venv 에 검색 경로 한 줄 (`mag-engine.pth`) 을 넣어 찾습니다 (C-19-15). venv 마다 한 번 :

```bash
venv/bin/python engine/install_path.py
```

```bash
venv/bin/python -I engine/install_path.py check
```

기대 : `"ok": true, "checked": 20`. 이 줄은 **실행한 폴더의 `engine/`** 을 더하므로 명령은 저장소 루트에서 실행합니다 ([`engine/README.md`](../../engine/README.md)).

React 화면을 빌드 · 테스트하려면 Node.js 와 `npm` 이 필요합니다 ([`frontend/README.md`](../../frontend/README.md)).

## 키 없이 확인 — 오프라인 테스트 · 동결 검사

CI 와 같은 명령입니다 ([CI/CD](cicd.md)).

```bash
PYTHONDONTWRITEBYTECODE=1 venv/bin/python tools/run_offline_tests.py --baseline tests/fixtures/p0-3-mechanism-test-ids.json --output /tmp/tests.json > /tmp/tests.out 2>&1; venv/bin/python tools/ci_check.py /tmp/tests.json
```

```bash
venv/bin/python -B tools/final_freeze.py check
```

기대 : `failures 0 · errors 0`, `network_attempts 0`, `"ok": true`.

## 키 없이 데모 숫자 다시 만들기

커밋된 세션 기록 (`runs/demo/*/record/`) 에서 집계와 재생 페이지를 다시 만듭니다. [`reports/c19/aggregate-main.json`](../../reports/c19/aggregate-main.json) 과 같은 값이 나와야 합니다.

```bash
venv/bin/python -B tools/aggregate_demo.py --plan demo-main-v1 --plan demo-main-v1-lr2 --plan demo-main-v1-mr2 --final-freeze-sha256 "$(sha256sum docs/criteria/demo-final-freeze.json | cut -d ' ' -f 1)" --exclusions reports/c18-8/exclusions.json --account-corrections reports/c18-8/account-corrections.json --output-json /tmp/aggregate-main.json --output-md /tmp/aggregate-main.md
```

```bash
venv/bin/python -B tools/replay_demo.py pages /tmp/aggregate-main.json --output-dir /tmp/replay
```

(맥은 `sha256sum` 대신 `shasum -a 256`.) 2 차 판정 재생 표는 `venv/bin/python -B tools/ce_replay.py run` ([모델 트랙](../research/model-track.md)).

## 판정 프록시를 로컬에서 띄우기 (실험 실행)

서비스 게이트웨이 대신 맥 · PC 에서 프록시 두 개를 각자 창에 띄웁니다 (관측 8000, 차단 8001). 데모 실험은 이렇게 돌렸습니다.

```bash
GUARDRAIL_CONFIG=guardrail-deadlock-v0.3-kmu.yaml venv/bin/python -m uvicorn proxy:app --host 127.0.0.1 --port 8000 --log-level info
```

```bash
GUARDRAIL_CONFIG=guardrail-deadlock-v0.3-kmu-block.yaml venv/bin/python -m uvicorn proxy:app --host 127.0.0.1 --port 8001 --log-level info
```

배치를 돌릴 창에서 게이트웨이 키를 넣고 길이만 확인합니다 (MR 시나리오는 `TAVILY_API_KEY` 도 같은 방식).

```bash
export KMU_API_KEY="$(pbpaste)"
```

```bash
echo ${#KMU_API_KEY}
```

```bash
venv/bin/python -B tools/run_batch.py run --plan batch_plans/demo-trial-c18-2.yaml --lane 1 --lanes 1
```

```bash
unset KMU_API_KEY
```

로컬 프록시에서는 MAG 키 대신 세션 헤더 `X-Guardrail-Session` 만 씁니다. 도구 전체 : [`tools/README.md`](../../tools/README.md).

## React 화면 미리보기

저장된 데모 기록만 읽습니다 (로그인 · DB 없음).

```bash
cd frontend && npm ci && npm run dev
```

브라우저에서 `http://localhost:5173/?preview=1`. 로그인 · 로컬 DB 연결은 [`frontend/README.md`](../../frontend/README.md).

## 서버 쪽 모듈 문서

조회 API · DB [`service/README.md`](../../service/README.md), 저장 계층 [`storage/README.md`](../../storage/README.md), 백엔드 [`backend/README.md`](../../backend/README.md), AWS 배포 [`deploy/aws/README.md`](../../deploy/aws/README.md).

## 기술 스택

| 구분 | 기술 |
|---|---|
| 판정 · 게이트웨이 | Python 3.14 · FastAPI · Uvicorn · 규칙 판정 `deadlock-v0.3` · `explain-v1` |
| 2 차 판정 | ONNX Runtime INT8 · SentencePiece (학습 : PyTorch · Transformers) |
| 에이전트 · 실행기 | AutoGen · Tavily 웹 검색 · arXiv 검색 |
| 백엔드 | FastAPI · Google Identity Services (ID 토큰) · CSRF · 세션 쿠키 |
| 저장 | PostgreSQL · psycopg (Redis 어댑터는 저장 계층에 있으나 서버에서 쓰지 않음) |
| 화면 | React 19 · Vite · lucide-react |
| 테스트 | unittest 오프라인 스위트 · node test · Playwright (PM 컴퓨터) |
| 인프라 | AWS EC2 (서울) · Caddy · systemd · GitHub Actions (OIDC) |
