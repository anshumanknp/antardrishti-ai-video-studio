import path from "node:path";
import fs from "node:fs";
import { buildCloudflareScenePrompt } from "./image-prompt.js";
import { buildGeminiScenePrompt } from "./gemini-image.js";
import { getSceneImageType, getImageTypeSpec } from "./image-types.js";
import { getAlternateShotType } from "./visual-plan.js";

/**
 * Validate and decode a PNG, JPEG, or WebP base64 data URL with signature verification.
 */
export function parseUploadedImageDataUrl(
  dataUrl,
  {
    maxBytes = 8 * 1024 * 1024,
    label = "Image",
    tooLargeMessage = ""
  } = {}
) {
  if (typeof dataUrl !== "string") {
    const error = new Error(label + " upload नहीं हुई।");
    error.status = 400;
    throw error;
  }

  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    const error = new Error("केवल PNG, JPG या WebP " + label + " upload करें।");
    error.status = 400;
    throw error;
  }

  const mimeType = match[1];
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(maxBytes % (1024 * 1024) === 0 ? 0 : 1);
    const error = new Error(tooLargeMessage || (label + " file " + maxMb + " MB से छोटी रखें।"));
    error.status = 413;
    throw error;
  }

  const validSignature =
    (mimeType === "image/png" && buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    (mimeType === "image/jpeg" && buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xd8) ||
    (mimeType === "image/webp" && buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP");
  if (!validSignature) {
    const error = new Error(label + " file format सही नहीं है। PNG, JPG या WebP चुनें।");
    error.status = 400;
    throw error;
  }

  const extension = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png";
  return { buffer, mimeType, extension };
}

/**
 * Compute consistent shot direction, image type, and prompts for one planned scene/variant target.
 */
export function buildSceneVisualTargetMeta({
  topic = "",
  scene = {},
  sceneIndex = 0,
  variantIndex = 0,
  visualAtmosphere = ""
} = {}) {
  const safeTopic = String(topic || "").replace(/[\r\n]+/g, " ").slice(0, 200);
  const visualDirection = String(scene?.visual_direction || "").trim();
  const originalShotType = String(scene?.shot_type || "medium shot").trim();
  const shotType = variantIndex === 0 ? originalShotType : getAlternateShotType(originalShotType);
  const cameraMovement = variantIndex === 0
    ? String(scene?.camera_movement || "gentle push-in").trim()
    : "slow pan with a gentle push-in";
  const dialogueContext = String(scene?.dialogue || scene?.subtitle || "").trim().slice(0, 500);
  const imageType = getSceneImageType(scene);
  const imageTypeSpec = getImageTypeSpec(imageType);
  const baseDirection = visualDirection || "Create a calm, reflective scene that matches the video topic.";
  const atmosphereSuffix = String(visualAtmosphere || "").trim()
    ? " Visual lighting & color atmosphere: " + String(visualAtmosphere).trim().slice(0, 200) + "."
    : "";
  const variantDirection = (variantIndex === 0
    ? baseDirection
    : "Create a distinct complementary cutaway for this same scene. Keep the same subject, setting and story, but change camera angle and visual composition. Director's scene direction: " +
      baseDirection) + atmosphereSuffix;

  const promptParams = {
    topic: safeTopic,
    dialogueContext,
    visualDirection: variantDirection,
    shotType,
    cameraMovement,
    imageType
  };

  return {
    sceneIndex,
    variantIndex,
    shotType,
    cameraMovement,
    imageType,
    imageTypeLabel: imageTypeSpec.label,
    geminiPrompt: buildGeminiScenePrompt(promptParams),
    cloudflarePrompt: buildCloudflareScenePrompt(promptParams)
  };
}

/**
 * Filter and normalize existing sceneImages records for a job's valid scene range.
 */
export function normalizeSavedSceneImages(existingImages, sceneCount) {
  return (Array.isArray(existingImages) ? existingImages : [])
    .map(item => ({
      ...item,
      variantIndex: Number.isInteger(Number(item.variantIndex)) ? Number(item.variantIndex) : 0
    }))
    .filter(item =>
      Number(item.sceneIndex) >= 0 &&
      Number(item.sceneIndex) < sceneCount &&
      Number(item.variantIndex) >= 0
    );
}

/**
 * Save a scene image slot record, replacing any prior file with a mismatched extension.
 */
export function upsertSavedSceneImage({
  savedImages,
  item,
  jobId,
  fileName,
  outputDir,
  fsImpl = fs
}) {
  const next = [...savedImages];
  const priorIndex = next.findIndex(image =>
    Number(image.sceneIndex) === Number(item.sceneIndex) &&
    Number(image.variantIndex) === Number(item.variantIndex)
  );
  if (priorIndex >= 0) {
    const previousFile = path.basename(String(next[priorIndex].url || ""));
    if (previousFile && previousFile !== fileName && previousFile.startsWith(jobId + "-scene-")) {
      fsImpl.rmSync(path.join(outputDir, previousFile), { force: true });
    }
    next[priorIndex] = item;
  } else {
    next.push(item);
  }
  return next.sort((a, b) => Number(a.sceneIndex) - Number(b.sceneIndex) || Number(a.variantIndex) - Number(b.variantIndex));
}

/**
 * Determine whether a Gemini image error indicates quota, billing, or rate exhaustion suitable for Cloudflare fallback.
 */
export function isGeminiQuotaOrAccessError(error) {
  const status = Number(error?.status || 0);
  if (status === 429 || status === 403 || status === 401) return true;
  return /quota|rate limit|resource_exhausted|billing|permission/i.test(String(error?.message || ""));
}

/**
 * Generate one scene image with optional automatic Cloudflare fallback and transient single retry.
 */
export async function generateSceneTargetWithFallback({
  provider = "cloudflare",
  geminiPrompt = "",
  cloudflarePrompt = "",
  autoFallback = false,
  cloudflareEnabled = false,
  generateGemini,
  generateCloudflare,
  retryDelayMs = 450
} = {}) {
  if (provider === "gemini") {
    try {
      const generated = await generateGemini(geminiPrompt);
      return { generated, usedProvider: "gemini", fallbackUsed: false, fallbackReason: "" };
    } catch (error) {
      if (autoFallback && cloudflareEnabled && isGeminiQuotaOrAccessError(error)) {
        const generated = await generateCloudflare(cloudflarePrompt);
        return {
          generated,
          usedProvider: "cloudflare",
          fallbackUsed: true,
          fallbackReason: String(error?.message || "Gemini Image quota unavailable")
        };
      }
      throw error;
    }
  }

  try {
    const generated = await generateCloudflare(cloudflarePrompt);
    return { generated, usedProvider: "cloudflare", fallbackUsed: false, fallbackReason: "" };
  } catch (error) {
    const status = Number(error?.status || 0);
    if (status === 429 || status === 403 || status === 401 || status === 400) throw error;
    if (retryDelayMs > 0) await new Promise(resolve => setTimeout(resolve, retryDelayMs));
    const generated = await generateCloudflare(cloudflarePrompt);
    return { generated, usedProvider: "cloudflare", fallbackUsed: false, fallbackReason: "" };
  }
}

/**
 * Determine whether a request targets the larger scene image upload endpoint.
 */
export function isSceneImageUploadRequest(req) {
  return req?.method === "POST" && /^\/api\/jobs\/[^/]+\/scene-images\/upload$/.test(String(req?.path || ""));
}

/**
 * Create global JSON parser that skips routes with dedicated larger payload limits.
 */
export function createStudioDefaultJsonMiddleware(expressLib, { limit = "3mb" } = {}) {
  const parser = expressLib.json({ limit });
  return (req, res, next) => {
    if (isSceneImageUploadRequest(req)) return next();
    return parser(req, res, next);
  };
}

/**
 * Create a route-level JSON body parser that emits clean JSON errors on oversized payloads.
 */
export function createSceneUploadJsonMiddleware(expressLib, { limit = "12mb" } = {}) {
  const parser = expressLib.json({ limit });
  return (req, res, next) => parser(req, res, err => {
    if (err?.type === "entity.too.large" || err?.status === 413) {
      return res.status(413).json({ error: "Scene image file 8 MB से छोटी रखें।" });
    }
    return next(err);
  });
}
