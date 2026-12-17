import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import {
  buildSceneVisualTargetMeta,
  createSceneUploadJsonMiddleware,
  createStudioDefaultJsonMiddleware,
  generateSceneTargetWithFallback,
  normalizeSavedSceneImages,
  parseUploadedImageDataUrl,
  upsertSavedSceneImage
} from "../src/scene-image-upload.js";

const VALID_PNG_BYTES = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
const VALID_JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

test("parseUploadedImageDataUrl decodes valid PNG and JPEG data URLs", () => {
  const pngUrl = "data:image/png;base64," + VALID_PNG_BYTES.toString("base64");
  const png = parseUploadedImageDataUrl(pngUrl, { maxBytes: 1024 * 1024, label: "Scene image" });
  assert.equal(png.mimeType, "image/png");
  assert.equal(png.extension, "png");
  assert.deepEqual(png.buffer, VALID_PNG_BYTES);

  const jpgUrl = "data:image/jpeg;base64," + VALID_JPG_BYTES.toString("base64");
  const jpg = parseUploadedImageDataUrl(jpgUrl, { maxBytes: 1024 * 1024, label: "Scene image" });
  assert.equal(jpg.mimeType, "image/jpeg");
  assert.equal(jpg.extension, "jpg");
});

test("parseUploadedImageDataUrl rejects spoofed signature, oversize payload, and wrong format", () => {
  const fakePng = "data:image/png;base64," + Buffer.from("not-really-a-png").toString("base64");
  assert.throws(() => parseUploadedImageDataUrl(fakePng), err => err.status === 400);

  const validPng = "data:image/png;base64," + VALID_PNG_BYTES.toString("base64");
  assert.throws(() => parseUploadedImageDataUrl(validPng, { maxBytes: 4 }), err => err.status === 413);
  assert.throws(() => parseUploadedImageDataUrl("data:image/gif;base64,R0lGODlh"), err => err.status === 400);
});

test("buildSceneVisualTargetMeta returns vertical 9:16 Nano Banana prompt for primary and cutaway targets", () => {
  const scene = {
    dialogue: "मन को शांत करने का पहला कदम",
    visual_direction: "Dawn light over calm Indian courtyard",
    shot_type: "medium shot",
    camera_movement: "slow push-in"
  };
  const first = buildSceneVisualTargetMeta({ topic: "मन की शांति", scene, sceneIndex: 0, variantIndex: 0 });
  const cutaway = buildSceneVisualTargetMeta({ topic: "मन की शांति", scene, sceneIndex: 0, variantIndex: 1 });

  assert.equal(first.sceneIndex, 0);
  assert.equal(first.variantIndex, 0);
  assert.match(first.geminiPrompt, /vertical 9:16/i);
  assert.match(first.geminiPrompt, /Dawn light over calm Indian courtyard/);
  assert.match(cutaway.geminiPrompt, /distinct complementary cutaway/);
  assert.notEqual(cutaway.shotType, "");
});

test("upsertSavedSceneImage replaces prior slot and deletes superseded mismatched file", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "antardrishti-upload-"));
  try {
    const oldFile = path.join(tempDir, "job1-scene-1-variant-1.jpg");
    const newFile = path.join(tempDir, "job1-scene-1-variant-1.png");
    fs.writeFileSync(oldFile, "old");
    fs.writeFileSync(newFile, "new");

    const normalized = normalizeSavedSceneImages([
      { sceneIndex: 0, variantIndex: 0, url: "/outputs/job1-scene-1-variant-1.jpg" },
      { sceneIndex: 1, variantIndex: 0, url: "/outputs/job1-scene-2-variant-1.jpg" }
    ], 3);

    const updated = upsertSavedSceneImage({
      savedImages: normalized,
      item: { sceneIndex: 0, variantIndex: 0, url: "/outputs/job1-scene-1-variant-1.png", provider: "custom-upload" },
      jobId: "job1",
      fileName: "job1-scene-1-variant-1.png",
      outputDir: tempDir
    });

    assert.equal(updated.length, 2);
    assert.equal(updated[0].provider, "custom-upload");
    assert.equal(fs.existsSync(oldFile), false);
    assert.equal(fs.existsSync(newFile), true);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("scene upload JSON middleware allows >3MB payloads and returns JSON 413 above 12MB", async () => {
  const app = express();
  app.use(createStudioDefaultJsonMiddleware(express, { limit: "3mb" }));
  app.post("/api/jobs/:id/scene-images/upload", createSceneUploadJsonMiddleware(express, { limit: "12mb" }), (req, res) => {
    const decoded = parseUploadedImageDataUrl(req.body?.dataUrl, { maxBytes: 8 * 1024 * 1024, label: "Scene image" });
    res.json({ ok: true, bytes: decoded.buffer.length });
  });

  const server = app.listen(0);
  const { port } = server.address();
  try {
    const bigValidPng = Buffer.concat([VALID_PNG_BYTES, Buffer.alloc(3.5 * 1024 * 1024, 1)]);
    const dataUrl4MbJson = "data:image/png;base64," + bigValidPng.toString("base64");
    const okRes = await fetch("http://127.0.0.1:" + port + "/api/jobs/job1/scene-images/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataUrl: dataUrl4MbJson })
    });
    const okJson = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(okJson.ok, true);
    assert.equal(okJson.bytes, bigValidPng.length);

    const tooLargeBody = JSON.stringify({ dataUrl: "x".repeat(13 * 1024 * 1024) });
    const tooLargeRes = await fetch("http://127.0.0.1:" + port + "/api/jobs/job1/scene-images/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: tooLargeBody
    });
    const tooLargeJson = await tooLargeRes.json();
    assert.equal(tooLargeRes.status, 413);
    assert.match(tooLargeJson.error, /8 MB/);
  } finally {
    server.close();
  }
});

test("generateSceneTargetWithFallback switches to Cloudflare FLUX on Gemini 429 quota error", async () => {
  const result = await generateSceneTargetWithFallback({
    provider: "gemini",
    geminiPrompt: "gemini prompt",
    cloudflarePrompt: "cloudflare prompt",
    autoFallback: true,
    cloudflareEnabled: true,
    retryDelayMs: 0,
    generateGemini: async () => {
      const err = new Error("quota exceeded (429)");
      err.status = 429;
      throw err;
    },
    generateCloudflare: async prompt => ({
      buffer: Buffer.from(prompt),
      mimeType: "image/jpeg",
      model: "@cf/black-forest-labs/flux-1-schnell"
    })
  });

  assert.equal(result.usedProvider, "cloudflare");
  assert.equal(result.fallbackUsed, true);
  assert.match(result.fallbackReason, /quota/i);
  assert.equal(result.generated.mimeType, "image/jpeg");
});
