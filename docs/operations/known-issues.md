# 알려진 문제

알고 있지만 일부러 고치지 않은 문제와 그 이유를 적습니다. 서비스 동작에 영향을 주는 것은 없습니다.

## 1. `tools/c17_8_evidence.py` 의 `gpt_oss_evidence()` 가 실패한다

- **증상** : `gpt_oss_evidence()` 를 부르면 `StopIteration` 으로 멈춘다. 저장소에서 `gpt-oss` 가 나오는 파일을 `git grep` 으로 모아 분류표 (`CLASSES`) 에 맞추는데, 분류표에 없는 경로가 생겼기 때문이다. C-19-14 시작 때 (`d0e1a21`) 이미 `tools/c18_1_evidence.py` · `tools/gateway_prices.py` 에서 실패했다
- **C-19-14 에서 더해진 것** : 분류표가 적은 `test.py` · `deadlock_test.py` 는 [`archive/groq-early/`](../../archive/groq-early/) 로 옮겨졌다. 분류표는 옛 경로 그대로다
- **영향** : 없음. C-17-8 (데모 모델 교체) 때 증거를 한 번 만들던 기록용 도구이고, 테스트 (`tests/test_c17_8_part2.py`) 는 같은 파일의 `model_evidence()` 만 부른다. CI · 서버 · 판정과 무관
- **고치지 않은 이유** : PM 결정 (C-19-14 파트 0) — 과거 단위의 증거 도구라 기록으로 둔다. 다시 써야 할 일이 생기면 `CLASSES` 에 빠진 경로를 더하거나 `classify` 에 기본 분류를 둔다

## 2. 게이트웨이를 재시작하면 진행 중이던 세션을 이어 갈 수 없다

- 판정 상태 (연속 횟수) 가 게이트웨이 프로세스 메모리에 있다. 배포 때는 옛 칸이 세션이 끝날 때까지 남아 이어 받지만 ([CI/CD](cicd.md)), 프로세스가 죽거나 서버가 재시작되면 그 세션 키로 오는 요청은 409 `session_recorded_before_restart` 를 받는다. 새 세션 키로 시작한다
- 근거 : `service/gateway.py` 머리말 "Limits"

## 3. 로그인 세션은 배포 뒤 한 번 풀린다

- 로그인 세션이 백엔드 메모리에 있어, 배포로 백엔드 칸이 바뀌면 다시 로그인해야 한다 (PM 11/17 : 감수). API 키로 부르는 게이트웨이 경로는 영향 없음

## 4. `deploy/aws/ci-setup.sh trust-policy` 가 옛 OIDC `sub` 형식을 만든다

- GitHub OIDC 토큰의 `sub` 는 이 저장소에서 고유 번호 형식 (`repo:<소유자>@<번호>/<저장소>@<번호>:environment:production`) 이다. `trust-policy` 는 아직 `repo:<소유자>/<저장소>:environment:production` 을 만든다 (DM-124 ③)
- **영향** : 지금 서버 배포는 정상 — PM 이 콘솔에서 역할 신뢰 정책을 고유 번호 형식으로 고쳐 두었다. 역할을 **새로 만들 때만** 이 출력을 그대로 쓰면 배포가 OIDC 단계에서 실패한다
- **고치지 않은 이유** : C-19-14 는 동작을 바꾸지 않는 정리 단위다. 출력이 바뀌는 수정이라 따로 한다
