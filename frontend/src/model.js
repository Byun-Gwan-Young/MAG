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

// C-19-16c (DM-139 ②) : the cumulative token line of one session. x is the step, y the API's cumulative_tokens
// (input + output, as served). A step without a measured value breaks the line ; a 403 step adds nothing and is
// marked ; every run of 진전 없음 steps (the STOP step included) is shaded. `after` : drawn after the first STOP.
export function tokenSeries(rows = []) {
  const ordered = [...rows].sort((a, b) => a.n - b.n);
  const firstStop = ordered.find((r) => r.stop)?.n ?? null;
  const segments = [];
  let open = null;
  for (const r of ordered) {
    if (r.cum == null) {
      open = null;
      continue;
    }
    if (!open) segments.push((open = []));
    open.push({ n: r.n, cum: r.cum, after: firstStop != null && r.n > firstStop });
  }
  const points = segments.flat();
  const stalls = [];
  let run = null;
  for (const r of ordered) {
    const still = !r.blocked && (NO_PROGRESS.has(r.state) || !!r.stop);
    if (still && run && r.n === run.end + 1) run.end = r.n;
    else if (still) stalls.push((run = { start: r.n, end: r.n }));
    else run = null;
  }
  // A 403 run is labelled once, at its first step.
  const blocked = ordered.filter((r) => r.blocked).map((r) => r.n);
  return {
    points,
    segments,
    stops: ordered.filter((r) => r.stop).map((r) => r.n),
    firstStop,
    blocked,
    blockedLabels: blocked.filter((n) => !blocked.includes(n - 1)),
    stalls,
    unmeasured: ordered.filter((r) => r.cum == null).length,
    first: ordered[0]?.n ?? null,
    last: ordered.at(-1)?.n ?? null,
    max: Math.max(0, ...points.map((p) => p.cum)),
  };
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

// --- C-19-16b (DM-130) : live metrics (GET /api/live/metrics) ---

// Which project a signed-in user sees first (PM 12/01, decision 1) : the remembered one if it is still theirs, else
// the project with the newest session, else the first project, else none (the screen shows the empty state).
export function pickProject(projects = [], liveRows = [], saved = null) {
  const mine = (id) => projects.find((p) => p.id === id) || null;
  const remembered =
    typeof saved === "string" && /^p\d+$/.test(saved)
      ? mine(Number(saved.slice(1)))
      : null;
  if (remembered) return remembered;
  const newest = [...liveRows]
    .filter((s) => mine(s.project_id))
    .sort((a, b) =>
      String(b.started_at).localeCompare(String(a.started_at)),
    )[0];
  return (newest && mine(newest.project_id)) || projects[0] || null;
}

// "1 / 2" with the percentage, or null when nothing is counted yet (the screen then says why, never 0 %).
export function ratio(r) {
  if (!r || !r.den) return null;
  return { text: `${number(r.num)} / ${number(r.den)}`, share: r.num / r.den };
}

// "p50 0.21 · p99 0.47 ms" from {n, p50, p99} ; null when nothing was measured.
export function latencyText(spread) {
  if (!spread || !spread.n) return null;
  return `p50 ${number(spread.p50)} · p99 ${number(spread.p99)} ms`;
}

const OFF_REASONS = {
  mode_off: "서버 설정이 꺼짐",
  unknown_mode: "서버 설정 값을 알 수 없음",
  model_missing: "모델 파일이 서버에 없음",
  sha256_mismatch: "모델 파일이 확인값과 다름",
  config_incomplete: "모델 설정이 비어 있음",
  config_unreadable: "모델 설정을 읽지 못함",
  load_failed: "모델을 불러오지 못함",
};
export const offReason = (reason) =>
  reason ? OFF_REASONS[reason] || reason : null;

// The basis line under the live metrics : the period, the session count and (when any) the running ones.
export function metricsBasis(m, periodName) {
  if (!m) return "";
  const s = m.sessions || {};
  return `${periodName} · 세션 ${number(s.total)}개 기준${s.running ? ` (진행 중 ${number(s.running)}개 포함)` : ""}`;
}

// The answered-sessions line (DM-130 ③) : how many sessions with a known answer the three ratios count, and how
// many answered sessions are still running without a STOP (left out, PM 12/01 decision 4).
export function answeredBasis(a) {
  if (!a || !a.sessions) return "아직 정답 있는 세션 없음";
  const pending = a.pending ? ` · 진행 중 ${number(a.pending)}개 제외` : "";
  return `정답 있는 세션 ${number(a.settled)}개 기준${pending}`;
}
