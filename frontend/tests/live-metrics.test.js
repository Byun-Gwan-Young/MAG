// C-19-16b (DM-130) : the live metrics helpers (src/model.js) — which project a signed-in user sees first, the
// ratios that say what they are counted on, the latency text and the 2nd judgement's off reasons.
import test from "node:test";
import assert from "node:assert/strict";
import {
  answeredBasis,
  latencyText,
  metricsBasis,
  offReason,
  pickProject,
  ratio,
} from "../src/model.js";

const projects = [
  { id: 3, name: "A" },
  { id: 9, name: "B" },
];
const rows = [
  { project_id: 3, started_at: "2026-12-01T01:00:00Z" },
  { project_id: 9, started_at: "2026-12-01T03:00:00Z" },
  { project_id: 44, started_at: "2026-12-01T05:00:00Z" },
];

test("first project : remembered, else newest session's, else the first, else none", () => {
  assert.equal(pickProject(projects, rows, "p3").id, 3);
  assert.equal(pickProject(projects, rows, null).id, 9);
  assert.equal(pickProject(projects, rows, "demo").id, 9);
  assert.equal(pickProject(projects, rows, "p44").id, 9);
  assert.equal(pickProject(projects, [], null).id, 3);
  assert.equal(pickProject([], rows, "p3"), null);
});

test("a ratio with no denominator is not a number", () => {
  assert.equal(ratio({ num: 0, den: 0 }), null);
  assert.equal(ratio(null), null);
  assert.deepEqual(ratio({ num: 1, den: 4 }), { text: "1 / 4", share: 0.25 });
});

test("latency text needs measured values", () => {
  assert.equal(latencyText({ n: 0, p50: null, p99: null }), null);
  assert.equal(
    latencyText({ n: 12, p50: 0.214, p99: 0.47 }),
    "p50 0.21 · p99 0.47 ms",
  );
});

test("basis lines say what the numbers are counted on", () => {
  const m = { sessions: { total: 5, running: 2, ended: 3 } };
  assert.equal(
    metricsBasis(m, "최근 24시간"),
    "최근 24시간 · 세션 5개 기준 (진행 중 2개 포함)",
  );
  assert.equal(answeredBasis({ sessions: 0 }), "아직 정답 있는 세션 없음");
  assert.equal(
    answeredBasis({ sessions: 3, settled: 2, pending: 1 }),
    "정답 있는 세션 2개 기준 · 진행 중 1개 제외",
  );
});

test("2nd judgement off reasons read as words", () => {
  assert.equal(offReason("model_missing"), "모델 파일이 서버에 없음");
  assert.equal(offReason("something_new"), "something_new");
  assert.equal(offReason(null), null);
});
