import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { createMetaOrganicService } from "../src/meta-organic.js";

function setupTempMetaEnv() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "meta-organic-cache-test-"));
  const prev = {
    META_APP_ID: process.env.META_APP_ID,
    META_APP_SECRET: process.env.META_APP_SECRET,
    META_TOKEN_ENCRYPTION_KEY: process.env.META_TOKEN_ENCRYPTION_KEY,
    META_PAGE_ID: process.env.META_PAGE_ID
  };
  const secret = "test-secret-key-for-meta-cache";
  process.env.META_APP_ID = "123456";
  process.env.META_APP_SECRET = "abcdef";
  process.env.META_TOKEN_ENCRYPTION_KEY = secret;
  process.env.META_PAGE_ID = "683867671769154";

  const key = createHash("sha256").update("antardrishti-meta-organic-v1:").update(secret).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update("fake-meta-token", "utf8"), cipher.final()]);
  fs.writeFileSync(
    path.join(dataDir, "meta-organic.json"),
    JSON.stringify({
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      data: encrypted.toString("base64"),
      connectedAt: "2026-12-20T00:00:00.000Z"
    })
  );

  return {
    dataDir,
    cleanup() {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  };
}

function jsonResponse(payload, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => headers[String(name).toLowerCase()] || null },
    async json() { return payload; }
  };
}

const GRANTED_PERMISSIONS = {
  data: [
    "pages_show_list",
    "pages_read_engagement",
    "pages_read_user_content",
    "instagram_basic",
    "instagram_manage_insights"
  ].map(permission => ({ permission, status: "granted" }))
};

const APPROVED_PAGE = {
  data: [{
    id: "683867671769154",
    name: "Antardrishti",
    access_token: "page-token-1",
    tasks: ["CREATE_CONTENT"],
    instagram_business_account: { id: "17841400000000001", username: "antardrishti" }
  }]
};

test("sync returns cached entries within TTL with zero extra upstream calls", async () => {
  const env = setupTempMetaEnv();
  try {
    let clock = Date.parse("2026-12-25T10:00:00.000Z");
    const calls = [];
    const fetchImpl = async (url) => {
      const u = String(url);
      calls.push(u);
      if (u.includes("/me/permissions")) return jsonResponse(GRANTED_PERMISSIONS);
      if (u.includes("/me/accounts")) return jsonResponse(APPROVED_PAGE);
      if (u.includes("/published_posts")) {
        return jsonResponse({
          data: [{
            id: "fb_post_1",
            message: "Mindset test post",
            created_time: "2026-12-24T10:00:00+0000",
            permalink_url: "https://facebook.com/post/1"
          }]
        });
      }
      return jsonResponse({ data: [] });
    };

    const service = createMetaOrganicService({ dataDir: env.dataDir, fetchImpl, now: () => clock });
    const first = await service.sync("facebook", [], { skipInsights: true });
    assert.equal(first.cached, false);
    assert.equal(first.entries.length, 1);
    const firstCallCount = calls.length;

    clock += 5 * 60 * 1000; // 5 min < 15 min status TTL
    const second = await service.sync("facebook", [], { skipInsights: true });
    assert.equal(second.cached, true);
    assert.equal(second.source, "local-cache");
    assert.equal(second.entries.length, 1);
    assert.equal(calls.length, firstCallCount, "expected zero extra upstream API calls within TTL");
  } finally {
    env.cleanup();
  }
});

test("concurrent sync calls coalesce via singleflight", async () => {
  const env = setupTempMetaEnv();
  try {
    const calls = [];
    const fetchImpl = async (url) => {
      const u = String(url);
      calls.push(u);
      await new Promise(r => setTimeout(r, 25));
      if (u.includes("/me/permissions")) return jsonResponse(GRANTED_PERMISSIONS);
      if (u.includes("/me/accounts")) return jsonResponse(APPROVED_PAGE);
      if (u.includes("/published_posts")) {
        return jsonResponse({
          data: [{
            id: "fb_post_sf",
            message: "Singleflight post",
            created_time: "2026-12-24T10:00:00+0000",
            permalink_url: "https://facebook.com/post/sf"
          }]
        });
      }
      return jsonResponse({ data: [] });
    };

    const service = createMetaOrganicService({ dataDir: env.dataDir, fetchImpl });
    const [a, b, c] = await Promise.all([
      service.sync("facebook", [], { skipInsights: true }),
      service.sync("facebook", [], { skipInsights: true }),
      service.sync("facebook", [], { skipInsights: true })
    ]);
    assert.equal(a.entries.length, 1);
    assert.equal(b.entries.length, 1);
    assert.equal(c.entries.length, 1);
    assert.equal(calls.filter(u => u.includes("/me/permissions")).length, 1);
    assert.equal(calls.filter(u => u.includes("/me/accounts")).length, 1);
    assert.equal(calls.filter(u => u.includes("/published_posts")).length, 1);
  } finally {
    env.cleanup();
  }
});

test("rate limit error trips circuit breaker and serves cached data even with force=true", async () => {
  const env = setupTempMetaEnv();
  try {
    let clock = Date.parse("2026-12-25T10:00:00.000Z");
    let hitRateLimit = false;
    const calls = [];
    const fetchImpl = async (url) => {
      const u = String(url);
      calls.push(u);
      if (hitRateLimit) {
        return jsonResponse({
          error: {
            code: 4,
            message: "You have exceeded the maximum number of requests allowed within a given time frame."
          }
        }, 429);
      }
      if (u.includes("/me/permissions")) return jsonResponse(GRANTED_PERMISSIONS);
      if (u.includes("/me/accounts")) return jsonResponse(APPROVED_PAGE);
      if (u.includes("/published_posts")) {
        return jsonResponse({
          data: [{
            id: "fb_post_rl",
            message: "Rate limit fallback post",
            created_time: "2026-12-24T10:00:00+0000",
            permalink_url: "https://facebook.com/post/rl"
          }]
        });
      }
      return jsonResponse({ data: [] });
    };

    const service = createMetaOrganicService({ dataDir: env.dataDir, fetchImpl, now: () => clock });
    const initial = await service.sync("facebook", [], { skipInsights: true });
    assert.equal(initial.entries.length, 1);

    hitRateLimit = true;
    const duringLimit = await service.sync("facebook", [], { skipInsights: true, force: true });
    assert.equal(duringLimit.rateLimited, true);
    assert.equal(duringLimit.cached, true);
    assert.ok(duringLimit.retryAfterAt);
    assert.equal(duringLimit.entries.length, 1);

    const callsAfterTrip = calls.length;
    clock += 60 * 1000; // still inside 15-min cooldown
    const duringCooldown = await service.sync("facebook", [], { skipInsights: true, force: true });
    assert.equal(duringCooldown.rateLimited, true);
    assert.equal(duringCooldown.cached, true);
    assert.equal(calls.length, callsAfterTrip, "circuit breaker must prevent upstream calls during cooldown");

    const cacheJson = JSON.parse(fs.readFileSync(path.join(env.dataDir, "meta-organic-sync-cache.json"), "utf8"));
    assert.ok(cacheJson.meta.rateLimitUntil > clock);
  } finally {
    env.cleanup();
  }
});

test("me/permissions and me/accounts are reused from cache across facebook and instagram syncs", async () => {
  const env = setupTempMetaEnv();
  try {
    let clock = Date.parse("2026-12-25T10:00:00.000Z");
    const calls = [];
    const fetchImpl = async (url) => {
      const u = String(url);
      calls.push(u);
      if (u.includes("/me/permissions")) return jsonResponse(GRANTED_PERMISSIONS);
      if (u.includes("/me/accounts")) return jsonResponse(APPROVED_PAGE);
      if (u.includes("/published_posts")) {
        return jsonResponse({
          data: [{ id: "fb_1", message: "FB post", created_time: "2026-12-24T10:00:00+0000" }]
        });
      }
      if (u.includes("/media")) {
        return jsonResponse({
          data: [{ id: "ig_1", caption: "IG post", timestamp: "2026-12-24T10:00:00+0000" }]
        });
      }
      return jsonResponse({ data: [] });
    };

    const service = createMetaOrganicService({ dataDir: env.dataDir, fetchImpl, now: () => clock });
    await service.sync("facebook", [], { skipInsights: true });
    await service.sync("instagram", [], { skipInsights: true });
    assert.equal(calls.filter(u => u.includes("/me/permissions")).length, 1);
    assert.equal(calls.filter(u => u.includes("/me/accounts")).length, 1);
    assert.equal(calls.filter(u => u.includes("/published_posts")).length, 1);
    assert.equal(calls.filter(u => u.includes("/media")).length, 1);
  } finally {
    env.cleanup();
  }
});

test("lookupPublishingStatus handles ISO string and Unix timestamp scheduled_publish_time", async () => {
  const env = setupTempMetaEnv();
  try {
    const fetchImpl = async (url) => {
      const u = String(url);
      if (u.includes("/fb_iso_vid")) {
        return jsonResponse({
          id: "fb_iso_vid",
          published: false,
          scheduled_publish_time: "2027-01-03T04:30:00+0000",
          status: { video_status: "ready" }
        });
      }
      if (u.includes("/fb_unix_vid")) {
        return jsonResponse({
          id: "fb_unix_vid",
          published: false,
          scheduled_publish_time: 1798950600,
          status: { video_status: "ready" }
        });
      }
      return jsonResponse({});
    };

    const service = createMetaOrganicService({ dataDir: env.dataDir, fetchImpl });
    const isoResult = await service.lookupPublishingStatus({ facebookVideoId: "fb_iso_vid" });
    assert.equal(isoResult.facebook.status, "Scheduled");
    assert.equal(isoResult.facebook.scheduledAt, "2027-01-03T04:30:00.000Z");
    assert.equal(isoResult.facebook.error, null);

    const unixResult = await service.lookupPublishingStatus({ facebookVideoId: "fb_unix_vid" });
    assert.equal(unixResult.facebook.status, "Scheduled");
    assert.equal(unixResult.facebook.scheduledAt, "2027-01-03T04:30:00.000Z");
    assert.equal(unixResult.facebook.error, null);
  } finally {
    env.cleanup();
  }
});
