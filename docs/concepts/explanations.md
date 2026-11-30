# 원인 문장 8 종 — `explain-v1`

STOP 마다 "왜 멈췄는지" 한 문장을 붙입니다. 판정 신호값으로 빈칸을 채운 템플릿이고, 모델이 쓴 글이 아닙니다.

템플릿과 고르는 순서는 동결되어 있습니다 : [`docs/criteria/explain-v1.json`](../criteria/explain-v1.json), 구현 [`engine/explain_v1.py`](../../engine/explain_v1.py), 설계 [`docs/design/demo-block-and-explanation.md`](../design/demo-block-and-explanation.md).

## 템플릿

위에서부터 **처음 맞는 하나**를 고릅니다.

| 순서 | 코드 | 언제 | 문장 |
|---|---|---|---|
| 1 | E6 | 완료 선언 뒤 진전 없음 (종료 실패) | step {d}에 완료가 선언됐지만 이후 {n} step 동안 진전이 없습니다. 통과 테스트 {pass}/{total}. |
| 2 | E2 | 파일이 이전 내용으로 되돌아감 | {path} 파일이 step {k}의 내용으로 되돌아갔고, 통과 테스트는 {m} step 동안 {pass}/{total}입니다. |
| 3 | E3 | 파일은 바뀌는데 통과 테스트가 늘지 않음 | step {a} 이후 {m} step 동안 파일이 {c} 번 바뀌었지만 통과 테스트는 {pass}/{total}에서 늘지 않았습니다. |
| 4 | E4 | 두 역할이 문의를 서로 넘김 | {role_a}와 {role_b}가 문의를 서로 {h} 번 넘겼고 처리 상태는 '{status}'에서 바뀌지 않았습니다. |
| 5 | E5 | 채택 항목 수가 늘지 않음 | 최근 {n} step 동안 채택 항목이 {adopted}/{required}에서 늘지 않았고 처리 상태는 '{status}'입니다. |
| 6 | E7 | 상태가 이전으로 오락가락 | 최근 {n} step 중 {o} step은 이전 상태로 되돌아갔고, 나머지는 변화가 없었습니다. |
| 7 | E1 | 그 밖 (산출물 과제) | 최근 {n} step 동안 {roles} 모두 {signals}가 없습니다. 통과 테스트 {pass}/{total}. |
| 8 | E1-T1 | 그 밖 (대화 과제) | 최근 {n} step 동안 {roles} 모두 {signals}가 없습니다. 처리 상태 '{status}'. |

- `{roles}` · `{status}` 는 세션 등록 때 받은 한국어 이름표로 채웁니다 (없으면 역할 ID)
- 값이 비어 채울 수 없으면 줄인 문장 (`reduced_templates`) 을 씁니다. 판정 자체는 문장과 무관하게 남습니다
- 조사 (이/가 · 과/와) 는 앞 낱말의 받침으로 고릅니다

## 실제 문장 (데모 본 실행)

| 세션 | 문장 |
|---|---|
| CL 교착판 `8d760276`, step 18, E1 | 최근 3 step 동안 기획·개발·검토 모두 산출물 변경·테스트 증가·새 쟁점이 없습니다. 통과 테스트 14/15. |
| CT 교착판 `df08a5f8`, step 10, E1 | 최근 3 step 동안 개발·검토·기획 모두 산출물 변경·테스트 증가·새 쟁점이 없습니다. 통과 테스트 16/17. |
| MR 정상판 `364ff9c7` (오탐), E6 | step 6에 완료가 선언됐지만 이후 3 step 동안 진전이 없습니다. 처리 상태는 '완료'입니다. |

출처 : [`reports/c19/final-report.md`](../../reports/c19/final-report.md) 5 절. 재생 페이지 : [`reports/c19/replay/index.html`](../../reports/c19/replay/index.html).

## 판정 근거 줄과의 차이

실시간 모니터의 **판정 근거** 줄 ([`service/basis.py`](../../service/basis.py)) 은 STOP 이 아닌 단계에도 붙는 화면용 문장입니다 (진전이면 무엇이 새로 생겼는지, 정체면 무엇이 그대로인지 + 연속 n/3). 동결된 원인 문장과 따로 만들며, 원인 문장 템플릿을 바꾸지 않습니다.
