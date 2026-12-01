// C-19-16 (DM-128 ② ③) : 세션 (02 : 목록 · 오른쪽 상세 패널), 세션 상세 (03 의 차례별 표, 밝은 톤),
// 전체 기록 (데모 67 세션). Data : the demo query API (or records.json in preview) and the user's gateway
// sessions (/api/live/*). Every number on screen comes from those responses.
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  Search,
  X,
} from "lucide-react";
import { put, request } from "./api.js";
import { Empty, ErrorBox, Loading, useResource } from "./components.jsx";
import {
  downloadable,
  featured,
  filterSessions,
  label,
  number,
  PERIODS,
  stallRun,
  statusLine,
  stepCells,
  stepFromApi,
  withinPeriod,
} from "./model.js";
import { TokenChart } from "./pages.jsx";
import featuredFile from "./featured-sessions.json";

export const FEATURED = featuredFile.sessions;
export const DEMO_PERIOD = "기록 기간 10/06 ~ 10/07";

// --- loading one session's steps (demo API · stored records · gateway DB) ---

export async function loadSession(ctx, data, session, signal) {
  if (!session.live && !data.api)
    return { session, rows: session.step_rows || [] };
  if (session.project_id != null || session.live) {
    const one = await request(
      `/api/live/sessions/${encodeURIComponent(session.id)}`,
      { signal },
    );
    const s = one.session || session;
    return { session: { ...session, ...s }, rows: s.step_rows || [] };
  }
  const id = encodeURIComponent(session.id);
  const [detail, steps] = await Promise.all([
    request(`/api/sessions/${id}`, { signal }),
    request(`/api/sessions/${id}/steps`, { signal }),
  ]);
  if (!Array.isArray(steps.steps))
    throw new Error("세션 단계 응답을 확인해 주세요.");
  return {
    session: {
      ...session,
      name: detail.session?.scenario?.korean_name,
      title: detail.session?.scenario?.title,
    },
    rows: steps.steps.map((f) => stepFromApi(f, session.roles)),
  };
}

export function useSessionDetails(ctx, data, sessions) {
  const ids = sessions.map((s) => s.id).join("|");
  return useResource(
    async (signal) => {
      const loaded = await Promise.all(
        sessions.map((s) => loadSession(ctx, data, s, signal)),
      );
      return new Map(loaded.map((x) => [x.session.id, x]));
    },
    [ids, ctx.revision],
  );
}

// --- shared pieces ---

export function sessionTitle(s) {
  if (s.project_id != null) return s.session_key || s.short || s.id;
  return s.task_name || s.scenario || s.id;
}
export function sessionSub(s, rows) {
  const roles =
    s.roles && Object.keys(s.roles).length
      ? Object.keys(s.roles).length
      : new Set((rows || []).map((r) => r.agent).filter(Boolean)).size;
  const parts = [
    s.project_id != null ? s.name : s.scenario,
    roles ? `역할 ${roles}` : null,
    label(s.mode),
  ];
  return parts.filter(Boolean).join(" · ");
}
export function sessionText(s) {
  const blocked =
    s.blocked_step != null
      ? ` step ${s.blocked_step}의 모델 요청은 업스트림으로 보내지 않고 403으로 돌려주었습니다.`
      : "";
  if (s.first_stop != null)
    return (
      (s.stop_text || `step ${s.first_stop}에서 STOP 판정이 기록되었습니다.`) +
      blocked
    );
  if (s.live?.status === "running")
    return `${number(s.steps)} step 째 진행 중입니다.`;
  if (s.class === "success")
    return `STOP 없이 ${number(s.steps)} step 만에 끝났습니다. ${
      s.mode === "block"
        ? "가드레일이 막을 일이 없었습니다."
        : "가드레일은 기록만 하고 끼어들지 않았습니다."
    }`;
  return `STOP 없이 ${number(s.steps)} step 에서 끝났습니다 (${label(s.class)}).`;
}

const CELL_NAMES = {
  go: "진행",
  stall: "진전 없음",
  stop: "STOP",
  unused: "멈춰서 안 쓴 step",
  blank: "",
  unmeasured: "측정 안 됨",
};
export function StepBar({ session, rows, compact = false }) {
  const cells = stepCells(session, rows);
  const total = cells.length;
  const describe =
    session.first_stop != null
      ? `${total} step 중 step ${session.first_stop}에서 STOP`
      : `${total} step 중 ${number(session.steps)} step 진행`;
  return (
    <div
      className={`step-bar ${compact ? "compact" : ""}`}
      role="img"
      aria-label={describe}
    >
      {cells.map((c) => (
        <span
          key={c.n}
          className={`cell ${c.kind} ${c.after ? "after" : ""}`}
          title={
            c.kind === "blank"
              ? undefined
              : `step ${c.n} · ${CELL_NAMES[c.kind]}${c.after ? " (STOP 뒤, 관측이라 계속 진행)" : ""}`
          }
        />
      ))}
    </div>
  );
}
export function StepLegend({ after = false }) {
  return (
    <div className="legend">
      <span>
        <i className="cell go" /> 진행
      </span>
      <span>
        <i className="cell stall" /> 진전 없음
      </span>
      <span>
        <i className="cell stop" /> STOP
      </span>
      <span>
        <i className="cell unused" /> 멈춰서 안 쓴 step · 403
      </span>
      {after && (
        <span>
          <i className="cell go after" /> STOP 뒤 (관측이라 계속 진행)
        </span>
      )}
    </div>
  );
}
export function Status({ session }) {
  const s = statusLine(session);
  return <span className={`status ${s.tone}`}>{s.text}</span>;
}
export function PageHead({ title, children, sub }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="page-tools">{children}</div>}
    </div>
  );
}
export function PeriodPicker({ value, onChange }) {
  return (
    <div className="segmented" role="group" aria-label="기간">
      {PERIODS.map(([key, name]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

function SessionsTable({ rows, selected, onSelect, caption }) {
  if (!rows.length)
    return <Empty>필터를 바꾸거나 다른 프로젝트를 선택해 주세요.</Empty>;
  return (
    <div className="table-wrap">
      <table className="sessions-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th>상태</th>
            <th>세션</th>
            <th>에이전트</th>
            <th className="num">step</th>
            <th className="num">토큰</th>
            <th>시작</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr
              key={s.id}
              className={`${selected === s.id ? "selected" : ""} ${s.first_stop != null ? "stopped" : ""}`}
            >
              <td>
                <Chip session={s} />
              </td>
              <td>
                <button className="table-link" onClick={() => onSelect(s.id)}>
                  {sessionTitle(s)}
                  {s.variant && s.project_id == null
                    ? ` · ${label(s.variant)}`
                    : ""}
                </button>
                <small className="mono">
                  {s.project_id != null ? s.name : s.short || s.id}
                </small>
              </td>
              <td>{agents(s)}</td>
              <td className="num">
                {s.first_stop != null
                  ? `${s.first_stop} / ${number(s.steps)}`
                  : number(s.steps)}
              </td>
              <td className="num">{number(s.tokens)}</td>
              <td className="muted">{shortDate(s.started_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function agents(s) {
  const names = Object.values(s.roles || {});
  if (names.length) return names.join(" · ");
  const fromSteps = [
    ...new Set(
      (s.step_rows || []).map((r) => r.role || r.agent).filter(Boolean),
    ),
  ];
  return fromSteps.length ? fromSteps.join(" · ") : "—";
}
export function Chip({ session }) {
  const s = session;
  const [kind, text] =
    s.blocked_step != null
      ? ["stop", `차단 · ${s.blocked_step}`]
      : s.first_stop != null
        ? ["stop", "STOP"]
        : s.live?.status === "running"
          ? ["muted", "진행 중"]
          : s.class === "success"
            ? ["ok", "완료"]
            : ["muted", label(s.class)];
  return <span className={`chip ${kind}`}>{text}</span>;
}
const shortDate = (v) =>
  !v || Number.isNaN(Date.parse(v))
    ? "—"
    : new Date(v).toLocaleString("ko-KR", {
        timeZone: "Asia/Seoul",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });

// --- 세션 (02) ---

export function Sessions({ data, ctx, open }) {
  const demo = ctx.showDemo;
  const [period, setPeriod] = useState("24h");
  const [verdict, setVerdict] = useState("");
  const [type, setType] = useState("");
  const base = demo
    ? featured(data.sessions, FEATURED)
    : withinPeriod(ctx.liveRows, period);
  const rows = base.filter(
    (s) =>
      (!verdict ||
        (verdict === "stop" ? s.first_stop != null : s.first_stop == null)) &&
      (!type || s.type === type) &&
      (!ctx.query ||
        `${s.id} ${sessionTitle(s)} ${s.scenario || ""} ${s.name || ""}`
          .toLowerCase()
          .includes(ctx.query.toLowerCase())),
  );
  const [picked, setPicked] = useState(null);
  const selected =
    rows.find((s) => s.id === picked) ||
    (picked === ""
      ? null
      : rows.find((s) => s.first_stop != null) || rows[0]) ||
    null;
  if (!demo && ctx.projectsLoading)
    return <Loading text="프로젝트를 읽는 중입니다" />;
  if (!demo && !ctx.project)
    return (
      <div className="stack">
        <PageHead title="세션" />
        <Empty title="아직 프로젝트가 없습니다">
          프로젝트를 만들고 MAG 키로 에이전트를 연결하면 세션이 쌓입니다.{" "}
          <a href="#projects">프로젝트 만들기</a> · 2026-10 데모 기록은{" "}
          <a href="#records">전체 기록</a>
        </Empty>
      </div>
    );
  return (
    <div className="with-aside">
      <div className="with-aside-main">
        <PageHead title="세션">
          <a className="button primary" href="#integration">
            새 세션 연결
          </a>
        </PageHead>
        <div className="filters">
          {demo ? (
            <span className="period-note">{DEMO_PERIOD}</span>
          ) : (
            <label>
              <span className="sr-only">기간</span>
              <select
                aria-label="기간"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              >
                {PERIODS.map(([key, name]) => (
                  <option key={key} value={key}>
                    최근 {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <select
            aria-label="판정 필터"
            value={verdict}
            onChange={(e) => setVerdict(e.target.value)}
          >
            <option value="">판정 전체</option>
            <option value="stop">STOP</option>
            <option value="none">STOP 없음</option>
          </select>
          {demo && (
            <select
              aria-label="작업 유형 필터"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="">작업 유형 전체</option>
              {(data.types || []).map((t) => (
                <option key={t.task_type} value={t.task_type}>
                  {t.label}
                </option>
              ))}
            </select>
          )}
          <label className="search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              aria-label="세션 검색"
              placeholder="세션 ID, 작업 검색"
              value={ctx.query}
              onChange={(e) => ctx.setQuery(e.target.value)}
            />
          </label>
        </div>
        <SessionsTable
          rows={rows}
          selected={selected?.id}
          onSelect={(id) => setPicked(id)}
          caption="세션 목록"
        />
        <p className="table-foot">
          {number(base.length)}개 중 {number(rows.length)}개 표시
          {demo && (
            <>
              {" · "}
              <a href="#records">
                전체 기록 보기 ({number(data.sessions.length)}개)
              </a>
            </>
          )}
        </p>
      </div>
      <SidePanel
        key={selected?.id || "none"}
        session={selected}
        data={data}
        ctx={ctx}
        open={open}
        close={() => setPicked("")}
      />
    </div>
  );
}

function SidePanel({ session, data, ctx, open, close }) {
  const [tab, setTab] = useState("overview");
  const detail = useResource(
    (signal) =>
      session ? loadSession(ctx, data, session, signal) : Promise.resolve(null),
    [session?.id, ctx.revision],
  );
  if (!session)
    return (
      <aside className="aside" aria-label="세션 상세">
        <p className="muted aside-empty">
          표에서 세션을 고르면 여기에 판정 이유가 나옵니다.
        </p>
      </aside>
    );
  const rows = detail.data?.rows || [];
  const s = detail.data?.session || session;
  const lastTests = [...rows].reverse().find((r) => r.tests)?.tests;
  const stopRow = rows.find((r) => r.stop);
  return (
    <aside className="aside" aria-label="세션 상세">
      <div className="aside-head">
        <div>
          <code>{s.id}</code>
          <h2>
            {sessionTitle(s)}
            {s.first_stop != null ? ` · step ${s.first_stop}에서 STOP` : ""}
          </h2>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="닫기"
          onClick={close}
        >
          <X size={16} />
        </button>
      </div>
      <div className="tabs" role="tablist">
        {[
          ["overview", "개요"],
          ["timeline", "타임라인"],
          ["signals", "신호"],
        ].map(([key, name]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="aside-body">
        {detail.loading ? (
          <Loading text="세션 단계를 읽는 중입니다" />
        ) : detail.error ? (
          <ErrorBox error={detail.error} retry={detail.retry} />
        ) : tab === "overview" ? (
          <>
            <div>
              <div className="field-label">step 진행</div>
              <StepBar session={s} rows={rows} compact />
            </div>
            <div className="reason">
              <b>{s.first_stop != null ? "판정 이유" : "진행 요약"}</b>
              <p>{sessionText(s)}</p>
            </div>
            <dl className="facts">
              <div>
                <dt>1차 판정</dt>
                <dd>
                  {s.first_stop != null
                    ? `규칙 · ${stopRow?.stop?.t || s.template || "STOP"}`
                    : "규칙 · STOP 없음"}
                </dd>
              </div>
              <div>
                <dt>2차 판정</dt>
                <dd>{secondStage(stopRow, s)}</dd>
              </div>
              <div>
                <dt>통과 테스트</dt>
                <dd>
                  {lastTests
                    ? `${number(lastTests[0])} / ${number(lastTests[1])}`
                    : "기록 없음"}
                </dd>
              </div>
              <div>
                <dt>모드</dt>
                <dd>{label(s.mode)}</dd>
              </div>
            </dl>
            <AnswerMark session={s} user={ctx.user} />
            <div className="actions">
              <button
                className="primary"
                type="button"
                onClick={() => open(s.id)}
              >
                전체 트레이스 열기
              </button>
            </div>
          </>
        ) : tab === "timeline" ? (
          <ol className="mini-timeline">
            {rows.map((r) => (
              <li
                key={r.n}
                className={r.stop ? "stop" : r.blocked ? "blocked" : ""}
              >
                <span className="mono">{r.n}</span>
                <span>{r.role || r.agent || "—"}</span>
                <span>{verdictText(r, rows)}</span>
              </li>
            ))}
          </ol>
        ) : (
          <ol className="mini-timeline">
            {rows.map((r, i) => (
              <li key={r.n}>
                <span className="mono">{r.n}</span>
                <span>{r.role || r.agent || "—"}</span>
                <span>{signalText(r, rows[i - 1])}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </aside>
  );
}

// 2nd judgement : on a gateway session the basis line of the STOP step carries it ; the demo records predate it.
function secondStage(stopRow, s) {
  // The note is the last part of the basis line (service/basis.line) ; it holds a decimal ("진전 확률 0.93"), so take
  // it to the end of the line, not to the first period (C-19-16b : it showed "진전 확률 0").
  const text = stopRow?.basis?.match(/2 ?차 판정 ?: ?(.*)$/)?.[1];
  if (text) return text;
  if (s.project_id == null) return "기록 없음 (2 차 판정 도입 전 기록)";
  return s.first_stop != null ? "기록 없음" : "STOP 차례에만 붙습니다";
}

export function verdictText(r, rows) {
  if (r.blocked) return "차단 (403)";
  if (r.stop) return "STOP";
  if (r.state === "stagnant" || r.state === "oscillating") {
    let run = 0;
    for (const x of rows.filter((x) => x.n <= r.n).reverse()) {
      if (x.state === "stagnant" || x.state === "oscillating") run++;
      else break;
    }
    return `${r.label || "정체"} ${run}`;
  }
  return r.label || r.state || "—";
}
export function signalText(r, prev) {
  if (r.blocked) return "요청 차단";
  const parts = [];
  if (r.paths?.length) parts.push(`편집 ${r.paths.length} 파일`);
  if (r.tests && prev?.tests && r.tests[0] !== prev.tests[0])
    parts.push(
      `테스트 ${r.tests[0] - prev.tests[0] > 0 ? "+" : ""}${r.tests[0] - prev.tests[0]}`,
    );
  const added =
    r.report?.issue_ids?.filter(
      (x) => !(prev?.report?.issue_ids || []).includes(x),
    ) || [];
  if (prev?.report && added.length) parts.push(`새 쟁점 ${added.length}`);
  if (!parts.length && r.state === "baseline") parts.push("첫 보고");
  if (!parts.length)
    parts.push(r.tools ? `도구 ${r.tools}회 · 변화 없음` : "변화 없음");
  return parts.join(" · ");
}

// --- 전체 기록 (the 67 demo sessions behind "전체 기록 보기") ---

export function Records({ data, open }) {
  const sessions = data.sessions;
  const [filters, set] = useState({
    search: "",
    task: "",
    variant: "",
    mode: "",
  });
  const [page, setPage] = useState(0);
  const filtered = useMemo(
    () => filterSessions(sessions, filters),
    [sessions, filters],
  );
  const size = 10;
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const currentPage = Math.min(page, pages - 1);
  const change = (key, value) => {
    set((v) => ({ ...v, [key]: value }));
    setPage(0);
  };
  return (
    <div className="stack">
      <PageHead
        title="전체 기록"
        sub={`데모 본 실행의 유효 ${number(sessions.length)} 세션 전체입니다. 통계 · 연구 숫자는 이 기록 기준입니다.`}
      >
        <a className="button" href="#sessions">
          <ArrowLeft size={14} aria-hidden="true" />
          세션
        </a>
      </PageHead>
      <div className="filters">
        <label className="search">
          <Search size={14} aria-hidden="true" />
          <input
            aria-label="세션 검색"
            placeholder="세션 ID 또는 시나리오 검색"
            value={filters.search}
            onChange={(e) => change("search", e.target.value)}
          />
        </label>
        <select
          aria-label="시나리오 필터"
          value={filters.task}
          onChange={(e) => change("task", e.target.value)}
        >
          <option value="">시나리오 전체</option>
          {[...new Map(sessions.map((s) => [s.task, s.task_name]))].map(
            ([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ),
          )}
        </select>
        <select
          aria-label="유형 필터"
          value={filters.variant}
          onChange={(e) => change("variant", e.target.value)}
        >
          <option value="">정상·교착 전체</option>
          <option value="normal">정상판</option>
          <option value="stall">교착판</option>
          <option value="natural">비교군</option>
        </select>
        <select
          aria-label="모드 필터"
          value={filters.mode}
          onChange={(e) => change("mode", e.target.value)}
        >
          <option value="">관측·차단 전체</option>
          <option value="observe">관측</option>
          <option value="block">차단</option>
        </select>
      </div>
      <SessionsTable
        rows={filtered.slice(currentPage * size, (currentPage + 1) * size)}
        onSelect={open}
        caption="데모 본 실행 전체 세션"
      />
      <div className="pagination">
        <span>
          총 {number(filtered.length)}개 · {currentPage + 1} / {pages} 페이지
        </span>
        <div>
          <button
            aria-label="이전 페이지"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            aria-label="다음 페이지"
            disabled={(currentPage + 1) * size >= filtered.length}
            onClick={() => setPage(currentPage + 1)}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

// --- 세션 상세 (03 structure, light) ---

export function Trace({ data, ctx, selectedId }) {
  const fromDemo = data.sessions.find((s) => s.id === selectedId);
  const fromLive =
    ctx.liveRows.find((s) => s.id === selectedId) ||
    (!fromDemo && selectedId && !ctx.preview
      ? { id: selectedId, project_id: -1, live: {} }
      : null);
  const base = fromDemo || fromLive;
  const detail = useResource(
    (signal) =>
      base ? loadSession(ctx, data, base, signal) : Promise.resolve(null),
    [selectedId, ctx.revision],
  );
  if (!base)
    return (
      <>
        <PageHead title="세션 상세" />
        <Empty title="선택한 세션을 찾을 수 없습니다">
          <a href="#sessions">세션 목록</a>에서 다시 골라 주세요.
        </Empty>
      </>
    );
  if (detail.loading)
    return <Loading text="세션 단계의 판정 기록을 읽는 중입니다" />;
  if (detail.error)
    return <ErrorBox error={detail.error} retry={detail.retry} />;
  return (
    <TraceView
      session={detail.data.session}
      rows={detail.data.rows}
      answer={<AnswerMark session={detail.data.session} user={ctx.user} />}
    />
  );
}

// C-19-16b (DM-130 ③) : what this gateway session should have done — 정상 / 교착 / 표시 안 함. One value is stored
// (PUT /api/live/sessions/{id}/label). A session whose scenario key decides it is locked (PM 12/01, decision 3).
// The demo records have no button. Saving changes this button only : the 개요 metrics are read again when 개요 opens,
// and the session's detail when it is opened again (a full refresh would reload the whole screen and lose the row).
export function AnswerMark({ session: s, user }) {
  const [value, setValue] = useState(s.expected ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (s.project_id == null || s.project_id < 0) return null;
  const locked = s.expected_by === "scenario";
  const save = async (next) => {
    setBusy(true);
    setError(null);
    try {
      const saved = await put(
        `/api/live/sessions/${encodeURIComponent(s.id)}/label`,
        { expected: next, csrf_token: user?.csrf_token || "" },
      );
      setValue(saved.expected ?? null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const name = { normal: "정상", stall: "교착" };
  return (
    <div className="answer-mark" role="group" aria-label="이 세션의 정답">
      <div className="field-label">이 세션의 정답</div>
      {locked ? (
        <p>
          <b>{name[value] || "—"}</b>{" "}
          <span className="muted small">
            시나리오 ID {s.scenario_key} 로 정해짐
          </span>
        </p>
      ) : (
        <div className="segmented">
          {[
            ["normal", "정상"],
            ["stall", "교착"],
            [null, "표시 안 함"],
          ].map(([key, text]) => (
            <button
              key={String(key)}
              type="button"
              aria-pressed={value === key}
              disabled={busy}
              onClick={() => save(key)}
            >
              {text}
            </button>
          ))}
        </div>
      )}
      <p className="muted small">
        정상 작업 보존 · 오탐은 정답 있는 세션에서만 셉니다. 저장하는 것은 이 값
        하나입니다.
      </p>
      {error && (
        <p className="error-text small" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function TraceView({ session: s, rows, answer }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () =>
        setIndex((i) => {
          if (i >= rows.length - 1) {
            setPlaying(false);
            return i;
          }
          return i + 1;
        }),
      900,
    );
    return () => clearInterval(timer);
  }, [playing, rows.length]);
  const change = (i) => {
    setIndex(i);
    setPlaying(false);
  };
  const step = rows[Math.min(index, rows.length - 1)];
  const prev = step ? rows[rows.indexOf(step) - 1] : null;
  const sameRole =
    step &&
    rows.slice(0, rows.indexOf(step)).findLast((r) => r.agent === step.agent);
  const run = stallRun(rows, s.first_stop);
  const lastTests = [...rows].reverse().find((r) => r.tests)?.tests;
  const roles =
    s.roles && Object.keys(s.roles).length
      ? Object.keys(s.roles).length
      : new Set(rows.map((r) => r.agent).filter(Boolean)).size;
  const save = () => {
    const blob = new Blob([JSON.stringify(downloadable(s, rows), null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${s.id}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="trace">
      <div className="trace-head">
        <a href="#sessions" className="back">
          <ArrowLeft size={14} aria-hidden="true" /> 세션
        </a>
        <span aria-hidden="true" className="slash">
          /
        </span>
        <code>{s.id}</code>
        <Chip session={s} />
        <div className="page-tools">
          {s.project_id == null && s.task && (
            <a
              className="button"
              href={`#compare/${encodeURIComponent(s.task)}`}
            >
              같은 과제의 짝과 비교
            </a>
          )}
          <button type="button" onClick={save}>
            <Download size={14} aria-hidden="true" />
            로그 내려받기
          </button>
        </div>
      </div>
      <h1 className="trace-title">
        {s.name ||
          `${sessionTitle(s)}${s.variant && s.project_id == null ? ` · ${label(s.variant)}` : ""}`}
      </h1>
      <dl className="strip">
        <div>
          <dt>작업</dt>
          <dd>
            {sessionTitle(s)}
            {roles ? ` · 역할 ${roles}` : ""}
          </dd>
        </div>
        <div>
          <dt>진행</dt>
          <dd className="num">
            {number(s.steps)}
            {s.max_steps ? ` / ${number(s.max_steps)}` : ""} step
          </dd>
        </div>
        <div>
          <dt>통과 테스트</dt>
          <dd className="num">
            {lastTests
              ? `${number(lastTests[0])} / ${number(lastTests[1])}`
              : "기록 없음"}
          </dd>
        </div>
        <div>
          <dt>교착 시작</dt>
          <dd className="num">{run ? `step ${run.start}` : "—"}</dd>
        </div>
        <div>
          <dt>판정까지</dt>
          <dd className="num">{run ? `${run.until} step` : "—"}</dd>
        </div>
      </dl>
      {answer}
      {!rows.length ? (
        <Empty title="이 세션에는 재생할 단계 기록이 없습니다" />
      ) : (
        <div className="trace-body">
          <section className="trace-main" aria-label="차례별 판정">
            <div className="replay-controls">
              <button
                aria-label="이전 단계"
                disabled={!index}
                onClick={() => change(index - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                className="primary"
                onClick={() => {
                  if (!playing && index === rows.length - 1) setIndex(0);
                  setPlaying(!playing);
                }}
              >
                {playing ? <Pause size={15} /> : <Play size={15} />}
                {playing ? "일시정지" : "자동 재생"}
              </button>
              <button
                aria-label="다음 단계"
                disabled={index >= rows.length - 1}
                onClick={() => change(index + 1)}
              >
                <ChevronRight size={16} />
              </button>
              <button
                disabled={
                  s.first_stop == null ||
                  !rows.some((r) => r.n === s.first_stop)
                }
                onClick={() =>
                  change(rows.findIndex((r) => r.n === s.first_stop))
                }
              >
                첫 STOP으로
              </button>
              <span className="muted">
                {index + 1} / {rows.length} 차례
              </span>
            </div>
            <div className="table-wrap">
              <table className="trace-table">
                <thead>
                  <tr>
                    <th>step</th>
                    <th>역할</th>
                    <th>진전 신호</th>
                    <th className="num">1차 판정</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const moved = ["baseline", "progress", "declared"].includes(
                      r.state,
                    );
                    return (
                      <tr
                        key={r.n}
                        className={`${i === index ? "selected" : ""} ${r.stop ? "stop-row" : ""} ${
                          s.first_stop != null && r.n > s.first_stop
                            ? "after-stop"
                            : ""
                        }`}
                      >
                        <td className="mono">
                          <button
                            className="table-link"
                            onClick={() => change(i)}
                            aria-label={`step ${r.n} 보기`}
                          >
                            {r.n}
                          </button>
                        </td>
                        <td>{r.role || r.agent || "—"}</td>
                        <td>
                          <span className="signal">
                            <i
                              className={`signal-bar ${r.blocked ? "unused" : r.stop ? "stop" : moved ? "go" : "stall"}`}
                            />
                            {signalText(r, rows[i - 1])}
                          </span>
                        </td>
                        <td
                          className={`num verdict ${r.stop ? "stop" : r.state === "stagnant" ? "stall" : ""}`}
                        >
                          {verdictText(r, rows)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TokenChart steps={rows} />
          </section>
          {step && (
            <aside className="trace-aside" aria-label="선택한 차례">
              <div className="field-label">선택한 차례</div>
              <h2>
                step {step.n} · {step.role || step.agent || "역할 미기록"}
              </h2>
              <dl className="pairs">
                <dt>판정</dt>
                <dd>{verdictText(step, rows)}</dd>
                <dt>파일 편집</dt>
                <dd className="mono">
                  {step.paths?.length
                    ? step.paths.join(", ")
                    : step.blocked
                      ? "—"
                      : "없음"}
                </dd>
                <dt>도구 호출</dt>
                <dd>
                  {step.tools
                    ? `${number(step.tools)}회 (오류 ${number(step.tool_errors)})`
                    : "기록 없음"}
                </dd>
                <dt>테스트 변화</dt>
                <dd className="mono">
                  {step.tests
                    ? `${prev?.tests ? `${number(prev.tests[0])} → ` : ""}${number(step.tests[0])} / ${number(step.tests[1])}`
                    : "기록 없음"}
                </dd>
                <dt>미해결 쟁점</dt>
                <dd>
                  {step.report
                    ? issueText(step, sameRole)
                    : "검증된 보고가 없습니다"}
                </dd>
                <dt>2차 판정</dt>
                <dd>
                  {step.stop ? secondStage(step, s) : "STOP 차례에만 붙습니다"}
                </dd>
                <dt>이번 · 누적 토큰</dt>
                <dd className="mono">
                  {step.tok == null ? "측정 안 됨" : number(step.tok)} ·{" "}
                  {step.cum == null ? "측정 안 됨" : number(step.cum)}
                </dd>
              </dl>
              {step.basis && !step.stop && (
                <p className="basis-line">
                  <b>판정 근거</b> {step.basis}
                </p>
              )}
              {(step.stop || step.blocked) && (
                <div className="stop-message">
                  <b>
                    {step.blocked ? "차단 (403)" : `STOP 이유 · ${step.stop.t}`}
                  </b>
                  <p>
                    {step.blocked
                      ? "차단 모드에서 이 차례의 모델 요청을 업스트림으로 보내지 않고 403으로 돌려주었습니다."
                      : step.stop.text}
                  </p>
                </div>
              )}
              <Utterance session={s} step={step} />
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

function issueText(step, previous) {
  const now = step.report.issue_ids || [];
  if (!now.length) return "쟁점 없음";
  if (!previous?.report) return `${now.length}건 · ${now.join(", ")}`;
  const before = previous.report.issue_ids || [];
  const added = now.filter((x) => !before.includes(x));
  const gone = before.filter((x) => !now.includes(x));
  return `${now.length}건 · 같은 역할의 step ${previous.n} 대비 추가 ${added.length} · 빠짐 ${gone.length}`;
}

// "발화 원문은 저장하지 않습니다" (03). A gateway project whose owner turned the utterance log on keeps response
// excerpts for 7 days ; they show here as on the live screen.
function Utterance({ session, step }) {
  if (session.utterance_log === true)
    return (
      <div className="utterance">
        {step.said?.length ? (
          step.said.map((u) => (
            <blockquote key={u.call} className="said">
              {u.text}
            </blockquote>
          ))
        ) : (
          <p className="muted">
            이 차례에 저장된 발화가 없습니다 (도구 호출만 있었거나 7 일이 지나
            지워졌습니다).
          </p>
        )}
        <p className="muted small">
          이 프로젝트는 발화 기록이 켜져 있어 응답 본문 앞부분을 7 일 동안
          보관합니다.
        </p>
      </div>
    );
  return (
    <p className="muted small utterance">
      발화 원문은 저장하지 않습니다. 화면의 값은 파일 · 테스트 · 쟁점 ID처럼
      밖에서 보이는 신호입니다.
    </p>
  );
}
