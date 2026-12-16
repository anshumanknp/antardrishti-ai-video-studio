import fs from "node:fs";
import path from "node:path";
import {
  createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual
} from "node:crypto";

const DEFAULT_API_VERSION = "v27.0";
const TOKEN_FIELDS = "id,name,account_status,currency,timezone_name";

function httpError(message, status = 502) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function createMetaAdsService({
  dataDir,
  appId = process.env.META_APP_ID || "",
  appSecret = process.env.META_APP_SECRET || "",
  redirectUri = process.env.META_REDIRECT_URI || "http://localhost:3460/api/meta/callback",
  apiVersion = process.env.META_API_VERSION || DEFAULT_API_VERSION,
  encryptionSecret = process.env.META_TOKEN_ENCRYPTION_KEY || process.env.ADMIN_SESSION_SECRET || "",
  fetchImpl = fetch,
  now = () => Date.now()
}) {
  const storePath = path.join(dataDir, "meta-ads.json");
  const pendingStates = new Map();
  const configured = Boolean(appId && appSecret && encryptionSecret);
  const key = encryptionSecret
    ? createHash("sha256").update("antardrishti-meta-token-v1:").update(encryptionSecret).digest()
    : null;

  function readStore() {
    try {
      const saved = JSON.parse(fs.readFileSync(storePath, "utf8"));
      if (!saved?.encryptedToken || !saved?.iv || !saved?.tag) return null;
      return saved;
    } catch {
      return null;
    }
  }

  function writeStore(value) {
    fs.mkdirSync(dataDir, { recursive: true });
    const temporaryPath = storePath + ".tmp";
    fs.writeFileSync(temporaryPath, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
    try { fs.chmodSync(temporaryPath, 0o600); } catch { /* Windows ACLs are managed by the OS. */ }
    fs.renameSync(temporaryPath, storePath);
  }

  function encryptToken(token, metadata = {}) {
    if (!key) throw httpError("META_TOKEN_ENCRYPTION_KEY या ADMIN_SESSION_SECRET configure करें।", 503);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const encryptedToken = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
    return {
      version: 1,
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      encryptedToken: encryptedToken.toString("base64"),
      connectedAt: new Date(now()).toISOString(),
      expiresAt: metadata.expiresAt || null,
      tokenType: metadata.tokenType || "user"
    };
  }

  function decryptToken() {
    const saved = readStore();
    if (!saved || !key) return null;
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(saved.iv, "base64"));
      decipher.setAuthTag(Buffer.from(saved.tag, "base64"));
      return {
        token: Buffer.concat([
          decipher.update(Buffer.from(saved.encryptedToken, "base64")),
          decipher.final()
        ]).toString("utf8"),
        metadata: saved
      };
    } catch {
      throw httpError("Saved Meta token decrypt नहीं हो पाया। Encryption secret न बदला हो, यह जाँचें।", 500);
    }
  }

  async function graph(pathname, params = {}, method = "GET", tokenOverride = "") {
    const url = new URL("https://graph.facebook.com/" + apiVersion + "/" + pathname.replace(/^\/+/, ""));
    if (method === "GET") {
      for (const [name, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== "") url.searchParams.set(name, String(value));
      }
      if (tokenOverride) url.searchParams.set("access_token", tokenOverride);
    }
    const response = await fetchImpl(url, {
      method,
      headers: method === "GET" ? {} : { "Content-Type": "application/x-www-form-urlencoded" },
      body: method === "GET" ? undefined : new URLSearchParams({ ...params, access_token: tokenOverride }),
      signal: AbortSignal.timeout(25000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.error) {
      const detail = payload?.error?.error_user_msg || payload?.error?.message || "Meta Graph API request failed.";
      const metaCode = payload?.error?.code || null;
      const isInvalidToken = response.status === 401 || Number(metaCode) === 190;
      const status = isInvalidToken ? 401 : response.status === 429 ? 429 : 502;
      const message = isInvalidToken && tokenOverride
        ? "Meta access token expire या revoke हो गया है। Reconnect Meta दबाकर दोबारा अनुमति दें। (" + String(detail).slice(0, 260) + ")"
        : "Meta API: " + String(detail).slice(0, 350);
      const error = httpError(message, status);
      error.metaCode = metaCode;
      error.requiresReconnect = isInvalidToken && Boolean(tokenOverride);
      throw error;
    }
    return payload;
  }

  function status() {
    const saved = readStore();
    return {
      configured,
      connected: Boolean(saved),
      appConfigured: Boolean(appId && appSecret),
      encryptionConfigured: Boolean(key),
      redirectUri,
      apiVersion,
      connectedAt: saved?.connectedAt || null,
      expiresAt: saved?.expiresAt || null,
      message: !appId || !appSecret
        ? "META_APP_ID और META_APP_SECRET local .env में जोड़ें।"
        : !key ? "Token encryption secret configure करें।"
        : saved ? "Meta account connected."
        : "Meta Ads connect करें।"
    };
  }

  function createAuthorizationUrl() {
    if (!configured) throw httpError(status().message, 503);
    const state = randomBytes(32).toString("hex");
    pendingStates.set(state, now() + 10 * 60 * 1000);
    for (const [value, expiry] of pendingStates) if (expiry <= now()) pendingStates.delete(value);
    const url = new URL("https://www.facebook.com/" + apiVersion + "/dialog/oauth");
    url.searchParams.set("client_id", appId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("state", state);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "ads_read,ads_management");
    return { url: url.toString(), state };
  }

  async function completeAuthorization({ code, state, expectedState, error, errorDescription }) {
    if (error) throw httpError(errorDescription || "Meta authorization cancelled: " + error, 400);
    const stateValue = String(state || "");
    const cookieState = String(expectedState || "");
    const stateMatches = stateValue.length === cookieState.length && stateValue.length > 0 &&
      timingSafeEqual(Buffer.from(stateValue), Buffer.from(cookieState));
    const expectedExpiry = pendingStates.get(stateValue);
    pendingStates.delete(stateValue);
    if (!stateMatches || !expectedExpiry || expectedExpiry <= now()) {
      throw httpError("Meta OAuth state invalid या expire हो गया। फिर Connect करें।", 400);
    }
    if (!code) throw httpError("Meta ने authorization code नहीं दिया।", 400);

    const shortToken = await graph("oauth/access_token", {
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: redirectUri,
      code
    });
    let token = shortToken.access_token;
    let expiresAt = shortToken.expires_in ? new Date(now() + Number(shortToken.expires_in) * 1000).toISOString() : null;
    try {
      const longToken = await graph("oauth/access_token", {
        grant_type: "fb_exchange_token",
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: token
      });
      if (longToken.access_token) token = longToken.access_token;
      if (longToken.expires_in) expiresAt = new Date(now() + Number(longToken.expires_in) * 1000).toISOString();
    } catch (error) {
      // Keep a valid short-lived token if Meta does not allow the exchange for this app.
      if (error.status === 401) throw error;
    }
    writeStore(encryptToken(token, { expiresAt, tokenType: "user" }));
    return status();
  }

  async function requireToken() {
    const saved = decryptToken();
    if (!saved?.token) throw httpError("Meta Ads अभी connected नहीं है। पहले Connect करें।", 409);
    return saved.token;
  }

  async function getAccounts() {
    const token = await requireToken();
    const payload = await graph("me/adaccounts", { fields: TOKEN_FIELDS, limit: 100 }, "GET", token);
    return (payload.data || []).map(account => ({
      id: account.id,
      name: account.name || account.id,
      accountStatus: account.account_status ?? null,
      currency: account.currency || null,
      timezone: account.timezone_name || null
    }));
  }

  async function getCampaigns(accountId) {
    const token = await requireToken();
    if (!/^act_\d+$/.test(String(accountId || ""))) throw httpError("Ad Account ID invalid है।", 400);
    const payload = await graph(accountId + "/campaigns", {
      fields: "id,name,status,effective_status,objective,daily_budget,lifetime_budget,start_time,stop_time",
      limit: 100
    }, "GET", token);
    return payload.data || [];
  }

  async function getInsights(accountId, datePreset = "last_30d") {
    const token = await requireToken();
    if (!/^act_\d+$/.test(String(accountId || ""))) throw httpError("Ad Account ID invalid है।", 400);
    const allowed = new Set(["today", "yesterday", "last_7d", "last_30d", "this_month", "last_month"]);
    if (!allowed.has(datePreset)) throw httpError("Date range supported नहीं है।", 400);
    const payload = await graph(accountId + "/insights", {
      level: "account",
      date_preset: datePreset,
      fields: "account_name,spend,impressions,reach,clicks,ctr,cpc,cpm,frequency,actions,cost_per_action_type",
      limit: 100
    }, "GET", token);
    return payload.data || [];
  }

  async function updateCampaignStatus(campaignId, nextStatus) {
    const token = await requireToken();
    if (!/^\d+$/.test(String(campaignId || ""))) throw httpError("Campaign ID invalid है।", 400);
    if (!["ACTIVE", "PAUSED"].includes(nextStatus)) throw httpError("Campaign status केवल ACTIVE या PAUSED हो सकता है।", 400);
    const result = await graph(String(campaignId), { status: nextStatus }, "POST", token);
    return { id: campaignId, status: nextStatus, success: result.success === true };
  }

  async function disconnect() {
    try { fs.rmSync(storePath, { force: true }); } catch { /* Already disconnected. */ }
    return status();
  }

  return {
    status,
    createAuthorizationUrl,
    completeAuthorization,
    getAccounts,
    getCampaigns,
    getInsights,
    updateCampaignStatus,
    disconnect
  };
}
