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
// C-19-8P: what GET /api/providers returns (ids, names, groups, availability; never an address).
const providers = [
  { id: "openai", name: "OpenAI (GPT)", group: "global", available: true },
  {
    id: "anthropic",
    name: "Anthropic (Claude)",
    group: "global",
    available: true,
  },
  { id: "gemini", name: "Google (Gemini)", group: "global", available: true },
  { id: "groq", name: "Groq", group: "global", available: true },
  { id: "upstage", name: "Upstage (Solar)", group: "korea", available: true },
  {
    id: "clova",
    name: "네이버 (HyperCLOVA X)",
    group: "korea",
    available: true,
  },
  {
    id: "kmu",
    name: "학교 게이트웨이 (팀 데모)",
    group: "team",
    available: false,
  },
];

// C-19-16 : the menu holds links ; projects open from the team · project button at the top left.
const nav = (page, name) =>
  page.getByRole("navigation").getByRole("link", { name, exact: true });
const openProjects = async (page) => {
  await page.getByRole("button", { name: /보는 기록/ }).click();
  await page.getByRole("link", { name: "프로젝트 관리", exact: true }).click();
};

test("preview navigation, combined filters, replay, comparison and responsive layout", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?preview=1");
  // C-19-16 개요 : one sentence from the two featured sessions, the 67-session numbers beside it.
  await expect(
    page.getByRole("heading", { name: /세션 2개 중 1개가\s*step 10에서 교착으로 판정됐습니다/ }),
  ).toBeVisible();
  await expect(page.getByText("83.3%", { exact: true })).toBeVisible();
  await expect(
    page.getByText("출처 : 2026-10 데모 기록 67 세션 (고정 참고값)"),
  ).toBeVisible();
  await expect(page.locator(".session-row")).toHaveCount(2);
  await page.screenshot({
    path: test.info().outputPath("overview.png"),
    fullPage: true,
  });
  await page.getByRole("link", { name: "전체 기록 보기 (67개)" }).click();
  await page.getByLabel("모드 필터").selectOption("block");
  await expect(page.getByText(/총 13개/)).toBeVisible();
  await page.getByLabel("시나리오 필터").selectOption("DEMO-CL");
  await expect(page.getByText(/총 3개/)).toBeVisible();
  await page
    .getByRole("button", { name: "코드 버그 수정 · 교착판", exact: true })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: /^step 1 · / })).toBeVisible();
  await page.getByRole("button", { name: "다음 단계", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^step 2 · / })).toBeVisible();
  await page.getByRole("button", { name: "첫 STOP으로" }).click();
  await expect(page.locator(".stop-message")).toBeVisible();
  for (const name of ["세션", "실시간", "알림", "프로젝트", "판정 정책", "연동 · SDK", "API 키", "문서"]) {
    await nav(page, name).click();
    await expect(
      page.getByRole("heading", { level: 1, name, exact: true }),
    ).toBeVisible();
  }
  // Old addresses land on the screen that now holds their content.
  for (const [hash, heading] of [
    ["dashboard", /세션 2개 중 1개가/],
    ["stats", "문서"],
    ["system", "연동 · SDK"],
    ["guide", "연동 · SDK"],
    ["compare/DEMO-CT", "비교"],
    ["projects", "프로젝트"],
    ["account", "내 계정"],
  ]) {
    await page.goto(`/?preview=1#${hash}`);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  }
  await expect(page.getByText("섀도우")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "메뉴 열기" }).click();
  await nav(page, "개요").click();
  await expect(page.locator(".sidebar")).not.toHaveClass(/expanded/);
  await expect(page.locator(".nav-items")).toBeHidden();
  const dimensions = await page.evaluate(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
    blocks: [
      ...document.querySelectorAll(
        ".app,.main-shell,main,.overview,.headline,.session-row,.card,.topbar",
      ),
    ].map((e) => ({
      name: e.className || e.tagName,
      width: e.getBoundingClientRect().width,
      right: e.getBoundingClientRect().right,
    })),
  }));
  expect(dimensions.document, JSON.stringify(dimensions)).toBeLessThanOrEqual(
    dimensions.viewport + 1,
  );
  await page.screenshot({
    path: test.info().outputPath("mobile.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test("anonymous session renders React login; server errors do not become demo successes", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ status: 401, contentType: "application/json", body: "{}" }),
  );
  await page.goto("/login");
  await expect(
    page.getByRole("heading", { name: "실험 워크스페이스에 로그인" }),
  ).toBeVisible();
  await page.unroute("**/api/auth/me");
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
  );
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("DB");
  await expect(page.getByText("54", { exact: true })).toHaveCount(0);
});

test("authenticated API, project create with CSRF, API failure and polling cleanup", async ({
  page,
}) => {
  const calls = [];
  let created = false;
  let liveCalls = 0;
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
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
    if (path === "/api/sessions")
      return respond({
        count: data.sessions.length,
        sessions: data.sessions.map((s) => ({
          session_id: s.id,
          task: s.task,
          scenario_id: s.scenario,
          variant: s.variant,
          mode: s.mode,
          class: s.class,
          steps: s.steps,
          tokens_total: s.tokens,
          first_stop_step: s.first_stop,
          role_labels: s.roles,
        })),
      });
    if (path.startsWith("/api/sessions/")) {
      const s = data.sessions.find(
        (s) => s.id === decodeURIComponent(path.split("/")[3]),
      );
      if (!s) return respond({}, 404);
      if (path.endsWith("/steps"))
        return respond({
          steps: s.step_rows.map((f) => ({
            step_id: f.n,
            agent: f.agent,
            role: f.role,
            state: f.state,
            state_label: f.label,
            stop: f.stop ? { template_id: f.stop.t, text: f.stop.text } : null,
            blocked: f.blocked,
            tests: f.tests ? { passed: f.tests[0], total: f.tests[1] } : null,
            tokens: { prompt: f.tok, completion: 0 },
            cumulative_tokens: f.cum,
            changed_paths: f.paths,
          })),
        });
      return respond({
        session: { scenario: { korean_name: s.name, title: s.title } },
      });
    }
    if (path === "/api/providers") return respond(providers);
    if (path === "/api/projects" && req.method() === "POST") {
      calls.push(req.postDataJSON());
      created = true;
      return respond({ id: 1, name: "로컬 실험", mode: "observe" }, 201);
    }
    if (path === "/api/projects")
      return respond(
        created
          ? [
              {
                id: 1,
                name: "로컬 실험",
                mode: "observe",
                rule_id: "deadlock-v0.3",
              },
            ]
          : [],
      );
    if (path === "/api/projects/1/sessions")
      return respond({
        items: [
          {
            id: "owned-session",
            scenario_id: 1,
            status: "completed",
            started_at: "2026-11-01T00:00:00Z",
          },
        ],
        total: 1,
        offset: 0,
        limit: 20,
      });
    if (path === "/api/projects/1/sessions/owned-session")
      return respond({
        id: "owned-session",
        scenario_id: 1,
        status: "completed",
        steps_reached: 7,
      });
    if (path === "/api/live/sessions") {
      liveCalls++;
      return respond({ now: new Date().toISOString(), sessions: [] });
    }
    return respond({ detail: "Not found" }, 404);
  });
  await page.goto("/");
  // C-19-16b : signed in without a project, 개요 is the empty state (no demo numbers in its place) ;
  // the demo records come from the query API under 전체 기록 (summary · sessions · steps).
  await expect(page.getByText("아직 프로젝트가 없습니다")).toBeVisible();
  await expect(page.getByText("83.3%", { exact: true })).toHaveCount(0);
  await page.goto("/#records");
  await page.locator(".table-link").first().click();
  await expect(page.getByRole("heading", { name: /^step 1 · / })).toBeVisible();
  await page.getByRole("button", { name: "다음 단계", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^step 2 · / })).toBeVisible();
  await openProjects(page);
  await page.getByLabel("프로젝트 이름").fill("로컬 실험");
  await page
    .getByRole("button", { name: "프로젝트 만들기", exact: true })
    .click();
  await expect(
    page.locator("#main-content").getByRole("button", { name: /로컬 실험/ }),
  ).toBeVisible();
  expect(calls).toEqual([
    {
      name: "로컬 실험",
      mode: "observe",
      provider: "openai",
      csrf_token: user.csrf_token,
    },
  ]);
  await page.locator("#main-content").getByRole("button", { name: /로컬 실험/ }).click();
  await page
    .getByRole("button", { name: "owned-session", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "프로젝트 세션 상세" }),
  ).toBeVisible();
  await nav(page, "실시간").click();
  await expect.poll(() => liveCalls).toBeGreaterThan(1);
  await nav(page, "개요").click();
  const count = liveCalls;
  await page.waitForTimeout(2800);
  expect(liveCalls).toBe(count);
  await page.route("**/api/summary", (route) =>
    route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
  );
  await page.getByRole("button", { name: "새로고침", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("DB");
});

// C-19-9: one gateway session as GET /api/live/sessions{,/id} returns it (backend/routers/live.py shape).
const liveStop = "개발 역할이 세 번 연속 같은 결과를 보고했습니다.";
const liveRow = {
  id: "p5-run-a", short: "run-a", session_key: "run-a", name: "실행기", task_name: "실행기",
  variant: null, mode: "block", class: "stalled", termination: "guardrail_stop", steps: 3,
  tokens: 120, first_stop: 3, template: "E1", stop_text: liveStop, blocked_step: 4,
  started_at: "2026-11-17T04:00:00+00:00",
  live: { status: "ended", updated_at: "2026-11-17T04:00:03+00:00", idle_seconds: 5, in_progress: null },
};
const liveStep = (n, label, extra = {}) => ({
  n, agent: "developer", role: "developer", state: "stagnant", label, stop: null, blocked: false,
  status: "completed", fail: [], tests: [7, 16], report: null, claim: null, tools: 0, tool_errors: 0,
  changed: 0, paths: [], tok: null, cum: null, cumc: null, ...extra,
});
const liveSession = {
  ...liveRow,
  step_rows: [
    liveStep(1, "기준"),
    liveStep(2, "정체"),
    liveStep(3, "정체", { stop: { t: "E1", text: liveStop } }),
    liveStep(4, "차단 (403)", { blocked: true, status: "blocked", tests: null }),
  ],
};

test("C-19-10 / C-19-9: sign-in config from the server, live monitor from the gateway DB, sign-out with the session CSRF", async ({
  page,
}) => {
  let signedIn = false;
  let liveCalls = 0;
  const signouts = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const respond = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (path === "/api/auth/config")
      return respond({
        google_client_id: "",
        login_uri: "",
        open_signup: true,
      });
    if (path === "/api/auth/me")
      return signedIn
        ? respond(user)
        : respond({ detail: "Login required" }, 401);
    if (path === "/api/auth/signout") {
      signouts.push(req.postDataJSON());
      signedIn = false;
      return respond({ login_required: true });
    }
    if (path === "/api/frontend/reference") return respond(data);
    if (path === "/api/summary")
      return respond({
        headline: data.headline,
        judgement_ms: data.judgement_ms,
      });
    if (path === "/api/sessions") return respond({ count: 0, sessions: [] });
    if (path === "/api/live/sessions") {
      liveCalls++;
      return respond({ version: "service-live-v1", now: liveRow.started_at, sessions: [liveRow] });
    }
    if (path === "/api/live/sessions/p5-run-a")
      return respond({ version: "service-live-v1", now: liveRow.started_at, session: liveSession });
    return respond({ detail: "Not found" }, 404);
  });
  await page.goto("/login");
  await expect(
    page.getByRole("heading", { name: "실험 워크스페이스에 로그인" }),
  ).toBeVisible();
  await expect(
    page.getByText("Google 클라이언트 ID가 필요합니다"),
  ).toBeVisible();
  signedIn = true;
  await page.goto("/#live");
  await expect(page.getByText("서비스 게이트웨이 기록 (DB)")).toBeVisible();
  await expect(page.getByText("서버 게이트웨이 준비 중")).toHaveCount(0);
  await expect(page.getByText("차단 · 4").first()).toBeVisible();
  await page.getByRole("button", { name: "run-a 세션 보기" }).click();
  const alert = page.locator(".live-alert");
  await expect(alert).toContainText("STOP · 3단계 · E1");
  await expect(alert).toContainText(liveStop);
  await expect(alert).toContainText("4단계의 모델 요청을 업스트림으로 보내지 않고 403");
  await expect.poll(() => liveCalls).toBeGreaterThan(1);
  await page.getByRole("link", { name: "내 계정", exact: true }).click();
  await page.getByRole("button", { name: "로그아웃", exact: true }).click();
  await page.waitForURL("**/login");
  expect(signouts).toEqual([{ csrf_token: user.csrf_token }]);
  await expect(
    page.getByRole("heading", { name: "실험 워크스페이스에 로그인" }),
  ).toBeVisible();
});

test("C-19-8K: key issue shows the raw key once, list, revoke, project mode, guide", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const raw = "gk_ab12cd34_" + "x".repeat(43);
  const writes = [];
  let keys = [];
  let mode = "observe";
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const respond = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (path === "/api/auth/me") return respond(user);
    if (path === "/api/frontend/reference") return respond(data);
    if (path === "/api/providers") return respond(providers);
    if (path === "/api/projects")
      return respond([
        { id: 5, name: "키 실험", mode, rule_id: "deadlock-v0.3" },
      ]);
    if (path === "/api/projects/5/keys" && req.method() === "POST") {
      writes.push([path, req.postDataJSON()]);
      const key = {
        id: 9,
        project_id: 5,
        key_prefix: "ab12cd34",
        name: "실행기",
        created_at: "2026-11-17T03:00:00Z",
        last_used_at: null,
        revoked_at: null,
        revoked: false,
      };
      keys = [key];
      return respond({ ...key, api_key: raw }, 201);
    }
    if (path === "/api/projects/5/keys") return respond(keys);
    if (path === "/api/keys/9/revoke") {
      writes.push([path, req.postDataJSON()]);
      keys = []; // C-19-9c: the server lists live keys only
      return respond({ id: 9, revoked: true });
    }
    if (path === "/api/projects/5" && req.method() === "PATCH") {
      writes.push([path, req.postDataJSON()]);
      mode = req.postDataJSON().mode;
      return respond({
        id: 5,
        name: "키 실험",
        mode,
        rule_id: "deadlock-v0.3",
      });
    }
    return respond({ detail: "Not found" }, 404);
  });
  await page.goto("/#keys");
  await expect(
    page.getByText("이 프로젝트에 발급한 키가 없습니다"),
  ).toBeVisible();
  await expect(page.getByText("서버 API 미제공")).toHaveCount(0);
  await page.getByLabel("키 이름").fill("실행기");
  await page.getByRole("button", { name: "키 발급", exact: true }).click();
  await expect(page.getByLabel("새 API 키")).toHaveText(raw);
  await expect(
    page.getByText("다시 볼 수 없습니다", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "복사", exact: true }).click();
  await expect(page.getByRole("button", { name: "복사됨" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(raw);
  await expect(page.locator("td.mono")).toHaveText("gk_ab12cd34_…");
  await page.getByRole("button", { name: "확인했습니다" }).click();
  await expect(page.getByText(raw)).toHaveCount(0);
  expect(await page.content()).not.toContain(raw);
  expect(
    await page.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    ),
  ).not.toContain("gk_");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "폐기", exact: true }).click();
  // C-19-9c: the revoked key leaves the list at once, with one notice.
  await expect(page.getByRole("status")).toHaveText(
    "'실행기' 키를 폐기했습니다.",
  );
  await expect(page.locator("td.mono")).toHaveCount(0);
  await expect(
    page.getByText("이 프로젝트에 발급한 키가 없습니다"),
  ).toBeVisible();
  await openProjects(page);
  await page
    .locator("#main-content")
    .getByRole("button", { name: /키 실험/ })
    .click();
  await expect(page.getByRole("radio", { name: /관측/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.getByRole("radio", { name: /차단/ }).click();
  await expect(page.getByRole("radio", { name: /차단/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(writes).toEqual([
    ["/api/projects/5/keys", { name: "실행기", csrf_token: user.csrf_token }],
    ["/api/keys/9/revoke", { csrf_token: user.csrf_token }],
    ["/api/projects/5", { mode: "block", csrf_token: user.csrf_token }],
  ]);
  await page.goto("/?preview=1#guide");
  await page.locator("#main-content").getByRole("button", { name: /2.*프로젝트와 키/ }).click();
  await expect(page.getByRole("link", { name: "API 키 관리 열기", exact: true })).toBeVisible();
  await page.locator("#main-content").getByRole("button", { name: /3.*예제 파일 저장/ }).click();
  await expect(page.locator('pre[aria-label="Python 예제"]')).toContainText(`${new URL(page.url()).origin}/v1`);
  await expect(page.locator('pre[aria-label="Python 예제"]')).toContainText("X-Guardrail-Key");
  await page.locator("#main-content").getByRole("button", { name: /6.*MAG 기록 찾기/ }).click();
  await expect(page.getByRole("link", { name: "시스템 구조의 연결 계약" })).toBeVisible();
  await expect(page.locator('pre[aria-label="관측 함수"]')).toContainText(`${new URL(page.url()).origin}/sessions/observations`);
  await expect(page.locator('pre[aria-label="관측 함수"]')).toContainText("termination_context");
  await expect(page.getByText("API 키 관리 HTTP API가 없습니다")).toHaveCount(
    0,
  );
});

test("C-19-8P: pick the LLM provider on create, see it in the list, change it", async ({
  page,
}) => {
  const writes = [];
  let list = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const respond = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (path === "/api/auth/me") return respond(user);
    if (path === "/api/frontend/reference") return respond(data);
    if (path === "/api/providers") return respond(providers);
    if (path === "/api/projects" && req.method() === "POST") {
      const body = req.postDataJSON();
      writes.push([path, body]);
      const project = {
        id: 7,
        name: body.name,
        mode: body.mode,
        provider: body.provider,
        rule_id: "deadlock-v0.3",
      };
      list = [project];
      return respond(project, 201);
    }
    if (path === "/api/projects") return respond(list);
    if (path === "/api/projects/7" && req.method() === "PATCH") {
      const body = req.postDataJSON();
      writes.push([path, body]);
      list = [{ ...list[0], provider: body.provider }];
      return respond(list[0]);
    }
    if (path === "/api/projects/7/sessions")
      return respond({ items: [], total: 0, offset: 0, limit: 20 });
    return respond({ detail: "Not found" }, 404);
  });
  await page.goto("/#projects");
  const picker = page.getByLabel("LLM 제공자");
  await expect(picker).toHaveValue("openai");
  await expect(picker.locator("optgroup")).toHaveCount(3);
  expect(
    await picker.locator("optgroup").evaluateAll((g) => g.map((x) => x.label)),
  ).toEqual(["해외", "국내", "팀 데모"]);
  await expect(picker.locator('option[value="kmu"]')).toBeDisabled();
  await picker.selectOption("anthropic");
  await page.getByLabel("프로젝트 이름").fill("제공자 실험");
  await page
    .getByRole("button", { name: "프로젝트 만들기", exact: true })
    .click();
  const item = page.locator("#main-content").getByRole("button", { name: /제공자 실험/ });
  await expect(item).toContainText("Anthropic (Claude)");
  await item.click();
  const change = page.getByLabel("바꿀 제공자");
  await expect(change).toHaveValue("anthropic");
  const save = page.getByRole("button", { name: "제공자 저장", exact: true });
  await expect(save).toBeDisabled();
  await change.selectOption("upstage");
  await save.click();
  await expect(page.locator("#main-content").getByRole("button", { name: /제공자 실험/ })).toContainText(
    "Upstage (Solar)",
  );
  expect(writes).toEqual([
    [
      "/api/projects",
      {
        name: "제공자 실험",
        mode: "observe",
        provider: "anthropic",
        csrf_token: user.csrf_token,
      },
    ],
    ["/api/projects/7", { provider: "upstage", csrf_token: user.csrf_token }],
  ]);
  const html = await page.content();
  expect(html).not.toContain("https://api.");
  await page.goto("/?preview=1#guide");
  await page.locator("#main-content").getByRole("button", { name: /2.*프로젝트와 키/ }).click();
  await expect(page.getByText("MAG는 모델 제공자 키를 저장하지 않고 요청할 때 전달합니다.", { exact: false })).toBeVisible();
});

// C-19-9b: tokens, basis line and the utterance log on the live monitor and the project settings.
const monitorSession = {
  ...liveSession,
  utterance_log: true,
  step_rows: [
    liveStep(1, "기준", {
      tok: 120, cum: 120,
      basis: "기준점 : 이 역할의 첫 관측이라 비교할 이전 기록이 없습니다",
      said: [{ call: 1, text: "테스트 7개가 통과했습니다. 필터 함수를 고치겠습니다." }],
    }),
    liveStep(2, "정체", {
      tok: 100, cum: 220,
      basis: "파일 변화 없음 · 통과 테스트 7/16 그대로 · 새 쟁점 없음 → 진전 없는 차례 2/3",
      said: [],
    }),
    liveStep(3, "정체", { tok: 80, cum: 300, stop: { t: "E1", text: liveStop }, basis: liveStop, said: [] }),
    liveStep(4, "차단 (403)", {
      blocked: true, status: "blocked", tests: null, tok: 0, cum: 300,
      basis: "차단 : STOP 뒤의 요청이라 업스트림으로 보내지 않고 403 으로 돌려주었습니다", said: [],
    }),
  ],
};

test("C-19-9b: step tokens, cumulative bar with STOP, basis lines, utterance excerpt, utterance-log setting", async ({
  page,
}) => {
  const writes = [];
  let project = { id: 5, name: "실행기", mode: "block", provider: "kmu", rule_id: "deadlock-v0.3", utterance_log: false };
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const respond = (body, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/auth/me") return respond(user);
    if (path === "/api/frontend/reference") return respond(data);
    if (path === "/api/summary") return respond({ headline: data.headline, judgement_ms: data.judgement_ms });
    if (path === "/api/sessions") return respond({ count: 0, sessions: [] });
    if (path === "/api/providers") return respond(providers);
    if (path === "/api/live/sessions")
      return respond({ version: "service-live-v1", now: liveRow.started_at, sessions: [{ ...liveRow, tokens: 300 }] });
    if (path === "/api/live/sessions/p5-run-a")
      return respond({ version: "service-live-v1", now: liveRow.started_at, session: monitorSession });
    if (path === "/api/projects" && req.method() === "GET") return respond([project]);
    if (path === "/api/projects/5" && req.method() === "PATCH") {
      const body = req.postDataJSON();
      writes.push(body);
      project = { ...project, utterance_log: body.utterance_log };
      return respond(project);
    }
    if (path === "/api/projects/5/sessions") return respond({ items: [], total: 0, offset: 0, limit: 20 });
    return respond({ detail: "Not found" }, 404);
  });
  await page.goto("/#live");
  await page.getByRole("button", { name: "run-a 세션 보기" }).click();
  const table = page.locator(".step-table");
  await expect(table.getByRole("columnheader", { name: "이번 토큰" })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "누적 토큰" })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "판정 근거" })).toBeVisible();
  await expect(table.locator("tbody tr").nth(1)).toContainText("220");
  await expect(table).toContainText("진전 없는 차례 2/3");
  // C-19-16c : the cumulative token line (it replaced the bars) — STOP at 3, 403 at 4, grey after the STOP.
  await expect(page.locator(".token-line .stop-line text")).toHaveText("STOP");
  await expect(page.locator(".token-line .blocked-mark text")).toHaveText("403");
  await expect(page.locator(".token-line .after-line")).toHaveCount(1);
  await table.getByRole("button", { name: "1단계 펼치기" }).click();
  await expect(table.locator(".said")).toHaveText("테스트 7개가 통과했습니다. 필터 함수를 고치겠습니다.");
  await table.getByRole("button", { name: "2단계 펼치기" }).click();
  await expect(table.locator(".step-expanded").nth(1)).toContainText("이 단계에 저장된 발화가 없습니다");
  await page.goto("/#projects");
  await page.locator("#main-content").getByRole("button", { name: /실행기/ }).click();
  const log = page.getByRole("radiogroup", { name: "발화 기록" });
  await expect(log.getByRole("radio", { name: /끄기/ })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("켜면 에이전트 응답 본문 앞부분을 7 일 동안 저장해")).toBeVisible();
  await log.getByRole("radio", { name: /켜기/ }).click();
  await expect(log.getByRole("radio", { name: /켜기/ })).toHaveAttribute("aria-checked", "true");
  await log.getByRole("radio", { name: /끄기/ }).click();
  await expect(page.getByText("저장된 발화를 모두 지웠습니다")).toBeVisible();
  expect(writes).toEqual([
    { utterance_log: true, csrf_token: user.csrf_token },
    { utterance_log: false, csrf_token: user.csrf_token },
  ]);
});

test("C-19-9c: delete a project only after typing its name; it leaves the list", async ({
  page,
}) => {
  const writes = [];
  let projects = [
    {
      id: 5,
      name: "시험 프로젝트",
      mode: "observe",
      rule_id: "deadlock-v0.3",
      provider: "kmu",
      utterance_log: false,
    },
    {
      id: 6,
      name: "남길 프로젝트",
      mode: "block",
      rule_id: "deadlock-v0.3",
      provider: "kmu",
      utterance_log: false,
    },
  ];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const respond = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (path === "/api/auth/me") return respond(user);
    if (path === "/api/frontend/reference") return respond(data);
    if (path === "/api/providers") return respond(providers);
    if (path === "/api/projects") return respond(projects);
    if (path === "/api/projects/5/sessions")
      return respond({ items: [], total: 0, limit: 20, offset: 0 });
    if (path === "/api/projects/5" && req.method() === "DELETE") {
      writes.push([req.method(), path, req.postDataJSON()]);
      projects = projects.filter((p) => p.id !== 5);
      return respond({ id: 5, deleted: true, revoked_api_keys: 2 });
    }
    return respond({ detail: "Not found" }, 404);
  });
  await page.goto("/#projects");
  await page
    .locator("#main-content")
    .getByRole("button", { name: /시험 프로젝트/ })
    .click();
  await page
    .getByRole("button", { name: "프로젝트 삭제", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "프로젝트를 삭제할까요?" });
  await expect(dialog).toBeVisible();
  const confirm = dialog.getByRole("button", { name: "프로젝트 삭제" });
  await expect(confirm).toBeDisabled();
  const field = dialog.getByLabel(
    "확인을 위해 프로젝트 이름을 그대로 입력하세요",
  );
  await field.fill("시험 프로젝");
  await expect(confirm).toBeDisabled();
  await field.fill("시험 프로젝트 ");
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toEqual([]);
  await page
    .getByRole("button", { name: "프로젝트 삭제", exact: true })
    .click();
  await expect(confirm).toBeDisabled(); // the typed name does not carry over
  await field.fill("시험 프로젝트");
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText(
    "'시험 프로젝트' 프로젝트를 삭제했습니다.",
  );
  await expect(page.locator("#main-content").getByRole("button", { name: /시험 프로젝트/ })).toHaveCount(
    0,
  );
  await expect(
    page.locator("#main-content").getByRole("button", { name: /남길 프로젝트/ }),
  ).toBeVisible();
  await expect(page.getByText("프로젝트 모드")).toHaveCount(0);
  expect(writes).toEqual([
    ["DELETE", "/api/projects/5", { csrf_token: user.csrf_token }],
  ]);
});

// C-19-16 : the user's project in the team · project button ; the overview, sessions, alerts and trace from the
// gateway DB rows, the 2nd judgement mode from /api/gateway/healthz, and a download that carries no utterance.
test("C-19-16: project view, period, alerts badge, 2nd judgement mode, download without utterances", async ({
  page,
}) => {
  const said = "테스트 7개가 통과했습니다. 필터 함수를 고치겠습니다.";
  const started = new Date(Date.now() - 3600e3).toISOString();
  const row = { ...liveRow, project_id: 5, name: "실행기", started_at: started,
    live: { ...liveRow.live, updated_at: started } };
  const session = {
    ...liveSession, ...row, utterance_log: true,
    step_rows: liveSession.step_rows.map((r) => (r.n === 1 ? { ...r, said: [{ call: 0, text: said }] } : { ...r, said: [] })),
  };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const respond = (body, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/auth/me") return respond(user);
    if (path === "/api/frontend/reference") return respond(data);
    if (path === "/api/summary") return respond({ headline: data.headline, judgement_ms: data.judgement_ms });
    if (path === "/api/sessions") return respond({ count: 0, sessions: [] });
    if (path === "/api/projects")
      return respond([{ id: 5, name: "실행기", mode: "block", provider: "openai", rule_id: "deadlock-v0.3" }]);
    if (path === "/api/live/sessions") return respond({ now: new Date().toISOString(), sessions: [row] });
    if (path === "/api/live/sessions/p5-run-a") return respond({ session });
    if (path === "/api/gateway/healthz")
      return respond({ status: "ok", second_stage: { mode: "shadow", state: "ready", model: "student-l6", threshold: 0.9 } });
    return respond({ detail: "Not found" }, 404);
  });
  await page.goto("/");
  await expect(page.getByLabel("최근 24시간 STOP 1건")).toHaveText("1");
  await expect(page.locator(".sdk")).toContainText("SDK 수신");
  await page.getByRole("button", { name: /보는 기록/ }).click();
  await page.getByRole("menuitemradio", { name: /실행기/ }).click();
  await expect(
    page.getByRole("heading", { name: /세션 1개 중 1개가\s*step 3에서 교착으로 판정됐습니다/ }),
  ).toBeVisible();
  await expect(page.getByRole("group", { name: "기간" })).toBeVisible();
  await expect(page.locator(".pipeline")).toContainText("섀도우 · 기록만");
  await page.getByRole("button", { name: "1시간", exact: true }).click();
  await expect(page.getByRole("heading", { name: "이 기간에 세션이 없습니다." })).toBeVisible();
  await page.getByRole("button", { name: "24시간", exact: true }).click();
  // The choice is remembered : a reload stays on the project.
  await page.reload();
  await expect(page.getByRole("button", { name: "보는 기록 : 실행기" })).toBeVisible();
  // The badge is part of the link's name : "알림 최근 24시간 STOP 1건".
  await page.getByRole("navigation").getByRole("link", { name: "알림 최근 24시간 STOP 1건" }).click();
  await expect(page.locator(".alert-list li")).toHaveCount(1);
  await expect(page.locator(".alert-list")).toContainText(liveStop);
  await page.getByRole("link", { name: "판정 근거 보기" }).click();
  await expect(page.getByRole("heading", { name: /^step 1 · / })).toBeVisible();
  await expect(page.locator(".said")).toHaveText(said);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "로그 내려받기" }).click();
  const file = JSON.parse(readFileSync(await (await download).path(), "utf8"));
  expect(file.steps.length).toBe(4);
  expect(JSON.stringify(file)).not.toContain(said);
  await nav(page, "판정 정책").click();
  await expect(page.getByText("student-l6")).toBeVisible();
});
