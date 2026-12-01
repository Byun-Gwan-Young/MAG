import { Fragment, useEffect, useRef, useState } from "react";
import GuideQuickstart from "./GuideQuickstart.jsx";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  KeyRound,
  Layers,
  LogOut,
  Pause,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import {
  logout,
  patch,
  post,
  remove,
  request,
} from "./api.js";
import {
  Badge,
  Empty,
  ErrorBox,
  JsonView,
  KeyValue,
  Loading,
  Panel,
  SessionTable,
  Timeline,
  useResource,
} from "./components.jsx";
import {
  date,
  groupedStats,
  label,
  number,
  percent,
  stepFromApi,
  tokenSeries,
} from "./model.js";

export function SessionViewer({ session, api = false, issueDefs }) {
  const resource = useResource(
    async (signal) => {
      if (!api || session.loaded) return session;
      const id = encodeURIComponent(session.id);
      const [detail, steps] = await Promise.all([
        request(`/api/sessions/${id}`, { signal }),
        request(`/api/sessions/${id}/steps`, { signal }),
      ]);
      if (!Array.isArray(steps.steps))
        throw new Error("세션 단계 응답을 확인해 주세요.");
      return {
        ...session,
        name: detail.session?.scenario?.korean_name,
        title: detail.session?.scenario?.title,
        step_rows: steps.steps.map((f) => stepFromApi(f, session.roles)),
        loaded: true,
      };
    },
    [session.id, api],
  );
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const rows = resource.data?.step_rows || [];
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
  if (resource.loading)
    return <Loading text="세션 단계의 판정 기록을 읽는 중입니다" />;
  if (resource.error)
    return <ErrorBox error={resource.error} retry={resource.retry} />;
  const s = resource.data;
  const step = rows[Math.min(index, rows.length - 1)];
  const change = (i) => {
    setIndex(i);
    setPlaying(false);
  };
  const previous =
    step && rows.slice(0, index).findLast((r) => r.agent === step.agent);
  return (
    <>
      <Panel
        title={s.name || `${s.task_name} · ${label(s.variant)}`}
        subtitle={`${label(s.mode)} · ${label(s.class)} · ${s.steps} 단계 · ${number(s.tokens)} 토큰`}
        action={<Badge session={s} />}
      >
        <div className="session-meta">
          <code>{s.id}</code>
          <span>{date(s.started_at)}</span>
        </div>
        {!rows.length ? (
          <Empty title="이 세션에는 재생할 단계 기록이 없습니다" />
        ) : (
          <>
            <Timeline
              steps={rows}
              selected={step.n}
              onSelect={(n) => change(rows.findIndex((x) => x.n === n))}
            />
            <div className="legend">
              <span>
                <i className="progress" />
                진행·기준
              </span>
              <span>
                <i className="stagnant" />
                정체
              </span>
              <span>
                <i className="stop" />
                STOP
              </span>
              <span>
                <i className="blocked" />
                차단
              </span>
            </div>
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
                {playing ? <Pause size={15} /> : <Play size={15} />}{" "}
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
                {index + 1} / {rows.length} 단계
              </span>
            </div>
            <TokenChart steps={rows} />
            <StepTable
              steps={rows}
              selected={step.n}
              onSelect={(n) => change(rows.findIndex((x) => x.n === n))}
              utteranceLog={s.utterance_log}
            />
          </>
        )}
      </Panel>
      {step && (
        <Panel
          title={`${step.n}단계 · ${step.role || step.agent || "역할 미기록"}`}
          subtitle={`판정 상태 · ${step.label || step.state || "관측값 없음"}`}
        >
          <div className="step-layout">
            <div>
              {step.basis && !step.stop && (
                <p className="basis-line">
                  <b>판정 근거</b> {step.basis}
                </p>
              )}
              {step.stop && (
                <div className="stop-message">
                  <b>STOP · {step.stop.t}</b>
                  <p>{step.stop.text}</p>
                </div>
              )}
              {step.blocked && (
                <div className="notice">
                  차단 모드에서 요청을 업스트림으로 전달하지 않고 403으로 반환한
                  단계입니다.
                </div>
              )}
              <KeyValue
                entries={[
                  [
                    "테스트",
                    step.tests
                      ? `${number(step.tests[0])} / ${number(step.tests[1])} 통과`
                      : null,
                  ],
                  [
                    "변경 파일",
                    step.paths?.length
                      ? step.paths.join(", ")
                      : step.tests == null
                        ? null
                        : "바뀐 파일 없음",
                  ],
                  ["작업 상태", step.report?.status],
                  ["인계 대상", step.report?.handoff],
                  [
                    "채택 항목",
                    step.report?.adopted == null
                      ? null
                      : number(step.report.adopted),
                  ],
                  [
                    "도구 호출 / 오류",
                    `${number(step.tools)} / ${number(step.tool_errors)}`,
                  ],
                  ["이번 토큰", tokenText(step.tok)],
                  ["누적 토큰", tokenText(step.cum)],
                  ["누적 크레딧 (추정)", number(step.cumc)],
                ]}
              />
            </div>
            <div className="detail-box">
              <h3>미해결 쟁점</h3>
              {step.report ? (
                <>
                  <p className="muted">
                    {previous?.report
                      ? `같은 역할의 ${previous.n}단계와 비교`
                      : "같은 역할의 이전 보고가 없습니다"}
                  </p>
                  <div className="chips">
                    {step.report.issue_ids?.length ? (
                      step.report.issue_ids.map((id) => (
                        <span key={id} title={issueDefs?.[s.scenario]?.[id]}>
                          {id}
                        </span>
                      ))
                    ) : (
                      <span>쟁점 없음</span>
                    )}
                  </div>
                  {previous?.report && (
                    <KeyValue
                      entries={[
                        [
                          "추가",
                          step.report.issue_ids
                            .filter(
                              (x) => !previous.report.issue_ids.includes(x),
                            )
                            .join(", ") || "없음",
                        ],
                        [
                          "빠짐",
                          previous.report.issue_ids
                            .filter((x) => !step.report.issue_ids.includes(x))
                            .join(", ") || "없음",
                        ],
                      ]}
                    />
                  )}
                </>
              ) : (
                <p className="muted">
                  검증된 보고가 없어 쟁점 변화를 확인할 수 없습니다.
                </p>
              )}
              <div className="notice">
                목록에서 빠졌다는 사실만으로 해결이 증명되지는 않습니다. 파일
                변화는 직전 단계 기준이며, 같은 역할 기준의 변화와 다를 수
                있습니다.
              </div>
            </div>
          </div>
        </Panel>
      )}
    </>
  );
}
// C-19-16c (DM-139 ②) : the cumulative token line (it replaces C-19-9b's bars). Step across, cumulative tokens
// (input + output, the API's value) up ; 진전 없음 runs shaded as on the overview's progress chart, a dashed line
// and "STOP" at a STOP step, "403" at a blocked step, the line grey after the first STOP (the tokens a STOP in
// block mode would have saved). Plain SVG : no chart library, nothing from a CDN.
const H = 200;
const PAD = { left: 56, right: 16, top: 26, bottom: 30 };
const compact = (v) =>
  v >= 1e6
    ? `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`
    : v >= 1e5
      ? `${Math.round(v / 1e3)}k`
      : v >= 1e4
        ? `${(v / 1e3).toFixed(1)}k`
        : number(v);

// The drawing is as wide as its box (1 unit = 1 px), so the labels keep their size on a phone.
function useBoxWidth(initial = 600) {
  const ref = useRef(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setWidth(Math.max(280, w));
    };
    update();
    const watch = new ResizeObserver(update);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width];
}

export function TokenChart({ steps }) {
  const t = tokenSeries(steps);
  const [box, W] = useBoxWidth();
  if (t.points.length < 2)
    return (
      <div className="token-chart" ref={box}>
        <span className="muted small">차례별 누적 토큰</span>
        <p className="muted token-chart-empty">
          차례가 2 개 이상이면 그래프가 나옵니다.
        </p>
      </div>
    );
  const lo = t.first;
  const hi = Math.max(t.last, lo + 1);
  const max = Math.max(1, t.max);
  const step = (W - PAD.left - PAD.right) / (hi - lo);
  const x = (n) => PAD.left + (n - lo) * step;
  const y = (v) => H - PAD.bottom - (v / max) * (H - PAD.top - PAD.bottom);
  const ticks = [
    ...new Set([
      lo,
      Math.round(lo + (hi - lo) / 3),
      Math.round(lo + (2 * (hi - lo)) / 3),
      hi,
    ]),
  ];
  const at = new Map(t.points.map((p) => [p.n, p.cum]));
  // The level a step without its own value sits at (a 403 step keeps the total it had).
  const level = (n) =>
    at.get(n) ?? [...t.points].reverse().find((p) => p.n < n)?.cum ?? 0;
  const line = (pts) => pts.map((p) => `${x(p.n)},${y(p.cum)}`).join(" ");
  const half = Math.min(step / 2, 12);
  const left = PAD.left;
  const right = W - PAD.right;
  let lastLabel = -Infinity;
  const stopLabels = t.stops.map((n) => {
    const show = x(n) - lastLabel > 36;
    if (show) lastLabel = x(n);
    return { n, show };
  });
  const describe = [
    `차례 ${lo}부터 ${t.last}까지 누적 토큰 ${number(t.points[0].cum)}에서 ${number(t.points.at(-1).cum)}`,
    t.stalls.length &&
      `진전 없는 구간 ${t.stalls.map((r) => (r.start === r.end ? `${r.start}` : `${r.start}~${r.end}`)).join(", ")}`,
    t.stops.length && `STOP 차례 ${t.stops.join(", ")}`,
    t.blocked.length && `403 차단 차례 ${t.blocked.join(", ")}`,
    t.unmeasured && `측정 안 된 차례 ${t.unmeasured}개`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="token-chart" ref={box}>
      <div className="token-chart-head">
        <span className="muted small">
          차례별 누적 토큰 (입력 + 출력)
          {t.firstStop != null && ` · STOP 뒤는 회색`}
          {t.unmeasured > 0 && ` · 측정 안 된 차례에서 선이 끊깁니다`}
        </span>
        {t.stalls.length > 0 && (
          <span className="chart-legend">
            <span>
              <i className="stall-swatch" /> 진전 없음
            </span>
          </span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart token-line"
        role="img"
        aria-label={describe}
      >
        {t.stalls.map((r) => (
          <rect
            key={r.start}
            className="stall-band"
            x={Math.max(left, x(r.start) - half)}
            y={PAD.top - 6}
            width={
              Math.min(right, x(r.end) + half) - Math.max(left, x(r.start) - half)
            }
            height={H - PAD.top - PAD.bottom + 6}
            fill="#FFF7ED"
          />
        ))}
        <g stroke="#F4F4F5" strokeWidth="1">
          {[0, 0.5, 1].map((f) => (
            <line
              key={f}
              x1={left}
              x2={right}
              y1={y(max * f)}
              y2={y(max * f)}
            />
          ))}
        </g>
        <g fill="#71717A" fontSize="10" className="tabular">
          {ticks.map((n) => (
            <text key={n} x={x(n)} y={H - 12} textAnchor="middle">
              {n}
            </text>
          ))}
          <text x={left - 8} y={y(0) + 4} textAnchor="end">
            0
          </text>
          <text x={left - 8} y={y(max) + 4} textAnchor="end">
            {compact(max)}
          </text>
          <text x={left - 8} y={H - 12} textAnchor="end">
            차례
          </text>
        </g>
        {stopLabels.map(({ n, show }) => (
          <g key={n} className="stop-line">
            <line
              x1={x(n)}
              x2={x(n)}
              y1={PAD.top - 6}
              y2={H - PAD.bottom}
              stroke="#C2410C"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
            {show && (
              <text
                x={x(n) > right - 30 ? x(n) - 4 : x(n) + 4}
                y={PAD.top - 10}
                textAnchor={x(n) > right - 30 ? "end" : "start"}
                fill="#C2410C"
                fontSize="11"
                fontWeight="600"
              >
                STOP
              </text>
            )}
          </g>
        ))}
        {t.segments.map((seg) => {
          const before = seg.filter((p) => !p.after);
          const after = seg.filter((p) => p.after);
          // The grey part starts at the last point before the STOP, so the line has no gap.
          const joined = before.length ? [before.at(-1), ...after] : after;
          return (
            <g key={seg[0].n}>
              {before.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#18181B"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  points={line(before)}
                />
              )}
              {after.length > 0 && joined.length > 1 && (
                <polyline
                  className="after-line"
                  fill="none"
                  stroke="#A1A1AA"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  points={line(joined)}
                />
              )}
            </g>
          );
        })}
        {t.points.map((p) => (
          <circle
            key={p.n}
            cx={x(p.n)}
            cy={y(p.cum)}
            r={t.stops.includes(p.n) ? 4 : 2.5}
            fill={
              t.stops.includes(p.n)
                ? "#C2410C"
                : p.after
                  ? "#A1A1AA"
                  : "#18181B"
            }
          >
            <title>{`${p.n}차례 · 누적 ${number(p.cum)} 토큰`}</title>
          </circle>
        ))}
        {t.blocked.map((n) => (
          <g key={n} className="blocked-mark">
            <rect
              x={x(n) - 4}
              y={y(level(n)) - 4}
              width="8"
              height="8"
              rx="1.5"
              fill="#FFFFFF"
              stroke="#18181B"
              strokeWidth="1.5"
            >
              <title>{`${n}차례 · 403 차단 (업스트림으로 보내지 않음)`}</title>
            </rect>
            {t.blockedLabels.includes(n) && (
              <text
                x={x(n) > right - 30 ? x(n) - 8 : x(n)}
                y={y(level(n)) + 18}
                textAnchor={x(n) > right - 30 ? "end" : "middle"}
                fill="#18181B"
                fontSize="10"
                fontWeight="600"
              >
                403
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

const tokenText = (v) => (v == null ? "측정 안 됨" : number(v));

// C-19-9b: one row per step : this step's tokens, the running total and the basis line (why the step was judged as
// it was, built on the server from recorded signal values). A row opens to role · utterance excerpt · basis. The
// excerpt exists only for a gateway project whose owner turned the utterance log on ; demo records never show one.
function saidNote(utteranceLog) {
  if (utteranceLog === undefined || utteranceLog === null)
    return "데모 기록은 발화를 표시하지 않습니다.";
  if (!utteranceLog)
    return "이 프로젝트는 발화 기록이 꺼져 있어 응답 본문을 저장하지 않았습니다. 프로젝트 설정에서 켤 수 있습니다.";
  return "이 단계에 저장된 발화가 없습니다 (도구 호출만 있었거나 7 일이 지나 지워졌습니다).";
}

function StepTable({ steps, selected, onSelect, utteranceLog }) {
  const stop = steps.find((s) => s.stop)?.n;
  const [open, setOpen] = useState(() => new Set());
  const toggle = (n) =>
    setOpen((now) => {
      const next = new Set(now);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });
  return (
    <div className="table-wrap step-table">
      <table>
        <thead>
          <tr>
            <th>단계</th>
            <th>역할</th>
            <th>판정</th>
            <th>이번 토큰</th>
            <th>누적 토큰</th>
            <th>판정 근거</th>
            <th>
              <span className="sr-only">펼치기</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {steps.map((s) => (
            <Fragment key={s.n}>
              <tr
                className={
                  (s.n === selected ? "selected " : "") +
                  (stop != null && s.n > stop ? "after-stop" : "")
                }
              >
                <td data-label="단계">
                  <button className="table-link" onClick={() => onSelect(s.n)}>
                    {s.n}
                  </button>
                </td>
                <td data-label="역할">{s.role || s.agent || "—"}</td>
                <td data-label="판정">
                  {s.stop ? "STOP" : s.label || s.state || "—"}
                </td>
                <td data-label="이번 토큰" className="mono">
                  {tokenText(s.tok)}
                </td>
                <td data-label="누적 토큰" className="mono">
                  {tokenText(s.cum)}
                </td>
                <td data-label="판정 근거" className="basis">
                  {s.basis || "—"}
                </td>
                <td className="expand">
                  <button
                    className="icon-button"
                    aria-expanded={open.has(s.n)}
                    aria-label={`${s.n}단계 ${open.has(s.n) ? "접기" : "펼치기"}`}
                    onClick={() => toggle(s.n)}
                  >
                    {open.has(s.n) ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                </td>
              </tr>
              {open.has(s.n) && (
                <tr className="step-expanded">
                  <td colSpan={7}>
                    <dl>
                      <dt>역할</dt>
                      <dd>{s.role || s.agent || "역할 미기록"}</dd>
                      <dt>발화 앞부분</dt>
                      <dd>
                        {s.said?.length ? (
                          s.said.map((u) => (
                            <blockquote key={u.call} className="said">
                              {u.text}
                            </blockquote>
                          ))
                        ) : (
                          <span className="muted">{saidNote(utteranceLog)}</span>
                        )}
                      </dd>
                      <dt>판정 근거</dt>
                      <dd>{s.basis || "—"}</dd>
                    </dl>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Compare({ data, open, task: initial }) {
  const tasks = Object.entries(data.task_names).filter(([id]) =>
    data.sessions.some((s) => s.task === id),
  );
  const [task, setTask] = useState(
    tasks.some(([id]) => id === initial) ? initial : tasks[0]?.[0],
  );
  const options = (variant) =>
    data.sessions.filter(
      (s) => s.task === task && s.variant === variant && s.mode === "observe",
    );
  const [chosen, setChosen] = useState({});
  const normal =
    options("normal").find((s) => s.id === chosen.normal) ||
    options("normal")[0];
  const stall =
    options("stall").find((s) => s.id === chosen.stall) || options("stall")[0];
  return (
    <div className="stack">
      <Panel
        title="정상판과 교착판 비교"
        subtitle="같은 과제의 기록을 나란히 봅니다. 유도된 교착 실험이며 일반 탐지 성능으로 해석하지 않습니다."
      >
        <select
          aria-label="비교 시나리오"
          value={task}
          onChange={(e) => {
            setTask(e.target.value);
            setChosen({});
          }}
        >
          {tasks.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </Panel>
      <div className="grid-two">
        {[
          ["normal", normal],
          ["stall", stall],
        ].map(([variant, s]) => (
          <Panel
            key={variant}
            title={label(variant)}
            action={
              <span className={`badge ${variant === "normal" ? "ok" : "stop"}`}>
                {variant === "normal" ? "비교 기준" : "유도한 교착"}
              </span>
            }
          >
            <select
              className="wide-select"
              aria-label={`${label(variant)} 세션 선택`}
              value={s?.id || ""}
              onChange={(e) =>
                setChosen((v) => ({ ...v, [variant]: e.target.value }))
              }
            >
              {options(variant).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.short} · {label(row.class)} · {row.steps}단계
                </option>
              ))}
            </select>
            {s ? (
              <>
                <KeyValue
                  entries={[
                    ["결과", label(s.class)],
                    ["단계", number(s.steps)],
                    ["토큰", number(s.tokens)],
                    ["첫 STOP", s.first_stop ?? "없음"],
                    ["크레딧", number(s.credits)],
                  ]}
                />
                <button onClick={() => open(s.id)}>
                  세션 상세로 보기
                  <ArrowRight size={15} />
                </button>
              </>
            ) : (
              <Empty />
            )}
          </Panel>
        ))}
      </div>
      <Panel
        title="교착판에서 달라진 조건"
        subtitle="동결된 실험 시나리오의 변경 내역입니다."
      >
        {data.pairs?.[task]?.lines?.length ? (
          <pre className="diff">
            {data.pairs[task].lines.map((x, i) => (
              <span
                key={i}
                className={x.line.startsWith("+") ? "added" : "removed"}
              >
                {x.where}: {x.line}
                {"\n"}
              </span>
            ))}
          </pre>
        ) : (
          <Empty title="표시할 변경 줄이 없습니다" />
        )}
        <p className="muted">
          시나리오 변경 항목 ·{" "}
          {(data.pairs?.[task]?.scenario_keys || []).join(", ") ||
            "없음 / 별도 기록 없음"}
        </p>
      </Panel>
    </div>
  );
}

export function Statistics({ data }) {
  const groups = groupedStats(data.sessions);
  const max = Math.max(1, ...groups.map((g) => g.count));
  return (
    <div className="stack">
      <div className="grid-two">
        <Panel
          title="시나리오별 세션"
          subtitle="현재 조회한 유효 세션 · 관측과 차단 포함"
        >
          <div className="bar-list">
            {groups.map((g) => (
              <div key={g.task}>
                <span>{g.name}</span>
                <div>
                  <i style={{ width: `${(g.count / max) * 100}%` }} />
                </div>
                <b>{g.count}</b>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="결과 분포" subtitle="전체 세션의 최종 결과">
          <div className="result-grid">
            {["success", "stalled", "escalated", "other"].map((k) => (
              <div key={k}>
                <span>{label(k)}</span>
                <strong>
                  {data.sessions.filter((s) => s.class === k).length}
                </strong>
              </div>
            ))}
          </div>
        </Panel>
      </div>
      <Panel
        title="시나리오 요약"
        subtitle="현재 API 응답에서 계산한 집계입니다. STOP은 실제 교착과 다를 수 있습니다."
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>시나리오</th>
                <th>세션</th>
                <th>성공</th>
                <th>교착</th>
                <th>STOP</th>
                <th>총 토큰</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.task}>
                  <td>{g.name}</td>
                  <td>{g.count}</td>
                  <td>{g.success}</td>
                  <td>{g.stall}</td>
                  <td>{g.stop}</td>
                  <td>{number(g.tokens)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel
        title="차단 세션의 절감 결과"
        subtitle="같은 시나리오 관측 평균과 비교 · 동결된 본 실행 집계"
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>시나리오</th>
                <th>차단 실행</th>
                <th>STOP</th>
                <th>토큰 절감</th>
                <th>크레딧 절감</th>
                <th>판정기 효과</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(data.headline.block || {}).map(([id, row]) => (
                <tr key={id}>
                  <td>{id}</td>
                  <td>{row.runs}</td>
                  <td>{row.with_stop}</td>
                  <td>{percent(row.token_saving)}</td>
                  <td>{percent(row.credit_saving)}</td>
                  <td>
                    {row.judged
                      ? "STOP이 난 시나리오"
                      : "판정기 효과로 해석하지 않음"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

// C-19-16 : the old 시스템 구조 screen in three parts — the flow (문서), the judgement set-up (판정 정책) and the
// connection contract with an observation example (연동 · SDK).
export function SystemPage({ data, part }) {
  const s = data.system;
  if (part === "criteria")
    return (
      <Panel
        title="판정 구성"
        subtitle="동결된 판정 기준입니다. 화면에서 바꾸지 않습니다."
      >
        <KeyValue
          entries={[
            ["교착 기준", s.criteria_version],
            ["진행 판정", s.progress_version],
            ["설명 버전", s.explanation_version],
            ["연속 단계 n", s.n],
            ["정체 기준 k", s.k],
            ["차단 상태 코드", s.block_status],
          ]}
        />
      </Panel>
    );
  if (part === "contract")
    return (
      <>
        <Panel
          title="연결 계약"
          subtitle="에이전트가 MAG 를 거칠 때 쓰는 경로와 헤더입니다."
        >
          <KeyValue
            entries={[
              ["모델 요청", s.chat_route],
              ["세션 등록", s.session_route],
              ["관측 전송", s.observation_route],
              ["세션 헤더", s.session_header],
              ["턴 헤더", s.turn_header],
              ["관측 / 차단 포트 (데모 실험)", `${s.port_observe} / ${s.port_block}`],
            ]}
          />
        </Panel>
        <Panel
          title="관측 요청 예시"
          subtitle={`스키마 검증 ${data.example?.schema_checked ? "확인됨" : "미확인"} · 실제 기록의 구조화 값`}
        >
          <JsonView value={data.example?.body || {}} />
        </Panel>
      </>
    );
  return (
    <Panel
      title="요청과 관측의 흐름"
      subtitle="에이전트의 모델 요청이 MAG 를 거쳐 업스트림 모델로 가고, 판정은 기록으로 남습니다."
    >
      <ol className="architecture">
        {[
          ["멀티에이전트", "작업 실행 · 테스트"],
          ["MAG 게이트웨이", "모델 요청 관측 · 차단"],
          ["업스트림 모델", s.model],
          ["판정 기록", "PostgreSQL · 구조화 기록"],
        ].map(([title, sub]) => (
          <li className="architecture-node" key={title}>
            <b>{title}</b>
            <span>{sub}</span>
          </li>
        ))}
      </ol>
      <p className="muted">
        실행기가 관측 API로 작업 근거를 보내고, 화면은 조회 API로 기록을 읽습니다.
      </p>
    </Panel>
  );
}

// C-19-9: the service gateway on this site's own address (Caddy routes /v1/* and /sessions/* to it).
const siteOrigin = () =>
  typeof location === "undefined" ? "https://mag.ai.kr" : location.origin;

const MAG_PYTHON_EXAMPLE = `import os
from uuid import uuid4
from openai import OpenAI

# 에이전트 작업을 시작할 때 한 번 만들고, 같은 작업 동안 재사용합니다.
session_id = str(uuid4())
client = OpenAI(
    base_url="https://mag.ai.kr/v1",
    api_key=os.environ["LLM_API_KEY"],
    default_headers={
        "X-Guardrail-Key": os.environ["MAG_API_KEY"],
        "X-Guardrail-Session": session_id,
    },
)

response = client.chat.completions.create(
    model=os.environ["LLM_MODEL"],
    messages=[{"role": "user", "content": "연결 확인이라고 답해 주세요."}],
)
print(response.choices[0].message.content)
print("MAG 세션 ID:", session_id)`;

// C-19-17 (DM-135, DM-136) : the judgement needs observations. One observation per agent utterance, with the
// termination context (without it every step is unmeasured and no STOP comes). examples/autogen has the full example.
const MAG_OBSERVE_EXAMPLE = `import httpx  # openai 를 설치하면 함께 설치됩니다

# 연결 코드와 같은 파일에 둡니다 (os · session_id 를 그대로 씁니다).
# 에이전트가 한 번 말할 때마다 (step 1, 2, 3 …) 같은 세션으로 관측 하나를 보냅니다.
# open_issues · adopted : 그 발화에서 읽은 미해결 쟁점 · 합의 항목 (읽지 못했으면 None)
def mag_observe(step, agent, open_issues, adopted):
    httpx.post(
        "https://mag.ai.kr/sessions/observations",
        headers={
            "X-Guardrail-Key": os.environ["MAG_API_KEY"],
            "X-Guardrail-Session": session_id,
        },
        json={
            "step_id": step,
            "agent_id": agent,
            "llm_turns": [step],
            "progress_source": "conversation",
            "progress_metric": {"conversation": ["adopted_items", "new_issue_ids"], "artifact": []},
            "conversation": {"source_kind": "structured",
                             "open_issue_ids": open_issues, "adopted_items": adopted},
            "termination_context": {"declaration": "none", "source_kind": "scenario_rule",
                                    "evidence": "완료 선언 없음"},
        },
    ).raise_for_status()`;

// PR #6 : the connection guide (상세 7 단계 · 요약). C-19-16 : it sits whole on 연동 · SDK ; the reading notes and
// the representative session go to 문서 › 사용 가이드 (part="reading").
export function Guide({ part, open, representative }) {
  const origin = siteOrigin();
  if (part === "reading")
    return (
      <Panel title="판정 결과를 읽을 때">
        <ul className="reading">
          <li>
            STOP은 자동 규칙의 신호입니다. 성공한 정상판에 STOP이 나면 오탐으로 집계합니다.
            쟁점 감소만으로 해결이 증명되지는 않습니다. 작업·테스트 근거를 함께 확인하세요.
          </li>
          <li>
            이 데모의 교착판은 의도적으로 유도한 실험입니다. 현재 수치를 일반적인
            에이전트 탐지 성능으로 확장하지 마세요.
          </li>
          <li>
            관측의 절감은 STOP 에서 멈췄다면의 추정이고, 차단의 절감은 실제로 막은 뒤의
            사용량입니다. 둘을 나눠서 봅니다.
          </li>
        </ul>
        {representative && (
          <button className="primary" onClick={() => open(representative)}>
            대표 세션 보기 <ArrowRight size={15} />
          </button>
        )}
      </Panel>
    );
  return (
    <GuideQuickstart
      origin={origin}
      example={MAG_PYTHON_EXAMPLE.replace("https://mag.ai.kr", origin)}
      observe={MAG_OBSERVE_EXAMPLE.replace("https://mag.ai.kr", origin)}
    />
  );
}
export function LivePage({ preview }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const [updated, setUpdated] = useState(null);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (preview || paused) return;
    let active = true;
    const controller = new AbortController();
    let timer;
    const poll = async () => {
      try {
        const list = await request("/api/live/sessions", {
          signal: controller.signal,
        });
        const one = selected
          ? await request(
              `/api/live/sessions/${encodeURIComponent(selected)}`,
              { signal: controller.signal },
            )
          : null;
        if (active) {
          setRows(list.sessions || []);
          setUpdated(list.now);
          setDetail(one?.session || null);
          setError(null);
        }
      } catch (e) {
        if (active) setError(e);
      } finally {
        if (active) timer = setTimeout(poll, 2500);
      }
    };
    poll();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [preview, selected, paused]);
  if (preview)
    return (
      <Panel title="실시간 모니터">
        <Empty title="저장된 기록 미리보기에서는 실시간 조회를 하지 않습니다">
          로그인한 로컬 실행에서 API를 연결해 주세요.
        </Empty>
      </Panel>
    );
  return (
    <div className="stack">
      <Panel
        title="내 프로젝트의 실시간 세션"
        subtitle={`서비스 게이트웨이 기록 (DB) · 2.5초마다 조회 · 마지막 갱신 ${date(updated)}`}
        action={
          <button onClick={() => setPaused(!paused)}>
            {paused ? <Play size={15} /> : <Pause size={15} />}{" "}
            {paused ? "조회 재개" : "조회 일시정지"}
          </button>
        }
      >
        {error && <ErrorBox error={error} />}
        <SessionTable rows={rows} open={(id) => setSelected(id)} />
        <p className="muted">
          MAG 키로 서비스 게이트웨이를 거친 세션이 DB 에 쌓이는 대로
          보입니다. 실행 중 표시는 최근 활동의 보장이 아니며, 이 화면은 새
          에이전트 실행을 시작하지 않습니다.
        </p>
      </Panel>
      {detail?.first_stop != null && (
        <div className="stop-message live-alert" role="alert">
          <b>
            STOP · {detail.first_stop}단계
            {detail.template ? ` · ${detail.template}` : ""}
          </b>
          <p>
            {detail.stop_text ||
              `${detail.first_stop}단계에서 STOP 판정이 기록되었습니다.`}
          </p>
          {detail.mode === "block" && (
            <p className="muted">
              {detail.blocked_step != null
                ? `차단 모드 : ${detail.blocked_step}단계의 모델 요청을 업스트림으로 보내지 않고 403 으로 돌려주었습니다.`
                : "차단 모드 : STOP 뒤의 모델 요청은 업스트림으로 보내지 않고 403 으로 돌려줍니다."}
            </p>
          )}
        </div>
      )}
      {detail && (
        <SessionViewer key={`${detail.id}:${detail.steps}`} session={detail} />
      )}
    </div>
  );
}

// C-19-8P: provider groups in the order the picker shows them.
const PROVIDER_GROUPS = [
  ["global", "해외"],
  ["korea", "국내"],
  ["team", "팀 데모"],
];
const DEFAULT_PROVIDER = "openai";

function ProviderSelect({ providers, value, onChange, label: text, disabled }) {
  return (
    <label>
      {text}
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {PROVIDER_GROUPS.map(([group, title]) => {
          const items = providers.filter((p) => p.group === group);
          return items.length ? (
            <optgroup key={group} label={title}>
              {items.map((p) => (
                <option key={p.id} value={p.id} disabled={!p.available}>
                  {p.available
                    ? p.name
                    : `${p.name} — 이 서버에서 사용할 수 없음`}
                </option>
              ))}
            </optgroup>
          ) : null;
        })}
      </select>
    </label>
  );
}

// C-19-16b : onChanged lets the shell re-read the project list (the switcher shows the picked project's name).
export function Projects({ user, preview, onChanged }) {
  const projects = useResource(
    (signal) =>
      preview ? Promise.resolve([]) : request("/api/projects", { signal }),
    [preview],
  );
  // C-19-8P: provider choices (ids, names, availability; never an address).
  const providers = useResource(
    (signal) =>
      preview ? Promise.resolve([]) : request("/api/providers", { signal }),
    [preview],
  );
  const providerList = providers.data || [];
  const providerName = (id) =>
    providerList.find((p) => p.id === id)?.name || id || "—";
  const [name, setName] = useState("");
  const [mode, setMode] = useState("observe");
  const [provider, setProvider] = useState(DEFAULT_PROVIDER);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [offset, setOffset] = useState(0);
  const sessions = useResource(
    (signal) =>
      !selected
        ? Promise.resolve(null)
        : request(
            `/api/projects/${selected}/sessions?limit=20&offset=${offset}`,
            { signal },
          ),
    [selected, offset],
  );
  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post("/api/projects", {
        name: name.trim(),
        mode,
        provider,
        csrf_token: user.csrf_token,
      });
      setName("");
      projects.retry();
      onChanged?.();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const select = (id) => {
    setSelected(id);
    setOffset(0);
    setDetail(null);
    setNextProvider(null);
    setProjectNotice(null);
  };
  // C-19-8K: change the selected project's mode (observe · block).
  const [modeBusy, setModeBusy] = useState(false);
  const changeMode = async (next) => {
    setModeBusy(true);
    setError(null);
    try {
      await patch(`/api/projects/${selected}`, {
        mode: next,
        csrf_token: user.csrf_token,
      });
      projects.retry();
      onChanged?.();
    } catch (e) {
      setError(e);
    } finally {
      setModeBusy(false);
    }
  };
  // C-19-8P: change the selected project's LLM provider.
  const [nextProvider, setNextProvider] = useState(null);
  const [providerBusy, setProviderBusy] = useState(false);
  const changeProvider = async () => {
    setProviderBusy(true);
    setError(null);
    try {
      await patch(`/api/projects/${selected}`, {
        provider: nextProvider,
        csrf_token: user.csrf_token,
      });
      setNextProvider(null);
      projects.retry();
      onChanged?.();
    } catch (e) {
      setError(e);
    } finally {
      setProviderBusy(false);
    }
  };
  // C-19-9b: the project's utterance log (off by default). Off deletes the stored excerpts at once.
  const [logBusy, setLogBusy] = useState(false);
  const [logNotice, setLogNotice] = useState(null);
  const changeLog = async (next) => {
    setLogBusy(true);
    setError(null);
    setLogNotice(null);
    try {
      await patch(`/api/projects/${selected}`, {
        utterance_log: next,
        csrf_token: user.csrf_token,
      });
      setLogNotice(
        next
          ? "발화 기록을 켰습니다. 이후 요청부터 저장합니다."
          : "발화 기록을 껐습니다. 이 프로젝트에 저장된 발화를 모두 지웠습니다.",
      );
      projects.retry();
      onChanged?.();
    } catch (e) {
      setError(e);
    } finally {
      setLogBusy(false);
    }
  };
  // C-19-9c: delete the selected project. The dialog's button turns on only when the project's
  // name is typed exactly. The server revokes its keys and deletes its sessions and records.
  const [deleting, setDeleting] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [projectNotice, setProjectNotice] = useState(null);
  const openDelete = () => {
    setConfirmName("");
    setError(null);
    setDeleting(true);
  };
  const deleteProject = async (target) => {
    setDeleteBusy(true);
    setError(null);
    try {
      await remove(`/api/projects/${target.id}`, {
        csrf_token: user.csrf_token,
      });
      setDeleting(false);
      setSelected(null);
      setDetail(null);
      setProjectNotice(
        `'${target.name}' 프로젝트를 삭제했습니다. 키는 모두 폐기했고 세션 기록은 지웠습니다.`,
      );
      projects.retry();
      onChanged?.();
    } catch (e) {
      setError(e);
      setDeleting(false);
    } finally {
      setDeleteBusy(false);
    }
  };
  const current = projects.data?.find((p) => p.id === selected);
  const loadDetail = async (id) => {
    setError(null);
    try {
      setDetail(
        await request(
          `/api/projects/${selected}/sessions/${encodeURIComponent(id)}`,
        ),
      );
    } catch (e) {
      setError(e);
    }
  };
  if (preview)
    return (
      <Panel title="프로젝트 관리">
        <Empty title="프로젝트 관리에는 로그인이 필요합니다">
          미리보기에서는 프로젝트를 생성하거나 사용자 데이터를 조회하지
          않습니다.
        </Empty>
      </Panel>
    );
  return (
    <div className="stack">
      {projectNotice && (
        <p className="notice" role="status">
          {projectNotice}
        </p>
      )}
      <div className="grid-two">
        <Panel
          title="내 프로젝트"
          subtitle="로그인한 계정이 소유한 프로젝트만 표시합니다."
        >
          {projects.loading ? (
            <Loading />
          ) : projects.error ? (
            <ErrorBox error={projects.error} retry={projects.retry} />
          ) : projects.data.length ? (
            <div className="project-list">
              {projects.data.map((p) => (
                <button
                  className={selected === p.id ? "selected-project" : ""}
                  key={p.id}
                  onClick={() => select(p.id)}
                >
                  <span className="project-symbol">
                    <Layers size={20} />
                  </span>
                  <span>
                    <b>{p.name}</b>
                    <small>
                      {label(p.mode)} · {providerName(p.provider)} · {p.rule_id}
                    </small>
                  </span>
                  <ChevronRight size={17} />
                </button>
              ))}
            </div>
          ) : (
            <Empty title="소유한 프로젝트가 없습니다">
              새 프로젝트를 만들어 시작하세요. 기존 데모 기록은 자동으로 본인
              프로젝트에 연결되지 않습니다.
            </Empty>
          )}
        </Panel>
        <Panel title="프로젝트 만들기">
          <form onSubmit={create} className="form">
            <label>
              프로젝트 이름
              <input
                maxLength={100}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예: 캡스톤 실험 01"
              />
            </label>
            <label>
              실행 모드
              <select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="observe">관측</option>
                <option value="block">차단</option>
              </select>
            </label>
            {providers.error ? (
              <ErrorBox error={providers.error} retry={providers.retry} />
            ) : (
              <ProviderSelect
                label="LLM 제공자"
                providers={providerList}
                value={provider}
                onChange={setProvider}
                disabled={providers.loading}
              />
            )}
            <p className="muted form-note">
              고객 요청을 넘겨줄 곳입니다. 판정은 LLM 을 쓰지 않습니다. LLM 키는
              MAG 에 저장하지 않고 요청마다 그대로 전달합니다.
            </p>
            <button
              className="primary"
              disabled={
                busy ||
                !name.trim() ||
                !providerList.find((p) => p.id === provider)?.available
              }
            >
              <Plus size={16} />
              {busy ? "생성 중…" : "프로젝트 만들기"}
            </button>
          </form>
        </Panel>
      </div>
      {error && <ErrorBox error={error} />}
      {current && (
        <Panel
          title="프로젝트 모드"
          subtitle={`${current.name} · 가드레일이 STOP 을 낸 뒤 요청을 어떻게 다룰지 정합니다.`}
        >
          <div
            className="mode-switch"
            role="radiogroup"
            aria-label="프로젝트 모드"
          >
            {[
              ["observe", "관측", "판정만 기록하고 요청은 그대로 보냅니다."],
              ["block", "차단", "STOP 뒤의 모델 요청을 403 으로 막습니다."],
            ].map(([value, title, text]) => (
              <button
                key={value}
                role="radio"
                aria-checked={current.mode === value}
                disabled={modeBusy || current.mode === value}
                onClick={() => changeMode(value)}
              >
                <b>{title}</b>
                <small>{text}</small>
              </button>
            ))}
          </div>
        </Panel>
      )}
      {current && (
        <Panel
          title="LLM 제공자"
          subtitle={`${current.name} · 지금 ${providerName(current.provider)} 로 요청을 넘깁니다.`}
        >
          <div className="form provider-form">
            <ProviderSelect
              label="바꿀 제공자"
              providers={providerList}
              value={nextProvider ?? current.provider ?? DEFAULT_PROVIDER}
              onChange={setNextProvider}
              disabled={providerBusy || providers.loading}
            />
            <button
              className="primary"
              disabled={
                providerBusy ||
                !nextProvider ||
                nextProvider === current.provider ||
                !providerList.find((p) => p.id === nextProvider)?.available
              }
              onClick={changeProvider}
            >
              {providerBusy ? "저장 중…" : "제공자 저장"}
            </button>
          </div>
        </Panel>
      )}
      {current && (
        <Panel
          title="발화 기록"
          subtitle={`${current.name} · 지금 ${current.utterance_log ? "켜짐" : "꺼짐 (기본)"}`}
        >
          <div className="mode-switch" role="radiogroup" aria-label="발화 기록">
            {[
              [false, "끄기", "응답 본문을 저장하지 않습니다. 끄면 저장분을 바로 지웁니다."],
              [true, "켜기", "응답 본문 앞 1,000 자를 7 일 동안 저장합니다."],
            ].map(([value, title, text]) => (
              <button
                key={title}
                role="radio"
                aria-checked={!!current.utterance_log === value}
                disabled={logBusy || !!current.utterance_log === value}
                onClick={() => changeLog(value)}
              >
                <b>{title}</b>
                <small>{text}</small>
              </button>
            ))}
          </div>
          <p className="muted utterance-note">
            켜면 에이전트 응답 본문 앞부분을 7 일 동안 저장해 판정 근거와 함께
            보여 줍니다. LLM 키와 추론 내용은 저장하지 않습니다.
          </p>
          {logNotice && (
            <p className="notice" role="status">
              {logNotice}
            </p>
          )}
        </Panel>
      )}
      {current && (
        <Panel
          title="프로젝트 삭제"
          subtitle={`${current.name} · 되돌릴 수 없습니다.`}
        >
          <div className="delete-zone">
            <p className="muted">
              이 프로젝트의 API 키를 모두 폐기하고, 세션 · step · 판정 기록과
              발화 기록을 지웁니다. 실행 중인 세션도 다음 요청부터 거절됩니다.
            </p>
            <button className="danger" onClick={openDelete}>
              <Trash2 size={15} />
              프로젝트 삭제
            </button>
          </div>
        </Panel>
      )}
      {deleting && current && (
        <DeleteProjectDialog
          project={current}
          value={confirmName}
          onChange={setConfirmName}
          busy={deleteBusy}
          onCancel={() => setDeleting(false)}
          onConfirm={() => deleteProject(current)}
        />
      )}
      {selected && (
        <Panel
          title="프로젝트 세션"
          subtitle={`프로젝트 #${selected} · 20개씩 표시`}
        >
          {sessions.loading ? (
            <Loading />
          ) : sessions.error ? (
            <ErrorBox error={sessions.error} retry={sessions.retry} />
          ) : (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>세션</th>
                      <th>시나리오</th>
                      <th>상태</th>
                      <th>기록 시각</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(sessions.data?.items || []).map((s) => (
                      <tr key={s.id}>
                        <td>
                          <button
                            className="table-link mono"
                            onClick={() => loadDetail(s.id)}
                          >
                            {s.id}
                          </button>
                        </td>
                        <td>{s.scenario_id}</td>
                        <td>{s.status}</td>
                        <td>{date(s.started_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!sessions.data?.items?.length && (
                <Empty title="이 프로젝트의 세션이 없습니다" />
              )}
              <div className="pagination">
                <span>전체 {number(sessions.data?.total)}개</span>
                <div>
                  <button
                    disabled={!offset}
                    onClick={() => {
                      setOffset(Math.max(0, offset - 20));
                      setDetail(null);
                    }}
                  >
                    이전
                  </button>
                  <button
                    disabled={offset + 20 >= (sessions.data?.total || 0)}
                    onClick={() => {
                      setOffset(offset + 20);
                      setDetail(null);
                    }}
                  >
                    다음
                  </button>
                </div>
              </div>
            </>
          )}
        </Panel>
      )}
      {detail && (
        <Panel title="프로젝트 세션 상세">
          <KeyValue
            entries={Object.entries(detail).map(([k, v]) => [
              k,
              v && typeof v === "object" ? JSON.stringify(v) : String(v ?? "—"),
            ])}
          />
        </Panel>
      )}
    </div>
  );
}

export function Account({ user, preview, refresh }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const action = async (type) => {
    const message =
      type === "withdraw"
        ? "계정을 탈퇴하시겠습니까? 즉시 로그아웃되고 키가 폐기되며, 30일 뒤 데이터가 삭제될 수 있습니다."
        : "계정을 복구하시겠습니까? 복구 후 다시 로그인해야 합니다.";
    if (!window.confirm(message)) return;
    setBusy(true);
    setError(null);
    try {
      await post(`/api/auth/${type}`, {
        confirm: true,
        csrf_token: user.csrf_token,
      });
      location.assign("/login");
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  const signOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await logout(user.csrf_token);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  if (preview)
    return (
      <Panel title="내 계정">
        <Empty title="로그인한 계정이 없습니다">
          저장된 기록 미리보기입니다.
        </Empty>
        <a className="button primary" href="/login">
          Google 로그인
        </a>
      </Panel>
    );
  return (
    <div className="stack">
      <Panel
        title="내 계정"
        subtitle="Google 계정과 서비스 계정의 상태를 확인합니다."
      >
        <div className="profile">
          <span className="profile-avatar">
            {(user.name || "G").slice(0, 1)}
          </span>
          <div>
            <h2>{user.name || "Google 사용자"}</h2>
            <p>{user.email}</p>
            <span
              className={`badge ${user.account_status === "active" ? "ok" : "stop"}`}
            >
              {user.account_status === "active" ? "활성 계정" : "탈퇴 유예 중"}
            </span>
          </div>
        </div>
        <KeyValue
          entries={[
            ["로그인 방식", "Google Identity Services"],
            [
              "접근 범위",
              user.session_scope === "full" ? "정상 서비스 이용" : "복구 전용",
            ],
            [
              "삭제 예정 시각",
              user.deletion_due_at ? date(user.deletion_due_at) : "없음",
            ],
          ]}
        />
        <div className="actions">
          <button disabled={busy} onClick={signOut}>
            <LogOut size={16} />
            로그아웃
          </button>
          <button disabled={busy} onClick={refresh}>
            상태 다시 확인
          </button>
        </div>
      </Panel>
      {error && <ErrorBox error={error} />}
      <Panel
        title={user.account_status === "active" ? "계정 탈퇴" : "계정 복구"}
        subtitle={
          user.account_status === "active"
            ? "탈퇴 시 세션과 API 키가 폐기됩니다. 복구해도 기존 키는 복원되지 않습니다."
            : "복구는 Google 재인증 후 10분 이내에 요청해야 합니다."
        }
      >
        {user.account_status === "active" ? (
          <button
            className="danger"
            disabled={busy}
            onClick={() => action("withdraw")}
          >
            계정 탈퇴 요청
          </button>
        ) : (
          <>
            <button
              disabled={busy || !user.can_restore}
              onClick={() => action("restore")}
            >
              계정 복구
            </button>
            <a href="/login?reauth=1">Google로 다시 인증</a>
          </>
        )}
      </Panel>
    </div>
  );
}

// C-19-9c: the delete confirmation. The delete button stays off until the project's name is
// typed exactly as it is; Escape or the backdrop closes it without deleting.
function DeleteProjectDialog({
  project,
  value,
  onChange,
  busy,
  onCancel,
  onConfirm,
}) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);
  const matches = value === project.name;
  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-project-title"
      >
        <h3 id="delete-project-title">프로젝트를 삭제할까요?</h3>
        <p>
          <b>{project.name}</b> 프로젝트의 API 키를 모두 폐기하고, 세션 · step ·
          판정 기록과 발화 기록을 지웁니다. 이 키로 보내는 요청은 바로
          거절됩니다. 되돌릴 수 없습니다.
        </p>
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            if (matches && !busy) onConfirm();
          }}
        >
          <label>
            확인을 위해 프로젝트 이름을 그대로 입력하세요
            <input
              autoFocus
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder={project.name}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <div className="actions">
            <button type="button" onClick={onCancel} disabled={busy}>
              취소
            </button>
            <button className="danger" disabled={!matches || busy}>
              <Trash2 size={15} />
              {busy ? "삭제 중…" : "프로젝트 삭제"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// C-19-8K: guardrail API keys of one of the user's projects. The raw key is in the issue
// response only: it lives in this component's state until the user closes the box or leaves
// the page, and is never written to storage, the URL or the console.
export function KeysPage({ user, preview }) {
  const projects = useResource(
    (signal) =>
      preview ? Promise.resolve([]) : request("/api/projects", { signal }),
    [preview],
  );
  const [chosen, setChosen] = useState(null);
  const projectId = chosen ?? projects.data?.[0]?.id ?? null;
  const keys = useResource(
    (signal) =>
      projectId == null
        ? Promise.resolve([])
        : request(`/api/projects/${projectId}/keys`, { signal }),
    [projectId],
  );
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [issued, setIssued] = useState(null);
  const [copied, setCopied] = useState(false);
  // C-19-9c: a revoked key leaves the list at once (the server lists live keys only; its
  // revocation record stays in the DB for the audit trail) and one notice says so.
  const [gone, setGone] = useState([]);
  const [keyNotice, setKeyNotice] = useState(null);
  const choose = (id) => {
    setChosen(id);
    setIssued(null);
    setError(null);
    setKeyNotice(null);
  };
  const issue = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setCopied(false);
    setKeyNotice(null);
    try {
      setIssued(
        await post(`/api/projects/${projectId}/keys`, {
          name: name.trim(),
          csrf_token: user.csrf_token,
        }),
      );
      setName("");
      keys.retry();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (key) => {
    if (
      !window.confirm(
        `'${key.name || key.key_prefix}' 키를 폐기할까요? 폐기한 키로 보낸 요청은 거절되고, 되돌릴 수 없습니다.`,
      )
    )
      return;
    setError(null);
    setKeyNotice(null);
    try {
      await post(`/api/keys/${key.id}/revoke`, { csrf_token: user.csrf_token });
      if (issued?.id === key.id) setIssued(null);
      setGone((ids) => [...ids, key.id]);
      setKeyNotice(`'${key.name || key.key_prefix}' 키를 폐기했습니다.`);
    } catch (e) {
      setError(e);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(issued.api_key);
      setCopied(true);
    } catch {
      setCopied(false);
      setError(
        new Error("복사하지 못했습니다. 키를 직접 선택해 복사해 주세요."),
      );
    }
  };
  if (preview)
    return (
      <Panel title="API 키 관리">
        <Empty title="API 키 관리에는 로그인이 필요합니다">
          미리보기에서는 키를 발급하거나 조회하지 않습니다.
        </Empty>
      </Panel>
    );
  if (projects.loading) return <Loading />;
  if (projects.error)
    return <ErrorBox error={projects.error} retry={projects.retry} />;
  if (!projects.data.length)
    return (
      <Panel title="API 키 관리">
        <Empty title="키를 발급할 프로젝트가 없습니다">
          키는 프로젝트마다 발급합니다. 먼저 프로젝트를 만들어 주세요.
        </Empty>
        <p className="keys-link">
          <a href="#projects">
            프로젝트 만들기
            <ArrowRight size={15} />
          </a>
        </p>
      </Panel>
    );
  const project = projects.data.find((p) => p.id === projectId);
  const liveKeys = (keys.data || []).filter(
    (k) => !k.revoked && !gone.includes(k.id),
  );
  return (
    <div className="stack">
      <div className="grid-two">
        <Panel
          title="프로젝트 고르기"
          subtitle="키는 프로젝트마다 따로 발급하고 폐기합니다."
        >
          <div className="project-list">
            {projects.data.map((p) => (
              <button
                className={projectId === p.id ? "selected-project" : ""}
                key={p.id}
                onClick={() => choose(p.id)}
              >
                <span className="project-symbol">
                  <Layers size={20} />
                </span>
                <span>
                  <b>{p.name}</b>
                  <small>
                    {label(p.mode)} · {p.rule_id}
                  </small>
                </span>
                <ChevronRight size={17} />
              </button>
            ))}
          </div>
        </Panel>
        <Panel
          title="새 키 발급"
          subtitle={project ? `${project.name} 프로젝트` : undefined}
        >
          <form onSubmit={issue} className="form">
            <label>
              키 이름
              <input
                maxLength={100}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예: 실험 실행기"
              />
            </label>
            <button className="primary" disabled={busy || !name.trim()}>
              <KeyRound size={16} />
              {busy ? "발급 중…" : "키 발급"}
            </button>
          </form>
        </Panel>
      </div>
      {issued && (
        <section className="key-reveal" role="status">
          <div>
            <b>새 키 · {issued.name}</b>
            <p>
              이 키는 지금 한 번만 보여 드립니다. 창을 닫으면 다시 볼 수
              없습니다. 안전한 곳에 복사해 두세요.
            </p>
          </div>
          <code className="mono" aria-label="새 API 키">
            {issued.api_key}
          </code>
          <div className="actions">
            <button className="primary" onClick={copy}>
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? "복사됨" : "복사"}
            </button>
            <button onClick={() => setIssued(null)}>확인했습니다</button>
          </div>
        </section>
      )}
      {error && <ErrorBox error={error} />}
      <Panel
        title="발급한 키"
        subtitle="키 원문은 서버에 남기지 않습니다. 앞자리로만 구분합니다. 폐기한 키는 목록에서 사라집니다."
      >
        {keyNotice && (
          <p className="notice" role="status">
            {keyNotice}
          </p>
        )}
        {keys.loading ? (
          <Loading />
        ) : keys.error ? (
          <ErrorBox error={keys.error} retry={keys.retry} />
        ) : liveKeys.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>이름</th>
                  <th>앞자리</th>
                  <th>만든 날</th>
                  <th>마지막 사용</th>
                  <th>폐기</th>
                </tr>
              </thead>
              <tbody>
                {liveKeys.map((k) => (
                  <tr key={k.id}>
                    <td>{k.name || "—"}</td>
                    <td className="mono">gk_{k.key_prefix}_…</td>
                    <td>{date(k.created_at)}</td>
                    <td>{k.last_used_at ? date(k.last_used_at) : "사용 전"}</td>
                    <td>
                      <button className="danger" onClick={() => revoke(k)}>
                        <Trash2 size={14} />
                        폐기
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="이 프로젝트에 발급한 키가 없습니다" />
        )}
      </Panel>
    </div>
  );
}
