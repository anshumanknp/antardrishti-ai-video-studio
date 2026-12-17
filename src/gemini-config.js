export const DEFAULT_GEMINI_TEXT_MODEL = "gemini-3.8-flash";
export const GEMINI_TEXT_FALLBACK_MODELS = Object.freeze([
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash-lite"
]);

/**
 * Resolve the primary Gemini text model from environment configuration.
 * Falls back to DEFAULT_GEMINI_TEXT_MODEL when GEMINI_MODEL is unset or blank.
 */
export function resolveGeminiTextModel(env = process.env) {
  const configured = typeof env?.GEMINI_MODEL === "string" ? env.GEMINI_MODEL.trim() : "";
  return configured || DEFAULT_GEMINI_TEXT_MODEL;
}

/**
 * Build the ordered, deduplicated list of Gemini models to attempt for a request.
 * Text requests fall back through Lite models; TTS/speech requests use only the requested model.
 */
export function getGeminiCandidateModels(requestedModel, fallbackModels = GEMINI_TEXT_FALLBACK_MODELS) {
  const primary = String(requestedModel || "").trim() || DEFAULT_GEMINI_TEXT_MODEL;
  if (/tts|speech/i.test(primary)) return [primary];
  return [...new Set([primary, ...fallbackModels.map(item => String(item || "").trim()).filter(Boolean)])];
}

/**
 * Determine whether a failed Gemini attempt should fail over to the next candidate model.
 */
export function shouldRetryGeminiWithNextModel({ status = 0, message = "", timedOut = false } = {}) {
  if (timedOut) return true;
  const text = String(message || "");
  if (status === 503 && /(high demand|overload|temporarily unavailable|try again later|capacity)/i.test(text)) {
    return true;
  }
  if (status === 404) return true;
  if (status === 400 && /(model.*not found|unknown model|invalid model|not supported|deprecated|not available)/i.test(text)) {
    return true;
  }
  return false;
}
