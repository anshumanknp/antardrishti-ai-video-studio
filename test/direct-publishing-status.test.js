import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const [dashboard, server, meta] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../src/server.js", import.meta.url), "utf8"),
  readFile(new URL("../src/meta-organic.js", import.meta.url), "utf8")
]);

test("dashboard no longer derives active publishing status from legacy Buffer records", () => {
  assert.doesNotMatch(dashboard, /Status unknown/);
  assert.doesNotMatch(dashboard, /bufferPlatformStatus/);
  assert.match(dashboard, /directMetaStatus/);
  assert.match(dashboard, /platform\.toUpperCase\(\) \+ ': '/);
  assert.match(dashboard, /Not scheduled/);
  assert.match(dashboard, /entry\.scheduledAt \|\| entry\.publishAt \|\| entry\.publishedAt/);
  assert.match(dashboard, /YouTube: Not scheduled/);
});

test("dashboard refreshes direct Facebook Instagram and YouTube statuses", () => {
  assert.match(dashboard, /fetch\("\/api\/publishing\/status"/);
  assert.match(dashboard, /refreshDirectPublishingStatusesForJobs/);
  assert.match(dashboard, /Facebook, Instagram और YouTube से वास्तविक status/);
});

test("server exposes direct-platform status reconciliation without Buffer API", () => {
  assert.match(server, /app\.get\("\/api\/publishing\/status"/);
  assert.match(server, /metaOrganic\.lookupPublishingStatus/);
  assert.match(server, /instagramPublishingQueue\.list\(\)/);
  assert.match(server, /youtubeAnalytics\.listChannelVideos/);
  assert.match(server, /metaOrganic\.sync\(platform,\[\]\)/);
  assert.match(server, /direct-platform-title-match/);
  assert.match(server, /matchedCounts/);
  assert.match(server, /savedIdOwners.length===1/);
  assert.match(server, /titleMatches.length===1/);
});

test("Meta service can look up existing Facebook and Instagram post IDs", () => {
  assert.match(meta, /async function lookupPublishingStatus/);
  assert.match(meta, /scheduled_publish_time/);
  assert.match(meta, /permalink/);
});

test("dashboard inline script parses", () => {
  const scripts = [...dashboard.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .map(match => match[1]).filter(source => source.trim());
  for (const source of scripts) new vm.Script(source);
});
