import path from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createEncryptedTokenStore, createHttpError } from "./encrypted-token-store.js";

const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly"
].join(" ");

/**
 * Direct YouTube Data API v3 + YouTube Analytics API v2 connector for Shorts & insights.
 */
export function createYouTubeDirectService({
  dataDir,
  clientId = process.env.YOUTUBE_CLIENT_ID || "",
  clientSecret = process.env.YOUTUBE_CLIENT_SECRET || "",
  redirectUri = process.env.YOUTUBE_REDIRECT_URI || "http://localhost:3460/api/youtube/callback",
  encryptionSecret = process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY || process.env.ADMIN_SESSION_SECRET || process.env.META_TOKEN_ENCRYPTION_KEY || "",
  fetchImpl = fetch,
  now = () => Date.now()
}) {
  const store = createEncryptedTokenStore({
    filePath: path.join(dataDir, "youtube-direct.json"),
    domainLabel: "antardrishti-youtube-direct-v1:",
    encryptionSecret,
    now
  });
  const pendingStates = new Map();
  const appConfigured = Boolean(clientId && clientSecret);
  const configured = appConfigured && store.configured;

  function status() {
    const meta = store.readMetadata();
    return {
      configured,
      appConfigured,
      encryptionConfigured: store.configured,
      connected: Boolean(meta),
      redirectUri,
      channelId: meta?.channelId || null,
      channelTitle: meta?.channelTitle || null,
      connectedAt: meta?.connectedAt || null,
      expiresAt: meta?.expiresAt || null,
      message: !appConfigured
        ? "YOUTUBE_CLIENT_ID और YOUTUBE_CLIENT_SECRET local .env में जोड़ें।"
        : !store.configured
          ? "Token encryption secret configure करें।"
          : meta
            ? "YouTube channel connected: " + (meta.channelTitle || meta.channelId || "Channel ready")
            : "अपना YouTube Channel सीधे connect करें।"
    };
  }

  function createAuthorizationUrl() {
    if (!configured) throw createHttpError(status().message, 503);
    const state = randomBytes(32).toString("hex");
    pendingStates.set(state, now() + 10 * 60 * 1000);
    for (const [k, exp] of pendingStates) if (exp <= now()) pendingStates.delete(k);

    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", YOUTUBE_SCOPES);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("state", state);
    return { url: url.toString(), state };
  }

  async function exchangeToken(params) {
    const res = await fetchImpl("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(25000)
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload.error || !payload.access_token) {
      throw createHttpError("YouTube OAuth error: " + String(payload.error_description || payload.error || res.status), res.status === 401 ? 401 : 502);
    }
    return payload;
  }

  async function fetchChannelInfo(accessToken) {
    const res = await fetchImpl("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
      headers: { Authorization: "Bearer " + accessToken },
      signal: AbortSignal.timeout(20000)
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) return { channelId: null, channelTitle: null };
    const ch = Array.isArray(payload.items) ? payload.items[0] : null;
    return {
      channelId: ch?.id || null,
      channelTitle: ch?.snippet?.title || null
    };
  }

  async function completeAuthorization({ code, state, expectedState, error, errorDescription }) {
    if (error) throw createHttpError(errorDescription || "YouTube authorization cancelled: " + error, 400);
    const stateVal = String(state || "");
    const cookieVal = String(expectedState || "");
    const matches = stateVal.length > 0 && stateVal.length === cookieVal.length &&
      timingSafeEqual(Buffer.from(stateVal), Buffer.from(cookieVal));
    const expiry = pendingStates.get(stateVal);
    pendingStates.delete(stateVal);
    if (!matches || !expiry || expiry <= now()) {
      throw createHttpError("YouTube OAuth state invalid या expire हो गया। फिर Connect करें।", 400);
    }
    if (!code) throw createHttpError("Google ने authorization code नहीं लौटाया।", 400);

    const tokenRes = await exchangeToken({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code"
    });
    const channel = await fetchChannelInfo(tokenRes.access_token);
    const expiresAt = tokenRes.expires_in ? new Date(now() + Number(tokenRes.expires_in) * 1000).toISOString() : null;
    store.write(
      {
        accessToken: tokenRes.access_token,
        refreshToken: tokenRes.refresh_token || "",
        expiresAt
      },
      {
        connectedAt: new Date(now()).toISOString(),
        expiresAt,
        channelId: channel.channelId,
        channelTitle: channel.channelTitle
      }
    );
    return status();
  }

  async function getValidAccessToken() {
    const saved = store.readDecrypted();
    if (!saved?.payload?.accessToken) {
      throw createHttpError("YouTube channel अभी connected नहीं है। पहले Connect YouTube दबाएँ।", 409);
    }
    const { accessToken, refreshToken, expiresAt } = saved.payload;
    const isNearExpiry = expiresAt && (Date.parse(expiresAt) - now() < 60 * 1000);
    if (!isNearExpiry) return accessToken;
    if (!refreshToken) {
      throw createHttpError("YouTube token expire हो गया है। Reconnect YouTube दबाएँ।", 401);
    }
    const refreshed = await exchangeToken({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    });
    const nextExpiry = refreshed.expires_in ? new Date(now() + Number(refreshed.expires_in) * 1000).toISOString() : null;
    store.write(
      { accessToken: refreshed.access_token, refreshToken, expiresAt: nextExpiry },
      {
        connectedAt: saved.metadata?.connectedAt || new Date(now()).toISOString(),
        expiresAt: nextExpiry,
        channelId: saved.metadata?.channelId || null,
        channelTitle: saved.metadata?.channelTitle || null
      }
    );
    return refreshed.access_token;
  }

  async function uploadShort({
    videoBuffer,
    mimeType = "video/mp4",
    title,
    description = "",
    tags = [],
    publishAt = null,
    privacyStatus = "public",
    madeForKids = false
  }) {
    if (!Buffer.isBuffer(videoBuffer) || videoBuffer.length < 1024) {
      throw createHttpError("Rendered video buffer खाली या खराब है।", 400);
    }
    const token = await getValidAccessToken();
    const cleanTitle = String(title || "Antardrishti Short").trim().slice(0, 100);
    let cleanDesc = String(description || "").trim();
    if (!/#shorts\b/i.test(cleanDesc)) cleanDesc = (cleanDesc ? cleanDesc + "\n\n" : "") + "#Shorts";
    const cleanTags = (Array.isArray(tags) ? tags : String(tags || "").split(","))
      .map(t => String(t).trim())
      .filter(Boolean)
      .slice(0, 30);

    const statusObj = {
      privacyStatus: publishAt ? "private" : (["public", "unlisted", "private"].includes(privacyStatus) ? privacyStatus : "public"),
      selfDeclaredMadeForKids: Boolean(madeForKids)
    };
    if (publishAt) statusObj.publishAt = new Date(publishAt).toISOString();

    const metadataBody = JSON.stringify({
      snippet: {
        title: cleanTitle,
        description: cleanDesc.slice(0, 5000),
        tags: cleanTags,
        categoryId: "22",
        defaultLanguage: "hi"
      },
      status: statusObj
    });

    const initRes = await fetchImpl("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json; charset=utf-8",
        "X-Upload-Content-Length": String(videoBuffer.length),
        "X-Upload-Content-Type": mimeType
      },
      body: metadataBody,
      signal: AbortSignal.timeout(30000)
    });
    if (!initRes.ok) {
      const err = await initRes.json().catch(() => ({}));
      const msg = err?.error?.message || "YouTube upload session failed (HTTP " + initRes.status + ")";
      throw createHttpError("YouTube API: " + msg, initRes.status === 401 ? 401 : initRes.status === 429 ? 429 : 502);
    }
    const uploadUrl = initRes.headers.get("location");
    if (!uploadUrl) throw createHttpError("YouTube ने upload URL नहीं दिया।", 502);

    const putRes = await fetchImpl(uploadUrl, {
      method: "PUT",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": mimeType,
        "Content-Length": String(videoBuffer.length)
      },
      body: videoBuffer,
      signal: AbortSignal.timeout(180000)
    });
    const uploaded = await putRes.json().catch(() => ({}));
    if (!putRes.ok || !uploaded.id) {
      const msg = uploaded?.error?.message || "YouTube video upload failed (HTTP " + putRes.status + ")";
      throw createHttpError("YouTube Upload: " + msg, 502);
    }

    return {
      platform: "youtube",
      videoId: uploaded.id,
      url: "https://youtube.com/shorts/" + uploaded.id,
      title: uploaded.snippet?.title || cleanTitle,
      privacyStatus: uploaded.status?.privacyStatus || statusObj.privacyStatus,
      publishAt: uploaded.status?.publishAt || statusObj.publishAt || null
    };
  }

  async function fetchShortsAnalytics({
    startDate = new Date(now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    endDate = new Date(now()).toISOString().slice(0, 10)
  } = {}) {
    const token = await getValidAccessToken();
    const url = new URL("https://youtubeanalytics.googleapis.com/v2/reports");
    url.searchParams.set("ids", "channel==MINE");
    url.searchParams.set("startDate", startDate);
    url.searchParams.set("endDate", endDate);
    url.searchParams.set("dimensions", "video");
    url.searchParams.set("metrics", "views,averageViewDuration,averageViewPercentage,subscribersGained,likes,comments,shares");
    url.searchParams.set("filters", "creatorContentType==SHORTS");
    url.searchParams.set("sort", "-views");
    url.searchParams.set("maxResults", "50");

    const analyticsRes = await fetchImpl(url, {
      headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(25000)
    });
    const analyticsPayload = await analyticsRes.json().catch(() => ({}));
    if (!analyticsRes.ok) {
      throw createHttpError("YouTube Analytics: " + String(analyticsPayload?.error?.message || analyticsRes.status), analyticsRes.status === 401 ? 401 : 502);
    }

    const headers = (analyticsPayload.columnHeaders || []).map(h => h.name);
    const rows = Array.isArray(analyticsPayload.rows) ? analyticsPayload.rows : [];
    const videoIds = rows.map(row => row[headers.indexOf("video")]).filter(Boolean);
    const snippetById = new Map();
    if (videoIds.length) {
      const metaUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
      metaUrl.searchParams.set("part", "snippet");
      metaUrl.searchParams.set("id", videoIds.slice(0, 50).join(","));
      const metaRes = await fetchImpl(metaUrl, {
        headers: { Authorization: "Bearer " + token },
        signal: AbortSignal.timeout(20000)
      });
      const metaPayload = await metaRes.json().catch(() => ({}));
      for (const item of metaPayload.items || []) {
        snippetById.set(item.id, item.snippet || {});
      }
    }

    return rows.map(row => {
      const getVal = name => {
        const idx = headers.indexOf(name);
        return idx >= 0 ? row[idx] : null;
      };
      const videoId = String(getVal("video") || "");
      const snip = snippetById.get(videoId) || {};
      return {
        id: "yt:" + videoId,
        videoId,
        platform: "youtube",
        source: "youtube_analytics",
        title: snip.title || videoId,
        postedAt: snip.publishedAt || null,
        externalLink: "https://youtube.com/shorts/" + videoId,
        views: getVal("views"),
        averageViewDuration: getVal("averageViewDuration"),
        averageViewPercentage: getVal("averageViewPercentage"),
        subscribersGained: getVal("subscribersGained"),
        reactions: getVal("likes"),
        comments: getVal("comments"),
        shares: getVal("shares"),
        reach: null,
        saves: null
      };
    });
  }

  function disconnect() {
    store.clear();
    return status();
  }

  return {
    status,
    createAuthorizationUrl,
    completeAuthorization,
    uploadShort,
    fetchShortsAnalytics,
    disconnect
  };
}
