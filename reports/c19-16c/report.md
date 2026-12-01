# C-19-16c 보고 — 설정 › 프로젝트 · 누적 토큰 선 그래프 (DM-139)

브랜치 `ui-tweaks` (별도 worktree `~/MAG-ui-tweaks`, origin/main `f7994df` 에서 시작). **`frontend/` 와 이 보고 폴더만** 바꿨다. API · DB · 판정 · 동결 파일 그대로. main 에 합치지 않음.

```
[C-19-16c 보고]
1. 한 일
   - 7150912 파트 1 : 설정 › 프로젝트
     frontend/src/App.jsx — 왼쪽 메뉴 설정 묶음이 "프로젝트 · 판정 정책 · 연동 · SDK · API 키". 프로젝트는 지금의
     프로젝트 관리 화면 (만들기 · 이름 · 실행 모드 · LLM 제공자 · 발화 기록 · 삭제) 을 그대로 연다. 화면 제목은 "프로젝트".
     왼쪽 위 프로젝트 전환 단추는 그대로, 목록 끝이 "프로젝트 관리" 링크 (데모 기록 링크 뒤로 옮김).
   - 8bcf02b 파트 2 : 누적 토큰 선 그래프
     frontend/src/model.js tokenSeries — 차례마다 API 의 cumulative_tokens (입력 + 출력, 받은 값 그대로), 측정 안 된
       차례에서 선 끊김, STOP 차례, 403 차례 (연속이면 글자는 첫 차례에만), 진전 없음 (stagnant · oscillating, STOP
       차례 포함) 연속 구간, 첫 STOP 뒤 점 표시.
     frontend/src/pages.jsx TokenChart — 세션 상세 (sessions.jsx Trace) 와 실시간 세션 패널 (pages.jsx SessionViewer)
       이 같이 쓰는 컴포넌트를 막대 → SVG 선 그래프로. 가로축 차례 · 세로축 누적 토큰, 진전 없는 구간 #FFF7ED 바탕
       (개요 누적 진전 그래프와 같은 표현), STOP 차례에 세로 점선 + "STOP" (#C2410C), 403 차례에 네모 + "403",
       첫 STOP 뒤 선은 회색. SVG 너비를 상자 너비에 맞춰 (ResizeObserver) 휴대폰에서도 글자 10 · 11 px 유지.
       측정된 차례가 1 개 이하면 "차례가 2 개 이상이면 그래프가 나옵니다."
     frontend/src/styles.css — 막대 스타일 빼고 선 그래프 스타일 (색은 기존 STOP 변수).
     테스트 : frontend/tests/token-chart.test.js (새), frontend/tests/browser/ui-tweaks.spec.js (새),
       frontend/tests/browser/frontend.spec.js (메뉴 목록 · #projects 제목 · 막대 대신 선 확인).
   - (이 커밋) reports/c19-16c/report.md, reports/c19-16c/screens/ (12 장, 1440 · 390)

2. 하지 않은 일
   - 역할별 색 구분 (DM-139 ② "선택") : 넣지 않음. 선 하나 + STOP 강조 하나가 01 시안의 "강조색 하나" 규칙에 맞고,
     역할 색을 넣으면 주황 외 색이 늘어난다. 필요하면 6 번.
   - 새 주소 (#settings/projects 등) 를 만들지 않았다. 프로젝트 화면은 원래 주소 #projects 그대로 설정 메뉴에 들어갔다.
     그래서 "옛 해시 링크 넘기기" 는 따로 할 일이 없다 — 연동 가이드 (GuideQuickstart.jsx 의 ${origin}/#projects 3 곳),
     개요 · 세션 · API 키 빈 상태의 "프로젝트 만들기", 판정 정책의 "프로젝트 관리" 단추가 모두 그대로 새 자리에 닿는다.
     메뉴에서 "프로젝트" 가 선택 표시 (aria-current) 된다.
   - 개요 빈 상태 문구는 고치지 않았다 — 이미 "프로젝트 만들기" 가 #projects 로 연결돼 있다 (테스트로 확인).
   - API · DB · 판정 · 동결 파일 · 패키지 : 변경 없음. 새 차트 라이브러리 없음.

3. 결과
   - 묶음 (vite build, 같은 PC) : JS 345.45 kB (gzip 107.07) → 349.91 kB (gzip 108.88), CSS 116.55 → 116.32 kB.
     dist 안 CDN 주소 (https://cdn. · fonts.) 검색 0 건.
   - 서버 묶음 검사 : python -B deploy/aws/bundle.py build --ref HEAD
     commit 8bcf02b1a75f files 1077 bundle bytes 5555992 problems [] (frontend 136 파일, 기준 세션 67)
   - 휴대폰 폭 390 가로 넘침 : 0 (새 스펙이 모든 캡처 화면에서 scrollWidth ≤ innerWidth + 1 확인)
   - 화면 캡처 reports/c19-16c/screens/ :
       settings-projects            설정 › 프로젝트 (프로젝트 선택 상태 : 모드 · 제공자 · 발화 기록 · 삭제)
       switcher-projects-link       왼쪽 위 전환 목록, 끝이 "프로젝트 관리"
       overview-no-project          프로젝트 없을 때 개요 빈 상태 (→ 프로젝트 만들기)
       trace-token-line             실시간 세션 상세 : 진전 없음 5~7, STOP 7, 403 8 · 9
       trace-token-line-one-step    차례 1 개 : 안내 문구
       preview-trace-token-line     저장된 데모 교착판 (DEMO-CL-stall-v1) : 진전 없음 8~10, STOP 10, 403 11
     (Playwright 가 PNG 로 찍고, 같은 Chromium 캔버스로 WebP 변환 — C-19-16b 와 같은 형식)

4. 테스트
   - 프론트 단위 : cd frontend && npm test → 31 실행 · 31 통과 · 실패 0 (새 4)
   - 빌드 : npm run build → 통과
   - Playwright : BROWSER_CHANNEL=chromium npx playwright test (이 PC 는 Edge 없음, ~/.local 의 Chromium 라이브러리로)
     → 19 실행 · 19 통과 · 실패 0 (새 4 : 메뉴 · 빈 상태 · 선 그래프 · 데모 세션)
   - 전체 오프라인 : python tools/run_offline_tests.py --baseline tests/fixtures/p0-3-mechanism-test-ids.json
     → 1456 실행 · 1432 통과 · 실패 0 · 오류 0 · 건너뜀 24, 기준 202/202, 네트워크 시도 0
   - 동결 : python tools/final_freeze.py check → differences []
   - 초안 PR CI : PR 본문에 결과

5. 얽힘
   - C-19-16 (01 시안 디자인 값) : 색은 기존 변수 (--stop · --stop-soft · --stop-line) 와 시안 값만, theme.test.js 의
     "주황은 STOP 색에만" 검사 통과.
   - C-19-9b 의 "누적 토큰 막대" 테스트는 선 그래프 확인으로 바꿨다 (STOP · 403 · 회색 구간). 표의 이번 · 누적 토큰
     열은 그대로.
   - C-19-17 촬영 : 세션 상세 화면에 이 그래프가 나온다 — 교착판이면 진전 없음 바탕 위로 토큰이 계속 오르다 STOP
     점선에서 평평해진다 (차단 모드).
   - C-19-18 (second-stage-text) 와 겹치는 파일 없음 (그쪽은 service/).

6. PM 결정 필요
   - (가) 역할별 색 구분을 넣을지 : 넣으면 점 색만 역할별 (회색 계열 3 단계), 선은 하나 — 기본 제안은 넣지 않음.
   - (나) 프로젝트 화면 주소를 #projects 그대로 둘지 (제안) / #settings/projects 같은 새 주소 + 옛 주소 넘기기로 바꿀지.

7. 다음 단계 제안 — 진행하지 않음
   - PR CI 초록 확인 뒤 PM 이 합치고 배포, 서버 화면에서 세션 상세 그래프 · 설정 › 프로젝트 확인.
```
