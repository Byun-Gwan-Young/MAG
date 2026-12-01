// C-19-16c (DM-139) : 설정 › 프로젝트 (the project screen in the settings menu, the switcher's last link, the
// empty states lead to it) and the cumulative token line on a session's detail (STOP · 403 · 진전 없음 runs, a
// note when there are fewer than two steps). CAPTURE_DIR=<folder> also saves the screens (1440 and 390 wide).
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
const providers = [
  { id: "openai", name: "OpenAI", group: "public", available: true },
];
const stopText =
  "최근 3 step 동안 개발·검토·기획 모두 산출물 변경·테스트 증가·새 쟁점이 없습니다.";
const ago = (m) => new Date(Date.now() - m * 60e3).toISOString();
const step = (n, state, cum, extra = {}) => ({
  n,
  agent: n % 2 ? "developer" : "reviewer",
  role: n % 2 ? "developer" : "reviewer",
  state,
  label: state,
  stop: null,
  blocked: false,
  status: "completed",
  fail: [],
  tests: [7, 16],
  report: null,
  tools: 0,
  tool_errors: 0,
  changed: 0,
  paths: [],
  tok: null,
  cum,
  said: [],
  ...extra,
});
const session = (id, extra = {}) => ({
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
  steps: 1,
  tokens: null,
  first_stop: null,
  blocked_step: null,
  scenario_key: "live",
  expected: null,
  expected_by: null,
  refused_requests: 0,
  started_at: ago(30),
  live: { status: "ended", updated_at: ago(20), idle_seconds: 1200 },
  ...extra,
});
const stall = session("p5-autogen-stall", {
  steps: 9,
  first_stop: 7,
  template: "E1",
  stop_text: stopText,
  blocked_step: 8,
  refused_requests: 2,
  class: "stalled",
  termination: "guardrail_stop",
});
const short = session("p5-one-step");
const steps = {
  [stall.id]: [
    step(1, "baseline", 1800),
    step(2, "progress", 3900),
    step(3, "progress", 6400),
    step(4, "progress", 9100),
    step(5, "stagnant", 12200),
    step(6, "stagnant", 15600),
    step(7, "stagnant", 19300, { stop: { t: "E1", text: stopText } }),
    step(8, null, 19300, { blocked: true, status: "blocked", tests: null }),
    step(9, null, 19300, { blocked: true, status: "blocked", tests: null }),
  ],
  [short.id]: [step(1, "baseline", 2100)],
};

const zero = { num: 0, den: 0 };
const metrics = {
  version: "service-live-metrics-v1",
  project_id: 5,
  period: "24h",
  truncated: false,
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
    kept: zero,
    false_positive: zero,
    stall_detected: zero,
  },
};
const healthz = {
  status: "ok",
  second_stage: { mode: "shadow", configured_mode: "shadow", state: "ready" },
};

async function serve(page, { projects = [project], sessions = [] } = {}) {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const respond = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (path === "/api/auth/me") return respond(user);
    if (path === "/api/frontend/reference") return respond(data);
    if (path === "/api/summary")
      return respond({
        headline: data.headline,
        judgement_ms: data.judgement_ms,
      });
    if (path === "/api/sessions") return respond({ count: 0, sessions: [] });
    if (path === "/api/projects") return respond(projects);
    if (path === "/api/providers") return respond(providers);
    if (path === "/api/live/metrics") return respond(metrics);
    if (path === "/api/gateway/healthz") return respond(healthz);
    if (path === "/api/live/sessions")
      return respond({ now: new Date().toISOString(), sessions });
    const one = path.match(/^\/api\/live\/sessions\/([^/]+)$/);
    if (one) {
      const s = sessions.find((x) => x.id === decodeURIComponent(one[1]));
      return s
        ? respond({ session: { ...s, step_rows: steps[s.id] || [] } })
        : respond({ detail: "Not found" }, 404);
    }
    if (path.startsWith("/api/projects/"))
      return respond({ items: [], total: 0, offset: 0, limit: 20 });
    return respond({ detail: "Not found" }, 404);
  });
}

// Every width : no sideways scroll.
async function noOverflow(page) {
  const { doc, view } = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    view: innerWidth,
  }));
  expect(doc).toBeLessThanOrEqual(view + 1);
}

async function capture(page, name) {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(150);
    await noOverflow(page);
    if (process.env.CAPTURE_DIR)
      await page.screenshot({
        path: `${process.env.CAPTURE_DIR}/${name}-${width}.png`,
        fullPage: true,
      });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

const nav = (page) => page.getByRole("navigation", { name: "주 메뉴" });

test("C-19-16c: 설정 › 프로젝트 sits above 판정 정책 and opens the project screen", async ({
  page,
}) => {
  await serve(page);
  await page.goto("/");
  const links = await nav(page)
    .locator(".nav-items a")
    .evaluateAll((as) => as.map((a) => a.textContent.trim()));
  expect(links.slice(links.indexOf("프로젝트"), links.indexOf("프로젝트") + 2)).toEqual([
    "프로젝트",
    "판정 정책",
  ]);
  expect(links.indexOf("알림")).toBeLessThan(links.indexOf("프로젝트"));
  await nav(page).getByRole("link", { name: "프로젝트", exact: true }).click();
  await expect(page).toHaveURL(/#projects$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "프로젝트", exact: true }),
  ).toBeVisible();
  await expect(
    nav(page).getByRole("link", { name: "프로젝트", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  // The management screen as it was : the list, 만들기 (이름 · 실행 모드 · LLM 제공자), then per project mode · provider · delete.
  const main = page.locator("#main-content");
  await expect(main.getByRole("heading", { name: "프로젝트 만들기" })).toBeVisible();
  await expect(main.getByLabel("프로젝트 이름")).toBeVisible();
  await expect(main.getByLabel("실행 모드")).toBeVisible();
  await main.getByRole("button", { name: /실행기/ }).click();
  await expect(main.getByRole("heading", { name: "LLM 제공자" })).toBeVisible();
  await expect(main.getByRole("heading", { name: "프로젝트 삭제" })).toBeVisible();
  await capture(page, "settings-projects");

  // The switcher's list ends with 프로젝트 관리, which lands on the same screen.
  await page.goto("/#overview");
  await page.getByRole("button", { name: /보는 기록/ }).click();
  const menu = page.locator(".switcher-menu");
  await expect(menu.locator("a").last()).toHaveText("프로젝트 관리");
  await capture(page, "switcher-projects-link");
  await menu.getByRole("link", { name: "프로젝트 관리" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "프로젝트", exact: true }),
  ).toBeVisible();
});

test("C-19-16c: without a project, the overview's empty state leads to 설정 › 프로젝트", async ({
  page,
}) => {
  await serve(page, { projects: [] });
  await page.goto("/");
  await expect(page.getByText("아직 프로젝트가 없습니다")).toBeVisible();
  await capture(page, "overview-no-project");
  await page.getByRole("link", { name: "프로젝트 만들기" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "프로젝트", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("소유한 프로젝트가 없습니다")).toBeVisible();
  // On a phone the menu stacks on top ; 프로젝트 is in it.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "메뉴 열기" }).click();
  await expect(
    nav(page).getByRole("link", { name: "프로젝트", exact: true }),
  ).toBeVisible();
  await noOverflow(page);
});

test("C-19-16c: session detail — cumulative token line with STOP, 403 and the 진전 없음 run", async ({
  page,
}) => {
  await serve(page, { sessions: [stall, short] });
  await page.goto(`/#trace/${encodeURIComponent(stall.id)}`);
  const chart = page.locator(".token-chart svg.token-line");
  await expect(chart).toBeVisible();
  await expect(page.locator(".token-chart")).toContainText(
    "차례별 누적 토큰 (입력 + 출력)",
  );
  await expect(chart.locator(".stop-line")).toHaveCount(1);
  await expect(chart.locator(".stop-line text")).toHaveText("STOP");
  await expect(chart.locator(".stop-line line")).toHaveAttribute(
    "stroke-dasharray",
    "4 3",
  );
  // Two 403 steps, labelled once.
  await expect(chart.locator(".blocked-mark")).toHaveCount(2);
  await expect(chart.locator(".blocked-mark text")).toHaveText("403");
  // 5 ~ 7 is the run of 진전 없음 steps.
  await expect(chart.locator(".stall-band")).toHaveCount(1);
  await expect(chart).toHaveAttribute(
    "aria-label",
    "차례 1부터 9까지 누적 토큰 1,800에서 19,300 · 진전 없는 구간 5~7 · STOP 차례 7 · 403 차단 차례 8, 9",
  );
  // The axis top is the API's largest cumulative value.
  await expect(chart).toContainText("19.3k");
  await expect(page.locator(".chart-bars")).toHaveCount(0);
  await capture(page, "trace-token-line");

  // One step : no graph, a note.
  await page.goto(`/#trace/${encodeURIComponent(short.id)}`);
  await expect(page.locator(".token-chart")).toContainText(
    "차례가 2 개 이상이면 그래프가 나옵니다.",
  );
  await expect(page.locator(".token-chart svg")).toHaveCount(0);
  await capture(page, "trace-token-line-one-step");
});

test("C-19-16c: the stored demo stall session draws its line too (preview)", async ({
  page,
}) => {
  await page.goto(
    "/?preview=1#trace/DEMO-CL-stall-v1-5a754c129a094e65bea0a57a07d53c3a",
  );
  const chart = page.locator(".token-chart svg.token-line");
  await expect(chart).toBeVisible();
  await expect(chart.locator(".stop-line text")).toHaveText("STOP");
  await expect(chart.locator(".blocked-mark text")).toHaveText("403");
  await expect(chart).toHaveAttribute(
    "aria-label",
    "차례 1부터 11까지 누적 토큰 12,429에서 203,412 · 진전 없는 구간 8~10 · STOP 차례 10 · 403 차단 차례 11",
  );
  await capture(page, "preview-trace-token-line");
});
