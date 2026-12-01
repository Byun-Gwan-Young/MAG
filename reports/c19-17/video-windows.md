# C-19-17 시연 영상 : Windows 에서 AutoGen 예제로 STOP 보이기

평범한 AutoGen 코드에 MAG 를 세 줄로 붙이고, 교착 대화가 STOP → 403 으로 끊기는 것을 Windows PowerShell 과 사이트 화면으로 찍는다. 예제 : `examples/autogen/team.py` (설명은 `examples/autogen/README.md`).

DM-137 로 PC 리허설은 하지 않는다. 그래서 **촬영이 첫 실행이다.** Claude Code 는 이 명령들을 돌려 보지 않았다. 확인한 것은 오프라인 시험 (`tests/test_c19_17_examples.py`, 9 개) 뿐이다.
- 가짜 모델과 판정 프록시로 STOP step 5, 6 번째 요청 403, 원인 문장 출력을 확인했다.
- 촬영에 쓸 버전인 **autogen-agentchat · autogen-ext 0.7.5** 로 돌렸다. 저장소 밖 임시 venv 에 pip 로 설치했고, 9 개 모두 통과했다. 예제는 고칠 것이 없었다. 저장소 venv 의 0.5.7 로도 통과한다.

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

이 PC 바탕화면에 `mag-autogen` 폴더가 생기고, 그 안에 `team.py` · `plain_openai.py` · `mag_observe.py` · `negotiation.py` · `README.md` 가 있다. (`demo-prep` 이 main 에 합쳐진 뒤라면 `~/MAG/examples/autogen` 도 같다.)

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
- 오른쪽 : 사이트 **세션** 화면 (그 프로젝트 선택). 실행 뒤 새 세션 `autogen-…` 을 연다.
- 코드 설명 장면 : 메모장이나 VS Code 로 `team.py` 를 열어 `MAG ①` · `MAG ②` · `MAG ③` 주석이 붙은 세 줄과 `SIGNAL_RULE` 을 보인다.

## 촬영 1 : 교착 대화 → STOP → 403

```
.\.venv\Scripts\python.exe team.py
```

기대 출력 (발화 문장은 모델이 정한다) :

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

- `[MAG]` 줄 앞에 AutoGen 의 오류 기록이 나온다 (0.7.5 시험에서 확인). `Error processing publish message for buyer_…` 와 `openai.PermissionDeniedError: Error code: 403 - {… 'guardrail_stop' …}` 가 담긴 Traceback, 그리고 `ValueError: Unhandled message in agent container …` 이다. AutoGen 이 403 을 받고 팀을 멈추며 남기는 것이므로 그대로 둔다. 키는 들어 있지 않다.
- 사이트 세션 화면에서 `MAG 세션 :` 의 이름을 찾는다. step 5 의 STOP 과 같은 원인 문장, 그리고 차단된 6 번째 요청 (403) 을 보인다.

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
| `[MAG] 경고 : step N 관측 거절 409` | 차례 번호가 어긋났다 (재시도 등) | 새로 돌린다 (세션 이름은 실행마다 새로 정해진다) |

## 끝나고

PowerShell 에서 키 환경 변수를 지운다 :

```
Remove-Item Env:LLM_API_KEY, Env:MAG_API_KEY
```

사이트의 **API 키** 화면에서 이번 시연에 쓴 MAG 키를 **폐기**한다. 폐기한 키로 온 요청은 401 (`guardrail_key_invalid`) 이 된다. 세션 기록은 그대로 남는다.
