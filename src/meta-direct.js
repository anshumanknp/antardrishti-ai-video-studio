import path from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createEncryptedTokenStore, createHttpError } from "./encrypted-token-store.js";

const DEFAULT_API_VERSION = "v27.0";
// Pages that may be directly accessible even when Meta omits them from /me/accounts.
const FALLBACK_PAGE_IDS = ["683867671769154"];
const META_DIRECT_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "instagram_basic",
  "instagram_content_publish"
].join(",");

/**
 * Direct Meta Graph API connector for Instagram Reels + Facebook Page Reels & Insights.
 */
export function createMetaDirectService({
  dataDir,
  appId = process.env.META_APP_ID || "",
  appSecret = process.env.META_APP_SECRET || "",
  redirectUri = process.env.META_DIRECT_REDIRECT_URI || "http://localhost:3460/api/direct/meta/callback",
  apiVersion = process.env.META_API_VERSION || DEFAULT_API_VERSION,
  encryptionSecret = process.env.META_TOKEN_ENCRYPTION_KEY || process.env.ADMIN_SESSION_SECRET || "",
  fetchImpl = fetch,
  now = () => Date.now(),
  pollDelayMs = 3000
}) {
  const store = createEncryptedTokenStore({
    filePath: path.join(dataDir, "meta-direct.json"),
    domainLabel: "antardrishti-meta-direct-v1:",
    encryptionSecret,
    now
  });
  const pendingStates = new Map();
  const appConfigured = Boolean(appId && appSecret);
  const configured = appConfigured && store.configured;

  async function graph(pathnameOrUrl, params = {}, method = "GET", accessToken = "") {
    const url = /^https?:\/\//i.test(pathnameOrUrl)
      ? new URL(pathnameOrUrl)
      : new URL("https://graph.facebook.com/" + apiVersion + "/" + pathnameOrUrl.replace(/^\/+/, ""));
    if (method === "GET") {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
      }
      if (accessToken) url.searchParams.set("access_token", accessToken);
    }
    const res = await fetchImpl(url, {
      method,
      headers: method === "GET" ? {} : { "Content-Type": "application/x-www-form-urlencoded" },
      body: method === "GET" ? undefined : new URLSearchParams({ ...params, access_token: accessToken }),
      signal: AbortSignal.timeout(30000)
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload.error) {
      const detail = payload?.error?.error_user_msg || payload?.error?.message || "Meta Graph API failed.";
      const code = payload?.error?.code || null;
      const isAuth = res.status === 401 || Number(code) === 190;
      const err = createHttpError(
        isAuth
          ? "Meta Direct token expire/invalid हो गया। Reconnect Meta Direct करें। (" + String(detail).slice(0, 220) + ")"
          : "Meta Direct API: " + String(detail).slice(0, 320),
        isAuth ? 401 : res.status === 429 ? 429 : 502
      );
      err.metaCode = code;
      err.requiresReconnect = isAuth;
      throw err;
    }
    return payload;
  }

  function status() {
    const meta = store.readMetadata();
    return {
      configured,
      appConfigured,
      encryptionConfigured: store.configured,
      connected: Boolean(meta),
      redirectUri,
      apiVersion,
      connectedAt: meta?.connectedAt || null,
      expiresAt: meta?.expiresAt || null,
      pages: Array.isArray(meta?.pagesSummary) ? meta.pagesSummary : [],
      message: !appConfigured
        ? "META_APP_ID और META_APP_SECRET local .env में जोड़ें।"
        : !store.configured
          ? "META_TOKEN_ENCRYPTION_KEY या ADMIN_SESSION_SECRET configure करें।"
          : meta
            ? "Meta Direct connected (" + (meta.pagesSummary?.length || 0) + " Page(s))."
            : "Facebook Page और Instagram Business सीधे connect करें।"
    };
  }

  function createAuthorizationUrl() {
    if (!configured) throw createHttpError(status().message, 503);
    const state = randomBytes(32).toString("hex");
    pendingStates.set(state, now() + 10 * 60 * 1000);
    for (const [k, exp] of pendingStates) if (exp <= now()) pendingStates.delete(k);

    const url = new URL("https://www.facebook.com/" + apiVersion + "/dialog/oauth");
    url.searchParams.set("client_id", appId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("state", state);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", META_DIRECT_SCOPES);
    return { url: url.toString(), state };
  }

  async function completeAuthorization({ code, state, expectedState, error, errorDescription }) {
    if (error) throw createHttpError(errorDescription || "Meta authorization cancelled: " + error, 400);
    const stateVal = String(state || "");
    const cookieVal = String(expectedState || "");
    const matches = stateVal.length > 0 && stateVal.length === cookieVal.length &&
      timingSafeEqual(Buffer.from(stateVal), Buffer.from(cookieVal));
    const expiry = pendingStates.get(stateVal);
    pendingStates.delete(stateVal);
    if (!matches || !expiry || expiry <= now()) {
      throw createHttpError("Meta Direct OAuth state invalid या expire हो गया। फिर Connect करें।", 400);
    }
    if (!code) throw createHttpError("Meta ने authorization code नहीं लौटाया।", 400);

    const shortToken = await graph("oauth/access_token", {
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: redirectUri,
      code
    });
    let userToken = shortToken.access_token;
    let expiresAt = shortToken.expires_in ? new Date(now() + Number(shortToken.expires_in) * 1000).toISOString() : null;
    try {
      const longToken = await graph("oauth/access_token", {
        grant_type: "fb_exchange_token",
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: userToken
      });
      if (longToken.access_token) userToken = longToken.access_token;
      if (longToken.expires_in) expiresAt = new Date(now() + Number(longToken.expires_in) * 1000).toISOString();
    } catch (exchangeError) {
      if (exchangeError.status === 401) throw exchangeError;
    }

    // Read every page returned by Meta. The first /me/accounts response may
    // contain only one page; follow Graph API cursors without exposing tokens.
    const accountRows = [];
    let accountsUrl = "me/accounts";
    for (let pageIndex = 0; pageIndex < 20 && accountsUrl; pageIndex++) {
      const accountsRes = await graph(accountsUrl, accountsUrl === "me/accounts" ? {
        fields: "id,name,access_token,instagram_business_account{id,username,name}",
        limit: 100
      } : {}, "GET", userToken);
      accountRows.push(...(Array.isArray(accountsRes.data) ? accountsRes.data : []));
      const next = accountsRes.paging?.next;
      if (!next) break;
      const nextUrl = new URL(next);
      if (nextUrl.hostname !== "graph.facebook.com" || !nextUrl.pathname.includes("/me/accounts")) {
        throw createHttpError("Meta Pages pagination response अमान्य है। फिर Connect करें।", 502);
      }
      nextUrl.searchParams.delete("access_token");
      accountsUrl = nextUrl.toString();
    }

    const uniqueAccounts = [...new Map(accountRows.filter(p => p?.id).map(p => [p.id, p])).values()];
    const pages = uniqueAccounts.map(p => ({
      pageId: p.id,
      pageName: p.name || p.id,
      pageAccessToken: p.access_token || userToken,
      igUserId: p.instagram_business_account?.id || null,
      igUsername: p.instagram_business_account?.username || p.instagram_business_account?.name || null
    }));

    // Meta can omit a Page from /me/accounts while still allowing the user token
    // to read that Page directly. Resolve its Page token and linked Instagram
    // account by ID so publishing does not depend on the incomplete listing.
    for (const pageId of FALLBACK_PAGE_IDS) {
      if (pages.some(p => p.pageId === pageId)) continue;
      try {
        const directPage = await graph(pageId, {
          fields: "id,name,access_token,instagram_business_account{id,username,name}"
        }, "GET", userToken);
        if (!directPage?.id) continue;
        pages.push({
          pageId: directPage.id,
          pageName: directPage.name || directPage.id,
          pageAccessToken: directPage.access_token || userToken,
          igUserId: directPage.instagram_business_account?.id || null,
          igUsername: directPage.instagram_business_account?.username ||
            directPage.instagram_business_account?.name || null
        });
      } catch {
        // Keep the normal /me/accounts results if a fallback Page is unavailable.
      }
    }

    store.write(
      { userToken, pages, expiresAt },
      {
        connectedAt: new Date(now()).toISOString(),
        expiresAt,
        pagesSummary: pages.map(p => ({
          pageId: p.pageId,
          pageName: p.pageName,
          igUserId: p.igUserId,
          igUsername: p.igUsername
        }))
      }
    );
    return status();
  }

  async function inspectAccess() {
    const payload = requireStorePayload();
    const user = await graph("me", { fields: "id,name" }, "GET", payload.userToken);
    const errors = [];
    let tokenInfo = null;
    try {
      const debug = await graph("debug_token", {
        input_token: payload.userToken
      }, "GET", appId + "|" + appSecret);
      const data = debug.data || {};
      tokenInfo = {
        isValid: data.is_valid === true,
        appIdMatches: String(data.app_id || "") === String(appId),
        userIdMatches: String(data.user_id || "") === String(user.id || ""),
        expiresAt: data.expires_at ? new Date(Number(data.expires_at) * 1000).toISOString() : null,
        dataAccessExpiresAt: data.data_access_expires_at
          ? new Date(Number(data.data_access_expires_at) * 1000).toISOString() : null,
        scopes: Array.isArray(data.scopes) ? data.scopes : [],
        granularScopes: Array.isArray(data.granular_scopes)
          ? data.granular_scopes.map(item => ({
              scope: item.scope || null,
              targetIds: Array.isArray(item.target_ids) ? item.target_ids : []
            })) : []
      };
    } catch (error) {
      errors.push("Token debug: " + String(error.message || "unavailable").slice(0, 250));
    }

    const rows = [];
    let nextUrl = "me/accounts";
    let paginationComplete = true;
    for (let pageIndex = 0; pageIndex < 20 && nextUrl; pageIndex++) {
      let response;
      try {
        response = await graph(nextUrl, nextUrl === "me/accounts" ? {
          fields: "id,name,tasks,instagram_business_account{id,username,name}",
          limit: 100
        } : {}, "GET", payload.userToken);
      } catch (error) {
        errors.push("Pages lookup: " + String(error.message || "failed").slice(0, 250));
        paginationComplete = false;
        break;
      }
      rows.push(...(Array.isArray(response.data) ? response.data : []));
      const next = response.paging?.next;
      if (!next) {
        nextUrl = null;
      } else {
        const parsed = new URL(next);
        if (parsed.hostname !== "graph.facebook.com" || !parsed.pathname.includes("/me/accounts")) {
          errors.push("Meta returned an unexpected pagination URL.");
          paginationComplete = false;
          break;
        }
        parsed.searchParams.delete("access_token");
        nextUrl = parsed.toString();
      }
      if (pageIndex === 19 && nextUrl) paginationComplete = false;
    }

    const pages = [...new Map(rows.filter(p => p?.id).map(p => [p.id, p])).values()]
      .map(p => ({
        pageId: p.id,
        pageName: p.name || p.id,
        tasks: Array.isArray(p.tasks) ? p.tasks : [],
        instagramConnected: Boolean(p.instagram_business_account?.id),
        instagramUsername: p.instagram_business_account?.username || p.instagram_business_account?.name || null
      }));

    let expectedPageLookup = null;
    try {
      const directPage = await graph("683867671769154", {
        fields: "id,name,instagram_business_account{id,username,name}"
      }, "GET", payload.userToken);
      expectedPageLookup = {
        accessible: Boolean(directPage.id),
        pageId: directPage.id || null,
        pageName: directPage.name || null,
        instagramConnected: Boolean(directPage.instagram_business_account?.id),
        instagramUsername: directPage.instagram_business_account?.username ||
          directPage.instagram_business_account?.name || null
      };
    } catch (error) {
      expectedPageLookup = {
        accessible: false,
        error: String(error.message || "Direct Page lookup failed").slice(0, 300)
      };
    }

    return {
      user: { id: user.id || null, name: user.name || null },
      token: tokenInfo,
      pageCount: pages.length,
      pages,
      expectedPageFoundInAccounts: pages.some(p => p.pageId === "683867671769154"),
      expectedPageLookup,
      paginationComplete,
      errors
    };
  }

  function requireStorePayload() {
    const decrypted = store.readDecrypted();
    if (!decrypted?.payload?.userToken) {
      throw createHttpError("Meta Direct अभी connected नहीं है। पहले Connect Meta (IG + FB) दबाएँ।", 409);
    }
    return decrypted.payload;
  }

  function listChannels() {
    const meta = store.readMetadata();
    const pages = Array.isArray(meta?.pagesSummary) ? meta.pagesSummary : [];
    const channels = [];
    for (const p of pages) {
      channels.push({
        id: "fb:" + p.pageId,
        targetId: p.pageId,
        platform: "facebook",
        name: p.pageName
      });
      if (p.igUserId) {
        channels.push({
          id: "ig:" + p.igUserId,
          targetId: p.igUserId,
          platform: "instagram",
          name: "@" + (p.igUsername || p.igUserId)
        });
      }
    }
    return channels;
  }

  async function publishInstagramReel({ igUserId, videoUrl, caption = "", shareToFeed = true }) {
    const payload = requireStorePayload();
    const targetPage = (payload.pages || []).find(p => p.igUserId === igUserId) || payload.pages?.[0];
    const token = targetPage?.pageAccessToken || payload.userToken;
    const container = await graph(igUserId + "/media", {
      media_type: "REELS",
      video_url: videoUrl,
      caption: String(caption || "").slice(0, 2200),
      share_to_feed: shareToFeed ? "true" : "false"
    }, "POST", token);
    if (!container?.id) throw createHttpError("Instagram container create नहीं हो पाया।", 502);

    let ready = false;
    for (let attempt = 0; attempt < 25; attempt++) {
      const check = await graph(container.id, { fields: "status_code,status" }, "GET", token);
      const code = String(check.status_code || "").toUpperCase();
      if (code === "FINISHED") {
        ready = true;
        break;
      }
      if (code === "ERROR" || code === "EXPIRED") {
        throw createHttpError("Instagram Reel processing failed: " + (check.status || code), 502);
      }
      if (pollDelayMs > 0) await new Promise(r => setTimeout(r, pollDelayMs));
    }
    if (!ready) throw createHttpError("Instagram Reel processing समय सीमा में पूरी नहीं हुई।", 504);

    const published = await graph(igUserId + "/media_publish", { creation_id: container.id }, "POST", token);
    let permalink = null;
    if (published?.id) {
      try {
        const mediaMeta = await graph(published.id, { fields: "id,permalink" }, "GET", token);
        permalink = mediaMeta.permalink || null;
      } catch { /* Non-fatal */ }
    }
    return {
      platform: "instagram",
      id: published.id,
      creationId: container.id,
      permalink
    };
  }

  async function publishFacebookReel({ pageId, videoUrl, description = "", scheduledPublishTime = null }) {
    const payload = requireStorePayload();
    const page = (payload.pages || []).find(p => p.pageId === pageId);
    if (!page) throw createHttpError("Selected Facebook Page नहीं मिला।", 404);
    const token = page.pageAccessToken || payload.userToken;

    const startRes = await graph(pageId + "/video_reels", { upload_phase: "start" }, "POST", token);
    const videoId = startRes.video_id;
    const uploadUrl = startRes.upload_url;
    if (!videoId || !uploadUrl) throw createHttpError("Facebook Reels upload session शुरू नहीं हो सकी।", 502);

    const uploadRes = await fetchImpl(uploadUrl, {
      method: "POST",
      headers: {
        Authorization: "OAuth " + token,
        file_url: videoUrl
      },
      signal: AbortSignal.timeout(60000)
    });
    const uploadJson = await uploadRes.json().catch(() => ({}));
    if (!uploadRes.ok || uploadJson.success === false) {
      throw createHttpError("Facebook Reels video upload fail हुई: " + String(uploadJson?.error?.message || uploadRes.status), 502);
    }

    const unixTime = scheduledPublishTime ? Math.floor(new Date(scheduledPublishTime).getTime() / 1000) : null;
    const canNativeSchedule = unixTime && unixTime >= Math.floor(now() / 1000) + 600;
    const finishParams = {
      upload_phase: "finish",
      video_id: videoId,
      description: String(description || "").slice(0, 5000),
      video_state: canNativeSchedule ? "SCHEDULED" : "PUBLISHED"
    };
    if (canNativeSchedule) finishParams.scheduled_publish_time = String(unixTime);

    await graph(pageId + "/video_reels", finishParams, "POST", token);
    return {
      platform: "facebook",
      id: videoId,
      videoState: finishParams.video_state,
      scheduledAt: canNativeSchedule ? new Date(unixTime * 1000).toISOString() : null,
      permalink: "https://www.facebook.com/reel/" + videoId
    };
  }

  async function fetchPublishingStatus() {
    const payload = requireStorePayload();
    const result = { checkedAt: new Date(now()).toISOString(), pages: [], scheduled: [], recentPublished: [], warnings: [] };
    for (const page of payload.pages || []) {
      const token = page.pageAccessToken || payload.userToken;
      const pageResult = { pageId: page.pageId, pageName: page.pageName, facebookScheduledChecked: false, instagramChecked: false, facebookRecentChecked: false };
      try {
        const scheduled = await graph(page.pageId + "/scheduled_posts", {
          fields: "id,message,scheduled_publish_time,created_time,permalink_url",
          limit: 100
        }, "GET", token);
        pageResult.facebookScheduledChecked = true;
        for (const item of scheduled.data || []) result.scheduled.push({
          id: "fb:" + item.id, platform: "facebook", channel: page.pageName,
          title: String(item.message || "Facebook scheduled post").slice(0, 160),
          scheduledAt: item.scheduled_publish_time ? new Date(Number(item.scheduled_publish_time) * 1000).toISOString() : null,
          externalLink: item.permalink_url || null, status: "scheduled", source: "meta_api"
        });
      } catch (error) {
        result.warnings.push("Facebook scheduled posts (" + page.pageName + "): " + String(error.message || error).slice(0, 220));
      }
      if (page.igUserId) {
        try {
          const media = await graph(page.igUserId + "/media", {
            fields: "id,caption,media_product_type,timestamp,permalink",
            limit: 50
          }, "GET", token);
          pageResult.instagramChecked = true;
          for (const item of media.data || []) {
            if (String(item.media_product_type || "").toUpperCase() !== "REELS") continue;
            result.recentPublished.push({
              id: "ig:" + item.id, platform: "instagram", channel: "@" + (page.igUsername || page.igUserId),
              title: String(item.caption || "Instagram Reel").split("\n")[0].slice(0, 160),
              publishedAt: item.timestamp || null, externalLink: item.permalink || null,
              status: "published", source: "meta_api"
            });
          }
        } catch (error) {
          result.warnings.push("Instagram Reels (" + (page.igUsername || page.igUserId) + "): " + String(error.message || error).slice(0, 220));
        }
      }
      try {
        const reels = await graph(page.pageId + "/video_reels", {
          fields: "id,description,created_time,permalink_url",
          limit: 50
        }, "GET", token);
        pageResult.facebookRecentChecked = true;
        for (const item of reels.data || []) result.recentPublished.push({
          id: "fb:" + item.id, platform: "facebook", channel: page.pageName,
          title: String(item.description || "Facebook Reel").split("\n")[0].slice(0, 160),
          publishedAt: item.created_time || null, externalLink: item.permalink_url || null,
          status: "published", source: "meta_api"
        });
      } catch (error) {
        result.warnings.push("Facebook Reels (" + page.pageName + "): " + String(error.message || error).slice(0, 220));
      }
      result.pages.push(pageResult);
    }
    return result;
  }

  async function fetchReelsInsights() {
    const payload = requireStorePayload();
    const entries = [];
    for (const page of payload.pages || []) {
      const token = page.pageAccessToken || payload.userToken;
      if (page.igUserId) {
        try {
          const mediaRes = await graph(page.igUserId + "/media", {
            fields: "id,caption,media_product_type,timestamp,permalink,comments_count,like_count",
            limit: 20
          }, "GET", token);
          for (const item of mediaRes.data || []) {
            if (String(item.media_product_type || "").toUpperCase() !== "REELS") continue;
            const metricsMap = {};
            try {
              const ins = await graph(item.id + "/insights", {
                metric: "views,plays,reach,saved,shares,ig_reels_avg_watch_time,ig_reels_video_view_total_time,clips_replays_count"
              }, "GET", token);
              for (const row of ins.data || []) {
                metricsMap[row.name] = row.values?.[0]?.value ?? null;
              }
            } catch { /* Individual Reel insights may be unavailable immediately after posting */ }
            entries.push({
              id: "ig:" + item.id,
              platform: "instagram",
              source: "instagram_insights",
              title: String(item.caption || "Instagram Reel").split("\n")[0].slice(0, 120),
              postedAt: item.timestamp || null,
              externalLink: item.permalink || null,
              views: metricsMap.views ?? metricsMap.plays ?? null,
              reach: metricsMap.reach ?? null,
              reactions: item.like_count ?? null,
              comments: item.comments_count ?? null,
              saves: metricsMap.saved ?? null,
              shares: metricsMap.shares ?? null,
              averageViewDuration: metricsMap.ig_reels_avg_watch_time != null
                ? Number((Number(metricsMap.ig_reels_avg_watch_time) / 1000).toFixed(1))
                : null,
              replays: metricsMap.clips_replays_count ?? null
            });
          }
        } catch { /* Skip IG account if permission denied or temporary error */ }
      }

      try {
        const fbRes = await graph(page.pageId + "/video_reels", {
          fields: "id,description,created_time,permalink_url",
          limit: 20
        }, "GET", token);
        for (const item of fbRes.data || []) {
          const fbMap = {};
          try {
            const ins = await graph(item.id + "/video_insights", {
              metric: "total_video_views,post_reach,plays,shares,comments,reactions"
            }, "GET", token);
            for (const row of ins.data || []) {
              fbMap[row.name] = row.values?.[0]?.value ?? null;
            }
          } catch { /* Ignore unavailable metrics */ }
          entries.push({
            id: "fb:" + item.id,
            platform: "facebook",
            source: "facebook_insights",
            title: String(item.description || "Facebook Reel").split("\n")[0].slice(0, 120),
            postedAt: item.created_time || null,
            externalLink: item.permalink_url ? ("https://www.facebook.com" + item.permalink_url) : null,
            views: fbMap.total_video_views ?? fbMap.plays ?? null,
            reach: fbMap.post_reach ?? null,
            reactions: fbMap.reactions ?? null,
            comments: fbMap.comments ?? null,
            shares: fbMap.shares ?? null,
            saves: null,
            averageViewDuration: null
          });
        }
      } catch { /* Skip FB page if reels endpoint permission denied */ }
    }
    return entries;
  }

  function disconnect() {
    store.clear();
    return status();
  }

  return {
    status,
    createAuthorizationUrl,
    completeAuthorization,
    listChannels,
    inspectAccess,
    publishInstagramReel,
    publishFacebookReel,
    fetchReelsInsights,
    fetchPublishingStatus,
    disconnect
  };
}
