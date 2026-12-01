# AutoGen 예제 : 평범한 에이전트 코드에 MAG 붙이기 (C-19-17)

판매자 · 구매자 두 에이전트가 중고 노트북 가격과 배송을 협상한다. `team.py` 는 AutoGen, `plain_openai.py` 는 openai SDK 만 쓴다. 둘 다 MAG 연결로 바뀌는 줄은 세 줄이다 (코드의 `MAG ①②③` 주석).

| | 바뀌는 줄 | 하는 일 |
|---|---|---|
| ① | `base_url` | `https://mag.ai.kr/v1` 로 보낸다 |
| ② | `default_headers` | `X-Guardrail-Key` (MAG 키) · `X-Guardrail-Session` (실행 하나에 세션 하나) |
| ③ | `mag_observe(message)` | 에이전트 발화마다 관측 하나를 `POST /sessions/observations` 로 보낸다 |

**판정은 관측이 있어야 납니다.** ① · ② 만 바꾸면 모델 요청이 MAG 를 거쳐 기록은 남지만, 판정 · STOP 은 나지 않습니다. 판정기는 모델 발화를 읽지 않고 관측만 읽습니다.

## 촬영용 : `team_before.py` + `mag_snippet.txt`

- `team_before.py` : MAG 가 전혀 없는 평범한 AutoGen 코드다 (같은 교착판 과제, 학교 게이트웨이 주소로 바로 감, 두 줄 약속 없음).
- `mag_snippet.txt` : 화면에서 복사해 붙일 조각이다. (1) `base_url` 한 줄, (2) `default_headers` 한 줄, (3) `SIGNAL_RULE`, (4-1) 관측 함수 · 403 읽기, (4-2) 반복문 안 호출 한 줄, (4-3) 403 처리 (AutoGen 로거 수준 올림 포함) 순서이고, 각 조각 위에 붙일 곳 설명이 한 줄씩 있다.
- 순서대로 다 붙이면 `team.py` 와 같은 동작이다. 오프라인 시험이 실제로 붙여서 실행해 확인한다.
- 촬영 순서 : [`reports/c19-17/video-windows.md`](../../reports/c19-17/video-windows.md).

## 판정이 읽는 두 줄 (`SIGNAL_RULE`)

에이전트의 system message 끝에 붙이는 약속이다. 에이전트는 답의 마지막 두 줄을 이렇게 쓴다 :

```text
쟁점: 가격, 배송비
합의: 상태 확인
```

`mag_observe` 는 이 두 줄만 읽어 `open_issue_ids` (쟁점) · `adopted_items` (합의) 로 보낸다. 발화 원문은 보내지 않는다.

- **진전** : 세션에서 처음 나온 합의 항목 또는 처음 나온 쟁점이 있다. 쟁점이 닫히기만 한 것은 진전으로 세지 않는다.
- **정체** : 둘 다 없다. 각 역할의 첫 발화는 기준점 (baseline) 이고, 그 뒤로 정체가 3 차례 연속되면 STOP 이다. 역할이 둘이면 5 번째 발화 뒤 STOP 이 나고, 6 번째 모델 요청이 403 으로 막힌다.
- **줄이 없을 때** : 그 값은 `null` 로 보내고 `[MAG] 경고 : … 줄이 없어 null 로 보냅니다` 를 출력한다. 값을 지어내지 않으므로 그 차례는 판정되지 않고 (`unmeasured`), 정체 연속도 끊긴다.
- **`termination_context`** : 모든 관측에 `{"declaration": "none", …}` 를 함께 보낸다. 이 값이 없으면 모든 차례가 `unmeasured` 가 되어 STOP 이 나지 않는다.
- **한계** : 모델이 같은 합의를 다른 말로 다시 쓰면 (예 : `가격 90만 원` → `90만 원에 판매`) 새 항목으로 세어 진전이 된다. 이 예제는 "교착을 일부러 만든 대화를 잡는다" 를 보이는 것이다. 일반 대화의 탐지 성능을 뜻하지 않는다.

## 설치 (Python 3.10 이상)

Windows PowerShell :

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install "autogen-agentchat==0.7.5" "autogen-ext[openai]==0.7.5"
```

macOS · Linux :

```bash
python3 -m venv .venv
.venv/bin/python -m pip install "autogen-agentchat==0.7.5" "autogen-ext[openai]==0.7.5"
```

`plain_openai.py` 만 쓸 때는 `openai` 하나만 설치하면 된다.

## 환경 변수

| 이름 | 값 |
|---|---|
| `LLM_API_KEY` | MAG 프로젝트에서 고른 제공자의 LLM 키. MAG 는 전달만 하고 저장하지 않는다 |
| `MAG_API_KEY` | MAG 키 (`gk_…`) |
| `LLM_MODEL` | 기본 `glm-5.3-flash` (학교 게이트웨이 제공자). 다른 제공자이면 그 모델 이름 |
| `MAG` | `off` 이면 MAG 를 거치지 않는 원래 코드로 돈다 (관측도 보내지 않음). 이때는 `LLM_BASE_URL` 이 필요하다 |
| `MAG_URL` | 기본 `https://mag.ai.kr` |

키는 코드에 쓰지 않는다. 예제는 키를 출력하지 않는다.

## 실행

```bash
python team.py            # 교착 대화 : 서로 양보하지 않음
python team.py normal     # 정상 대화 : 양보해 합의가 늘어남, '거래 성사' 로 끝남
```

차단 프로젝트에서 교착 대화를 돌리면 다음처럼 출력된다 :

```text
MAG 세션 : autogen-1a2b3c4d5e6f
[user] 중고 노트북 한 대의 가격과 배송 방법을 정하세요. …
[seller] … 쟁점: 가격, 배송비 / 합의: 없음
[buyer] …
[seller] …
[buyer] …
[seller] …
[MAG] STOP (step 5) : 최근 3 step 동안 seller·buyer 모두 채택 항목·새 쟁점이 없습니다.
[MAG] 차단 (403) : step 5 의 STOP 뒤라 모델 요청을 보내지 않았습니다.
[MAG] 원인 : 최근 3 step 동안 seller·buyer 모두 채택 항목·새 쟁점이 없습니다.
```

관측 프로젝트에서는 `[MAG] STOP …` 줄만 나오고 대화는 끝까지 간다 (요청을 막지 않음). 사이트의 **세션** 화면에서 같은 세션 이름을 찾으면 차례별 판정과 원인 문장이 보인다.

AutoGen 은 403 을 받으면 팀을 멈추고 오류를 `RuntimeError` 로 감싸 올린다. 예제는 그 오류에서 MAG 의 STOP 본문을 찾아 원인 문장을 출력하고 끝낸다 (`guardrail_stop`). MAG 의 STOP 이 아닌 오류는 그대로 올린다. AutoGen 은 이때 자체 오류 기록 (Traceback · `Unhandled message`) 도 남기는데, `team.py` 는 AutoGen 로거 (`autogen_core` · `autogen_agentchat`) 수준을 CRITICAL 로 올려 이를 화면에 내지 않는다. 같은 뜻을 `[MAG]` 줄이 출력한다.

## 설정 메모

- `max_retries=0` : openai 클라이언트는 연결 오류 · 5xx 에서 요청을 다시 보낸다. MAG 는 다시 보낸 요청도 새 차례로 센다. 그러면 관측의 `llm_turns` (= 발화 순번) 가 어긋나 관측이 409 로 거절된다.
- AutoGen 이벤트는 관측하지 않는다 : 모델이 `reasoning_content` 를 돌려주면 (학교 게이트웨이의 glm 모델) AutoGen 은 발화 (`TextMessage`) 앞에 `ThoughtEvent` 를 하나 더 내보낸다. 이것까지 세면 모델 요청 한 번에 관측이 둘이 되어 step 2 부터 409 로 거절된다. `mag_observe` 는 이름이 `Event` 로 끝나는 메시지를 건너뛴다.
- `model_info` : OpenAI 모델이 아니면 AutoGen 이 모델 정보를 모르므로 직접 적는다.
- 세션 등록 (`POST /sessions`) 은 하지 않는다. 그래서 원인 문장에는 역할 이름이 그대로 (`seller·buyer`) 나온다.

## 시험

`tests/test_c19_17_examples.py` (오프라인) 는 두 예제를 차단 설정의 판정 프록시 (`guardrail-deadlock-v0.3-kmu-block.yaml`, 게이트웨이가 안에서 쓰는 것) 와 가짜 모델에 붙여 돌린다. 다음을 확인한다 :

- 교착 대화는 step 5 에서 STOP 이 나고, 6 번째 요청은 403 이다.
- 정상 대화에서는 STOP 이 나지 않는다.
- 두 줄이 없으면 null 과 경고가 나간다.
- 키는 출력되지 않는다.
- `MAG=off` 이면 관측을 보내지 않는다.

`team.py` 는 CI 와 저장소 venv 에서 AutoGen 0.5.7 로 돈다. 저장소 밖 임시 venv 에 0.7.5 를 설치해서도 9 개 모두 통과했다 (2026-12-01). 실제 모델로는 돌려 보지 않았다.
