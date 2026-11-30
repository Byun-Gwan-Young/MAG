// C-19-16 (DM-128 ②) : the screen uses the B + E design values (docs/handoff/ui-v2/01-overview). Replaces the
// C-19-10T check against tools/demo_ui.py's colours.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const src = new URL("../src/", import.meta.url);
const sources = readdirSync(src)
  .filter((f) => /\.(jsx?|css)$/.test(f))
  .map((f) => [f, readFileSync(new URL(f, src), "utf8")]);
const vars = Object.fromEntries(
  [
    ...css
      .slice(0, css.indexOf("}"))
      .matchAll(/--([a-z-]+):\s*(#[0-9a-f]{3,6})/gi),
  ].map((m) => [m[1], m[2].toLowerCase()]),
);

test("design colours from 01-overview", () => {
  const design = {
    fg: "#18181b", // 글자
    muted: "#71717a", // 보조
    line: "#e4e4e7", // 선
    "nav-bg": "#fafafa", // 메뉴 바탕
    bg: "#ffffff", // 바탕
    stop: "#c2410c", // STOP (the one accent)
    stall: "#fdba74", // 진전 없음 칸
    go: "#18181b", // 진행 칸
    unused: "#f4f4f5", // 멈춰서 안 쓴 칸
    ok: "#166534", // 완료
    "shadow-mode": "#ca8a04", // 섀도우
  };
  for (const [name, value] of Object.entries(design))
    assert.equal(vars[name], value, name);
});

test("one accent : orange hues only in the STOP colours", () => {
  const orange = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return r > 180 && r > g + 40 && g > b;
  };
  // #CA8A04 is the design's 섀도우 yellow (2nd judgement shadow mode), not an accent.
  const allowed = new Set([
    "stop",
    "stop-soft",
    "stall",
    "stop-line",
    "stop-fg",
    "block",
    "block-bg",
    "block-line",
    "shadow-mode",
  ]);
  for (const line of css.split("\n"))
    for (const hex of line.match(/#[0-9a-fA-F]{6}\b/g) || []) {
      if (!orange(hex.toLowerCase())) continue;
      const name = line.match(/--([a-z-]+):/)?.[1];
      assert.ok(
        allowed.has(name),
        `orange ${hex} outside the STOP colours: ${line.trim()}`,
      );
    }
});

test("no shadow, gradient or web-font address", () => {
  assert.doesNotMatch(css, /box-shadow|gradient\(/);
  assert.doesNotMatch(css, /@import|https?:\/\//);
  for (const [name, text] of sources)
    assert.doesNotMatch(text, /fonts\.googleapis|fonts\.gstatic|cdn\./, name);
});

test("fonts are bundled from npm (Inter, Noto Sans KR)", () => {
  const main = readFileSync(
    new URL("../src/main.jsx", import.meta.url),
    "utf8",
  );
  assert.match(main, /@fontsource-variable\/inter/);
  assert.match(main, /@fontsource-variable\/noto-sans-kr/);
  assert.match(css, /"Inter Variable", "Noto Sans KR Variable"/);
});

test("text contrast is at least 4.5:1 on white", () => {
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const l = c.map((x) =>
      x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  };
  for (const name of ["fg", "muted", "nav-fg", "body", "stop", "ok", "stop-fg"])
    assert.ok(1.05 / (lum(vars[name]) + 0.05) >= 4.5, name);
});

test("no development notes or placeholders on screen", () => {
  for (const [name, text] of sources)
    assert.doesNotMatch(
      text,
      /\[구현 예정\]|\[측정 예정\]|이 화면을 만드는 역할/,
      name,
    );
});

test("logo is the original docs/assets/logo.svg", () => {
  assert.deepEqual(
    readFileSync(new URL("../src/assets/logo.svg", import.meta.url)),
    readFileSync(new URL("../../docs/assets/logo.svg", import.meta.url)),
  );
});
