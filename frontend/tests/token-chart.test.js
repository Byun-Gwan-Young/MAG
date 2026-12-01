// C-19-16c (DM-139 ②) : the values behind the cumulative token line (src/model.js tokenSeries), on the stored
// demo record the overview features and on gateway-shaped rows.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tokenSeries } from "../src/model.js";

const reference = JSON.parse(
  readFileSync(new URL("../public/records.json", import.meta.url)),
);
const stall = reference.sessions.find(
  (s) => s.id === "DEMO-CL-stall-v1-5a754c129a094e65bea0a57a07d53c3a",
);

test("demo stall session : STOP at 10, 403 at 11, the 진전 없음 run 8~10 shaded", () => {
  const t = tokenSeries(stall.step_rows);
  assert.deepEqual(t.stops, [10]);
  assert.equal(t.firstStop, 10);
  assert.deepEqual(t.blocked, [11]);
  assert.deepEqual(t.stalls, [{ start: 8, end: 10 }]);
  assert.equal(t.first, 1);
  assert.equal(t.last, 11);
  assert.equal(t.points.length, 11);
  // The values are the API's cumulative tokens as served, nothing recomputed.
  assert.deepEqual(
    t.points.map((p) => p.cum),
    stall.step_rows.map((r) => r.cum),
  );
  assert.equal(t.max, 203412);
  assert.deepEqual(
    t.points.filter((p) => p.after).map((p) => p.n),
    [11],
  );
});

const row = (n, state, extra = {}) => ({ n, state, cum: n * 100, ...extra });

test("a step without a measured value breaks the line", () => {
  const t = tokenSeries([
    row(1, "baseline"),
    row(2, "progress"),
    row(3, "unmeasured", { cum: null }),
    row(4, "progress"),
    row(5, "progress"),
  ]);
  assert.deepEqual(
    t.segments.map((s) => s.map((p) => p.n)),
    [
      [1, 2],
      [4, 5],
    ],
  );
  assert.equal(t.unmeasured, 1);
  assert.equal(t.points.length, 4);
});

test("separate 진전 없음 runs, a run of 403 steps labelled once, rows in any order", () => {
  const t = tokenSeries([
    row(6, null, { blocked: true, cum: 500 }),
    row(1, "baseline"),
    row(2, "stagnant"),
    row(3, "progress"),
    row(4, "oscillating"),
    row(5, "stagnant", { stop: { t: "E1" } }),
    row(7, null, { blocked: true, cum: 500 }),
  ]);
  assert.deepEqual(t.stalls, [
    { start: 2, end: 2 },
    { start: 4, end: 5 },
  ]);
  assert.deepEqual(t.blocked, [6, 7]);
  assert.deepEqual(t.blockedLabels, [6]);
  assert.deepEqual(t.stops, [5]);
});

test("one point or none : no line (the screen says a graph needs two steps)", () => {
  assert.equal(tokenSeries([]).points.length, 0);
  assert.equal(tokenSeries([row(1, "baseline")]).points.length, 1);
  assert.equal(
    tokenSeries([row(1, "baseline"), row(2, "progress", { cum: null })]).points
      .length,
    1,
  );
});
