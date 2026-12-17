import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createEncryptedTokenStore } from "../src/encrypted-token-store.js";
import { createYouTubeDirectService } from "../src/youtube-direct.js";
import { createMetaDirectService } from "../src/meta-direct.js";
import {
  enqueueDirectScheduleEntry,
  findDueDirectScheduleEntries,
  listDirectScheduleEntries,
  removeDirectScheduleEntry,
  updateDirectScheduleEntry
} from "../src/direct-scheduler.js";

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "antardrishti-direct-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("encrypted token store writes AES-256-GCM JSON and rejects mismatched key", t => {
  const dir = tempDir(t);
  const filePath = path.join(dir, "token.json");
  const store = createEncryptedTokenStore({
    filePath,
    domainLabel: "test-domain:",
    encryptionSecret: "super-secret-32-character-key-12345"
  });
  store.write({ accessToken: "tok-123", refreshToken: "ref-456" }, { channelTitle: "Antardrishti" });
  const raw = fs.readFileSync(filePath, "utf8");
  assert.doesNotMatch(raw, /tok-123|ref-456/);

  const decoded = store.readDecrypted();
  assert.equal(decoded.payload.accessToken, "tok-123");
  assert.equal(decoded.metadata.channelTitle, "Antardrishti");

  const wrongKeyStore = createEncryptedTokenStore({
    filePath,
    domainLabel: "test-domain:",
    encryptionSecret: "different-secret-key-0000000000000"
  });
  assert.throws(() => wrongKeyStore.readDecrypted(), err => err.status === 500);
});

test("YouTube Direct completes OAuth, uploads scheduled Short, and fetches retention analytics", async t => {
  const dir = tempDir(t);
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || "GET" });
    if (u.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "yt-access", refresh_token: "yt-refresh", expires_in: 3600 }), { status: 200 });
    }
    if (u.includes("youtube/v3/channels")) {
      return new Response(JSON.stringify({ items: [{ id: "UC123", snippet: { title: "Antardrishti Hindi" } }] }), { status: 200 });
    }
    if (u.includes("upload/youtube/v3/videos")) {
      return new Response(null, { status: 200, headers: { location: "https://upload.example.test/yt-session-1" } });
    }
    if (u === "https://upload.example.test/yt-session-1") {
      return new Response(JSON.stringify({
        id: "short789",
        snippet: { title: "ध्यान Short" },
        status: { privacyStatus: "private", publishAt: "2026-12-20T04:30:00.000Z" }
      }), { status: 200 });
    }
    if (u.includes("youtubeanalytics.googleapis.com/v2/reports")) {
      return new Response(JSON.stringify({
        columnHeaders: [
          { name: "video" }, { name: "views" }, { name: "averageViewDuration" },
          { name: "averageViewPercentage" }, { name: "subscribersGained" },
          { name: "likes" }, { name: "comments" }, { name: "shares" }
        ],
        rows: [["short789", 4200, 19.5, 92.4, 18, 240, 12, 31]]
      }), { status: 200 });
    }
    if (u.includes("youtube/v3/videos?part=snippet")) {
      return new Response(JSON.stringify({
        items: [{ id: "short789", snippet: { title: "ध्यान Short", publishedAt: "2026-12-16T05:00:00Z" } }]
      }), { status: 200 });
    }
    throw new Error("Unexpected URL: " + u);
  };

  const yt = createYouTubeDirectService({
    dataDir: dir,
    clientId: "yt-client",
    clientSecret: "yt-secret",
    encryptionSecret: "secret-key-for-youtube-testing-1234",
    fetchImpl
  });

  const auth = yt.createAuthorizationUrl();
  assert.match(auth.url, /youtube\.upload/);
  const statusAfter = await yt.completeAuthorization({
    code: "auth-code",
    state: auth.state,
    expectedState: auth.state
  });
  assert.equal(statusAfter.connected, true);
  assert.equal(statusAfter.channelTitle, "Antardrishti Hindi");

  const uploaded = await yt.uploadShort({
    videoBuffer: Buffer.alloc(4096, 1),
    title: "ध्यान Short",
    description: "हिंदी विवरण",
    publishAt: "2026-12-20T04:30:00.000Z"
  });
  assert.equal(uploaded.videoId, "short789");
  assert.equal(uploaded.url, "https://youtube.com/shorts/short789");
  assert.equal(uploaded.privacyStatus, "private");

  const analytics = await yt.fetchShortsAnalytics();
  assert.equal(analytics.length, 1);
  assert.equal(analytics[0].views, 4200);
  assert.equal(analytics[0].averageViewPercentage, 92.4);
  assert.equal(analytics[0].subscribersGained, 18);
  assert.ok(calls.length >= 6);
});

test("Meta Direct discovers IG/FB accounts, publishes Reels, and extracts Insights", async t => {
  const dir = tempDir(t);
  let pollCount = 0;
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (u.includes("oauth/access_token")) {
      return new Response(JSON.stringify({ access_token: "meta-tok", expires_in: 5184000 }), { status: 200 });
    }
    if (u.includes("me/accounts")) {
      return new Response(JSON.stringify({
        data: [{
          id: "page1",
          name: "Antardrishti Page",
          access_token: "page-tok-1",
          instagram_business_account: { id: "ig1", username: "antardrishti.ai" }
        }]
      }), { status: 200 });
    }
    if (u.includes("/ig1/media?") || u.endsWith("/ig1/media")) {
      if ((init.method || "GET") === "POST") {
        return new Response(JSON.stringify({ id: "cont1" }), { status: 200 });
      }
      return new Response(JSON.stringify({
        data: [{ id: "igm1", caption: "Reel Title", media_product_type: "REELS", timestamp: "2026-12-16T06:00:00Z", permalink: "https://instagram.com/reel/abc", comments_count: 4, like_count: 55 }]
      }), { status: 200 });
    }
    if (u.includes("/cont1")) {
      pollCount++;
      return new Response(JSON.stringify({ status_code: pollCount >= 1 ? "FINISHED" : "IN_PROGRESS" }), { status: 200 });
    }
    if (u.includes("/ig1/media_publish")) {
      return new Response(JSON.stringify({ id: "igm_new" }), { status: 200 });
    }
    if (u.includes("/igm_new")) {
      return new Response(JSON.stringify({ id: "igm_new", permalink: "https://instagram.com/reel/new" }), { status: 200 });
    }
    if (u.includes("/igm1/insights")) {
      return new Response(JSON.stringify({
        data: [
          { name: "views", values: [{ value: 1800 }] },
          { name: "reach", values: [{ value: 1500 }] },
          { name: "saved", values: [{ value: 42 }] },
          { name: "shares", values: [{ value: 19 }] },
          { name: "ig_reels_avg_watch_time", values: [{ value: 16400 }] },
          { name: "clips_replays_count", values: [{ value: 90 }] }
        ]
      }), { status: 200 });
    }
    if (u.includes("/page1/video_reels")) {
      if ((init.method || "GET") === "POST") {
        const bodyStr = String(init.body || "");
        if (bodyStr.includes("upload_phase=start")) {
          return new Response(JSON.stringify({ video_id: "fbv1", upload_url: "https://rupload.example.test/fbv1" }), { status: 200 });
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    if (u === "https://rupload.example.test/fbv1") {
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }
    throw new Error("Unexpected URL: " + u);
  };

  const meta = createMetaDirectService({
    dataDir: dir,
    appId: "meta-app",
    appSecret: "meta-sec",
    encryptionSecret: "meta-direct-encryption-secret-1234",
    fetchImpl,
    pollDelayMs: 0
  });

  const auth = meta.createAuthorizationUrl();
  const status = await meta.completeAuthorization({ code: "c", state: auth.state, expectedState: auth.state });
  assert.equal(status.connected, true);
  assert.equal(meta.listChannels().length, 2);

  const igPub = await meta.publishInstagramReel({ igUserId: "ig1", videoUrl: "https://res.cloudinary.com/demo/video/upload/v1/test.mp4", caption: "Test" });
  assert.equal(igPub.permalink, "https://instagram.com/reel/new");

  const fbPub = await meta.publishFacebookReel({ pageId: "page1", videoUrl: "https://res.cloudinary.com/demo/video/upload/v1/test.mp4", description: "Test" });
  assert.equal(fbPub.id, "fbv1");

  const insights = await meta.fetchReelsInsights();
  assert.equal(insights.length, 1);
  assert.equal(insights[0].averageViewDuration, 16.4);
  assert.equal(insights[0].saves, 42);
  assert.equal(insights[0].replays, 90);
});

test("direct scheduler stores, queries due items, updates, and removes entries", t => {
  const dir = tempDir(t);
  const filePath = path.join(dir, "direct-schedule.json");

  const past = enqueueDirectScheduleEntry(filePath, {
    jobId: "j1",
    topic: "Topic 1",
    platform: "instagram",
    targetId: "ig1",
    channelName: "@test",
    scheduledAt: "2026-12-16T10:00:00.000Z"
  });
  const future = enqueueDirectScheduleEntry(filePath, {
    jobId: "j2",
    topic: "Topic 2",
    platform: "instagram",
    targetId: "ig1",
    channelName: "@test",
    scheduledAt: "2026-12-20T10:00:00.000Z"
  });

  const due = findDueDirectScheduleEntries(filePath, Date.parse("2026-12-17T00:00:00.000Z"));
  assert.equal(due.length, 1);
  assert.equal(due[0].id, past.id);

  updateDirectScheduleEntry(filePath, past.id, { status: "published", permalink: "https://instagram.com/reel/x" });
  assert.equal(findDueDirectScheduleEntries(filePath, Date.parse("2026-12-17T00:00:00.000Z")).length, 0);

  assert.equal(removeDirectScheduleEntry(filePath, future.id), true);
  assert.equal(listDirectScheduleEntries(filePath).length, 1);
});
