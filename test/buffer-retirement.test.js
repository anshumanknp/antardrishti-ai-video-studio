import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const [dashboard, publishing, analytics, metaAds, server] = await Promise.all([
  readFile(new URL("public/index.html", root), "utf8"),
  readFile(new URL("public/publishing.html", root), "utf8"),
  readFile(new URL("public/analytics.html", root), "utf8"),
  readFile(new URL("public/meta-ads.html", root), "utf8"),
  readFile(new URL("src/server.js", root), "utf8")
]);

test("dashboard removes legacy Buffer queue controls and uses Direct Publishing", () => {
  assert.doesNotMatch(dashboard, /id="bufferQueueHistory"/);
  assert.doesNotMatch(dashboard, /id="refreshBufferChannelsBtn"/);
  assert.doesNotMatch(dashboard, /id="sendToBufferBtn"/);
  assert.doesNotMatch(dashboard, /Legacy Buffer Queue History/);
  assert.match(dashboard, /Direct Meta Publishing/);
  assert.match(dashboard, /id="scheduleMetaPostsBtn"/);
  assert.match(dashboard, /data-workspace="publishing"/);
  assert.match(dashboard, /data-workspace="analytics"/);
});

test("legacy publishing page routes into unified Studio and removes Buffer mutations", () => {
  assert.match(publishing, /\?tab=publishing/);
  assert.match(publishing, /src="\/pwa\.js"/);
  assert.match(publishing, /src="\/auth\.js"/);
  assert.doesNotMatch(publishing, /data-post-action="reschedule"/);
  assert.doesNotMatch(publishing, /data-post-action="cancel"/);
});

test("server rejects new Buffer queue, refill, reschedule and cancel mutations", () => {
  assert.match(server, /const BUFFER_WORKFLOW_RETIRED = true/);
  assert.match(server, /if \(BUFFER_WORKFLOW_RETIRED\) return res\.status\(410\)/);
  assert.match(server, /Buffer auto-refill is retired/);
  assert.match(server, /New Buffer scheduling is retired/);
  assert.match(server, /Buffer post cancellation is retired/);
  assert.match(server, /Buffer post changes are retired/);
});

test("inline dashboard and companion route scripts remain syntactically valid", () => {
  for (const [name, html] of [
    ["dashboard", dashboard],
    ["publishing", publishing],
    ["analytics", analytics],
    ["metaAds", metaAds]
  ]) {
    const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
      .map(match => match[1]).filter(source => source.trim());
    assert.ok(scripts.length > 0, name + " should contain inline scripts");
    for (const source of scripts) new vm.Script(source);
  }
});
