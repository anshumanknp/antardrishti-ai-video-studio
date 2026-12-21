import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GEMINI_IMAGE_MODEL,
  buildGeminiScenePrompt,
  extractGeminiImage,
  generateGeminiSceneImage,
  normalizeGeminiImageModel,
  resolveGeminiImageConfig
} from "../src/gemini-image.js";

test("resolveGeminiImageConfig enables when GEMINI_API_KEY is valid and not disabled", () => {
  const cfg = resolveGeminiImageConfig({ GEMINI_API_KEY: "test-key" });
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.model, DEFAULT_GEMINI_IMAGE_MODEL);

  const disabled = resolveGeminiImageConfig({ GEMINI_API_KEY: "test-key", GEMINI_IMAGE_ENABLED: "false" });
  assert.equal(disabled.enabled, false);

  const missing = resolveGeminiImageConfig({ GEMINI_API_KEY: "PASTE_YOUR_KEY_HERE" });
  assert.equal(missing.enabled, false);
});

test("normalizeGeminiImageModel accepts approved Nano Banana models and rejects unknown IDs", () => {
  assert.equal(normalizeGeminiImageModel("gemini-2.5-flash-image"), "gemini-2.5-flash-image");
  assert.equal(normalizeGeminiImageModel("gemini-3-pro-image-preview"), "gemini-3-pro-image-preview");
  assert.equal(normalizeGeminiImageModel("unknown-model"), DEFAULT_GEMINI_IMAGE_MODEL);
});

test("buildGeminiScenePrompt produces vertical 9:16 instructions without text", () => {
  const prompt = buildGeminiScenePrompt({
    topic: "मन की शांति",
    visualDirection: "Quiet morning courtyard in India with soft sunlight"
  });
  assert.match(prompt, /vertical 9:16/i);
  assert.match(prompt, /NO TEXT/);
});

test("extractGeminiImage reads inlineData and inline_data image parts", () => {
  const sample = Buffer.alloc(600, 7).toString("base64");
  const first = extractGeminiImage({
    candidates: [{ content: { parts: [{ text: "ok" }, { inlineData: { mimeType: "image/png", data: sample } }] } }]
  });
  assert.equal(first?.mimeType, "image/png");
  assert.equal(first?.buffer.length, 600);

  const second = extractGeminiImage({
    candidates: [{ content: { parts: [{ inline_data: { mime_type: "image/jpeg", data: sample } }] } }]
  });
  assert.equal(second?.mimeType, "image/jpeg");
  assert.equal(second?.buffer.length, 600);
});

test("generateGeminiSceneImage sends 9:16 imageConfig and falls back on 404 model errors", async () => {
  const calls = [];
  const sampleBase64 = Buffer.alloc(700, 9).toString("base64");
  const result = await generateGeminiSceneImage({
    prompt: "Calm Indian courtyard",
    apiKey: "secret-test-key",
    model: "gemini-3.1-flash-image",
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), headers: options.headers, body: JSON.parse(options.body) });
      if (calls.length === 1) {
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: { message: "Model not found" } })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: sampleBase64 } }] } }]
        })
      };
    }
  });

  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /gemini-3\.1-flash-image:generateContent/);
  assert.match(calls[1].url, /gemini-2\.5-flash-image:generateContent/);
  assert.equal(calls[0].headers["x-goog-api-key"], "secret-test-key");
  assert.deepEqual(calls[0].body.generationConfig.responseModalities, ["TEXT", "IMAGE"]);
  assert.equal(calls[0].body.generationConfig.imageConfig.aspectRatio, "9:16");
  assert.equal(result.model, "gemini-2.5-flash-image");
  assert.equal(result.mimeType, "image/png");
  assert.equal(result.buffer.length, 700);
});

test("generateGeminiSceneImage reports quota/billing errors clearly without leaking API key", async () => {
  await assert.rejects(
    () => generateGeminiSceneImage({
      prompt: "Calm scene",
      apiKey: "super-secret-key-123",
      fetchImpl: async () => ({
        ok: false,
        status: 429,
        json: async () => ({ error: { message: "Quota exceeded for free tier" } })
      })
    }),
    err => err.status === 429 && !err.message.includes("super-secret-key-123") && /Cloudflare FLUX/i.test(err.message)
  );
});
