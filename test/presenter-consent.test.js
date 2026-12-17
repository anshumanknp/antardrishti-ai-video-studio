import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  MAX_PRESENTER_VIDEO_BYTES,
  isPresenterConsentValid,
  readPresenterConsent,
  validateUploadedPresenterVideo,
  writePresenterConsent
} from "../src/presenter-consent.js";
import { buildServerRenderPlan } from "../src/server-renderer.js";

test("presenter consent persists atomically and rejects missing name or consent flag", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "antardrishti-consent-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, "presenter-consent.json");

  assert.equal(readPresenterConsent(filePath), null);
  assert.equal(isPresenterConsentValid(null), false);

  assert.throws(() => writePresenterConsent(filePath, { presenterName: "Anshuman", consentConfirmed: false }), err => err.status === 400);
  assert.throws(() => writePresenterConsent(filePath, { presenterName: "", consentConfirmed: true }), err => err.status === 400);

  const saved = writePresenterConsent(filePath, {
    presenterName: "Anshuman",
    voiceProfileId: "vox-1",
    consentConfirmed: true
  }, "2026-12-16T10:00:00.000Z");

  assert.equal(isPresenterConsentValid(saved), true);
  assert.equal(readPresenterConsent(filePath).presenterName, "Anshuman");
  assert.equal(readPresenterConsent(filePath).consentUpdatedAt, "2026-12-16T10:00:00.000Z");
});

test("validateUploadedPresenterVideo accepts valid MP4/WebM headers and blocks malformed/oversized payloads", () => {
  const validMp4 = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]),
    Buffer.from("ftypisom", "ascii"),
    Buffer.alloc(2048, 0)
  ]);
  const validWebm = Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    Buffer.alloc(2048, 1)
  ]);

  assert.deepEqual(validateUploadedPresenterVideo(validMp4, "video/mp4"), {
    extension: "mp4",
    mimeType: "video/mp4"
  });
  assert.deepEqual(validateUploadedPresenterVideo(validWebm, "video/webm"), {
    extension: "webm",
    mimeType: "video/webm"
  });

  assert.throws(() => validateUploadedPresenterVideo(Buffer.from("not-a-video")), err => err.status === 400);
  assert.throws(() => validateUploadedPresenterVideo(Buffer.alloc(2048, 0x41)), err => err.status === 400);
  assert.ok(MAX_PRESENTER_VIDEO_BYTES === 150 * 1024 * 1024);
});

test("buildServerRenderPlan routes presenter and mixed slides cleanly when avatarVideoFile is attached", t => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "antardrishti-avatar-plan-"));
  t.after(() => fs.rmSync(outputDir, { recursive: true, force: true }));

  const avatarFile = "job-avatar-1-avatar.mp4";
  const imgFile = "job-avatar-1-scene-2-variant-1.png";
  fs.writeFileSync(path.join(outputDir, avatarFile), Buffer.alloc(2048));
  fs.writeFileSync(path.join(outputDir, imgFile), Buffer.alloc(64));

  const baseJob = {
    id: "job-avatar-1",
    topic: "ध्यान और मन",
    duration: 15,
    avatarVideoFile: avatarFile,
    sceneImages: [{ sceneIndex: 1, variantIndex: 0, url: "/outputs/" + imgFile }],
    scriptData: {
      title: "ध्यान",
      hook: "एक शांत शुरुआत",
      cta: "जुड़ें",
      scenes: [
        { duration_sec: 5, dialogue: "पहला दृश्य", subtitle: "पहला दृश्य", subtitle_segments: ["पहला दृश्य"] },
        { duration_sec: 5, dialogue: "दूसरा दृश्य", subtitle: "दूसरा दृश्य", subtitle_segments: ["दूसरा दृश्य"] },
        { duration_sec: 5, dialogue: "तीसरा दृश्य", subtitle: "तीसरा दृश्य", subtitle_segments: ["तीसरा दृश्य"] }
      ]
    }
  };

  const presenterPlan = buildServerRenderPlan({ ...baseJob, format: "presenter" }, outputDir);
  assert.equal(presenterPlan.hasAvatar, true);
  assert.ok(presenterPlan.slides.every(slide => slide.videoPath && !slide.imagePath));

  const mixedPlan = buildServerRenderPlan({ ...baseJob, format: "mixed" }, outputDir);
  assert.equal(mixedPlan.hasAvatar, true);
  assert.ok(mixedPlan.slides[0].videoPath, "intro uses avatar video in mixed mode");
  const middleSceneSlides = mixedPlan.slides.filter(s => s.type === "scene" && s.sceneIndex === 1);
  assert.ok(middleSceneSlides.every(s => !s.videoPath && s.imagePath), "middle scene keeps AI scene image");
  const lastSceneSlides = mixedPlan.slides.filter(s => s.type === "scene" && s.sceneIndex === 2);
  assert.ok(lastSceneSlides.every(s => s.videoPath), "closing scene returns to avatar video");

  const cinematicPlan = buildServerRenderPlan({ ...baseJob, format: "cinematic" }, outputDir);
  assert.equal(cinematicPlan.hasAvatar, false);
  assert.ok(cinematicPlan.slides.every(slide => !slide.videoPath));
});
