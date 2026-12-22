import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const [dashboard, publishing, server] = await Promise.all([
  readFile(new URL("public/index.html", root), "utf8"),
  readFile(new URL("public/publishing.html", root), "utf8"),
  readFile(new URL("src/server.js", root), "utf8")
]);

test("dashboard keeps legacy Buffer history but disables new Buffer queue controls", () => {
  assert.match(dashboard, /Legacy Buffer Queue History · Read-only/);
  assert.match(dashboard, /id="bufferQueueHistory"/);
  assert.match(dashboard, /id="refreshBufferChannelsBtn"[^>]*disabled/);
  assert.match(dashboard, /id="sendToBufferBtn"[^>]*disabled/);
  assert.match(dashboard, /function refreshBufferPublishControls\(\) \{\s*const retiredButton[\s\S]*?return;/);
  assert.match(dashboard, /Direct Meta Publishing/);
});

test("Publishing Centre retains read-only calendar and removes Buffer mutations", () => {
  assert.match(publishing, /Refresh legacy history \(read-only\)/);
  assert.match(publishing, /Publishing Calendar/);
  assert.match(publishing, /Read-only history/);
  assert.match(publishing, /Buffer Auto-Refill · Retired/);
  assert.match(publishing, /id="autoRefillToggle"[^>]*disabled/);
  assert.match(publishing, /id="refillNowBtn"[^>]*disabled/);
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

test("inline dashboard and Publishing Centre scripts remain syntactically valid", () => {
  for (const [name, html] of [["dashboard", dashboard], ["publishing", publishing]]) {
    const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
      .map(match => match[1]).filter(source => source.trim());
    assert.ok(scripts.length > 0, name + " should contain inline scripts");
    for (const source of scripts) new vm.Script(source);
  }
});
