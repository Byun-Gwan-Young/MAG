# 서버 운영 — `remote.sh` · 모델 올리기 · 되돌리기

PM 이 자기 컴퓨터에서 `deploy/aws/remote.sh` 로 서버에 접속해 상태를 보고, 2 차 판정 모델을 올리고, 배포를 되돌리는 방법입니다. Claude Code 는 서버 · AWS 에 접속하지 않습니다.

스크립트 원본 : [`deploy/aws/remote.sh`](../../deploy/aws/remote.sh) (머리말에 명령 목록). 서버를 처음 만드는 순서 : [`reports/c19-7/pm-commands.md`](../../reports/c19-7/pm-commands.md). 접속 값 (도메인 · IP · SSH 키 경로) 은 git 제외 파일 `deploy/aws/target.env` 에 있습니다.

## `remote.sh` 명령

| 명령 | 하는 일 |
|---|---|
| `remote.sh ssh` | 서버 로그인 (첫 접속 때 호스트 키를 기억) |
| `remote.sh status` | Caddy · PostgreSQL 상태, 쓰는 칸 (a / b), 배포된 커밋 |
| `remote.sh rollback` | 앞 릴리스로 되돌림 (DB 적재 없음) |
| `remote.sh drill` | 실패하는 배포 연습 — 실패해야 하고 아무것도 바뀌지 않아야 함 |
| `remote.sh dns` · `remote.sh open` | 도메인 A 레코드가 서버 IP 를 가리키는지 · 브라우저로 열기 |
| `remote.sh model-upload FOLDER` | 2 차 판정 모델 올리기 (아래) |
| `remote.sh allow-email` · `remove-email` · `allowed-emails` | 로그인 허용 목록 (누구나 가입을 끈 경우에만 쓰임) |
| `remote.sh setup` | 서버 준비 (`server-setup.sh`, 한 번, 다시 돌려도 안전) |

서버는 지금 PC 의 키 `~/.ssh/guardrail-pc` (EC2 Instance Connect 로 등록) 로 접속합니다 (DM-127).

## 배포

`main` 에 push 하면 자동입니다 → [CI/CD](cicd.md). 손으로는 [`deploy/aws/deploy.sh`](../../deploy/aws/deploy.sh) (같은 설치 · 전환 경로).

### 되돌리기

```bash
deploy/aws/remote.sh rollback
```

쓰는 릴리스와 그 앞 2 개가 서버에 남아 있어, 앞 릴리스의 칸으로 Caddy 를 돌립니다. DB 는 다시 적재하지 않습니다. 확인은 `remote.sh status`.

## 2 차 판정 모델

모델 파일은 git · 묶음에 넣지 않습니다 (106.8 MB). [`service/second_stage.json`](../../service/second_stage.json) 이 이름과 두 파일의 sha256 을 적고 있습니다.

1. 서버 여유 메모리 확인 — 서버 셸에서 `free -m` (게이트웨이 하나당 약 214 MB, 배포 중 두 칸이면 약 429 MB 더 씀)
2. 모델이 있는 컴퓨터의 저장소 루트에서 올리기 :

   ```bash
   deploy/aws/remote.sh model-upload runs/student-v2-l6-e10-int8
   ```

   보내기 전 이 컴퓨터에서 sha256 확인 → 임시 폴더로 보냄 → 서버에서 다시 확인 → `/opt/guardrail/models/student-l6-e10-int8/` 에 root 소유 · `guardrail` 그룹만 읽기로 설치
3. 서버 셸에서 게이트웨이를 다시 띄우고 (열린 세션이 0 일 때) 상태 확인 :

   ```bash
   sudo systemctl restart guardrail-gateway@a
   ```

   ```bash
   curl -s http://127.0.0.1:8050/healthz
   ```

   기대 : `second_stage` 의 `mode shadow · state ready · threshold 0.9 · max_cancels 2`. 쓰는 칸이 b 면 `@b` · 8051

2026-11-30 서버에 이렇게 설치했고 그림자 모드로 돌고 있습니다 (DM-127, 서버 available 1,273 → 1,096 MB).

### 모드 바꾸기 (`off` · `shadow` · `on`)

모드는 `/etc/guardrail/backend.env` 의 `GUARDRAIL_SECOND_STAGE_MODE` 입니다 (없으면 `shadow`, 배포 때도 값이 남음). 서버 셸에서 :

```bash
sudo sed -i '/^GUARDRAIL_SECOND_STAGE_MODE=/d' /etc/guardrail/backend.env && echo 'GUARDRAIL_SECOND_STAGE_MODE=on' | sudo tee -a /etc/guardrail/backend.env
```

그다음 위 3 의 재시작과 확인. 되돌릴 때는 `on` 대신 `shadow`, 모델을 아예 읽지 않으려면 `off`. 모드의 뜻 : [2 차 판정](../concepts/second-stage.md#모드-guardrail_second_stage_mode).

원본 명령서 : [`reports/c19-13/pm-commands.md`](../../reports/c19-13/pm-commands.md) ③ · ④ · ⑦.

## 서버 설정 파일 (서버에만)

| 파일 | 내용 |
|---|---|
| `/etc/guardrail/backend.env` | DB 주소 · 구글 클라이언트 ID · 기본 제공자 (`kmu`) · 학교 게이트웨이 주소 · 2 차 판정 모드. 배포가 다시 쓰되 PM 이 넣은 값은 유지 |
| `/etc/guardrail/caddy.env` | 도메인 · 쓰는 칸 (`GUARDRAIL_SLOT`) · 업스트림 세 줄 (`slots.sh` 가 씀) |
| `/etc/guardrail/slot-a.env` · `slot-b.env` | 칸별 포트 |

## 끄기 · 비용

- **잠시 멈춤** : EC2 콘솔에서 인스턴스 중지 (디스크 · 탄력적 IP 는 남고 계속 과금). 다시 켜면 IP 그대로
- **완전히 끄기** (발표 뒤) : `deploy/aws/teardown.sh` → 도메인 A 레코드 삭제 → 배포용 IAM 역할 · 접근 키 정리
- 자세히 : [`deploy/aws/README.md`](../../deploy/aws/README.md) "끄기 · 비용"
