import { buildCloudflareScenePrompt } from "./image-prompt.js";
import { shouldRetryGeminiWithNextModel } from "./gemini-config.js";

export const DEFAULT_GEMINI_IMAGE_MODEL = "gemini-3.1-flash-image";
export const GEMINI_IMAGE_MODELS = Object.freeze([
  Object.freeze({ id: "gemini-3.1-flash-image", label: "Nano Banana 2 · Gemini 3.1 Flash Image" }),
  Object.freeze({ id: "gemini-2.5-flash-image", label: "Nano Banana · Gemini 2.5 Flash Image" }),
  Object.freeze({ id: "gemini-3-pro-image-preview", label: "Nano Banana Pro · Gemini 3 Pro Image" })
]);
const GEMINI_IMAGE_MODEL_IDS = new Set(GEMINI_IMAGE_MODELS.map(item => item.id));

/**
 * Resolve Gemini image generation configuration from environment variables.
 */
export function resolveGeminiImageConfig(env = process.env) {
  const apiKey = typeof env?.GEMINI_API_KEY === "string" ? env.GEMINI_API_KEY.trim() : "";
  const explicitlyDisabled = String(env?.GEMINI_IMAGE_ENABLED || "").trim().toLowerCase() === "false";
  const configuredModel = typeof env?.GEMINI_IMAGE_MODEL === "string" ? env.GEMINI_IMAGE_MODEL.trim() : "";
  const model = GEMINI_IMAGE_MODEL_IDS.has(configuredModel) ? configuredModel : DEFAULT_GEMINI_IMAGE_MODEL;
  const enabled = !explicitlyDisabled && Boolean(apiKey && apiKey !== "PASTE_YOUR_KEY_HERE");
  return { enabled, model, apiKeyConfigured: Boolean(apiKey && apiKey !== "PASTE_YOUR_KEY_HERE") };
}

/**
 * Normalize a requested Gemini image model ID against the approved model list.
 */
export function normalizeGeminiImageModel(model, fallback = DEFAULT_GEMINI_IMAGE_MODEL) {
  const candidate = String(model || "").trim();
  if (GEMINI_IMAGE_MODEL_IDS.has(candidate)) return candidate;
  return GEMINI_IMAGE_MODEL_IDS.has(fallback) ? fallback : DEFAULT_GEMINI_IMAGE_MODEL;
}

/**
 * Build a safe, text-free 9:16 scene prompt for Gemini Nano Banana models.
 */
export function buildGeminiScenePrompt(params = {}) {
  const basePrompt = buildCloudflareScenePrompt(params);
  return basePrompt
    .replace(
      "Create a premium, coherent square still for a vertical 9:16 Hindi self-awareness video.",
      "Create a premium, coherent vertical 9:16 still for a Hindi self-awareness short video."
    )
    .replace(
      "COMPOSITION: Square for centered 9:16 crop; keep key subject in central 55% width, match framing, and leave lower-center caption area calm.",
      "COMPOSITION: Vertical 9:16 frame; keep key subject centered cleanly, match framing, and leave lower-center caption area calm."
    );
}

/**
 * Extract the first inline image buffer and MIME type from a Gemini generateContent payload.
 */
export function extractGeminiImage(payload) {
  const candidates = Array.isArray(payload?.candidates) ? payload.candidates : [];
  for (const candidate of candidates) {
    const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    for (const part of parts) {
      const inline = part?.inlineData || part?.inline_data;
      const base64 = inline?.data;
      const mimeType = String(inline?.mimeType || inline?.mime_type || "").split(";")[0].trim().toLowerCase();
      if (typeof base64 === "string" && base64.length > 0 && mimeType.startsWith("image/")) {
        const buffer = Buffer.from(base64, "base64");
        if (buffer.length > 0) return { buffer, mimeType };
      }
    }
  }
  return null;
}

function formatGeminiImageError(status, payload) {
  const rawMessage = typeof payload?.error?.message === "string" ? payload.error.message.trim() : "";
  if (status === 401 || status === 403) {
    return "Gemini Image API permission या billing/plan access उपलब्ध नहीं है। Google AI Studio में key/plan जाँचें या Cloudflare FLUX चुनें।" +
      (rawMessage ? " (" + rawMessage.slice(0, 200) + ")" : "");
  }
  if (status === 429) {
    return "Gemini Image API की rate limit या free quota पूरी हो गई है। थोड़ी देर बाद कोशिश करें या Cloudflare FLUX इस्तेमाल करें।" +
      (rawMessage ? " (" + rawMessage.slice(0, 200) + ")" : "");
  }
  return rawMessage ? rawMessage.slice(0, 350) : "Gemini Image API request failed (HTTP " + status + ").";
}

/**
 * Generate one vertical 9:16 image via Gemini Nano Banana generateContent API.
 */
export async function generateGeminiSceneImage({
  prompt,
  apiKey = process.env.GEMINI_API_KEY,
  model = DEFAULT_GEMINI_IMAGE_MODEL,
  aspectRatio = "9:16",
  fetchImpl = fetch
} = {}) {
  const cleanKey = typeof apiKey === "string" ? apiKey.trim() : "";
  if (!cleanKey || cleanKey === "PASTE_YOUR_KEY_HERE") {
    const error = new Error("Gemini API key configured नहीं है। .env में GEMINI_API_KEY डालें।");
    error.status = 503;
    throw error;
  }
  const cleanPrompt = String(prompt || "").trim();
  if (!cleanPrompt) {
    const error = new Error("Image prompt खाली है।");
    error.status = 400;
    throw error;
  }

  const primaryModel = normalizeGeminiImageModel(model);
  const modelsToTry = [...new Set([primaryModel, "gemini-2.5-flash-image"])];
  let lastError = null;

  for (let index = 0; index < modelsToTry.length; index++) {
    const currentModel = modelsToTry[index];
    let response;
    try {
      response = await fetchImpl(
        "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(currentModel) + ":generateContent",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": cleanKey
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: cleanPrompt }] }],
            generationConfig: {
              responseModalities: ["TEXT", "IMAGE"],
              imageConfig: { aspectRatio }
            }
          }),
          signal: AbortSignal.timeout(90000)
        }
      );
    } catch (error) {
      lastError = error;
      const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
      if (!timedOut || index === modelsToTry.length - 1) {
        if (timedOut) {
          const timeoutError = new Error("Gemini Image API ने 90 seconds में response नहीं दिया। फिर कोशिश करें।");
          timeoutError.status = 504;
          throw timeoutError;
        }
        throw error;
      }
      continue;
    }

    const payload = await response.json().catch(() => ({}));
    if (response.ok) {
      const image = extractGeminiImage(payload);
      if (!image || image.buffer.length < 500) {
        const error = new Error("Gemini Image API ने valid image data नहीं लौटाया।");
        error.status = 502;
        throw error;
      }
      return { ...image, model: currentModel };
    }

    const rawMessage = typeof payload?.error?.message === "string" ? payload.error.message : "";
    const retryable = shouldRetryGeminiWithNextModel({ status: response.status, message: rawMessage });
    const mappedStatus = response.status === 429 ? 429 : response.status >= 500 ? 502 : response.status;
    lastError = new Error(formatGeminiImageError(response.status, payload));
    lastError.status = mappedStatus;
    if (!retryable || index === modelsToTry.length - 1) throw lastError;
  }

  throw lastError || new Error("Gemini image generation failed.");
}
