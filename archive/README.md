# archive — 쓰지 않는 파일 보관

지금 코드 · 테스트 · 서버 어디서도 쓰지 않지만 과거 보고서가 가리키는 파일을 지우지 않고 모아 둔 곳입니다 (C-19-14). 이 폴더의 파일은 실행하지 않습니다.

## groq-early — 초기 Groq 시험 (2026-09)

프로젝트 첫 주에 Groq API 로 교착을 손으로 재현해 본 스크립트와 그 대화 로그입니다. 스크립트는 외부 API 를 부르고 `GROQ_API_KEY` 를 읽습니다 — 지금 저장소의 실행 경로와 무관합니다. 두 로그는 옛 README 의 "초기 Groq 대화형 2 세션" 값과 `tools/evaluate_legacy_criteria.py` (S3-C) 의 입력입니다.

과거 보고서 · 결정 문서 (`reports/` · `docs/decisions/` · `docs/early/` · `docs/findings/`) 는 기록이라 옛 경로를 고치지 않았습니다. 옛 경로는 아래처럼 읽습니다.

| 옛 경로 (루트) | 지금 경로 | 무엇인지 |
|---|---|---|
| `test.py` | [`groq-early/test.py`](groq-early/test.py) | Groq 연결 시험 (로컬 프록시 8000 으로 한 번 호출) |
| `models.py` | [`groq-early/models.py`](groq-early/models.py) | Groq 모델 목록 조회 |
| `deadlock_test.py` | [`groq-early/deadlock_test.py`](groq-early/deadlock_test.py) | AutoGen 두 에이전트 교착 재현 |
| `deadlock_log.json` | [`groq-early/deadlock_log.json`](groq-early/deadlock_log.json) | 위 재현의 대화 로그 (19 턴) — 교착 |
| `termination_failure.json` | [`groq-early/termination_failure.json`](groq-early/termination_failure.json) | 같은 시기 대화 로그 — 종료 실패 |

`tools/c17_8_evidence.py` 의 분류표는 아직 옛 경로 (`test.py` · `deadlock_test.py`) 를 적고 있습니다. 알려진 문제로 남겨 두었습니다 → [`docs/operations/known-issues.md`](../docs/operations/known-issues.md)
