// C-19-16 (DM-128 ②) : 개요 (01, B + E), 알림, 판정 정책, 연동 · SDK, 문서. Numbers come from the API only :
// the demo query API (or records.json in preview), the user's gateway sessions, and the gateway's /healthz
// (second_stage, through Caddy's /api/gateway/healthz behind sign-in).
import { ArrowRight } from "lucide-react";
import { request } from "./api.js";
import { Empty, ErrorBox, Loading, useResource } from "./components.jsx";
import {
  answeredBasis,
  cumulativeProgress,
  featured,
  latencyText,
  metricsBasis,
  number,
  offReason,
  percent,
  ratio,
  stallRun,
  summarySentence,
  withinPeriod,
} from "./model.js";
import { Guide, SystemPage } from "./pages.jsx";
import {
  DEMO_PERIOD,
  FEATURED,
  PageHead,
  PeriodPicker,
  StepBar,
  StepLegend,
  sessionSub,
  sessionText,
  sessionTitle,
  Status,
  useSessionDetails,
} from "./sessions.jsx";
import { useState } from "react";

const OVERVIEW_ROWS = 10;
const GRAPH_LINES = 4;

export function useGateway(ctx) {
  return useResource(
    (signal) =>
      ctx.preview
        ? Promise.resolve(null)
        : request("/api/gateway/healthz", { signal }),
    [ctx.preview, ctx.revision],
  );
}

// --- 개요 (01) ---

// C-19-16b (DM-130 ②③) : one project's live metrics for the period, counted on the server.
export function useLiveMetrics(ctx, period) {
  return useResource(
    (signal) =>
      ctx.project
        ? request(
            `/api/live/metrics?project_id=${ctx.project.id}&period=${period}`,
            { signal },
          )
        : Promise.resolve(null),
    [ctx.project?.id, period, ctx.revision],
  );
}

const PERIOD_NAMES = { "1h": "1시간", "24h": "24시간", "7d": "7일" };

// Signed in without a project (PM 12/01, decision 1) : no demo numbers in their place.
export function NoProject() {
  return (
    <Empty title="아직 프로젝트가 없습니다">
      프로젝트를 만들고 MAG 키로 에이전트를 연결하면 이 화면에 실시간 세션이
      쌓입니다. <a href="#projects">프로젝트 만들기</a> ·{" "}
      <a href="#integration">연동 · SDK</a> · 2026-10 데모 기록은{" "}
      <a href="#docs/results">문서 › 연구 결과</a>
    </Empty>
  );
}

export function Overview({ data, ctx }) {
  const demo = ctx.showDemo;
  const [period, setPeriod] = useState("24h");
  const metrics = useLiveMetrics(ctx, period);
  const sessions = demo
    ? featured(data.sessions, FEATURED)
    : withinPeriod(ctx.liveRows, period);
  const shown = sessions.slice(0, OVERVIEW_ROWS);
  const details = useSessionDetails(ctx, data, shown);
  if (!demo && ctx.projectsLoading)
    return <Loading text="프로젝트를 읽는 중입니다" />;
  if (!demo && !ctx.project) return <NoProject />;
  const sentence = summarySentence(sessions);
  const periodName = demo ? DEMO_PERIOD : `최근 ${PERIOD_NAMES[period]}`;
  return (
    <div className="overview">
      <div className="overview-bar">
        <span className="muted">
          개요 · {demo ? periodName : `${ctx.project.name} · ${periodName}`}
        </span>
        {!demo && <PeriodPicker value={period} onChange={setPeriod} />}
      </div>
      <section className="headline" aria-label="요약">
        <h1>
          {sentence.step != null ? (
            <>
              {sentence.lead}
              <br />
              step {sentence.step}에서 <span className="stop-word">교착</span>
              으로 판정됐습니다.
            </>
          ) : sentence.earliest != null ? (
            <>
              {sentence.lead} <span className="stop-word">교착</span>으로
              판정됐습니다.
              <small>가장 이른 STOP은 step {sentence.earliest}입니다.</small>
            </>
          ) : (
            sentence.text
          )}
        </h1>
        {demo ? (
          <DemoMetrics data={data} />
        ) : (
          <LiveMetrics metrics={metrics} periodName={periodName} />
        )}
      </section>
      <Pipeline data={data} ctx={ctx} metrics={demo ? null : metrics.data} />
      <section aria-label="세션" className="session-rows">
        <div className="section-head">
          <h2>세션</h2>
          <a href={demo ? "#records" : "#sessions"}>
            {demo
              ? `전체 기록 보기 (${number(data.sessions.length)}개)`
              : "전체 보기"}
          </a>
        </div>
        {!shown.length ? (
          <Empty title="이 기간에 세션이 없습니다">
            에이전트가 MAG 키로 이 프로젝트를 거치면 여기에 나옵니다.{" "}
            <a href="#integration">연동 · SDK</a>
          </Empty>
        ) : details.loading ? (
          <Loading text="세션 단계를 읽는 중입니다" />
        ) : details.error ? (
          <ErrorBox error={details.error} retry={details.retry} />
        ) : (
          <>
            {shown.map((s) => {
              const one = details.data.get(s.id) || { session: s, rows: [] };
              return (
                <SessionRow key={s.id} session={one.session} rows={one.rows} />
              );
            })}
            <StepLegend
              after={shown.some(
                (s) =>
                  s.first_stop != null &&
                  s.mode !== "block" &&
                  s.blocked_step == null,
              )}
            />
          </>
        )}
      </section>
      <div className="overview-cards">
        <section className="card graph" aria-label="누적 진전 신호">
          {details.data && shown.length ? (
            <ProgressChart
              sessions={shown.slice(0, GRAPH_LINES)}
              details={details.data}
            />
          ) : (
            <>
              <h2>누적 진전 신호</h2>
              <p className="muted">
                세션이 있으면 step 마다 진전 신호가 쌓인 수를 그립니다.
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

// The fixed reference numbers of the 2026-10 demo record (67 sessions) : the preview's 개요 and 문서 › 연구 결과.
export function DemoMetrics({ data }) {
  const h = data.headline || {};
  const kept = h.normal_success
    ? (h.normal_success - (h.false_positive || 0)) / h.normal_success
    : null;
  return (
    <div className="metrics-block">
      <dl className="metrics">
        <div>
          <dt>정상 작업 보존</dt>
          <dd>{percent(kept)}</dd>
        </div>
        <div>
          <dt>규칙 판정 지연 p99</dt>
          <dd>{number(data.judgement_ms?.p99)} ms</dd>
        </div>
        <div>
          <dt>교착 판정</dt>
          <dd className="stop">
            {number(h.stall_detected)} / {number(h.stall_reached)}
          </dd>
        </div>
        <div>
          <dt>정상판 오탐</dt>
          <dd>
            {number(h.false_positive)} / {number(h.normal_success)}
          </dd>
        </div>
      </dl>
      <p className="muted small">
        출처 : 2026-10 데모 기록 {number(data.sessions.length)} 세션 (고정
        참고값)
      </p>
    </div>
  );
}

// C-19-16b : the live metrics (GET /api/live/metrics). Every value says what it is counted on.
function LiveMetrics({ metrics, periodName }) {
  const m = metrics.data;
  if (metrics.loading && !m)
    return (
      <div className="metrics-block">
        <p className="muted">지표를 읽는 중입니다</p>
      </div>
    );
  if (metrics.error)
    return (
      <div className="metrics-block">
        <p className="muted">
          지표를 읽지 못했습니다 · {metrics.error.message}
        </p>
      </div>
    );
  const a = m.answered || {};
  const kept = ratio(a.kept);
  const fp = ratio(a.false_positive);
  const detected = ratio(a.stall_detected);
  const second = m.second_stage || {};
  return (
    <div className="metrics-block">
      <dl className="metrics">
        <div>
          <dt>교착 판정</dt>
          <dd className={m.stops.sessions ? "stop" : ""}>
            {number(m.stops.sessions)} / {number(m.sessions.total)}
          </dd>
        </div>
        <div>
          <dt>차단 (403)</dt>
          <dd>{number(m.blocked.sessions)}</dd>
          {m.blocked.refused_requests > 0 && (
            <small className="muted">
              거절한 요청 {number(m.blocked.refused_requests)}개
            </small>
          )}
        </div>
        <div>
          <dt>2차 · 섀도우</dt>
          <dd className="shadow-value">
            {second.called
              ? `${number(second.would_cancel)} / ${number(second.called)}`
              : "—"}
          </dd>
          <small className="muted">
            {second.called
              ? "STOP 을 취소했을 수 / 2차가 본 STOP"
              : "2차가 본 STOP 없음"}
          </small>
        </div>
        <div>
          <dt>정상 작업 보존</dt>
          <dd>{kept ? percent(kept.share) : "—"}</dd>
          <small className="muted">
            {kept ? kept.text : "정답 있는 정상 세션 없음"}
          </small>
        </div>
      </dl>
      <p className="muted small">{metricsBasis(m, periodName)}</p>
      <p className="muted small answered">
        {a.sessions ? (
          <>
            정상판 오탐 {fp ? fp.text : "—"} · 교착 판정{" "}
            {detected ? detected.text : "—"} · {answeredBasis(a)}
          </>
        ) : (
          answeredBasis(a)
        )}
      </p>
      {m.truncated && (
        <p className="muted small">세션이 많아 최근 5,000개만 셌습니다.</p>
      )}
    </div>
  );
}

function SessionRow({ session: s, rows }) {
  const status = <Status session={s} />;
  return (
    <article className="session-row">
      <div className="who">
        {status}
        <h3>{sessionTitle(s)}</h3>
        <div className="muted small">{sessionSub(s, rows)}</div>
      </div>
      <div className="what">
        <StepBar session={s} rows={rows} />
        <p>{sessionText(s)}</p>
        <a href={`#trace/${encodeURIComponent(s.id)}`} className="strong-link">
          세션 자세히 보기 <ArrowRight size={14} aria-hidden="true" />
        </a>
      </div>
    </article>
  );
}

// 01 : one line per session, +1 for every step judged 기준 · 진전 ; the 진전 없음 run before a STOP is shaded.
function ProgressChart({ sessions, details }) {
  const series = sessions.map((s, i) => {
    const rows = details.get(s.id)?.rows || [];
    return {
      s,
      points: cumulativeProgress(rows),
      run: stallRun(rows, s.first_stop),
      color:
        s.first_stop != null
          ? "#C2410C"
          : ["#18181B", "#71717A", "#A1A1AA", "#52525B"][i % 4],
    };
  });
  const maxN = Math.max(2, ...series.flatMap((x) => x.points.map((p) => p.n)));
  const maxV = Math.max(
    1,
    ...series.flatMap((x) => x.points.map((p) => p.value)),
  );
  const x = (n) => 40 + ((n - 1) / (maxN - 1)) * 550;
  const y = (v) => 170 - (v / maxV) * 150;
  const ticks = [
    ...new Set([1, Math.round(maxN / 3), Math.round((2 * maxN) / 3), maxN]),
  ].filter((n) => n >= 1);
  const shade = series.find((x) => x.run && x.s.first_stop != null);
  const describe = series
    .map((x) =>
      x.s.first_stop != null
        ? `${sessionTitle(x.s)}는 step ${x.run?.start ?? x.s.first_stop}부터 평평해져 step ${x.s.first_stop}에서 STOP`
        : `${sessionTitle(x.s)}는 진전 ${x.points.at(-1)?.value ?? 0}까지 쌓임`,
    )
    .join(", ");
  return (
    <>
      <div className="card-head">
        <h2>누적 진전 신호</h2>
        <span className="chart-legend">
          {series.map((x) => (
            <span key={x.s.id}>
              <i style={{ background: x.color }} /> {sessionTitle(x.s)}
            </span>
          ))}
        </span>
      </div>
      <p className="muted small">
        step 마다 기준 · 진전으로 판정된 차례를 누적한 수
      </p>
      <svg
        viewBox="0 0 600 210"
        className="chart"
        role="img"
        aria-label={describe}
      >
        <g stroke="#F4F4F5" strokeWidth="1">
          <path d="M40 20H590M40 70H590M40 120H590M40 170H590" />
        </g>
        {shade && (
          <rect
            x={x(shade.run.start)}
            y="16"
            width={Math.max(2, x(shade.s.first_stop) - x(shade.run.start))}
            height="156"
            fill="#FFF7ED"
          />
        )}
        <g fill="#71717A" fontSize="10">
          {ticks.map((n) => (
            <text key={n} x={x(n)} y="196" textAnchor="middle">
              {n}
            </text>
          ))}
          <text x="30" y="174" textAnchor="end">
            0
          </text>
          <text x="30" y="24" textAnchor="end">
            {maxV}
          </text>
        </g>
        {series.map((x0) => (
          <polyline
            key={x0.s.id}
            fill="none"
            stroke={x0.color}
            strokeWidth="2"
            points={x0.points.map((p) => `${x(p.n)},${y(p.value)}`).join(" ")}
          />
        ))}
        {series
          .filter((x0) => x0.s.first_stop != null)
          .map((x0) => {
            const p = x0.points.find((q) => q.n === x0.s.first_stop);
            if (!p) return null;
            return (
              <g key={x0.s.id}>
                <circle cx={x(p.n)} cy={y(p.value)} r="5" fill="#C2410C" />
                <text
                  x={x(p.n) > 540 ? x(p.n) - 8 : x(p.n) + 8}
                  y={y(p.value) - 10}
                  textAnchor={x(p.n) > 540 ? "end" : "start"}
                  fill="#C2410C"
                  fontSize="11"
                  fontWeight="600"
                >
                  STOP
                </text>
              </g>
            );
          })}
      </svg>
    </>
  );
}

// 판정 파이프라인 (PM 12/01, decision 2 : right under the metrics). The 2nd judgement's mode comes from the gateway's
// /healthz ; the measured latency and the 2nd judgement's shadow results from the live metrics.
function Pipeline({ data, ctx, metrics }) {
  const gateway = useGateway(ctx);
  const second = gateway.data?.second_stage;
  const s = data.system || {};
  const sdk = ctx.project
    ? ctx.lastEvent
      ? [
          "ok",
          `마지막 이벤트 ${new Date(ctx.lastEvent).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}`,
        ]
      : ["off", "아직 받은 이벤트가 없습니다"]
    : ["off", "데모 기록 · 실시간 수신 없음"];
  const rule = [
    "ok",
    `켜짐 · ${s.criteria_version || "—"} · 진전 없음 ${number(s.n)} step이면 STOP`,
  ];
  const ruleLatency = metrics && latencyText(metrics.latency_ms?.rule);
  const secondLatency = metrics && latencyText(metrics.latency_ms?.second);
  const shadow = metrics?.second_stage;
  return (
    <section className="card pipeline" aria-label="판정 파이프라인">
      <h2>판정 파이프라인</h2>
      <div className="pipes">
        <PipeLine tone={sdk[0]} name="SDK 수신" text={sdk[1]} />
        <PipeLine
          tone={rule[0]}
          name="1차 · 규칙 판정"
          text={rule[1]}
          detail={
            metrics
              ? ruleLatency
                ? `판정 지연 ${ruleLatency} · ${number(metrics.latency_ms.rule.n)}회`
                : "이 기간에 잰 판정 지연 없음"
              : null
          }
        />
        <PipeLine
          {...secondStageLine(ctx, gateway, second)}
          name="2차 · 판정 모델"
          detail={
            metrics
              ? shadow?.called
                ? `이 기간 STOP ${number(shadow.called)}개를 봄 · 취소했을 것 ${number(shadow.would_cancel)} · 실제 취소 ${number(shadow.cancelled)}${secondLatency ? ` · 지연 ${secondLatency}` : ""}`
                : "이 기간에 2차가 본 STOP 없음"
              : null
          }
        />
      </div>
    </section>
  );
}
export function secondStageLine(ctx, gateway, second) {
  if (ctx.preview)
    return { tone: "off", text: "미리보기는 서버 상태를 읽지 않습니다" };
  if (gateway.loading) return { tone: "off", text: "서버 상태를 읽는 중" };
  if (gateway.error || !second)
    return { tone: "off", text: "서버 상태를 읽지 못했습니다" };
  if (second.mode === "shadow")
    return { tone: "shadow", text: "섀도우 · 기록만, 결과 반영 안 함" };
  if (second.mode === "on")
    return {
      tone: "ok",
      text: `켜짐 · STOP 을 취소할 수 있음 (세션마다 최대 ${number(second.max_cancels)}회)`,
    };
  return {
    tone: "off",
    text: `꺼짐${second.reason ? ` · ${offReason(second.reason)}` : ""}`,
  };
}
function PipeLine({ tone, name, text, detail }) {
  return (
    <div className="pipe">
      <i className={`dot ${tone}`} aria-hidden="true" />
      <div>
        <b>{name}</b>
        <div className="muted">{text}</div>
        {detail && <div className="muted small">{detail}</div>}
      </div>
    </div>
  );
}

// --- 알림 ---

export function Alerts({ data, ctx }) {
  const demo = ctx.showDemo;
  if (!demo && ctx.projectsLoading)
    return <Loading text="프로젝트를 읽는 중입니다" />;
  if (!demo && !ctx.project)
    return (
      <div className="stack">
        <PageHead title="알림" />
        <NoProject />
      </div>
    );
  const list = (demo ? featured(data.sessions, FEATURED) : ctx.liveRows)
    .filter((s) => s.first_stop != null)
    .sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)));
  const day = Date.now() - 86400e3;
  return (
    <div className="stack">
      <PageHead
        title="알림"
        sub={
          demo
            ? `데모 기록 (${DEMO_PERIOD}) 에서 화면에 보이는 세션의 STOP 판정입니다.`
            : `${ctx.project.name} 의 STOP 판정입니다. 메뉴의 숫자는 최근 24시간에 STOP 이 난 세션 수입니다.`
        }
      />
      {!list.length ? (
        <Empty title="STOP 판정이 없습니다">
          모든 세션이 개입 없이 진행됐습니다.
        </Empty>
      ) : (
        <ul className="alert-list">
          {list.map((s) => (
            <li
              key={s.id}
              className={
                !demo && Date.parse(s.started_at) >= day ? "recent" : ""
              }
            >
              <i className="dot stop" aria-hidden="true" />
              <div>
                <b>
                  {sessionTitle(s)} · STOP step {s.first_stop}
                  {s.blocked_step != null ? ` · 차단 ${s.blocked_step}` : ""}
                </b>
                <p>
                  {s.stop_text ||
                    `step ${s.first_stop}에서 STOP 판정이 기록되었습니다.`}
                </p>
                <span className="muted small">
                  {s.started_at
                    ? new Date(s.started_at).toLocaleString("ko-KR", {
                        timeZone: "Asia/Seoul",
                      })
                    : "시각 없음"}
                </span>
              </div>
              <a href={`#trace/${encodeURIComponent(s.id)}`}>판정 근거 보기</a>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">알림의 읽음 여부는 저장하지 않습니다.</p>
    </div>
  );
}

// --- 판정 정책 ---

export function Policy({ data, ctx }) {
  const gateway = useGateway(ctx);
  const second = gateway.data?.second_stage;
  const line = secondStageLine(ctx, gateway, second);
  return (
    <div className="stack">
      <PageHead
        title="판정 정책"
        sub="1 차 규칙은 동결된 기준이고, 2 차 판정 모델의 모드는 서버가 정합니다."
      />
      <SystemPage data={data} part="criteria" />
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>2 차 판정 모델</h2>
            <p>대화 과제의 STOP 차례에만 발화 쌍을 다시 봅니다.</p>
          </div>
        </div>
        <dl className="key-values">
          <div>
            <dt>모드</dt>
            <dd>
              <i className={`dot ${line.tone}`} aria-hidden="true" />{" "}
              {line.text}
            </dd>
          </div>
          {second && (
            <>
              <div>
                <dt>모델</dt>
                <dd className="mono">{second.model || "—"}</dd>
              </div>
              <div>
                <dt>진전 확률 기준</dt>
                <dd>{number(second.threshold)}</dd>
              </div>
            </>
          )}
        </dl>
      </section>
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>관측 · 차단</h2>
            <p>
              STOP 뒤의 요청을 그대로 보낼지 (관측) 403 으로 막을지 (차단) 는
              프로젝트마다 정합니다.
            </p>
          </div>
          {!ctx.preview && (
            <a className="button" href="#projects">
              프로젝트 관리
            </a>
          )}
        </div>
      </section>
    </div>
  );
}

// --- 연동 · SDK ---

export function Integration({ children }) {
  return (
    <div className="stack">
      <PageHead
        title="연동 · SDK"
        sub="에이전트의 모델 요청을 MAG 로 보내는 방법과 연결 계약입니다."
      />
      {children}
    </div>
  );
}

// --- 문서 ---

const DOC_TABS = [
  ["guide", "사용 가이드"],
  ["system", "시스템 구조"],
  ["results", "연구 결과 (2026-10 데모 67 세션)"],
];
export function Docs({ data, open, selectedId, children }) {
  const tab = DOC_TABS.some(([k]) => k === selectedId) ? selectedId : "guide";
  const stall = featured(data.sessions, FEATURED).find(
    (s) => s.first_stop != null,
  );
  const tasks = Object.entries(data.task_names || {}).filter(([id]) =>
    data.sessions.some((s) => s.task === id && s.variant === "stall"),
  );
  return (
    <div className="stack">
      <PageHead title="문서" />
      <div className="tabs page-tabs" role="tablist" aria-label="문서">
        {DOC_TABS.map(([key, name]) => (
          <a
            key={key}
            role="tab"
            aria-selected={tab === key}
            href={`#docs/${key}`}
          >
            {name}
          </a>
        ))}
      </div>
      {tab === "guide" ? (
        <>
          <Guide part="reading" open={open} representative={stall?.id} />
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>정상판과 교착판 비교</h2>
                <p>같은 과제의 두 기록을 나란히 봅니다.</p>
              </div>
            </div>
            <ul className="link-list">
              {tasks.map(([id, name]) => (
                <li key={id}>
                  <a href={`#compare/${encodeURIComponent(id)}`}>{name}</a>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : (
        children[tab]
      )}
    </div>
  );
}
