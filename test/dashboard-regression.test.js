import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const style = html.match(/<style>([\s\S]*?)<\/style>/i)?.[1] || "";
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1])
  .filter(source => source.trim());

test("dashboard inline scripts parse without syntax errors", () => {
  assert.ok(scripts.length > 0, "expected inline dashboard scripts");
  for (const source of scripts) new vm.Script(source);
});

test("monthly plan supports previous, next and current month navigation", () => {
  for (const id of ["previousPlanMonth", "nextPlanMonth", "currentPlanMonth", "monthPlanLabel", "monthCount"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(html, /function shiftPlanMonth\(delta\)/);
  assert.match(html, /selectedPlanMonth\.getMonth\(\)/);
  assert.match(html, /selectedPlanMonth\.getFullYear\(\)/);
});

test("publishing statuses have distinct visual classes", () => {
  for (const status of ["published", "exported", "approved", "review", "production", "hold", "pending", "failed", "processing", "needs-verification"]) {
    assert.match(style, new RegExp("\\.status-" + status + "\\b"));
  }
  assert.match(html, /class="status-pill status-\$\{jobStatusKey\}"/);
});

test("direct Meta publishing states and errors are shown in the dashboard", () => {\n  assert.match(html, /job\\.metaPublishing\\?\\.\\[platform\\]/);\n  assert.match(html, /Needs verification/);\n  assert.match(html, /entry\\.error/);\n});\n\ntest("YouTube Awaiting Schedule is not shown for every rendered job", () => {
  assert.match(html, /\["approved", "exported"\]\.includes\(job\.status\) && job\.renderedVideoFile/);
  assert.match(html, /: "";/);
});

test("mobile dashboard includes responsive navigation and action layout", () => {
  assert.match(style, /@media \(max-width: 760px\)/);
  assert.match(style, /\.sidebar \{ position: sticky; top: 0/);
  assert.match(style, /\.top-actions \{ width: 100%; flex-wrap: wrap; \}/);
  assert.match(style, /\.table-wrap \{ max-width: 100%; -webkit-overflow-scrolling: touch; \}/);
});

test("dashboard stylesheet has no literal newline escape sequences", () => {
  assert.equal(style.includes("\\n"), false);
});
