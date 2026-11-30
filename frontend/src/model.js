export const number = (v) =>
  v == null
    ? "—"
    : new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 }).format(v);
export const percent = (v) =>
  v == null
    ? "—"
    : `${new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 }).format(v * 100)}%`;
export const labels = {
  normal: "정상판",
  stall: "교착판",
  natural: "비교군",
  observe: "관측",
  block: "차단",
  success: "성공",
  stalled: "교착",
  escalated: "에스컬레이션",
  other: "기타",
};
export const label = (v) => labels[v] || v || "—";
export const date = (v) =>
  !v || Number.isNaN(Date.parse(v))
    ? "시각 없음"
    : new Date(v).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
export function fromApi(row, names = {}) {
  return {
    id: row.session_id,
    short: row.session_id.slice(-32).slice(0, 8),
    scenario: row.scenario_id,
    task: row.task,
    task_name: names[row.task] || row.task,
    variant: row.variant,
    type: row.task_type,
    mode: row.mode,
    class: row.class,
    steps: row.steps,
    tokens: row.tokens_total,
    credits: row.credits_measured ?? row.credits_estimated,
    first_stop: row.first_stop_step,
    stop_text: row.first_stop_text,
    template: row.first_stop_template,
    blocked_step: row.blocked_step,
    termination: row.termination_reason,
    started_at: row.started_at,
    roles: row.role_labels || {},
    step_rows: [],
    loaded: false,
  };
}
export function filterSessions(rows, filters) {
  return rows.filter(
    (s) =>
      (!filters.task || s.task === filters.task) &&
      (!filters.mode || s.mode === filters.mode) &&
      (!filters.variant || s.variant === filters.variant) &&
      (!filters.search ||
        `${s.id} ${s.task_name} ${s.scenario}`
          .toLowerCase()
          .includes(filters.search.toLowerCase())),
  );
}
export function stepFromApi(f, roles = {}) {
  const rp = f.report && Object.keys(f.report).length ? f.report : null;
  return {
    n: f.step_id,
    agent: f.agent,
    role: f.role || roles[f.agent],
    state: f.state,
    label: f.state_label,
    stop:
      f.stop && Object.keys(f.stop).length
        ? { t: f.stop.template_id, text: f.stop.text }
        : null,
    blocked: !!f.blocked,
    status: f.step_status,
    fail: f.failure_reasons || [],
    tests:
      f.tests && Object.keys(f.tests).length
        ? [f.tests.passed, f.tests.total]
        : null,
    report: rp
      ? {
          status: rp.status_label || rp.status,
          handoff: roles[rp.handoff_to] || rp.handoff_to,
          adopted: rp.adopted_items,
          issues: rp.open_issue_ids?.length,
          issue_ids: rp.open_issue_ids || [],
          spec: rp.spec_approved,
          declared: !!rp.completion_declared,
          deliverable: !!rp.deliverable_reported,
        }
      : null,
    changed: f.changed_paths?.length || 0,
    paths: f.changed_paths || [],
    // C-19-9b: a step whose turns lacked usage is "측정 안 됨" (null), not a partial count.
    tok:
      f.tokens == null || f.usage_missing_turns > 0
        ? null
        : (f.tokens.prompt || 0) + (f.tokens.completion || 0),
    cum: f.cumulative_tokens,
    basis: f.basis || null,
    cumc: f.cumulative_credits,
    tools: f.tools?.length || 0,
    tool_errors: f.tools?.filter((x) => x.is_error).length || 0,
  };
}
export function groupedStats(rows) {
  return [...new Set(rows.map((s) => s.task))].map((task) => {
    const group = rows.filter((s) => s.task === task);
    return {
      task,
      name: group[0].task_name,
      count: group.length,
      success: group.filter((s) => s.class === "success").length,
      stall: group.filter((s) => s.class === "stalled").length,
      stop: group.filter((s) => s.first_stop != null).length,
      tokens: group.reduce((sum, s) => sum + (s.tokens || 0), 0),
    };
  });
}

// C-19-16 (DM-128 ②) : values the new screens compute from the existing API responses (no new endpoint).
const GO = new Set(["baseline", "progress", "declared"]);
const NO_PROGRESS = new Set(["stagnant", "oscillating"]);

// One cell of the step bar : "go" (진행), "stall" (진전 없음), "stop", "unused" (멈춰서 안 쓴 칸 · 403),
// "blank" (정상 완료 뒤), "unmeasured". `after` marks a step that ran after the first STOP (observe mode).
export function stepCells(session, rows = [], width = 30) {
  const byStep = new Map(rows.map((r) => [r.n, r]));
  const last = Math.max(0, ...rows.map((r) => r.n));
  const total = Math.max(width, last);
  const stopped =
    session.blocked_step != null || session.termination === "guardrail_stop";
  const cells = [];
  for (let n = 1; n <= total; n++) {
    const r = byStep.get(n);
    let kind;
    if (!r) kind = n > last && stopped ? "unused" : "blank";
    else if (r.blocked) kind = "unused";
    else if (r.stop) kind = "stop";
    else if (GO.has(r.state)) kind = "go";
    else if (NO_PROGRESS.has(r.state)) kind = "stall";
    else kind = "unmeasured";
    const after =
      !!r && session.first_stop != null && n > session.first_stop && !r.blocked;
    cells.push({ n, kind, after });
  }
  return cells;
}

// The overview's one sentence, from the sessions in view.
export function summarySentence(sessions) {
  const n = sessions.length;
  if (!n) return { text: "이 기간에 세션이 없습니다.", stops: 0 };
  const stopped = sessions.filter((s) => s.first_stop != null);
  if (!stopped.length)
    return { text: "모든 세션이 개입 없이 진행됐습니다.", stops: 0 };
  const k = Math.min(...stopped.map((s) => s.first_stop));
  if (stopped.length === 1)
    return {
      lead: `세션 ${n}개 중 1개가`,
      step: k,
      text: `세션 ${n}개 중 1개가 step ${k}에서 교착으로 판정됐습니다.`,
      stops: 1,
    };
  return {
    lead: `세션 ${n}개 중 ${stopped.length}개가`,
    text: `세션 ${n}개 중 ${stopped.length}개가 교착으로 판정됐습니다. 가장 이른 STOP은 step ${k}입니다.`,
    earliest: k,
    stops: stopped.length,
  };
}

// Cumulative progress signal : +1 for each step judged 기준 · 진전 · 완료 선언, up to the last judged step.
export function cumulativeProgress(rows = []) {
  let sum = 0;
  return rows
    .filter((r) => !r.blocked)
    .map((r) => {
      if (GO.has(r.state)) sum += 1;
      return { n: r.n, value: sum, stop: !!r.stop };
    });
}

// The run of 진전 없음 steps that ends at the first STOP : its first step and how many steps until the STOP.
export function stallRun(rows = [], firstStop) {
  if (firstStop == null) return null;
  const ordered = rows
    .filter((r) => !r.blocked && r.n <= firstStop)
    .sort((a, b) => a.n - b.n);
  let start = firstStop;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const r = ordered[i];
    if (
      r.n === firstStop ||
      NO_PROGRESS.has(r.state) ||
      r.state === "unmeasured"
    )
      start = r.n;
    else break;
  }
  return { start, until: firstStop - start };
}

export const PERIODS = [
  ["1h", "1시간", 3600e3],
  ["24h", "24시간", 86400e3],
  ["7d", "7일", 7 * 86400e3],
];
export function withinPeriod(sessions, period, now = Date.now()) {
  const span = PERIODS.find((p) => p[0] === period)?.[2];
  if (!span) return sessions;
  return sessions.filter((s) => {
    const t = Date.parse(s.started_at);
    return !Number.isNaN(t) && now - t <= span;
  });
}

// The featured sessions (frontend/src/featured-sessions.json), in the file's order ; unknown ids are skipped.
export function featured(sessions, ids) {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

// Status line of a session row : the text and its tone ("stop" · "ok" · "muted").
export function statusLine(s) {
  if (s.first_stop != null)
    return { text: `STOP · step ${s.first_stop}`, tone: "stop" };
  if (s.live?.status === "running") return { text: "진행 중", tone: "muted" };
  if (s.class === "success") return { text: "완료 · 개입 없음", tone: "ok" };
  if (s.class === "escalated") return { text: "에스컬레이션", tone: "muted" };
  if (s.class === "stalled")
    return { text: "끝까지 진행 · STOP 없음", tone: "muted" };
  return { text: label(s.class), tone: "muted" };
}

// The session's step values as a file for "로그 내려받기" : what the screen holds, never an utterance text.
export function downloadable(session, rows) {
  const { said: _drop, step_rows: _rows, ...rest } = session;
  return {
    kind: "mag-session-screen-v1",
    note: "화면에 보인 값만 담았습니다. 발화 원문은 들어 있지 않습니다.",
    session: rest,
    steps: rows.map(({ said: _s, ...r }) => r),
  };
}
