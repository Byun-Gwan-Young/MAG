import { useEffect, useRef, useState } from "react";
import {
  Activity,
  BookOpen,
  ChevronsUpDown,
  KeyRound,
  Layers,
  Link2,
  ListTree,
  Menu,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { request } from "./api.js";
import { fromApi, pickProject } from "./model.js";
import { ErrorBox, Loading, useResource } from "./components.jsx";
import {
  Compare,
  Guide,
  LivePage,
  Projects,
  Account,
  KeysPage,
  Statistics,
  SystemPage,
} from "./pages.jsx";
import {
  Overview,
  Alerts,
  Policy,
  Integration,
  Docs,
  DemoMetrics,
} from "./screens.jsx";
import { PageHead, Sessions, Records, Trace } from "./sessions.jsx";
import Login from "./Login.jsx";
import logo from "./assets/logo.svg";

// C-19-16 (DM-128 ②) : 모니터링 (개요 · 세션 · 실시간 · 알림) / 설정 (프로젝트 · 판정 정책 · 연동 · SDK · API 키) / 문서.
// C-19-16c (DM-139 ①) : 프로젝트 관리 (만들기 · 이름 · 모드 · 제공자 · 삭제) is 설정 › 프로젝트, at the address it
// always had (#projects), so the links already out there (guides, empty states) land on it unchanged.
const TEAM = "7비트";
const DEMO = "demo";
const VIEW_KEY = "mag:view:v1";
const monitoring = [
  ["overview", "개요", Activity],
  ["sessions", "세션", ListTree],
  ["live", "실시간", ShieldCheck],
  ["alerts", "알림", ShieldAlert],
];
const settings = [
  ["projects", "프로젝트", Layers],
  ["policy", "판정 정책", SlidersHorizontal],
  ["integration", "연동 · SDK", Link2],
  ["keys", "API 키", KeyRound],
];
const titles = {
  overview: "개요",
  sessions: "세션",
  trace: "세션 상세",
  records: "전체 기록",
  live: "실시간",
  alerts: "알림",
  policy: "판정 정책",
  integration: "연동 · SDK",
  keys: "API 키",
  docs: "문서",
  compare: "비교",
  projects: "프로젝트",
  account: "내 계정",
};
// Old addresses (before C-19-16) still land on the screen that now holds their content.
const OLD = {
  dashboard: ["overview"],
  session: ["trace", "sessions"],
  stats: ["docs", "docs", "results"],
  system: ["integration"],
  guide: ["integration"],
};
export function route(hash = location.hash) {
  const [raw, ...rest] = hash.replace(/^#/, "").split("/");
  let page = raw;
  let id = rest.length ? decodeURIComponent(rest.join("/")) : null;
  if (OLD[page]) {
    const [withId, without = withId, sub] = OLD[page];
    page = id ? withId : without;
    if (sub) id = sub;
  }
  return { page: titles[page] ? page : "overview", id };
}
export function go(page, id) {
  location.hash = id ? `${page}/${encodeURIComponent(id)}` : page;
}

// C-19-16b (PM 12/01, decision 1) : signed in, the screens show a project's live sessions ; the remembered choice is
// a project id ("p<id>"), and without one the newest project is picked (model.pickProject). The demo records are
// the preview's and "문서 › 연구 결과".
function savedView() {
  try {
    return localStorage.getItem(VIEW_KEY);
  } catch {
    return null;
  }
}

export default function App() {
  const preview = new URLSearchParams(location.search).get("preview") === "1";
  const [current, setCurrent] = useState(() => route());
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [view, setViewState] = useState(() => (preview ? DEMO : savedView()));
  const auth = useResource(
    (signal) =>
      preview ? Promise.resolve(null) : request("/api/auth/me", { signal }),
    [preview],
  );
  useEffect(() => {
    const update = () => {
      setCurrent(route());
      setMenuOpen(false);
    };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const loggedIn = !!auth.data;
  if (!preview && auth.loading)
    return <Loading text="로그인 상태를 확인하는 중입니다" />;
  if (!preview && auth.error?.status !== 401 && auth.error)
    return (
      <div className="auth-shell">
        <img src={logo} alt="" width="40" height="40" />
        <h1>MAG</h1>
        <ErrorBox error={auth.error} retry={auth.retry} />
        <p>
          <a href="/?preview=1">저장된 데모 화면 살펴보기</a>
        </p>
      </div>
    );
  if (!preview && !loggedIn) return <Login onDone={auth.retry} />;
  if (
    !preview &&
    location.pathname === "/login" &&
    new URLSearchParams(location.search).get("reauth") === "1"
  )
    return <Login />;
  // Recovery-only accounts can inspect account state but cannot load demo/project APIs.
  if (
    !preview &&
    (auth.data.account_status !== "active" ||
      auth.data.session_scope !== "full")
  )
    return (
      <div className="auth-shell">
        <Account user={auth.data} refresh={auth.retry} />
      </div>
    );
  const setView = (next) => {
    setViewState(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* this screen only */
    }
  };
  return (
    <Shell
      preview={preview}
      user={auth.data}
      current={current}
      menuOpen={menuOpen}
      setMenuOpen={setMenuOpen}
      query={query}
      setQuery={setQuery}
      view={view}
      setView={setView}
      refreshAuth={auth.retry}
    />
  );
}

function Shell({
  preview,
  user,
  current,
  menuOpen,
  setMenuOpen,
  query,
  setQuery,
  view,
  setView,
  refreshAuth,
}) {
  const [revision, setRevision] = useState(0);
  const demo = useDemoData(preview, revision);
  const projects = useResource(
    (signal) =>
      preview ? Promise.resolve([]) : request("/api/projects", { signal }),
    [preview, revision],
  );
  // One read of the user's gateway sessions when the screen opens (and on 새로고침) : the 알림 badge and the
  // SDK 수신 time. The live screen polls on its own ; nothing here polls.
  const live = useResource(
    (signal) =>
      preview
        ? Promise.resolve(null)
        : request("/api/live/sessions?limit=50", { signal }),
    [preview, revision],
  );
  const projectList = Array.isArray(projects.data) ? projects.data : [];
  const liveRows = live.data?.sessions || [];
  // Signed in : the remembered project, else the one with the newest session, else the first ; none = empty state.
  const project = preview ? null : pickProject(projectList, liveRows, view);
  const source = project ? `p${project.id}` : DEMO;
  const day = Date.now() - 86400e3;
  const stopsToday = liveRows.filter(
    (s) => s.first_stop != null && Date.parse(s.started_at) >= day,
  ).length;
  const lastEvent = liveRows
    .map((s) => s.live?.updated_at)
    .filter(Boolean)
    .sort()
    .at(-1);
  const ctx = {
    preview,
    user,
    demo,
    // C-19-16b : only the preview shows the demo records on 개요 · 세션 · 알림.
    showDemo: preview,
    projectsLoading: !preview && (projects.loading || live.loading),
    project,
    projects: projectList,
    live,
    liveRows: project
      ? liveRows.filter((s) => s.project_id === project.id)
      : [],
    lastEvent,
    query,
    setQuery,
    refresh: () => setRevision((v) => v + 1),
    revision,
  };
  const title = titles[current.page];
  const where = project
    ? project.name
    : preview
      ? "캡스톤 데모"
      : "프로젝트 없음";
  return (
    <div className="app">
      <a href="#main-content" className="skip-link">
        본문으로 이동
      </a>
      <nav
        className={`sidebar ${menuOpen ? "expanded" : ""}`}
        aria-label="주 메뉴"
      >
        <div className="sidebar-top">
          <Switcher
            preview={preview}
            where={where}
            source={source}
            projects={projectList}
            setView={setView}
          />
          <button
            type="button"
            className="icon-button menu-button"
            aria-label={menuOpen ? "메뉴 닫기" : "메뉴 열기"}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
        <div className="nav-items">
          <div className="nav-label">모니터링</div>
          {monitoring.map(([key, name, Icon]) => (
            <NavLink
              key={key}
              page={key}
              name={name}
              Icon={Icon}
              current={current}
            >
              {key === "alerts" && stopsToday > 0 && (
                <span
                  className="nav-badge"
                  aria-label={`최근 24시간 STOP ${stopsToday}건`}
                >
                  {stopsToday}
                </span>
              )}
            </NavLink>
          ))}
          <div className="nav-label">설정</div>
          {settings.map(([key, name, Icon]) => (
            <NavLink
              key={key}
              page={key}
              name={name}
              Icon={Icon}
              current={current}
            />
          ))}
          <div className="nav-bottom">
            <NavLink
              page="docs"
              name="문서"
              Icon={BookOpen}
              current={current}
            />
            <div className="product">
              MAG <small>Multi-Agent Guardrail</small>
            </div>
          </div>
        </div>
      </nav>
      <div className="main-shell">
        <header className="topbar">
          <div className="crumbs">
            {where} <span aria-hidden="true">/</span> <b>{title}</b>
          </div>
          <span className={`sdk ${lastEvent ? "on" : ""}`}>
            <i aria-hidden="true" />
            {preview
              ? "저장된 데모"
              : lastEvent
                ? `SDK 수신 · ${clock(lastEvent)}`
                : "SDK 수신 기록 없음"}
          </span>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              ctx.refresh();
              refreshAuth();
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            새로고침
          </button>
          {preview ? (
            <a className="button" href="/login">
              로그인
            </a>
          ) : (
            <a className="avatar" href="#account" aria-label="내 계정">
              {(user.name || "G").slice(0, 1)}
            </a>
          )}
        </header>
        {preview && (
          <p className="preview-notice">
            저장된 실제 실험 67개를 살펴보는 미리보기입니다. 로그인 · 프로젝트
            변경 · 실시간 조회는 사용할 수 없습니다.{" "}
            <a href="/login">로그인하기</a>
          </p>
        )}
        <main id="main-content">
          <Page current={current} ctx={ctx} refreshAuth={refreshAuth} />
        </main>
      </div>
    </div>
  );
}

function NavLink({ page, name, Icon, current, children }) {
  const active =
    current.page === page ||
    (page === "sessions" && ["trace", "records"].includes(current.page)) ||
    (page === "docs" && current.page === "compare");
  return (
    <a
      href={`#${page}`}
      className={active ? "active" : ""}
      aria-current={active ? "page" : undefined}
    >
      <Icon size={16} aria-hidden="true" />
      <span>{name}</span>
      {children}
    </a>
  );
}

// 02 : the team · project button at the top left. The demo records or one of the user's projects.
function Switcher({ preview, where, source, projects, setView }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => {
      if (!box.current?.contains(e.target)) setOpen(false);
    };
    const key = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const pick = (next) => {
    setView(next);
    setOpen(false);
  };
  return (
    <div className="switcher" ref={box}>
      <button
        type="button"
        className="switcher-button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`보는 기록 : ${where}`}
        onClick={() => setOpen(!open)}
      >
        <img src={logo} alt="" width="24" height="24" />
        <span>
          <b>{TEAM}</b>
          <small>{where}</small>
        </span>
        <ChevronsUpDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="switcher-menu" role="menu">
          {preview && (
            <>
              <div className="menu-label">데모 기록</div>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={source === DEMO}
                onClick={() => pick(DEMO)}
              >
                캡스톤 데모
                <small>본 실행 10/06 ~ 10/07</small>
              </button>
            </>
          )}
          <div className="menu-label">내 프로젝트</div>
          {preview ? (
            <p className="menu-note">
              로그인하면 내 프로젝트를 고를 수 있습니다.
            </p>
          ) : projects.length ? (
            projects.map((p) => (
              <button
                type="button"
                role="menuitemradio"
                key={p.id}
                aria-checked={source === `p${p.id}`}
                onClick={() => pick(`p${p.id}`)}
              >
                {p.name}
                <small>{p.mode === "block" ? "차단" : "관측"}</small>
              </button>
            ))
          ) : (
            <p className="menu-note">아직 프로젝트가 없습니다.</p>
          )}
          {!preview && (
            <>
              <a
                href="#docs/results"
                className="menu-link"
                onClick={() => setOpen(false)}
              >
                2026-10 데모 기록 (연구 결과)
              </a>
              <a
                href="#projects"
                className="menu-link"
                onClick={() => setOpen(false)}
              >
                프로젝트 관리
              </a>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const clock = (v) =>
  new Date(v).toLocaleTimeString("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

// The demo records : the frozen reference (scenarios, system, issue names) and, signed in, the query API's
// numbers and session list ; in preview the stored records.json.
function useDemoData(preview, revision) {
  return useResource(
    async (signal) => {
      const ref = await request(
        preview ? "/records.json" : "/api/frontend/reference",
        { signal },
      );
      if (preview) return { ...ref, api: false };
      const [summary, list] = await Promise.all([
        request("/api/summary", { signal }),
        request("/api/sessions?validity=valid", { signal }),
      ]);
      if (!Array.isArray(list.sessions) || !summary.headline)
        throw new Error("조회 API의 응답 구조를 확인해 주세요.");
      return {
        ...ref,
        headline: summary.headline,
        judgement_ms: summary.judgement_ms,
        sessions: list.sessions.map((s) => fromApi(s, ref.task_names)),
        api: true,
      };
    },
    [preview, revision],
  );
}

function Page({ current, ctx, refreshAuth }) {
  const { preview, user, demo } = ctx;
  const open = (id) => go("trace", id);
  const head = <PageHead title={titles[current.page]} />;
  if (current.page === "account")
    return (
      <>
        {head}
        <Account user={user} preview={preview} refresh={refreshAuth} />
      </>
    );
  if (current.page === "projects")
    return (
      <>
        {head}
        <Projects user={user} preview={preview} onChanged={ctx.refresh} />
      </>
    );
  if (current.page === "keys")
    return (
      <>
        {head}
        <KeysPage user={user} preview={preview} />
      </>
    );
  if (current.page === "live")
    return (
      <>
        {head}
        <LivePage preview={preview} />
      </>
    );
  if (demo.loading) return <Loading />;
  if (demo.error)
    return (
      <>
        <ErrorBox error={demo.error} retry={demo.retry} />
        <p className="muted">
          서버 데이터가 없어도 <a href="/?preview=1">저장된 기록 미리보기</a>를
          별도로 열 수 있습니다.
        </p>
      </>
    );
  const data = demo.data;
  const props = { data, ctx, open, selectedId: current.id };
  switch (current.page) {
    case "sessions":
      return <Sessions {...props} />;
    case "records":
      return <Records {...props} />;
    case "trace":
      return <Trace {...props} />;
    case "alerts":
      return <Alerts {...props} />;
    case "policy":
      return <Policy {...props} />;
    case "integration":
      return (
        <Integration {...props}>
          <Guide data={data} open={open} />
          <SystemPage data={data} part="contract" />
        </Integration>
      );
    case "docs":
      return (
        <Docs {...props}>
          {{
            system: <SystemPage data={data} part="flow" />,
            // C-19-16b (DM-130 ①) : the demo record's fixed numbers live here, with their source.
            results: (
              <>
                <section className="panel reference-metrics">
                  <div className="panel-head">
                    <div>
                      <h2>2026-10 데모 기록 67 세션 · 고정 참고값</h2>
                      <p>
                        10/06 ~ 10/07 본 실행 기록에서 잰 값입니다. 서비스가
                        돌아도 바뀌지 않습니다. 지금 쌓이는 값은 개요에
                        있습니다.
                      </p>
                    </div>
                  </div>
                  <DemoMetrics data={data} />
                </section>
                <Statistics data={data} />
              </>
            ),
          }}
        </Docs>
      );
    case "compare":
      return (
        <>
          <PageHead
            title="비교"
            sub="같은 과제의 정상판 · 교착판 데모 기록입니다."
          />
          <Compare data={data} open={open} task={current.id} />
        </>
      );
    default:
      return <Overview {...props} />;
  }
}
