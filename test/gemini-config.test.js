import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GEMINI_TEXT_MODEL,
  getGeminiCandidateModels,
  resolveGeminiTextModel,
  shouldRetryGeminiWithNextModel
} from "../src/gemini-config.js";

test("resolveGeminiTextModel uses GEMINI_MODEL from env when provided", () => {
  assert.equal(resolveGeminiTextModel({ GEMINI_MODEL: "gemini-3.1-flash-lite" }), "gemini-3.1-flash-lite");
  assert.equal(resolveGeminiTextModel({ GEMINI_MODEL: "  gemini-2.5-flash  " }), "gemini-2.5-flash");
});

test("resolveGeminiTextModel falls back to default when GEMINI_MODEL is unset or blank", () => {
  assert.equal(resolveGeminiTextModel({}), DEFAULT_GEMINI_TEXT_MODEL);
  assert.equal(resolveGeminiTextModel({ GEMINI_MODEL: "   " }), DEFAULT_GEMINI_TEXT_MODEL);
});

test("getGeminiCandidateModels deduplicates text fallbacks and skips fallbacks for TTS", () => {
  assert.deepEqual(
    getGeminiCandidateModels("gemini-3.1-flash-lite"),
    ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"]
  );
  assert.deepEqual(
    getGeminiCandidateModels("gemini-3.8-flash"),
    ["gemini-3.8-flash", "gemini-3.1-flash-lite", "gemini-3.5-flash-lite"]
  );
  assert.deepEqual(
    getGeminiCandidateModels("gemini-3.1-flash-tts-preview"),
    ["gemini-3.1-flash-tts-preview"]
  );
});

test("shouldRetryGeminiWithNextModel retries on capacity, timeout, and unsupported-model errors only", () => {
  assert.equal(shouldRetryGeminiWithNextModel({ timedOut: true }), true);
  assert.equal(shouldRetryGeminiWithNextModel({ status: 503, message: "Model capacity temporarily exceeded" }), true);
  assert.equal(shouldRetryGeminiWithNextModel({ status: 404, message: "Model not found" }), true);
  assert.equal(shouldRetryGeminiWithNextModel({ status: 400, message: "Requested model is not supported" }), true);

  assert.equal(shouldRetryGeminiWithNextModel({ status: 401, message: "Invalid API key" }), false);
  assert.equal(shouldRetryGeminiWithNextModel({ status: 403, message: "Permission denied" }), false);
  assert.equal(shouldRetryGeminiWithNextModel({ status: 429, message: "Quota exceeded" }), false);
  assert.equal(shouldRetryGeminiWithNextModel({ status: 400, message: "Invalid JSON schema" }), false);
});
