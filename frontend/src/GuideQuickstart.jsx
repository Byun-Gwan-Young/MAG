import { useRef, useState } from "react";
import { ArrowRight, ChevronLeft, Copy } from "lucide-react";
import { Panel } from "./components.jsx";

function CopyCode({ label, code }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setStatus("복사했습니다. 터미널이나 편집기에 붙여넣으세요.");
    } catch {
      setStatus("아래 내용을 선택해 직접 복사하세요.");
    }
  }
  return (
    <div className="quickstart-code">
      <div className="guide-code-toolbar">
        <strong>{label}</strong>
        <button type="button" aria-label={`${label} 복사`} onClick={copy}><Copy size={15} aria-hidden="true" />복사</button>
      </div>
      <pre className="code" tabIndex={0} aria-label={label}><code>{code}</code></pre>
      <div role="status">{status}</div>
    </div>
  );
}

const GUIDE_VIEW_KEY = "mag:guide-view:v1";

function savedGuideView() {
  try {
    return localStorage.getItem(GUIDE_VIEW_KEY) === "summary" ? "summary" : "detailed";
  } catch {
    return "detailed";
  }
}

export default function GuideQuickstart({ origin, example, observe }) {
  const [step, setStep] = useState(0);
  const [view, setView] = useState(savedGuideView);
  const [viewStatus, setViewStatus] = useState("");
  const [platform, setPlatform] = useState("windows");
  const titleRef = useRef(null);
  const windows = platform === "windows";
  const titles = ["준비하기", "프로젝트와 키", "예제 파일 저장", "키 설정과 실행", "응답 확인", "MAG 기록 찾기", "다음부터 요약 보기"];
  const descriptions = ["Python 설치 확인", "연결에 필요한 키 준비", "연결 코드 저장", "설정 후 요청 보내기", "터미널 결과 확인", "대시보드 기록 확인", "가이드 보기 방식 선택"];
  function changeView(next) {
    setView(next);
    setStep(0);
    try {
      localStorage.setItem(GUIDE_VIEW_KEY, next);
      setViewStatus(next === "summary" ? "다음 접속부터 요약 가이드가 열립니다." : "상세 가이드로 변경했습니다. 다음 접속에도 상세 가이드가 열립니다.");
    } catch {
      setViewStatus("브라우저 저장을 사용할 수 없어 이번 화면에서만 적용합니다.");
    }
  }
  function move(next) {
    setStep(next);
    titleRef.current?.focus();
  }
  const setup = windows ? String.raw`$env:MAG_API_KEY = "내 MAG 키로 바꾸세요"
$env:LLM_API_KEY = "내 OpenAI API 키로 바꾸세요"
$env:LLM_MODEL = "gpt-4o-mini"` : `export MAG_API_KEY="내 MAG 키로 바꾸세요"
export LLM_API_KEY="내 OpenAI API 키로 바꾸세요"
export LLM_MODEL="gpt-4o-mini"`;
  const folder = windows ? String.raw`New-Item -ItemType Directory -Force "$env:USERPROFILE\mag-test" | Out-Null
Set-Location "$env:USERPROFILE\mag-test"
notepad mag_example.py` : `mkdir -p ~/mag-test
cd ~/mag-test
nano mag_example.py`;
  const install = windows ? String.raw`python -m venv .venv
.\.venv\Scripts\python.exe -m pip install openai` : `python3 -m venv .venv
.venv/bin/python -m pip install openai`;
  const run = windows ? String.raw`.\.venv\Scripts\python.exe .\mag_example.py` : `.venv/bin/python mag_example.py`;
  if (view === "summary") return (
    <Panel className="guide-summary-panel" title="MAG 연결 요약" subtitle="연결을 준비했다면, 필요한 설정과 코드만 빠르게 확인하세요."
      action={<button type="button" onClick={() => changeView("detailed")}>상세 가이드 보기 <ArrowRight size={15} aria-hidden="true" /></button>}>
      <div className="quickstart">
        {viewStatus && <p role="status">{viewStatus}</p>}
        <div className="guide-summary-layout">
        <aside className="guide-reference"><h3>연결 설정</h3>
        <dl className="key-values guide-values">
          <div><dt>호출 주소</dt><dd><code>{origin}/v1</code></dd></div>
          <div><dt>MAG 프로젝트 키</dt><dd><code>X-Guardrail-Key</code> 요청 헤더</dd></div>
          <div><dt>모델 제공자 키</dt><dd><code>api_key</code>에 설정 · 예제에서는 <code>LLM_API_KEY</code> 환경 변수 사용</dd></div>
          <div><dt>작업별 세션 ID</dt><dd><code>X-Guardrail-Session</code> 요청 헤더 · 같은 작업 동안 같은 값 사용</dd></div>
        </dl>
        <p className="muted">프로젝트에서 선택한 AI 제공자의 키와 모델 ID를 사용하세요.</p>
        </aside>
        <div>
        <CopyCode label="MAG 연결 코드" code={example} />
        </div></div>
        <p>출력된 세션 ID는 <a href={`${origin}/#projects`} target="_blank" rel="noreferrer">프로젝트 세션</a>에서 찾을 수 있습니다.</p>
        <h3>판정 받기 : 관측 보내기</h3>
        <p>모델 요청만 보내면 기록만 남고 STOP 은 나지 않습니다. 에이전트가 한 번 말할 때마다 같은 세션으로 관측을 보내세요. <code>termination_context</code> 가 없으면 판정되지 않습니다.</p>
        {observe && <CopyCode label="관측 함수" code={observe} />}
        <p>AutoGen 전체 예제 (발화 끝 두 줄 <code>쟁점:</code> · <code>합의:</code> 읽기, 403 처리) 는 저장소의 <code>examples/autogen</code> 에 있습니다. 다른 관측 값은 <a href="#system">시스템 구조의 연결 계약</a>에서 확인하세요.</p>
        <p className="muted">이 브라우저에서 보기 설정을 기억합니다. 사이트 데이터를 삭제하면 상세 가이드가 다시 열립니다.</p>
      </div>
    </Panel>
  );
  return (
    <Panel className="guide-detail-panel" title="OpenAI로 MAG 연결하기" subtitle="내 컴퓨터에서 요청을 보내고, MAG에 남은 기록까지 확인합니다.">
      <div className="quickstart">
        {viewStatus && <p role="status">{viewStatus}</p>}
        <div className="guide-topline"><div><strong>사용할 운영체제</strong><p className="muted">선택한 운영체제에 맞춰 명령어가 바뀝니다.</p></div>
        <div className="guide-platforms" role="group" aria-label="내 컴퓨터 운영체제">
          <button type="button" aria-pressed={windows} onClick={() => setPlatform("windows")}>Windows</button>
          <button type="button" aria-pressed={!windows} onClick={() => setPlatform("mac")}>macOS</button>
        </div></div>
        <div className="guide-workspace">
        <div className="quickstart-nav" role="navigation" aria-label="처음 연결 단계">
          <p className="guide-nav-label">연결 순서 <span>총 7단계</span></p>
          {titles.map((title, index) => (
            <button key={title} type="button" aria-current={step === index ? "step" : undefined} onClick={() => move(index)}>
              <span className="guide-step-number">{index + 1}</span><span><strong>{title}</strong><small>{descriptions[index]}</small></span>
            </button>
          ))}
        </div>
        <div className="guide-step-body">
        <div className="guide-step-heading"><span className="guide-step-count">전체 {titles.length}단계 중 {step + 1}단계</span><span className="muted">{windows ? "Windows PowerShell" : "macOS 터미널"}</span></div>
        <h3 ref={titleRef} tabIndex={-1}>{titles[step]}</h3>
        {step === 0 && <>
          <p>먼저 내 컴퓨터에서 Python을 실행할 수 있는지 확인합니다.</p>
          <p className="guide-context">이후 단계에는 MAG 프로젝트 키와 OpenAI API 키가 필요합니다. 키는 본인 컴퓨터의 터미널에 입력합니다. OpenAI API 요금은 ChatGPT 구독과 별도입니다.</p>
          <ol>
            <li>{windows ? "시작 메뉴에서 Windows PowerShell을 여세요." : "Spotlight에서 터미널을 검색해 여세요."}</li>
            <li>아래 명령을 복사해 붙여넣고 Enter를 누르세요.</li>
          </ol>
          <CopyCode key={platform} label="Python 확인 명령" code={windows ? "python --version" : "python3 --version"} />
          <div className="notice guide-result"><strong>확인할 결과</strong><p><code>Python 3.12</code>처럼 버전 번호가 보이면 다음 단계로 이동하세요.</p></div>
          <details><summary>명령을 찾을 수 없거나 Microsoft Store가 열려요</summary><p><a href="https://www.python.org/downloads/" target="_blank" rel="noreferrer">Python 공식 사이트</a>에서 운영체제에 맞는 Python을 설치하세요. Windows 설치 옵션에 Add Python to PATH가 있으면 선택하고, 터미널을 새로 열어 다시 확인하세요.</p></details>
        </>}
        {step === 1 && <>
          <p>MAG 프로젝트 키와 모델 제공자 키는 서로 다릅니다. MAG는 모델 제공자 키를 저장하지 않고 요청할 때 전달합니다.</p>
          <ol>
            <li><a href={`${origin}/#projects`} target="_blank" rel="noreferrer">운영 MAG의 프로젝트 화면 열기 <ArrowRight size={13} aria-hidden="true" /></a>에서 Google 로그인을 하세요.</li>
            <li>프로젝트 이름을 입력하고 실행 모드는 <strong>관측</strong>, LLM 제공자는 <strong>OpenAI (GPT)</strong>로 선택해 프로젝트를 만드세요.</li>
            <li><a href={`${origin}/#keys`} target="_blank" rel="noreferrer">API 키 관리 열기</a>에서 그 프로젝트를 선택해 키를 발급하고 보관하세요. 이것이 <code>MAG_API_KEY</code>입니다.</li>
            <li><a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">OpenAI API 키 페이지</a>에서 사용할 API 키를 준비하세요. 이것이 <code>LLM_API_KEY</code>입니다. 해당 API 계정의 결제 설정과 모델 접근 권한도 확인하세요.</li>
          </ol>
          <div className="notice guide-result"><strong>확인할 결과</strong><p>OpenAI로 설정한 MAG 프로젝트와, 서로 다른 키 두 개가 준비됐나요? 다음 단계에서 파일을 만듭니다.</p></div>
        </>}
        {step === 2 && <>
          <p>앞에서 연 터미널에서 아래 명령을 실행하면 사용자 폴더에 <code>mag-test</code> 폴더를 만들고 코드 편집기를 엽니다.</p>
          <CopyCode key={platform} label="작업 폴더와 파일 열기" code={folder} />
          <p>아래 Python 예제를 복사해 {windows ? "메모장" : "nano 편집기"}에 붙여넣으세요.</p>
          <CopyCode label="Python 예제" code={example} />
          {windows ? <p>메모장에서 Ctrl+Shift+S를 누르고 파일 형식을 <strong>모든 파일</strong>로 선택하세요. 파일 이름을 <code>"mag_example.py"</code>처럼 따옴표를 포함해 입력하고 현재 mag-test 폴더에 저장한 뒤 메모장을 닫으세요.</p> : <p>nano에서 Control+O, Enter로 저장하고 Control+X로 편집기를 닫으세요.</p>}
          <CopyCode key={`list-${platform}`} label="파일 이름 확인" code={windows ? "Get-ChildItem -Name" : "ls"} />
          <div className="notice guide-result"><strong>확인할 결과</strong><p>목록에 정확히 mag_example.py가 보여야 합니다.</p></div>
        </>}
        {step === 3 && <>
          <p>같은 터미널에서 진행하세요. 아래 따옴표 안의 두 안내 문구를 준비한 키로 바꿔 입력하세요. <code>gpt-4o-mini</code>는 이번 예제에서 사용할 모델 이름입니다.</p>
          <CopyCode key={`keys-${platform}`} label="키와 모델 설정 명령" code={setup} />
          <p>다음 두 줄은 이 폴더에 Python 실행 환경과 OpenAI 패키지를 준비합니다. 설치 메시지가 끝날 때까지 기다리세요.</p>
          <CopyCode key={`install-${platform}`} label="실행 환경 준비 명령" code={install} />
          <p>아래 명령은 MAG를 거쳐 OpenAI에 실제 요청 한 번을 보냅니다. OpenAI API 사용량이 발생합니다.</p>
          <CopyCode key={`run-${platform}`} label="예제 실행 명령" code={run} />
          <div className="notice guide-result"><strong>확인할 결과</strong><p>설치 중 Successfully installed가 표시되고, 실행 후에는 모델 답변과 MAG 세션 ID가 나옵니다.</p></div>
        </>}
        {step === 4 && <>
          <p>터미널에서 다음과 비슷한 결과를 찾으세요. 답변 문장과 ID는 실행할 때마다 달라집니다.</p>
          <pre className="code"><code>{`연결 확인\nMAG 세션 ID: 12345678-1234-1234-1234-123456789abc`}</code></pre>
          <p><strong>MAG 세션 ID 뒤의 값을 복사</strong>하세요. 다음 단계에서 이 요청의 기록을 찾을 때 사용합니다.</p>
          <details><summary>파일을 찾을 수 없다고 나와요</summary><p>3단계로 돌아가 파일 이름과 저장한 폴더를 확인하세요. Python 파일과 터미널의 현재 폴더가 같아야 합니다.</p></details>
          <details><summary>KeyError: MAG_API_KEY 또는 LLM_API_KEY가 나와요</summary><p>4단계의 키 설정 명령을 실행한 터미널에서 다시 실행하세요. 터미널을 새로 열면 키를 다시 설정해야 합니다.</p></details>
          <details><summary>401, 403, 429 오류가 나와요</summary><p>401·403이면 오류 본문에서 MAG 키와 OpenAI 키 중 어느 인증이 거절됐는지 확인하세요. 프로젝트의 제공자 설정도 OpenAI인지 살펴보세요. 429이면 오류 본문을 확인해 OpenAI의 사용 한도·잔액·요청 속도 제한 중 해당 원인을 해결하세요.</p></details>
        </>}
        {step === 5 && <>
          <ol>
            <li><a href={`${origin}/#projects`} target="_blank" rel="noreferrer">운영 MAG의 프로젝트 화면</a>을 여세요.</li>
            <li>MAG 키를 발급한 계정으로 로그인하고, 같은 프로젝트를 선택하세요.</li>
            <li>아래로 내려 <strong>프로젝트 세션</strong> 표에서 복사한 MAG 세션 ID를 찾으세요.</li>
            <li>세션 ID를 누르면 해당 실행의 상세 기록이 열립니다.</li>
          </ol>
          <div className="notice guide-result"><strong>확인할 결과</strong><p>터미널과 MAG 화면에 같은 세션 ID가 보이면 요청 기록까지 확인한 것입니다.</p></div>
          <details><summary>목록에 기록이 안 보여요</summary><p>운영 사이트인지, 키를 발급한 프로젝트와 로그인 계정이 같은지 확인하세요. 새로고침 후 프로젝트를 다시 선택하세요. 목록은 여러 페이지일 수 있습니다. 로컬의 데모 미리보기는 저장된 실험만 보여줍니다.</p></details>
          <h4>다음으로, 가드레일 판정 연결하기</h4>
          <p>여기까지는 모델 요청 한 번의 연결 확인입니다. 모델 요청만 보내면 기록만 남고 STOP 은 나지 않습니다. 교착 판정을 받으려면 에이전트가 한 번 말할 때마다 같은 세션으로 관측을 보내세요. <code>termination_context</code> 가 없으면 판정되지 않습니다.</p>
          {observe && <CopyCode label="관측 함수" code={observe} />}
          <p>AutoGen 전체 예제는 저장소의 <code>examples/autogen</code> 에 있습니다. 다른 관측 값은 <a href="#system">시스템 구조의 연결 계약</a>에서 확인하세요.</p>
        </>}
        {step === 6 && <>
          <p>연결 방법이 익숙해졌다면 다음부터는 핵심 설정과 코드만 확인하세요.</p>
          <button type="button" className="primary" onClick={() => changeView("summary")}>다음부터 요약 보기 <ArrowRight size={15} aria-hidden="true" /></button>
          <div className="notice">선택하면 지금 요약 가이드로 전환되고, 같은 브라우저·같은 사이트에 다시 접속해도 요약 가이드가 먼저 열립니다.</div>
          <p>요약 화면의 <strong>상세 가이드 보기</strong>를 누르면 단계별 설명으로 돌아옵니다. 그다음 접속에도 상세 가이드가 열리며, 원할 때 다시 요약 보기를 선택할 수 있습니다.</p>
          <p className="muted">기억하는 것은 가이드의 보기 방식입니다. 사이트 데이터를 지우거나 다른 브라우저·컴퓨터로 접속하면 처음처럼 상세 안내가 열립니다.</p>
        </>}
        <div className="quickstart-actions">
          <button type="button" disabled={step === 0} onClick={() => move(step - 1)}><ChevronLeft size={15} aria-hidden="true" />이전</button>
          {step < titles.length - 1 && <button type="button" className="primary" onClick={() => move(step + 1)}>다음 · {titles[step + 1]}<ArrowRight size={15} aria-hidden="true" /></button>}
        </div>
        <p className="muted guide-footer-note">단계 이동은 안내를 넘깁니다. 실행 결과는 터미널과 MAG에서 확인하세요.</p>
        </div></div>
      </div>
    </Panel>
  );
}
