# CI/CD 무중단 배포 — 두 칸 · 실패 경로 · OIDC

`main` 에 push 하면 GitHub Actions 가 테스트 → 묶음 → 서버의 쉬는 칸에 새 버전 → 확인 → 전환까지 합니다. 어느 단계든 실패하면 전환하지 않고 쓰던 버전이 그대로 남습니다.

워크플로 : [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) (테스트) · [`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml) (배포). 처음 준비 : [`reports/c19-11/pm-commands.md`](../../reports/c19-11/pm-commands.md).

## 1. 테스트 (풀 리퀘스트마다 · main push 때 배포가 먼저 부름)

| 작업 | 내용 |
|---|---|
| 오프라인 테스트 · 동결 검사 | `engine/install_path.py` (판정 모듈 검색 경로 설치 + `check`, C-19-15) → `tools/run_offline_tests.py` (키 · 네트워크 없이, 기준선 202 + 신규) → `tools/ci_check.py` (실패 · 오류 0, 네트워크 시도 0) → `tools/final_freeze.py check` |
| 프론트 | `npm ci` · `npm run build` · `npm test` |

브랜치에 push 만 해서는 돌지 않습니다 — 풀 리퀘스트를 열면 돕니다 (배포 없음). `main` push 때는 [`deploy.yml`](../../.github/workflows/deploy.yml) 이 같은 커밋에서 이 검사를 먼저 부르고, 통과해야 배포합니다.

## 2. 배포 (`main` push, 테스트 통과 뒤)

```text
GitHub 러너 ── OIDC ──▶ AWS 역할 (보안 그룹 22 번 규칙 추가 · 삭제만)
     │  ① React 빌드 → 묶음 (커밋된 파일만, 검사)
     │  ② 러너 IP/32 를 22 번에 추가
     │  ③ 묶음을 배포 전용 계정으로 보냄 (명령 하나만 되는 키)
     ▼
서버  guardrail-deploy → remote-install.sh → slots.sh deploy
     칸 a : 조회 API 8020 · 백엔드 8030 · 게이트웨이 8050
     칸 b : 조회 API 8021 · 백엔드 8031 · 게이트웨이 8051
     ④ 쉬는 칸에 새 버전 → 세 서비스가 응답하면 Caddy 를 그 칸으로 (reload, 연결 유지)
     ⑤ 끝나면 (실패해도) 22 번 규칙 삭제
```

- **서버 쪽 확인** (`remote-install.sh`) : 새 릴리스 폴더 → 가상환경 → `storage init` · 데모 기록 적재 · `service.load_demo check` (DB 의 숫자가 동결 집계와 하나라도 다르면 멈춤) → `slots.sh deploy`
- **전환 조건** : 새 칸의 세 서비스가 모두 응답할 때만. 아니면 실패로 끝나고 Caddy 는 옛 칸 그대로
- **옛 게이트웨이** : 바로 끄지 않습니다. 진행 중 세션의 판정 상태가 그 프로세스 메모리에 있으므로, 열린 세션 0 · 15 분 무요청 · 1 시간 중 먼저 오는 때까지 남고 (`slots.sh drain`), 새 게이트웨이가 모르는 세션의 요청을 옛 칸으로 넘깁니다 (`X-Guardrail-Peer`, 루프백만)
- 쓰는 릴리스와 그 앞 2 개를 서버에 남깁니다 → [되돌리기](server-operations.md#되돌리기)

## 3. OIDC 와 22 번 포트

서버 SSH 는 평소 PM IP 만 열려 있습니다. 러너는 배포할 때만 자기 IP/32 를 엽니다.

- GitHub OIDC 토큰으로 AWS 역할을 받습니다 (저장된 AWS 키 없음). 역할의 권한은 **그 보안 그룹 하나의 인바운드 규칙 추가 · 삭제뿐** (`ci-runner-access.sh open` / `close`)
- 신뢰 정책의 `sub` 는 GitHub 의 고유 번호 형식 `repo:<소유자>@<번호>/<저장소>@<번호>:environment:production` 이어야 합니다 (DM-124 ③). `ci-setup.sh trust-policy` 는 아직 옛 형식을 만듭니다 → [알려진 문제](known-issues.md) 4
- 22 번을 `0.0.0.0/0` 으로 여는 길은 없습니다
- 서버에서는 배포 전용 계정 `guardrail-deploy` 의 키가 `guardrail-deploy` 명령 하나에만 묶여 있습니다 ([`deploy-user-setup.sh`](../../deploy/aws/deploy-user-setup.sh))

## 4. 실패 경로가 실제로 동작한 기록

첫 자동 배포 (2026-11-25) 는 여섯 번 실패한 뒤 통과했고, **매번 전환 전에 멈춰 이전 버전이 그대로였습니다** (DM-124) :

1. 게이트웨이 healthz 의 `idle_seconds` 가 큰 monotonic 값에서 1 초 모자람 → `round()`
2. 붙여 넣은 Secret 끝의 줄바꿈 → 앞뒤 공백만 제거, 값은 출력하지 않음 · 닫기 단계는 연 것이 없으면 통과
3. OIDC `sub` 형식 (위 3 절)
4. `printf … | grep -q` 가 pipefail 에서 긴 목록을 "없음" 으로 읽음 → here-string
5. `slots.sh` 실행 비트가 사라짐 → 복구
6. umask 077 로 `/opt/guardrail/slots` 가 700 → `chmod 755`

## 5. 이 브랜치처럼 main 이 아닌 곳에서

`main` 에 push 하는 순간 배포가 돕니다. 큰 변경은 브랜치에서 하고, 풀 리퀘스트를 열어 CI 를 확인한 뒤 PM 이 합칩니다. 배포 워크플로를 손으로 돌리는 버튼 (`workflow_dispatch`) 도 배포이므로 브랜치 확인에 쓰지 않습니다. 손 배포 [`deploy/aws/deploy.sh`](../../deploy/aws/deploy.sh) 도 같은 `remote-install.sh` · `slots.sh` 를 거칩니다.
