import test from "node:test";
import assert from "node:assert/strict";
import { sendAutoRefillEmail } from "../src/email-alerts.js";

test("email alerts report missing Resend configuration without sending", async () => {
  const result = await sendAutoRefillEmail({
    subject: "Test",
    text: "Test",
    env: {}
  });
  assert.equal(result.sent, false);
  assert.match(result.reason, /RESEND_API_KEY/);
});

test("email alerts send to the configured recipient through Resend", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      json: async () => ({ id: "email_test_123" })
    };
  };
  try {
    const result = await sendAutoRefillEmail({
      subject: "Daily status",
      text: "Queue checked",
      env: { RESEND_API_KEY: "test_key", EMAIL_FROM: "Antardrishti <alerts@example.com>" }
    });
    assert.equal(result.sent, true);
    assert.equal(result.id, "email_test_123");
    assert.equal(request.url, "https://api.resend.com/emails");
    const body = JSON.parse(request.options.body);
    assert.deepEqual(body.to, ["anshumanknp@gmail.com"]);
    assert.equal(body.subject, "Daily status");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
