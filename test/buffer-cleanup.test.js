import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const server = await readFile(new URL("../src/server.js", import.meta.url), "utf8");
const publishing = await readFile(new URL("../public/publishing.html", import.meta.url), "utf8");

test("Buffer tracker exposes pending statuses only and hides historical attempts", () => {
  const start = server.indexOf("function buildPublishingTrackerSnapshot");
  const end = server.indexOf("\napp.get(\"/api/buffer/auto-refill\"", start);
  assert.notEqual(start, -1, "tracker snapshot function exists");
  assert.notEqual(end, -1, "tracker snapshot function has a boundary");
  const implementation = server.slice(start, end);
  assert.match(implementation, /\["scheduled",\s*"pending",\s*"processing"\]/);
  assert.match(implementation, /attempts:\s*\[\]/);
  assert.doesNotMatch(implementation, /failed|published/i);
});

test("new Buffer scheduling is disabled without removing existing post actions", () => {
  const queueRoute = server.match(/app\.post\("\/api\/jobs\/:id\/buffer\/queue"[\s\S]*?\n\}\);/);
  assert.ok(queueRoute, "Buffer queue route exists");
  assert.match(queueRoute[0], /status\(410\)/);
  assert.match(server, /app\.post\("\/api\/buffer\/posts\/:id\/reschedule"/);
  assert.match(server, /app\.delete\("\/api\/buffer\/posts\/:id"/);
  assert.match(publishing, /data-post-action=\"reschedule\"/);
  assert.match(publishing, /data-post-action=\"cancel\"/);
});

test("analytics sync uses only configured Direct integrations", () => {
  const start = server.indexOf('app.post("/api/reel-performance/sync"');
  const end = server.indexOf("\nasync function dispatchDirectPlatformPost", start);
  assert.notEqual(start, -1);
  const implementation = server.slice(start, end);
  assert.match(implementation, /const ytConnected = youtubeDirect\.status\(\)\.connected/);
  assert.match(implementation, /const metaConnected = metaDirect\.status\(\)\.connected/);
  assert.match(implementation, /if \(!ytConnected && !metaConnected\)/);
  assert.doesNotMatch(implementation, /bufferConfigured/);
});

test("YouTube Direct and Meta Direct OAuth routes remain registered", () => {
  assert.match(server, /connectPath:\s*"\/api\/youtube\/connect"/);
  assert.match(server, /connectPath:\s*"\/api\/direct\/meta\/connect"/);
});
