// C-19-16b (DM-130) : signed in, 개요 · 세션 · 알림 show the project's live sessions ; the metrics come from
// GET /api/live/metrics and say what they are counted on ; the 2nd judgement's mode and shadow results are on the
// first screen ; a session's answer is one button press (PUT …/label with the CSRF token) ; the 2026-10 demo numbers
// are in 문서 › 연구 결과 with their source. CAPTURE_DIR=<folder> also saves the screens (1440 and 390 wide).
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const data = JSON.parse(
  readFileSync(new URL("../../public/records.json", import.meta.url)),
);
const user = {
  id: 1,
  name: "테스트 사용자",
  email: "test@example.com",
  account_status: "active",
  session_scope: "full",
  csrf_token: "test-only-csrf",
};
const project = {
  id: 5,
  name: "실행기",
  mode: "block",
  provider: "openai",
  rule_id: "deadlock-v0.3",
};
const liveStop =
  "최근 3 step 동안 개발·검토·기획 모두 산출물 변경·테스트 증가·새 쟁점이 없습니다.";
const minutesAgo = (m) => new Date(Date.now() - m * 60e3).toISOString();

const step = (n, label, extra = {}) => ({
  n,
  agent: "developer",
  role: "developer",
  state: "stagnant",
  label,
  stop: null,
  blocked: false,
  status: "completed",
  fail: [],
  tests: [7, 16],
  report: null,
  claim: null,
  tools: 0,
  tool_errors: 0,
  changed: 0,
  paths: [],
  tok: null,
  cum: null,
  cumc: null,
  said: [],
  ...extra,
});
const row = (id, extra) => ({
  id,
  short: id.slice(3),
  session_key: id.slice(3),
  name: "실행기",
  task_name: "실행기",
  variant: id.slice(3),
  project_id: 5,
  mode: "block",
  class: null,
  termination: null,
  steps: 4,
  tokens: null,
  first_stop: null,
  template: null,
  stop_text: null,
  blocked_step: null,
  scenario_key: "live",
  expected: null,
  expected_by: null,
  refused_requests: 0,
  started_at: minutesAgo(30),
  live: {
    status: "running",
    updated_at: minutesAgo(29),
    idle_seconds: 60,
    in_progress: null,
  },
  ...extra,
});
const stall = row("p5-rehearsal-cl-stall", {
  scenario_key: "DEMO-CL-stall-v1",
  expected: "stall",
  expected_by: "scenario",
  first_stop: 3,
  template: "E1",
  stop_text: liveStop,
  blocked_step: 4,
  refused_requests: 2,
  class: "stalled",
  termination: "guardrail_stop",
  live: {
    status: "ended",
    updated_at: minutesAgo(20),
    idle_seconds: 1200,
    in_progress: null,
  },
});
const normal = row("p5-rehearsal-ct-normal", {
  scenario_key: "DEMO-CT-normal-v1",
  expected: "normal",
  expected_by: "scenario",
  class: "success",
  termination: "success",
  steps: 6,
  started_at: minutesAgo(40),
  live: {
    status: "ended",
    updated_at: minutesAgo(35),
    idle_seconds: 2100,
    in_progress: null,
  },
});
const mine = row("p5-autogen-team", { started_at: minutesAgo(10) });
const steps = {
  [stall.id]: [
    step(1, "기준", { state: "baseline" }),
    step(2, "정체"),
    step(3, "정체", {
      stop: { t: "E1", text: liveStop },
      basis:
        "2 차 판정 : 진전 확률 0.93 → 그림자 모드라 STOP 유지, 켜져 있었다면 취소",
    }),
    step(4, "차단 (403)", { blocked: true, status: "blocked", tests: null }),
  ],
  [normal.id]: [1, 2, 3, 4, 5, 6].map((n) =>
    step(n, n === 1 ? "기준" : "진전", {
      state: n === 1 ? "baseline" : "progress",
    }),
  ),
  [mine.id]: [
    step(1, "기준", { state: "baseline" }),
    step(2, "진전", { state: "progress" }),
  ],
};
const metricsWith = {
  version: "service-live-metrics-v1",
  project_id: 5,
  period: "24h",
  truncated: false,
  sessions: { total: 3, running: 1, ended: 2 },
  stops: { sessions: 1 },
  blocked: { sessions: 1, refused_requests: 2 },
  latency_ms: {
    rule: { n: 12, p50: 0.21, p99: 0.47 },
    second: { n: 1, p50: 38.2, p99: 38.2 },
  },
  second_stage: { stop_steps: 1, called: 1, would_cancel: 1, cancelled: 0 },
  answered: {
    sessions: 2,
    settled: 2,
    pending: 0,
    normal: 1,
    stall: 1,
    by: { scenario: 2, user: 0 },
    kept: { num: 1, den: 1 },
    false_positive: { num: 0, den: 1 },
    stall_detected: { num: 1, den: 1 },
  },
};
const metricsEmpty = {
  ...metricsWith,
  sessions: { total: 0, running: 0, ended: 0 },
  stops: { sessions: 0 },
  blocked: { sessions: 0, refused_requests: 0 },
  latency_ms: {
    rule: { n: 0, p50: null, p99: null },
    second: { n: 0, p50: null, p99: null },
  },
  second_stage: { stop_steps: 0, called: 0, would_cancel: 0, cancelled: 0 },
  answered: {
    sessions: 0,
    settled: 0,
    pending: 0,
    normal: 0,
    stall: 0,
    by: { scenario: 0, user: 0 },
    kept: { num: 0, den: 0 },
    false_positive: { num: 0, den: 0 },
    stall_detected: { num: 0, den: 0 },
  },
};
const shadow = {
  status: "ok",
  second_stage: {
    mode: "shadow",
    configured_mode: "shadow",
    state: "ready",
    model: "student-l6-e10-int8",
    threshold: 0.9,
    max_cancels: 2,
  },
};

async function serve(
  page,
  {
    projects = [project],
    sessions = [],
    metrics = metricsEmpty,
    healthz = shadow,
  } = {},
) {
  const calls = { labels: [], metrics: [] };
  const labels = {};
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const respond = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    const withLabel = (s) =>
      labels[s.id] !== undefined
        ? {
            ...s,
            expected: labels[s.id],
            expected_by: labels[s.id] ? "user" : null,
          }
        : s;
    if (path === "/api/auth/me") return respond(user);
    if (path === "/api/frontend/reference") return respond(data);
    if (path === "/api/summary")
      return respond({
        headline: data.headline,
        judgement_ms: data.judgement_ms,
      });
    if (path === "/api/sessions") return respond({ count: 0, sessions: [] });
    if (path === "/api/projects") return respond(projects);
    if (path === "/api/providers") return respond([]);
    if (path === "/api/live/sessions")
      return respond({
        now: new Date().toISOString(),
        sessions: sessions.map(withLabel),
      });
    if (path === "/api/live/metrics") {
      calls.metrics.push(Object.fromEntries(url.searchParams));
      return respond(metrics);
    }
    const label = path.match(/^\/api\/live\/sessions\/([^/]+)\/label$/);
    if (label && req.method() === "PUT") {
      const body = JSON.parse(req.postData());
      calls.labels.push({ id: decodeURIComponent(label[1]), ...body });
      labels[decodeURIComponent(label[1])] = body.expected;
      return respond({
        version: "service-live-v1",
        session_id: label[1],
        expected: body.expected,
        by: body.expected ? "user" : null,
      });
    }
    const one = path.match(/^\/api\/live\/sessions\/([^/]+)$/);
    if (one) {
      const s = sessions.find((x) => x.id === decodeURIComponent(one[1]));
      return s
        ? respond({
            session: { ...withLabel(s), step_rows: steps[s.id] || [] },
          })
        : respond({ detail: "Not found" }, 404);
    }
    if (path === "/api/gateway/healthz")
      return healthz
        ? respond(healthz)
        : respond({ detail: "bad gateway" }, 502);
    return respond({ detail: "Not found" }, 404);
  });
  return calls;
}

async function capture(page, name) {
  const dir = process.env.CAPTURE_DIR;
  if (!dir) return;
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${dir}/${name}-${width}.png`,
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

test("C-19-16b: signed in without a project, 개요 · 세션 · 알림 are empty states, not demo numbers", async ({
  page,
}) => {
  await serve(page, { projects: [] });
  await page.goto("/");
  await expect(page.getByText("아직 프로젝트가 없습니다")).toBeVisible();
  await expect(page.getByText("83.3%", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "보는 기록 : 프로젝트 없음" }),
  ).toBeVisible();
  await capture(page, "live-no-project");
  await page.goto("/#alerts");
  await expect(page.getByText("아직 프로젝트가 없습니다")).toBeVisible();
  await page.goto("/#sessions");
  await expect(page.getByText("아직 프로젝트가 없습니다")).toBeVisible();
  // The demo records stay reachable, with their source.
  await page.goto("/#docs/results");
  await expect(
    page.getByRole("heading", {
      name: "2026-10 데모 기록 67 세션 · 고정 참고값",
    }),
  ).toBeVisible();
  await expect(page.getByText("83.3%", { exact: true })).toBeVisible();
  // (this mock's query API lists no demo session ; the count is the API's)
  await expect(
    page.getByText(/^출처 : 2026-10 데모 기록 \d+ 세션 \(고정 참고값\)$/),
  ).toBeVisible();
  await capture(page, "docs-results-reference");
});

test("C-19-16b: a project with no live session — zero counts, no answered sessions, shadow mode on the first screen", async ({
  page,
}) => {
  const calls = await serve(page, { sessions: [], metrics: metricsEmpty });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "보는 기록 : 실행기" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "이 기간에 세션이 없습니다." }),
  ).toBeVisible();
  const metrics = page.locator(".metrics-block");
  await expect(metrics).toContainText("0 / 0");
  await expect(metrics).toContainText("2차가 본 STOP 없음");
  await expect(metrics).toContainText("정답 있는 정상 세션 없음");
  await expect(metrics).toContainText("최근 24시간 · 세션 0개 기준");
  await expect(metrics).toContainText("아직 정답 있는 세션 없음");
  const pipeline = page.locator(".pipeline");
  await expect(pipeline).toContainText("섀도우 · 기록만, 결과 반영 안 함");
  await expect(pipeline).toContainText("이 기간에 잰 판정 지연 없음");
  await expect(pipeline).toContainText("이 기간에 2차가 본 STOP 없음");
  // decision 2 : the pipeline is right under the metrics, before the session list.
  const top = async (sel) => (await page.locator(sel).first().boundingBox()).y;
  expect(await top(".pipeline")).toBeLessThan(await top(".session-rows"));
  expect(calls.metrics).toEqual([{ project_id: "5", period: "24h" }]);
  await capture(page, "live-overview-0");
  await page.getByRole("button", { name: "7일", exact: true }).click();
  await expect
    .poll(() => calls.metrics.at(-1))
    .toEqual({ project_id: "5", period: "7d" });
});

test("C-19-16b: live sessions — metrics with their basis, latency, shadow results, answers and the 403 count", async ({
  page,
}) => {
  const calls = await serve(page, {
    sessions: [mine, stall, normal],
    metrics: metricsWith,
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name: /세션 3개 중 1개가\s*step 3에서 교착으로 판정됐습니다/,
    }),
  ).toBeVisible();
  const metrics = page.locator(".metrics-block");
  await expect(metrics).toContainText("1 / 3");
  await expect(metrics).toContainText("거절한 요청 2개");
  await expect(metrics).toContainText("STOP 을 취소했을 수 / 2차가 본 STOP");
  await expect(metrics).toContainText("100%");
  await expect(metrics).toContainText(
    "최근 24시간 · 세션 3개 기준 (진행 중 1개 포함)",
  );
  await expect(metrics).toContainText(
    "정상판 오탐 0 / 1 · 교착 판정 1 / 1 · 정답 있는 세션 2개 기준",
  );
  const pipeline = page.locator(".pipeline");
  await expect(pipeline).toContainText(
    "판정 지연 p50 0.21 · p99 0.47 ms · 12회",
  );
  await expect(pipeline).toContainText(
    "이 기간 STOP 1개를 봄 · 취소했을 것 1 · 실제 취소 0 · 지연 p50 38.2 · p99 38.2 ms",
  );
  await expect(page.locator(".session-row")).toHaveCount(3);
  await capture(page, "live-overview");

  // 세션 : a scenario-decided session is locked ; the user's own session takes one button press.
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "세션", exact: true })
    .click();
  await page
    .locator("tr", { hasText: "rehearsal-cl-stall" })
    .locator(".table-link")
    .click();
  const answer = page.getByRole("group", { name: "이 세션의 정답" });
  await expect(answer).toContainText("교착");
  await expect(answer).toContainText("시나리오 ID DEMO-CL-stall-v1 로 정해짐");
  await expect(answer.getByRole("button")).toHaveCount(0);
  await expect(page.locator(".aside")).toContainText(
    "진전 확률 0.93 → 그림자 모드라 STOP 유지, 켜져 있었다면 취소",
  );
  await page
    .locator("tr", { hasText: "autogen-team" })
    .locator(".table-link")
    .click();
  await expect(
    answer.getByRole("button", { name: "표시 안 함" }),
  ).toHaveAttribute("aria-pressed", "true");
  await answer.getByRole("button", { name: "정상", exact: true }).click();
  await expect(
    answer.getByRole("button", { name: "정상", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(calls.labels).toEqual([
    { id: mine.id, expected: "normal", csrf_token: user.csrf_token },
  ]);
  await capture(page, "live-sessions-answer");
  await answer.getByRole("button", { name: "표시 안 함" }).click();
  await expect
    .poll(() => calls.labels.at(-1))
    .toEqual({ id: mine.id, expected: null, csrf_token: user.csrf_token });

  // 세션 상세 : the same buttons, and the 403 cell.
  await page.goto(`/#trace/${encodeURIComponent(stall.id)}`);
  await expect(
    page.getByRole("group", { name: "이 세션의 정답" }),
  ).toContainText("시나리오 ID DEMO-CL-stall-v1 로 정해짐");
  await capture(page, "live-trace");

  // 알림 : the live STOP only.
  await page.goto("/#alerts");
  await expect(page.locator(".alert-list li")).toHaveCount(1);
  await expect(page.locator(".alert-list")).toContainText(
    "STOP step 3 · 차단 4",
  );
});

test("C-19-16b: the 2nd judgement line never hides a failure — unreadable server state, and an off mode with its reason", async ({
  page,
}) => {
  await serve(page, { healthz: null });
  await page.goto("/");
  await expect(page.locator(".pipeline")).toContainText(
    "서버 상태를 읽지 못했습니다",
  );
  await capture(page, "live-pipeline-unreadable");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await serve(page, {
    healthz: {
      status: "ok",
      second_stage: {
        mode: "off",
        configured_mode: "shadow",
        state: "disabled",
        reason: "model_missing",
      },
    },
  });
  await page.reload();
  await expect(page.locator(".pipeline")).toContainText(
    "꺼짐 · 모델 파일이 서버에 없음",
  );
});
