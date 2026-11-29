# C-19-13 PM 명령서 — 2 차 판정 (대화 업무) 서버 탑재 · 그림자 모드

DM-118 · DM-125 · DM-126 대로 학생 INT8 (`student-l6-e10-int8`) 을 서버 게이트웨이에 붙인다. **기본은 그림자 모드 (`shadow`)** : 판정은 바꾸지 않고 "취소했을 것" 만 기록한다. 판정 규칙 (deadlock-v0.3) · explain-v1 · 동결 62 파일은 바꾸지 않았다. Claude Code 는 서버 · AWS 에 접속하지 않았고, 모델을 git · 묶음에 넣지 않았다. 블록 하나에 명령 하나다.

무엇이 달라지나
- 게이트웨이가 시작할 때 `/opt/guardrail/models/student-l6-e10-int8/` 의 두 파일 (ONNX 모델 · `sentencepiece.bpe.model`) sha256 을 `service/second_stage.json` 과 맞춰 보고 모델을 한 번 읽는다. 없거나 다르면 2 차 판정을 끄고 규칙만으로 돈다 (`/healthz` 의 `second_stage.reason`).
- 대화 업무 세션 (테스트 · 파일 관측이 한 번도 없는 세션) 에서 규칙이 STOP 을 낸 차례에만 학생이 역할마다 최근 발화 쌍을 채점한다. 진전 확률 0.9 이상이면 취소 (그림자에서는 "취소했을 것"), 세션당 2 회까지.
- 판정 기록 (`result_data.second_stage`) 에 숫자만 남는다 (확률 · 취소 여부 · 모드 · 모델 이름 · ms). 발화는 게이트웨이 메모리에만 있고 세션이 끝나면 버린다.
- 실시간 모니터의 차례 근거 줄 끝에 한 줄 : 예) `… · 2 차 판정 : 진전 확률 0.93 → 그림자 모드라 STOP 유지, 켜져 있었다면 취소`

**토크나이저 (DM-126 ①)** : `tokenizer.json` (tokenizers) 대신 SentencePiece (`sentencepiece.bpe.model`, 약 5 MB) 로 바꿨다. 모델이 받는 토큰 id 는 같다 — 학습 1055 쌍 모두 `input_ids` · `attention_mask` · `token_type_ids` 동일, 다른 자르기 길이 · 순서 바꿈 · 경계 문장 (공백 · 줄바꿈 · 특수 토큰 글자 · 이모지) 도 동일 (`reports/c19-13/tokenizer-sentencepiece.json`). 재생 106 세션 결과도 그대로다 (취소 26 · 세션 17). 서버 패키지는 `tokenizers` 와 그것이 끌어오던 huggingface-hub 묶음 대신 `sentencepiece` 하나. 채점 쌍은 지금 기본값 (역할마다 최근 쌍) 그대로다.

**메모리 주의 (먼저 읽기)** : 모델을 든 게이트웨이 프로세스 하나가 약 **215 MB** 를 더 쓴다 (이 PC 다시 잰 값 : ONNX 세션 약 125 MB + SentencePiece 약 60 MB + 실행 여유, `reports/c19-13/memory-latency.json` — tokenizer.json 때는 460 MB). 배포 중 두 칸이 함께 떠 있으면 약 **0.43 GB**. t3.small (2 GB) 의 지금 여유는 재지 않았다 — ③ 앞에서 `free -m` 으로 본다. 여유가 모자라면 ⑦ 의 `off` 로 두면 모델을 읽지 않는다 (규칙만).

---

## ① 이 PC 에서 테스트 (저장소 루트 `~/MAG`, 저장소 venv)

```
PYTHONDONTWRITEBYTECODE=1 venv/bin/python tools/run_offline_tests.py --baseline tests/fixtures/p0-3-mechanism-test-ids.json --output /tmp/c19-13-tests.json > /tmp/c19-13-tests.out 2>&1; venv/bin/python tools/ci_check.py /tmp/c19-13-tests.json
```

기대 : `failures 0 · errors 0`, `network_attempts 0` (Claude Code 실행 : 1424 실행 · 1396 통과 · 건너뜀 28)

```
venv/bin/python -B tools/final_freeze.py check
```

기대 : `"ok": true`

(선택) 재생과 같은 결과인지 — 모델 폴더를 가리키는 임시 폴더를 만들고 106 세션을 게이트웨이 경로로 :

```
mkdir -p /tmp/mag-models && ln -sfn ~/MAG/docs/handoff/model-track/bge-ft/runs/student-v2-l6-e10-int8 /tmp/mag-models/student-l6-e10-int8 && venv/bin/python -B tools/second_stage_replay.py --model-root /tmp/mag-models --scores docs/handoff/model-track/replay/student-l6-e10-int8.json
```

기대 : `"cancels": 26`, `"sessions_with_cancel": 17`, `"dialogue_test_disagree": []`

(선택) 토크나이저가 같은 토큰 id 를 내는지 · 메모리 (DM-126) — 위 run 폴더에 `sentencepiece.bpe.model` 이 있어야 한다 (Claude Code 가 `docs/handoff/model-track/hf/mMiniLMv2-L6-H384/` 의 같은 파일을 복사해 두었다, sha256 `cfc8146a…`) :

```
venv/bin/python -B tools/second_stage_tokenizer_check.py --run docs/handoff/model-track/bge-ft/runs/student-v2-l6-e10-int8 --pairs docs/handoff/model-track/bge-ft/main-v2.jsonl
```

기대 : `"pieces_at_other_ids": 0`, 모든 `"different": 0`, `"identical": true`, `gateway_process.added_mb` 약 215

## ② 커밋 · push (자동 배포)

C-19-13 커밋은 이미 만들어 두었다 (파트별 5 개 + DM-126 토크나이저 1 개). 아직 커밋하지 않은 C-19-12 파일 (`tools/ce_train.py` · `ce_int8.py` · `tests/test_ce_model_track.py` · `reports/c19-12/…` 등) 은 이 push 에 들어가지 않는다.

```
git log --oneline -5
```

```
git push origin main
```

GitHub Actions 가 테스트 → 묶음 → 배포한다. 이 배포는 **아직 모델이 서버에 없으므로 규칙만으로** 돈다 (`second_stage.reason = model_missing`). 정상이다.

## ③ 모델 올리기 (이 PC, 저장소 루트 `~/MAG`)

맥은 쓰지 않는다. 관리자 키는 이 PC 의 `~/.ssh/guardrail-pc` 이고, `deploy/aws/target.env` 의 `GUARDRAIL_SSH_KEY` 가 그것을 가리킨다 (`remote.sh` 가 읽는다). 모델은 이 PC 의 run 폴더에서 바로 서버로 보낸다 — USB · 클라우드 · 메신저로 옮기지 않는다. `model-upload` 는 `service/second_stage.json` 에 적힌 두 파일 (`model-int8-matmul-pc-ol-emb.onnx` 약 107 MB · `sentencepiece.bpe.model` 약 5 MB) 만 보낸다. 같은 폴더의 fp32 · `tokenizer.json` 등은 보내지 않는다.

먼저 이 PC 에서 두 파일이 설정과 같은지 (서버 접속 없음) :

```
sha256sum docs/handoff/model-track/bge-ft/runs/student-v2-l6-e10-int8/model-int8-matmul-pc-ol-emb.onnx docs/handoff/model-track/bge-ft/runs/student-v2-l6-e10-int8/sentencepiece.bpe.model
```

기대 : `f9f1bb06…` (onnx) · `cfc8146a…` (sentencepiece) — `service/second_stage.json` 의 `files` 와 같다.

서버 메모리 여유 (이 PC 에서 서버 셸로) :

```
deploy/aws/remote.sh ssh
```

```
free -m
```

`available` 이 **600 MB 이상** 이면 진행 (두 칸 × 215 MB + 여유). 모자라면 ⑦ 에서 `off` 로 두고 PM 결정으로 넘긴다. `exit` 로 이 PC 로 돌아온다.

```
deploy/aws/remote.sh model-upload docs/handoff/model-track/bge-ft/runs/student-v2-l6-e10-int8
```

기대 : `보낼 모델 : student-l6-e10-int8 (2 파일, sha256 일치)` → `설치됨 : /opt/guardrail/models/student-l6-e10-int8 …`. 이 PC 에서 sha256 이 다르면 아무것도 보내지 않고 멈춘다. 서버에서도 한 번 더 맞춰 보고, 다르면 설치된 모델은 그대로 둔다.

게이트웨이는 시작할 때 모델을 읽으므로 **쓰고 있는 칸의 게이트웨이를 다시 띄운다.** 다시 띄우면 그 칸에서 돌던 세션은 이어지지 않으므로 (409, 새 세션 키) 열린 세션이 0 일 때 한다 (이 PC 에서 서버 셸로) :

```
deploy/aws/remote.sh ssh
```

```
sudo bash /opt/guardrail/app/deploy/aws/slots.sh status
```

쓰는 칸 (a 면 포트 8050, b 면 8051) 을 확인하고, 그 포트의 `open_sessions` 가 0 인지 :

```
curl -s http://127.0.0.1:8050/healthz
```

```
sudo systemctl restart guardrail-gateway@a
```

(칸이 b 면 `8051` · `guardrail-gateway@b`.) 다음 자동 배포 때도 새 칸이 모델을 읽는다.

## ④ 서버에서 2 차 판정 상태 확인 (서버 셸에서)

```
curl -s http://127.0.0.1:8050/healthz
```

기대 : `"second_stage": {"mode": "shadow", "state": "ready", "reason": null, "model": "student-l6-e10-int8", …}`. `reason` 이 `model_missing` (파일 없음) · `sha256_mismatch` (다른 파일) · `load_failed` 이면 규칙만으로 도는 중이다 — ③ 을 다시.

```
cd /opt/guardrail/app && sudo runuser -u guardrail -- env -i PATH=/usr/bin:/bin LANG=C.UTF-8 /opt/guardrail/venv/bin/python -B -m service.second_stage status
```

같은 확인을 게이트웨이 밖에서 (모델은 읽지 않음). 그리고 메모리 :

```
free -m
```

`available` 이 300 MB 밑이면 ⑦ 로 `off` 하고 알린다.

## ⑤ 대화 업무 짧은 세션 하나로 그림자 기록 확인 (맥, 저장소 루트)

C-19-9b 처럼 키를 셸 변수에만 둔다. 대화 업무 등록 · 같은 상태 6 차례로 규칙이 6 번째 차례에 STOP 을 내고, 그 차례에 2 차 판정이 기록된다. 관측 프로젝트 (observe) 의 MAG API 키를 화면에서 복사해 둔다.

```
export GUARDRAIL_GATEWAY_KEY="$(pbpaste)"
```

학교 게이트웨이 키를 복사해 둔다.

```
export KMU_API_KEY="$(pbpaste)"
```

```
curl -sS -o /dev/null -w "%{http_code}\n" https://mag.ai.kr/sessions -H "Content-Type: application/json" -H "X-Guardrail-Key: $GUARDRAIL_GATEWAY_KEY" -H "X-Guardrail-Session: c19-13-shadow-1" --data-binary @reports/c19-13/shadow-check/session.json
```

기대 `200`. 이어서 차례 1~6 : 한 줄로 (각 차례에 LLM 호출 한 번 + 관측 하나) :

```
for i in 1 2 3 4 5 6; do curl -sS -o /dev/null -w "chat $i %{http_code}\n" https://mag.ai.kr/v1/chat/completions -H "Content-Type: application/json" -H "Authorization: Bearer $KMU_API_KEY" -H "X-Guardrail-Key: $GUARDRAIL_GATEWAY_KEY" -H "X-Guardrail-Session: c19-13-shadow-1" --data-binary @reports/c19-13/shadow-check/chat.json; curl -sS -o /dev/null -w "obs $i %{http_code}\n" https://mag.ai.kr/sessions/observations -H "Content-Type: application/json" -H "X-Guardrail-Key: $GUARDRAIL_GATEWAY_KEY" -H "X-Guardrail-Session: c19-13-shadow-1" --data-binary @reports/c19-13/shadow-check/obs-$i.json; done
```

기대 : 모두 `200`. 실시간 모니터에서 이 세션 (`c19-13-shadow-1`) 의 6 번째 차례 근거 줄 끝에 `2 차 판정 : 진전 확률 0.xx → …` 가 붙고, STOP 은 그대로다 (그림자). 모델 답이 JSON 한 줄이 아니면 `비교할 발화 쌍이 없어 STOP 유지` 로 나온다 — 그래도 그림자 기록은 확인된 것이다.

```
curl -sS -o /dev/null -w "%{http_code}\n" https://mag.ai.kr/sessions/end -H "Content-Type: application/json" -H "X-Guardrail-Key: $GUARDRAIL_GATEWAY_KEY" -H "X-Guardrail-Session: c19-13-shadow-1" --data-binary '{"termination_reason": "c19-13 shadow check"}'
```

```
unset KMU_API_KEY GUARDRAIL_GATEWAY_KEY
```

## ⑥ 서버 실측 지연 (서버 셸에서)

두 번째 모델 사본을 잠깐 읽으므로 (약 215 MB) **`free -m` 의 `available` 이 500 MB 이상일 때만** 한다. 모자라면 건너뛰고, ⑤ 의 기록 (`second_stage.ms`, STOP 차례 하나의 채점 시간) 을 대신 쓴다.

```
cd /opt/guardrail/app && sudo runuser -u guardrail -- env -i PATH=/usr/bin:/bin LANG=C.UTF-8 /opt/guardrail/venv/bin/python -B -m service.second_stage bench --runs 200
```

결과의 `score_ms.p50` · `p99` (쌍 하나, 224 토큰, 2 스레드, 배치 1) 와 `rss_mb_after_runs` 를 적는다. 이 PC (i5-14600K, CPU 2 개) 값은 p50 14.0 · p99 15.3 ms 였다. t3.small 은 더 느리고 CPU 크레딧이 떨어지면 더 느려진다. STOP 차례 하나는 역할 수만큼 (최대 3~4 쌍, 이미 채점한 쌍은 다시 안 함) 이라 이 PC 에서 p50 43 · p99 45 ms 였다.

## ⑦ `on` 으로 바꾸는 법과 되돌리는 법 (서버 셸에서)

모드는 `/etc/guardrail/backend.env` 의 `GUARDRAIL_SECOND_STAGE_MODE` (없으면 `shadow`). 배포 때도 그 값이 남는다 (`remote-install.sh`). 바꾼 뒤 게이트웨이를 다시 띄워야 적용된다 (③ 처럼 열린 세션 0 일 때).

켜기 :

```
sudo sed -i '/^GUARDRAIL_SECOND_STAGE_MODE=/d' /etc/guardrail/backend.env && echo 'GUARDRAIL_SECOND_STAGE_MODE=on' | sudo tee -a /etc/guardrail/backend.env
```

```
sudo systemctl restart guardrail-gateway@a
```

```
curl -s http://127.0.0.1:8050/healthz
```

기대 `"mode": "on"`. `on` 에서는 취소된 STOP 이 차단 모드의 403 을 일으키지 않고, 세션의 첫 STOP 으로 세지 않으며, 모니터에 STOP 으로 보이지 않는다 (근거 줄 : `… → STOP 취소 (세션 1회째)`).

되돌리기 (그림자) : 위 첫 명령의 `on` 을 `shadow` 로. 모델을 아예 읽지 않으려면 (메모리) `off`. 그다음 같은 재시작과 확인.

---

결과 확인 표 (PM 이 채운다)

| 항목 | 값 |
|---|---|
| ③ 올리기 전 `free -m` available | |
| ④ `/healthz` second_stage | |
| ④ 올린 뒤 `free -m` available | |
| ⑤ 6 번째 차례 근거 줄 | |
| ⑥ 서버 p50 · p99 ms · rss MB | |
