import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMetaAdsService } from "../src/meta-ads.js";

function response(payload, ok = true, status = 200) {
  return { ok, status, json: async () => payload };
}

test("Meta OAuth state is one-time and tied to the browser cookie", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "antardrishti-meta-"));
  const service = createMetaAdsService({
    dataDir, appId: "app-id", appSecret: "app-secret",
    encryptionSecret: "test-encryption-secret-32-characters",
    fetchImpl: async () => response({ access_token: "short-token", expires_in: 3600 })
  });
  try {
    const auth = service.createAuthorizationUrl();
    assert.match(auth.url, /dialog\/oauth/);
    await assert.rejects(
      service.completeAuthorization({ code: "auth-code", state: auth.state, expectedState: "wrong-state" }),
      /state invalid/
    );
    await assert.rejects(
      service.completeAuthorization({ code: "auth-code", state: auth.state, expectedState: auth.state }),
      /state invalid/
    );
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("Meta access token is stored encrypted and account data is normalized", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "antardrishti-meta-"));
  const service = createMetaAdsService({
    dataDir, appId: "app-id", appSecret: "app-secret",
    encryptionSecret: "test-encryption-secret-32-characters",
    fetchImpl: async url => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith("/oauth/access_token") && parsed.searchParams.get("grant_type") === "fb_exchange_token") {
        return response({ access_token: "long-lived-token", expires_in: 5184000 });
      }
      if (parsed.pathname.endsWith("/oauth/access_token")) return response({ access_token: "short-token", expires_in: 3600 });
      if (parsed.pathname.endsWith("/me/adaccounts")) {
        assert.equal(parsed.searchParams.get("access_token"), "long-lived-token");
        return response({ data: [{ id: "act_123", name: "Test account", account_status: 1, currency: "INR" }] });
      }
      throw new Error("Unexpected Meta URL: " + url);
    }
  });
  try {
    const auth = service.createAuthorizationUrl();
    await service.completeAuthorization({ code: "auth-code", state: auth.state, expectedState: auth.state });
    const saved = fs.readFileSync(path.join(dataDir, "meta-ads.json"), "utf8");
    assert.equal(saved.includes("long-lived-token"), false);
    assert.equal(saved.includes("short-token"), false);
    assert.equal(service.status().connected, true);
    assert.deepEqual(await service.getAccounts(), [{
      id: "act_123", name: "Test account", accountStatus: 1, currency: "INR", timezone: null
    }]);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
