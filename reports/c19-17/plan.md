# C-19-17 파트 0 — 대화 과제 교착이 사용자 방식으로 잡히는 길 (DM-135)

- 작성 : 2026-12-01, 브랜치 `demo-prep` (판정 코드 `proxy.py` · `engine/` · `service/` 는 main `8de167c` 와 같음)
- 범위 : 조사만. 저장소 코드 · 설정 · 문서는 바꾸지 않았다. 확인용 임시 스크립트는 저장소 밖 (scratchpad) 에서 돌렸다
- 여기서 멈춘다. PM 이 § 6 을 고른 뒤 파트 1

## 0. 한 줄 결론

**(가) 를 권한다.** 관측 없이 판정하는 길은 지금 게이트웨이에 없고 (§ 1), 2 차 판정은 1 차 STOP 이 없으면 돌지 않는다 (§ 2). 예제가 `POST /sessions/observations` 로 대화 신호 (`adopted_items` · `open_issue_ids`) 와 `termination_context` 를 보내면, 지금 차단 설정 그대로 **STOP → 403 이 난다.** 로컬 프록시에 가짜 응답을 넣어 확인했다 (§ 3). 서버는 바꾸지 않는다.

## 1. 관측 없이 판정이 생기는 길이 있는가 — **없다**

| 확인한 곳 | 내용 |
|---|---|
| `proxy.py:310`, `:333` | 채팅 응답이 200 이면 매 차례 `extract_conversation` 을 부르고, 결과를 그 차례 기록의 `conversation_extracted` 에 **담기만 한다** |
| `engine/observation_api.py:70` | 판정 (`evaluate_criteria`) 을 부르는 곳은 `POST /sessions/observations` 처리 하나뿐이다. 채팅 경로는 관측을 만들지 않는다 |
| `service/gateway.py:591` | 게이트웨이는 관측 요청을 안쪽 프록시에 그대로 넘긴다. 채팅에서 관측을 만드는 코드 · 설정 · 스위치가 없다 (환경 변수 · yaml 도 찾았으나 없음) |
| `engine/conversation_extract.py` (rules-v1) | 추출 규칙은 A 시리즈 시나리오용이다 : `timeout … ms` · `RAM … GB` · `budget $…` 숫자, `issue-xxx: open/resolved`, `new info: …`. 평범한 대화문에서는 모든 값이 `None` 이다 (§ 3 경우 E) |

따라서 (나) "이미 있는 추출을 켠다" 는 켤 스위치가 없다. 할 수 있으려면 게이트웨이가 차례마다 관측을 만들어야 한다 (차례 = 단계, `agent_id`, 무엇을 진전으로 셀지). 이는 사실상 (다) 새 기능이다. 또 rules-v1 은 자유 대화에서 아무것도 뽑지 못하므로, 켜더라도 판정은 `unmeasured` 로 남고 STOP 이 나지 않는다.

## 2. 2 차 판정 (모델) 이 지금 하는 일 — DM-118 그대로

- 부르는 곳은 `service/gateway.py:276` 하나이고, **관측 하나를 DB 에 쓸 때**만 부른다. 관측이 없으면 한 번도 돌지 않는다
- `service/second_stage.py:247` : 그 단계의 1 차 결정이 STOP (`deadlock` · `termination_failure`) 이 아니면 바로 `None` 을 돌려준다. **1 차 STOP 이 없으면 모델은 한 번도 돌지 않는다**
- STOP 이어도 다음 경우에는 모델을 부르지 않는다 : 산출물 관측이 있었던 세션 (`not_dialogue`), 이미 STOP 이 선 세션, 취소 2 회를 다 쓴 세션
- **새로 찾은 점** : 모델에 넣는 발화는 `narrative()` (`second_stage.py:240`) 로 읽는다. 이 함수는 **JSON 보고 안의 `narrative` 필드**만 읽는다 (우리 실행기의 출력 계약). 평범한 AutoGen 대화문은 `None` 이 되어 쌍이 생기지 않는다. 그러면 `reason: no_pair` 로 STOP 이 유지된다 (§ 3 경우 F, 모드 on · 점수 0.99 를 내는 가짜 모델로도 같음)
  - 시연에 주는 영향 : 교착 시연에서는 STOP 이 그대로 서므로 문제가 없다. 다만 DM-136 ② 로 2 차 판정을 `on` 으로 바꿔도 **사용자 방식 예제에서는 모델이 STOP 을 취소할 일이 없다** (화면에는 "2 차 판정 : 비교할 발화 쌍이 없어 STOP 유지" 가 뜬다). 우리 실행기 세션 (CT · CL 등) 에서만 실제로 작동한다
- 모드를 정하는 순서 : 서버 `backend.env` 의 `GUARDRAIL_SECOND_STAGE_MODE` (`deploy/aws/remote-install.sh:91`) → 없으면 `service/second_stage.json` 의 `default_mode` (지금 `shadow`). DM-136 ② 의 "저장소 설정 파일" 은 이 json 의 한 줄이다. 다른 브랜치 `second-stage-on` (`2de77d0`) 에 on · shadow 전환 PM 명령서 `reports/c19-13/pm-commands-pc.md` 가 이미 있다 (이 단위 밖)

## 3. 실제로 STOP → 403 이 나는지 — 로컬 확인

방법 : `proxy.create_app(config_path=guardrail-deadlock-v0.3-kmu-block.yaml)` (게이트웨이가 안쪽 프록시로 쓰는 것과 같은 설정) 에 가짜 업스트림 (httpx MockTransport) 을 붙였다. 2 역할 (`seller` · `buyer`) 이 번갈아 말하고, 차례마다 채팅 1 회 + 관측 1 회를 보냈다. 네트워크와 키는 쓰지 않았다. 스크립트는 저장소 밖에 있다.

관측 모양 (경우 A, 예제가 보낼 것) :

```json
{"step_id": 3, "agent_id": "seller", "llm_turns": [3],
 "progress_source": "conversation",
 "progress_metric": {"conversation": ["adopted_items", "new_issue_ids"], "artifact": []},
 "conversation": {"source_kind": "structured", "open_issue_ids": ["delivery", "price"], "adopted_items": []},
 "termination_context": {"declaration": "none", "source_kind": "scenario_rule", "evidence": "no completion declared"}}
```

대화 신호는 에이전트 발화 끝의 두 줄 (`쟁점: …` / `합의: …`) 에서 예제가 직접 읽는다 (아래 § 4 ①).

| 경우 | 결과 |
|---|---|
| A 교착 대화 + 신호 + `termination_context` | step 1 · 2 baseline → 3 · 4 · 5 stagnant → **step 5 `deadlock`**, 문장 "최근 3 step 동안 seller·buyer 모두 채택 항목·새 쟁점이 없습니다." → **step 6 채팅 403 `guardrail_stop` (stop_step 5)** |
| B A 와 같은데 `termination_context` 없음 | 진전 상태는 stagnant 로 나오지만 판정은 10 step 내내 `unmeasured`. **STOP 없음** (`deadlock_policy_v03.py:87` : 종료 맥락이 없으면 `unknown` 으로 세어 연속을 끊는다) |
| C 정상 대화 (합의 항목이 늘어남) + 신호 | 합의가 새로 생긴 step 은 `progress`. STOP 없음 |
| D 정상 대화인데 신호를 늘 빈 목록으로 보냄 | **step 5 `deadlock` → 403.** 대화 내용과 상관없이 STOP 이 난다 |
| E rules-v1 추출기에 교착 대화문 | 모든 값 `None` (§ 1) |
| F 2 차 판정 (on, 가짜 점수 0.99) 을 경우 A 의 STOP 에 | `called: true, reason: no_pair, cancelled: false` (§ 2) |

여기서 나온 것 :
- 꼭 보내야 하는 필드 : `agent_id` · `step_id` (1 부터 차례로) · `llm_turns` · `progress_source: conversation` · T1 지표 · `conversation` (`structured`) · **`termination_context`**. 셋 중 하나라도 빠지면 STOP 이 나지 않는다
- **지금 연결 문서의 관측 예시** (`docs/guide/api-reference.md` "관측 보내기") 에는 `termination_context` 가 없다. 그대로 따라 하면 STOP 이 나지 않는다 → 파트 1 의 DM-136 문서 수정에 넣는다
- 경우 D 처럼 대화와 무관한 값을 보내도 STOP 이 난다. 예제의 신호는 **반드시 발화에서 읽어야 한다.** 그렇지 않으면 "교착을 잡았다" 가 아니라 "세 번 지나면 끊었다" 가 된다. 발표에서 이 차이를 설명할 수 있어야 한다
- 역할 2 개일 때 STOP 까지 : 첫 두 step 은 baseline, 그 뒤 3 step 연속 정체 → **5 번째 발화 뒤 STOP, 6 번째 모델 요청이 403**. 역할 3 개면 6 번째 발화 뒤 STOP, 7 번째 요청이 403. N = 3 은 설정 (`consecutive_steps: 3`) 그대로다
- 등록 (`POST /sessions` 의 `registration`) 이 없으면 원인 문장에 역할 ID 가 그대로 나온다 (seller·buyer). 한글 이름 (판매자·구매자) 을 원하면 첫 요청 전에 등록을 한 번 보낸다. 이것은 선택이다 (§ 6 ③)

## 4. 세 길 비교

| | (가) 예제가 관측으로 대화 신호를 보냄 | (나) 게이트웨이에서 추출을 켬 | (다) 새 기능 |
|---|---|---|---|
| 지금 되는가 | **된다** (§ 3 A) | 켤 스위치가 없다. 켜더라도 rules-v1 이 자유 대화에서 `None` 이라 STOP 이 나지 않는다 | — |
| 바뀌는 곳 | `examples/autogen/team.py` · `plain_openai.py` (새 파일), 연결 문서 3 곳. **서버 · 판정 · 동결 파일 그대로** | 게이트웨이 채팅 경로에 관측 생성 추가 (단계 · 역할 · 신호 정의) = 사실상 (다) | 게이트웨이가 대화에서 신호를 만듦 (예 : 모델 기반 추출 · 반복 감지) |
| 위험 | 예제가 정한 약속 (발화 끝 두 줄) 을 모델이 안 지키면 그 단계가 `unmeasured` 가 되어 STOP 이 늦어지거나 나지 않는다. 촬영에서 첫 실행이 된다 (DM-137) | 발표 1 주 전 판정 경로 변경 (DM-134 ① 위반) | 같음 + 새 판정 근거라 연구 숫자와 따로 놀게 된다 |
| 시간 | 예제 · 오프라인 테스트 · 문서 : 반나절 ~ 하루 | 1 ~ 2 일 + 서버 배포 · 확인 | 수일, 12/07 고정 전 불가 |

**권장 : (가).** DM-134 ① (게이트웨이 기능 추가 없음) · DM-136 ① (연결 = 주소 + 헤더 + 관측 함수 한 줄) 과 그대로 맞는다.

### (가) 의 예제 모양 (파트 1 에서 만들 것)

① **신호 약속** : 에이전트 system message 에 "답의 마지막 두 줄은 `쟁점: <아직 안 정해진 것, 쉼표>` / `합의: <이미 합의된 것, 쉼표>`" 를 넣는다. 관측 함수가 이 두 줄을 읽어 `open_issue_ids` · `adopted_items` 로 보낸다. 새 합의 = 진전, 새 쟁점 = 진전, 둘 다 없음 = 정체 (쟁점 닫기만으로는 진전이 아님, DM-22). 두 줄이 없으면 해당 값은 `null` 로 보내고, 그 단계는 `unmeasured` 가 된다 (지어내지 않음).
② **관측 함수 `mag_observe(message)`** 를 예제 파일 안에 둔다 (20 ~ 30 줄, 추가 패키지 없음, `httpx` 는 `openai` 가 이미 깐다). 호출은 사용자 코드에 한 줄 :
   ```python
   async for message in team.run_stream(task=TASK):
       mag_observe(message)          # ← MAG 관측 한 줄
   ```
   `agent_id = message.source`, `step_id` = 에이전트 발화 순번, `llm_turns = [step_id]` (역할마다 한 발화 = 모델 요청 1 회, 도구 없음).
③ **MAG 연결 블록** (원래 줄 ↔ MAG 줄을 주석으로 바꿈) : `base_url` 1 줄 + `default_headers={X-Guardrail-Key, X-Guardrail-Session}` 1 줄. **관측까지 바뀌는 줄은 3 줄** (주소 · 헤더 · 관측 호출). 원래 쪽은 관측 줄이 아무것도 하지 않게 (`MAG = False` 면 즉시 반환) 둔다. `base_url` 한 줄만으로 되는 길은 없다 (헤더 없는 요청은 401 `guardrail_key_required`) — 만들지 않는다.
④ **403 처리** : AutoGen 은 403 을 `openai.PermissionDeniedError` 로 올리고 `run_stream` 을 멈춘다. 예제는 이를 잡아서 `error.message` (원인 문장) 와 `stop_step` 을 출력하고 끝낸다. `x-should-retry: false` 라서 openai 클라이언트가 다시 보내지 않는다.

### (가) 를 위한 AutoGen 사실 (PyPI 에서 확인, 2026-12-01)

- `autogen-agentchat` · `autogen-ext` 최신은 **0.7.5** (2025-09-30, Python ≥ 3.10). 이 버전으로 고정할 것을 제안한다
- `autogen-ext 0.7.5` 의 `OpenAIChatCompletionClient` 설정에 `default_headers` · `max_retries` · `model_info` · `include_name_in_message` 가 있음을 wheel 에서 확인했다. 실제 실행은 해 보지 않았다
- 프로젝트 제공자가 학교 게이트웨이 (`kmu`) 이면 모델은 `glm-5.3-flash` 로 고정된다 (다른 모델은 409). OpenAI 모델이 아니므로 `model_info` 가 필요하다
- 함정 : openai 클라이언트는 연결 오류 · 5xx 에서 다시 보낸다 (기본 2 회). 다시 보낸 요청도 게이트웨이에서는 새 차례로 센다. 그러면 `llm_turns = [step_id]` 가 어긋나 관측이 409 (`Unknown or already assigned LLM turn`) 로 거절된다. 예제에서 `max_retries=0` 으로 두거나, 관측 함수가 409 를 받으면 경고만 내고 계속하게 한다 (§ 6 ④)

## 5. 오프라인 테스트 (DM-137 : PC 리허설 없음)

`tests/test_c19_17_examples.py` (가칭). AutoGen 은 깔지 않는다. 관측 함수 · 신호 읽기 · 403 처리를 예제에서 분리해 import 해서 시험한다.

1. 신호 읽기 : 두 줄 있음 · 없음 · 빈 값 · 순서가 바뀜 → `open_issue_ids` · `adopted_items` (없으면 `null`)
2. 관측 형식 : 만든 관측이 `progress_schema.Observation` 검증을 통과하고 `termination_context` 가 들어 있음
3. 경로 전체 : `proxy.create_app(…-block.yaml)` + 가짜 업스트림에 `plain_openai.py` 의 루프를 돌림 → STOP step, 다음 요청 403, 예제가 원인 문장을 출력하고 끝남 (§ 3 A 를 테스트로 옮김)
4. 키 미출력 : 실행 출력 · 예외 문자열에 `LLM_KEY` · `MAG_KEY` 값이 없음 (가짜 키 문자열로 검사)
5. 원래 모드 (`MAG = False`) : 관측 요청을 보내지 않음

## 6. PM 이 정할 것

① **길 : (가) 권장.** (나) · (다) 는 발표 전에 하지 않는다
② **신호 약속** : 발화 끝 두 줄 `쟁점:` / `합의:` (권장) 또는 다른 형식. 이 약속은 "평범한 AutoGen 코드" 에 사용자가 더하는 부분이다. 영상에서는 연결 줄 3 개와 따로 "판정이 읽을 두 줄을 에이전트에게 쓰게 한다" 로 설명할지 정해야 한다
③ **세션 등록 (한글 역할 이름)** : 원인 문장을 "판매자·구매자" 로 보이려면 첫 요청 전 `POST /sessions` 등록 (+ `X-Guardrail-Model` 헤더) 이 4 ~ 5 줄 더 든다. 권장은 **하지 않음** (줄 수 최소, 문장은 역할 ID 로)
④ **openai 재시도** : `max_retries=0` (권장, 차례 번호가 어긋나지 않음) 또는 기본값 + 409 경고
⑤ **2 차 판정 on (DM-136 ②)** : § 2 대로 사용자 방식 예제에는 영향이 없다 (`no_pair`). 켜는 것은 실행기 세션 · 연구 숫자를 위한 것으로 보고, 촬영 STOP 장면과는 따로 판단한다
⑥ **브랜치** : 아래 § 8

## 7. 파트 1 이후 바뀌는 파일 (계획)

- 새 파일 : `examples/autogen/team.py`, `examples/autogen/plain_openai.py`, `examples/autogen/README.md` (설치 명령 · 환경 변수), 오프라인 테스트 1 개
- 문서 (DM-136 ①) : `README.md` 연결 코드, `docs/guide/connect-agents.md`, `docs/guide/api-reference.md` 관측 예시 (`termination_context` 추가), 사이트 가이드 `frontend/src/GuideQuickstart.jsx` · `frontend/src/pages.jsx` 의 연결 코드. "관측을 안 보내면 기록만 남고 STOP 이 나지 않는다" 한 줄
- C-19-17 나머지 (`batch_plans/demo-final-v1.yaml` · 리허설 사본 · `pm-commands.md` · 당일 체크리스트 · `video-windows.md`) 는 부록대로. DM-137 로 리허설 명령은 dry-run 검사만
- 바꾸지 않음 : `proxy.py` · `service/` · `engine/` · 설정 yaml · 동결 파일

## 8. 브랜치 상황 (보고)

조사 중 같은 작업 폴더 `/home/byungwanyoung/MAG` 에서 다른 세션이 브랜치를 바꿨다. reflog 순서 :
- `main → demo-prep` (이 단위가 만든 것)
- 그 위에 `0ca9a6f C-19-16b part 3 …` 커밋 (이 단위가 만든 것이 아님, 작업 폴더에 있던 C-19-16b 프론트 변경)
- `demo-prep → second-stage-on` 으로 옮긴 뒤 `2de77d0` 커밋

같은 메시지의 커밋이 `live-metrics` 에도 있다 (`f20b208`, worktree `/home/byungwanyoung/MAG-live-metrics`). 그 세션을 건드리지 않으려고 이 문서는 별도 worktree `/home/byungwanyoung/MAG-demo-prep` (`demo-prep`) 에 썼다. 커밋은 하지 않았다. `demo-prep` 를 main 으로 되돌려 `0ca9a6f` 를 뺄지는 PM 이 정한다 (되돌리는 일은 하지 않았다).

## 9. PM 결정 (2026-12-01)

① 길 : **(가)**. 예제가 관측으로 대화 신호를 보낸다. 서버 · 판정 · 동결 파일은 바꾸지 않는다
② 신호 약속 : 발화 끝 두 줄 **`쟁점:` / `합의:`**. 줄이 없으면 그 값은 `null` 로 보내고 화면에 경고를 출력한다
③ 세션 등록 : **하지 않음**. 원인 문장은 역할 ID (`seller·buyer`) 로 나온다
④ openai 재시도 : **`max_retries=0`**
⑤ 2 차 판정 on : 이 단위와 **따로 진행**한다 (`second-stage-on` 브랜치, `reports/c19-13/pm-commands-pc.md`)

브랜치 정리 (§ 8) : `demo-prep` 를 지우고 최신 main (`46d6ba8`, PR #9 합침) 에서 worktree `~/MAG-demo-prep` 로 다시 만들었다. `second-stage-on` 도 같은 main 에서 다시 만들고 `2de77d0` 만 옮겼다 (`0ca9a6f` 빠짐). 공용 폴더 `~/MAG` 는 main 이다.
