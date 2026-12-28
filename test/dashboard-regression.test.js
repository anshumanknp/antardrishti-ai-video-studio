import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const [html, serverSource] = await Promise.all([
  readFile(new URL("public/index.html", root), "utf8"),
  readFile(new URL("src/server.js", root), "utf8")
]);
const style = html.match(/<style>([\s\S]*?)<\/style>/i)?.[1] || "";
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1])
  .filter(source => source.trim());

test("dashboard inline scripts parse without syntax errors", () => {
  assert.ok(scripts.length > 0, "expected inline dashboard scripts");
  for (const source of scripts) new vm.Script(source);
});

test("unified Studio contains four clear workspaces without duplicate navigation", () => {
  for (const ws of ["overview", "studio", "publishing", "analytics"]) {
    assert.match(html, new RegExp('data-workspace="' + ws + '"'));
    assert.match(html, new RegExp('data-workspace-link="' + ws + '"'));
  }
  assert.match(html, /id="subtabOrganicBtn"/);
  assert.match(html, /id="subtabAdsBtn"/);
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

test("direct Meta publishing states, auto-upload, and schedule regex are valid", () => {
  assert.match(html, /job\.metaPublishing\?\.\[platform\]/);
  assert.match(html, /Needs verification/);
  assert.match(html, /entry\.error/);
  assert.match(html, /async function ensureHostedVideoUrl/);
  assert.match(html, /\/\^\(\\d\{4\}\)-\(\\d\{2\}\)-\(\\d\{2\}\)T\(\\d\{2\}\):\(\\d\{2\}\)\$\//);
  assert.doesNotMatch(html, /\\\\d\{4\}/);
  assert.doesNotMatch(html, /refreshBufferChannels\(/);
});

test("server YouTube scheduling uses dynamic future IST date and allows partial publish status for Meta", () => {
  assert.doesNotMatch(serverSource, /2026-12-22T04:30:00\.000Z/);
  assert.match(serverSource, /istToday\+"T04:30:00\.000Z"/);
  assert.match(serverSource, /\["approved","exported","partially_published","published"\]\.includes\(job\.status\)/);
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
