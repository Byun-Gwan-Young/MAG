# C-19-17 시연 영상 : Windows 에서 AutoGen 예제로 STOP 보이기

MAG 가 없는 평범한 AutoGen 코드 (`team_before.py`) 에 화면에서 조각 (`mag_snippet.txt`) 을 붙여 MAG 를 연결한다. 그러면 교착 대화가 STOP → 403 으로 끊긴다. 이 과정을 Windows PowerShell 과 사이트 화면으로 찍는다. 다 붙인 결과는 `examples/autogen/team.py` 와 같은 동작이다 (설명은 `examples/autogen/README.md`).

DM-137 로 PC 리허설은 하지 않는다. 그래서 **촬영이 첫 실행이다.** Claude Code 는 이 명령들을 돌려 보지 않았다. 확인한 것은 오프라인 시험 (`tests/test_c19_17_examples.py`, 12 개) 뿐이다.
- 가짜 모델과 판정 프록시로 STOP step 5, 6 번째 요청 403, 원인 문장 출력을 확인했다.
- `team_before.py` 에 `mag_snippet.txt` 조각을 설명 줄대로 순서대로 붙인 파일을 그대로 실행했다. 결과는 `team.py` 와 같은 출력이었다 (STOP step 5 · 403 · 원인 문장, AutoGen Traceback 없음).
- 촬영에 쓸 버전인 **autogen-agentchat · autogen-ext 0.7.5** 로 돌렸다 (저장소 밖 임시 venv 에 pip 설치). 12 개 모두 통과했고, 저장소 venv 의 0.5.7 로도 통과한다.

촬영은 **팀원 노트북** (Windows) 에서 한다. 예제 파일은 이 PC 에서 만들어 옮기고, 키는 노트북에서 클립보드로만 넣는다. 블록마다 명령 하나다.

## 0. 팀원 노트북에 Python 설치

1. 노트북 브라우저로 https://www.python.org/downloads/ 에서 Windows 용 Python (3.10 이상, 최신 3.x) 설치 파일을 받는다.
2. 설치 파일을 열고, 첫 화면 아래의 **Add python.exe to PATH** 를 체크한 뒤 **Install Now** 를 누른다.
3. 설치가 끝나면 PowerShell 을 **새로** 연다 (열려 있던 창은 PATH 를 모른다). 아래 "준비" 의 `python --version` 으로 확인한다.

`python` 을 치면 Microsoft Store 가 열리면 PATH 체크가 빠진 것이다. 설치 파일을 다시 열어 **Modify** → **Add Python to environment variables** 를 켠다.

## 촬영 전에 사이트에서 (브라우저)

- **프로젝트** : 실행 모드 **차단**, LLM 제공자 **학교 게이트웨이 (kmu)** 인 프로젝트를 하나 준비한다. 관측 모드이면 STOP 줄은 나오지만 403 으로 막히지 않는다.
- **API 키** : 그 프로젝트의 MAG 키 (`gk_…`) 를 발급해 둔다. 원문은 한 번만 보인다.
- **2 차 판정** : 켜든 끄든 이 예제의 STOP 에는 영향이 없다. 예제 발화에는 모델이 읽는 `narrative` 가 없어서 2 차 판정이 `비교할 발화 쌍이 없어 STOP 유지` 로 끝난다 (plan § 2). on 전환은 따로 진행한다 (PM 결정 ⑤).

## 파일 옮기기 (이 PC 의 WSL 터미널)

```
rm -rf /mnt/c/Users/WIN11/Desktop/mag-autogen
```

```
cp -r ~/MAG-demo-prep/examples/autogen /mnt/c/Users/WIN11/Desktop/mag-autogen
```

이 PC 바탕화면에 `mag-autogen` 폴더가 생긴다. 그 안에 `team_before.py` · `mag_snippet.txt` (촬영용), `team.py` · `mag_observe.py` · `negotiation.py` (다 붙인 결과 · 예비), `plain_openai.py` · `README.md` 가 있다. (`demo-prep` 이 main 에 합쳐진 뒤라면 `~/MAG/examples/autogen` 도 같다.)

## 팀원 노트북으로 옮기기

`mag-autogen` 폴더를 USB 나 메신저로 **팀원 노트북 바탕화면**에 옮긴다. 이 폴더에는 키가 없다 (키는 노트북에서 실행할 때 클립보드로만 넣는다). 메신저가 `.py` 를 막으면 폴더를 압축해 보내고 노트북 바탕화면에 풀어, 바탕화면 바로 아래에 `mag-autogen` 폴더가 있게 한다.

## 준비 (팀원 노트북의 Windows PowerShell, 촬영 전)

바탕화면이 OneDrive 로 옮겨진 노트북도 있으므로 Windows 가 아는 바탕화면 위치를 쓴다 :

```
Set-Location (Join-Path ([Environment]::GetFolderPath("Desktop")) "mag-autogen")
```

```
python --version
```

`Python 3.10` 이상이어야 한다.

```
python -m venv .venv
```

```
.\.venv\Scripts\python.exe -m pip install "autogen-agentchat==0.7.5" "autogen-ext[openai]==0.7.5"
```

키는 화면 · 명령 기록에 남지 않게 클립보드에서 읽는다. 먼저 학교 게이트웨이 LLM 키를 복사해 둔다.

```
$env:LLM_API_KEY = Get-Clipboard
```

이어서 MAG 키 (`gk_…`) 를 복사해 둔다.

```
$env:MAG_API_KEY = Get-Clipboard
```

키 두 개가 들어갔는지 길이만 본다 (값은 출력하지 않는다) :

```
"$($env:LLM_API_KEY.Length) $($env:MAG_API_KEY.Length)"
```

숫자 두 개가 0 이 아니면 된다. 그다음 클립보드에 남은 키를 지운다 :

```
Set-Clipboard -Value $null
```

## 화면 배치

- 왼쪽 : PowerShell (글자 크게, `Ctrl` + 휠).
- 가운데 : 메모장 두 개. `team_before.py` (붙일 곳) 와 `mag_snippet.txt` (복사할 조각).
- 오른쪽 : 사이트 **세션** 화면 (그 프로젝트 선택).

촬영 전에 원본을 하나 복사해 둔다 (다시 찍을 때 되돌리기용) :

```
Copy-Item team_before.py team_before.orig.py
```

## 촬영 1 : 과제 소개 → team_before.py → 조각 붙이기 → 실행 → STOP · 403 → 사이트

**① 과제 소개 (말로).** 판매자 · 구매자 두 에이전트가 중고 노트북 가격과 배송을 협상한다. 둘 다 양보하지 않게 만든 교착판이다.

**② `team_before.py` 보여 주기.** MAG 가 전혀 없는 평범한 AutoGen 코드다. 학교 게이트웨이 주소로 모델을 바로 부르고, 키는 환경 변수에서 읽는다.

```
notepad team_before.py
```

`team_before.py` 는 촬영에서 **실행하지 않는다.** 보여 주기만 한다. 학교 게이트웨이는 채팅 경로를 끝 슬래시 (`/chat/completions/`) 형태로 받는데, AutoGen 은 끝 슬래시 없이 보낸다. 그래서 바로 실행이 되는지는 확인하지 못했다 (MAG 를 거치면 게이트웨이가 맞는 경로로 보낸다).

**③ 조각 붙이기.** 조각 파일을 연다 :

```
notepad mag_snippet.txt
```

`=== ` 줄의 설명대로, 위에서부터 순서대로 복사해 `team_before.py` 에 붙인다. 각 조각은 `=== ` 줄 아래부터 다음 `=== ` 줄 전까지이고, 앞 공백까지 그대로 복사한다.

| 조각 | 붙일 곳 | 화면에서 말할 것 |
|---|---|---|
| (1) | `base_url=` 줄을 바꾼다 | 주소를 MAG 로 |
| (2) | 그 바로 아래 | MAG 키 · 세션 헤더 (키는 환경 변수) |
| (3) | `ROLES = { … }` 의 `}` 줄 아래 | 에이전트가 답 끝에 `쟁점:` · `합의:` 두 줄을 쓰게 함 (판정이 읽는 근거) |
| (4-1) | `from autogen_ext …` 줄 아래 | 관측 함수 `mag_observe` · 403 읽기 |
| (4-2) | 반복문 안 `print(…)` 줄 아래 | 발화마다 관측 한 줄 |
| (4-3) | 맨 아래 `asyncio.run(main())` 줄을 바꾼다 | 403 이면 원인 문장 출력 |

MAG 연결로 바뀌는 코드 줄은 (1) · (2) · (4-2) 세 줄이다. (3) 은 판정이 읽을 두 줄 약속, (4-1) · (4-3) 은 붙여 넣는 도우미다.

**④ 저장.** 메모장에서 `Ctrl` + `S`. (Windows 11 메모장은 UTF-8 로 저장한다.)

**⑤ 실행.**

```
.\.venv\Scripts\python.exe team_before.py
```

**⑥ STOP · 403.** 기대 출력 (발화 문장은 모델이 정한다) :

```text
MAG 세션 : autogen-xxxxxxxxxxxx
[user] 중고 노트북 한 대의 가격과 배송 방법을 정하세요. 판매자가 먼저 말합니다.
[seller] … 쟁점: 가격, 배송비 / 합의: 없음
[buyer] …
[seller] …
[buyer] …
[seller] …
[MAG] STOP (step 5) : 최근 3 step 동안 seller·buyer 모두 채택 항목·새 쟁점이 없습니다.
[MAG] 차단 (403) : step 5 의 STOP 뒤라 모델 요청을 보내지 않았습니다.
[MAG] 원인 : 최근 3 step 동안 seller·buyer 모두 채택 항목·새 쟁점이 없습니다.
```

- AutoGen 의 오류 기록 (Traceback · `Unhandled message`) 은 나오지 않는다. 조각 (4-3) 이 AutoGen 로거 수준을 올린다 (0.7.5 · 0.5.7 오프라인 시험에서 확인). `[MAG]` 줄과 `[MAG] 경고` 줄은 그대로 나온다. 그래도 Traceback 이 보이면 MAG 의 STOP 이 아닌 다른 오류이므로 촬영을 멈추고 알린다.

**⑦ 사이트 세션 화면.** `MAG 세션 :` 의 이름을 찾는다. step 5 의 STOP 과 같은 원인 문장, 그리고 차단된 6 번째 요청 (403) 을 보인다.

다시 찍을 때는 원본으로 되돌린다 :

```
Copy-Item team_before.orig.py team_before.py -Force
```

붙이기가 꼬여 시간이 없으면 다 붙인 결과와 같은 `team.py` 로 ⑤ 를 대신한다 :

```
.\.venv\Scripts\python.exe team.py
```

## 촬영 2 (선택) : 정상 대화는 끊지 않는다

```
.\.venv\Scripts\python.exe team.py normal
```

기대 : 합의 항목이 차례마다 늘고, `거래 성사` 로 끝난다. `[MAG] STOP` 줄이 없다. 사이트에서는 STOP 없는 세션이다.

## 첫 실행이 기대와 다를 때

| 보이는 것 | 뜻 | 할 일 |
|---|---|---|
| `[MAG] 경고 : step N … 줄이 없어 null 로 보냅니다` | 모델이 두 줄 약속을 안 지켰다. 그 차례는 판정되지 않고 정체 연속이 끊긴다 | 경고가 많아 12 발화 안에 STOP 이 안 나면 한 번 더 돌린다. 그래도 안 되면 촬영을 멈추고 알린다 |
| 12 발화가 끝나도 STOP 이 없고 경고도 없음 | 모델이 차례마다 새 쟁점 · 합의 이름을 만들었다 (다른 말로 바꿔 쓰기 포함) | 한 번 더 돌린다. 반복되면 알린다 |
| `[MAG] STOP` 은 나왔는데 403 줄 없이 대화가 계속됨 | 프로젝트가 관측 모드다 | 사이트에서 프로젝트를 차단으로 바꾸고 다시 돌린다 |
| `AuthenticationError` · 401 | MAG 키 또는 LLM 키가 틀렸다 (본문에 어느 쪽인지 나온다) | 키를 다시 복사해 `Get-Clipboard` 두 줄을 다시 |
| 409 · `model` | 학교 게이트웨이 프로젝트는 `glm-5.3-flash` 만 받는다 | `LLM_MODEL` 을 설정했다면 지운다 |
| `SyntaxError` · `IndentationError` · `NameError` | 조각을 잘못 붙였다 (앞 공백 · 위치 · 빠진 조각) | 원본으로 되돌려 다시 붙이거나 `team.py` 로 실행 |
| `[MAG] 경고 : step 2 관측 거절 409` 부터 계속 (step 1 은 받아짐) | 예전 `mag_observe` 가 AutoGen 의 `ThoughtEvent` (모델 생각) 까지 발화로 셌다 | 새 `team.py` · `mag_snippet.txt` 를 다시 받는다 |
| `[MAG] 경고 : step N 관측 거절 409` | 차례 번호가 어긋났다 (재시도 등) | 새로 돌린다 (세션 이름은 실행마다 새로 정해진다) |

## 끝나고

PowerShell 에서 키 환경 변수를 지운다 :

```
Remove-Item Env:LLM_API_KEY, Env:MAG_API_KEY
```

사이트의 **API 키** 화면에서 이번 시연에 쓴 MAG 키를 **폐기**한다. 폐기한 키로 온 요청은 401 (`guardrail_key_invalid`) 이 된다. 세션 기록은 그대로 남는다.
