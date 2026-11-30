// C-19-16 : the values the new screens compute from existing API responses (src/model.js), on the stored
// demo records and on gateway-shaped rows.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cumulativeProgress,
  downloadable,
  featured,
  stallRun,
  statusLine,
  stepCells,
  summarySentence,
  withinPeriod,
} from "../src/model.js";

const reference = JSON.parse(
  readFileSync(new URL("../public/records.json", import.meta.url)),
);
const chosen = JSON.parse(
  readFileSync(new URL("../src/featured-sessions.json", import.meta.url)),
);
const byId = new Map(reference.sessions.map((s) => [s.id, s]));
const normal = byId.get("DEMO-CT-normal-v1-102725acfa354c7e9b823b76002af10e");
const stall = byId.get("DEMO-CL-stall-v1-5a754c129a094e65bea0a57a07d53c3a");

test("featured sessions : one normal success without STOP, one blocked stall with STOP (PM 11/30)", () => {
  const rows = featured(reference.sessions, chosen.sessions);
  assert.deepEqual(
    rows.map((s) => s.id),
    [normal.id, stall.id],
  );
  assert.equal(normal.class, "success");
  assert.equal(normal.first_stop, null);
  assert.equal(stall.mode, "block");
  assert.equal(stall.first_stop, 10);
  assert.equal(stall.blocked_step, 11);
  assert.deepEqual(featured(reference.sessions, ["missing", normal.id]), [
    normal,
  ]);
});

test("summary sentence", () => {
  assert.equal(
    summarySentence([normal, stall]).text,
    "세션 2개 중 1개가 step 10에서 교착으로 판정됐습니다.",
  );
  assert.equal(
    summarySentence([normal]).text,
    "모든 세션이 개입 없이 진행됐습니다.",
  );
  assert.equal(summarySentence([]).text, "이 기간에 세션이 없습니다.");
  const two = summarySentence([
    stall,
    { ...stall, id: "x", first_stop: 7 },
    normal,
  ]);
  assert.equal(
    two.text,
    "세션 3개 중 2개가 교착으로 판정됐습니다. 가장 이른 STOP은 step 7입니다.",
  );
});

test("30-cell step bar", () => {
  const kinds = (s) => stepCells(s, s.step_rows).map((c) => c.kind);
  const blocked = kinds(stall);
  assert.equal(blocked.length, 30);
  assert.deepEqual(blocked.slice(0, 11), [
    "go",
    "go",
    "go",
    "go",
    "go",
    "go",
    "go",
    "stall",
    "stall",
    "stop",
    "unused",
  ]);
  assert.ok(blocked.slice(11).every((k) => k === "unused"));
  const done = kinds(normal);
  assert.deepEqual(done.slice(0, 6), ["go", "go", "go", "stall", "go", "go"]);
  assert.ok(done.slice(6).every((k) => k === "blank"));
  // observe mode : steps after the STOP ran on and are marked as such
  const observe = byId.get("DEMO-CT-stall-v1-df08a5f8f475485f978baaaaf9373760");
  const cells = stepCells(observe, observe.step_rows);
  assert.ok(cells.filter((c) => c.n > 10).every((c) => c.after));
  assert.ok(!cells.find((c) => c.n === 10).after);
});

test("cumulative progress and the stall run before the STOP", () => {
  assert.deepEqual(
    cumulativeProgress(normal.step_rows).map((p) => p.value),
    [1, 2, 3, 3, 4, 5],
  );
  const points = cumulativeProgress(stall.step_rows);
  assert.equal(points.length, 10); // the 403 step is not a judged step
  assert.equal(points.at(-1).value, 7);
  assert.ok(points.at(-1).stop);
  assert.deepEqual(stallRun(stall.step_rows, 10), { start: 8, until: 2 });
  assert.equal(stallRun(normal.step_rows, null), null);
});

test("period filter on started_at", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  const rows = [
    { id: "a", started_at: "2026-12-01T11:30:00Z" },
    { id: "b", started_at: "2026-11-30T13:00:00Z" },
    { id: "c", started_at: "2026-11-26T12:00:00Z" },
    { id: "d", started_at: null },
  ];
  assert.deepEqual(
    withinPeriod(rows, "1h", now).map((r) => r.id),
    ["a"],
  );
  assert.deepEqual(
    withinPeriod(rows, "24h", now).map((r) => r.id),
    ["a", "b"],
  );
  assert.deepEqual(
    withinPeriod(rows, "7d", now).map((r) => r.id),
    ["a", "b", "c"],
  );
});

test("status line", () => {
  assert.deepEqual(statusLine(stall), { text: "STOP · step 10", tone: "stop" });
  assert.deepEqual(statusLine(normal), {
    text: "완료 · 개입 없음",
    tone: "ok",
  });
  assert.equal(statusLine({ live: { status: "running" } }).text, "진행 중");
});

test("로그 내려받기 carries the screen values and never an utterance", () => {
  const rows = [
    { n: 1, state: "progress", said: [{ call: 0, text: "응답 앞부분" }] },
  ];
  const file = downloadable(
    { id: "p5-run", said: [1], step_rows: rows, utterance_log: true },
    rows,
  );
  const text = JSON.stringify(file);
  assert.doesNotMatch(text, /응답 앞부분|"said"/);
  assert.equal(file.steps.length, 1);
  assert.equal(file.session.id, "p5-run");
  assert.equal(file.session.step_rows, undefined);
});
