import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const MAX_PRESENTER_VIDEO_BYTES = 150 * 1024 * 1024;
export const DEFAULT_CONSENT_STATEMENT =
  "I explicitly consent to using my own likeness/face video and voice solely to generate Antardrishti AI Video Studio presenter videos.";

/**
 * Read the persisted local Digital Twin presenter consent record.
 */
export function readPresenterConsent(filePath) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return {
      presenterName: String(parsed.presenterName || "").trim(),
      voiceProfileId: String(parsed.voiceProfileId || "").trim(),
      consentConfirmed: parsed.consentConfirmed === true,
      consentStatement: String(parsed.consentStatement || DEFAULT_CONSENT_STATEMENT).trim(),
      consentUpdatedAt: String(parsed.consentUpdatedAt || "")
    };
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw new Error("Unable to read presenter consent settings: " + error.message, { cause: error });
  }
}

/**
 * Validate and atomically persist explicit user consent for Digital Twin presenter usage.
 */
export function writePresenterConsent(filePath, input = {}, now = new Date().toISOString()) {
  const consentConfirmed = input?.consentConfirmed === true;
  const presenterName = String(input?.presenterName || "").trim().slice(0, 80);
  if (!consentConfirmed) {
    const error = new Error("Explicit presenter consent checkbox confirmation is required.");
    error.status = 400;
    throw error;
  }
  if (!presenterName) {
    const error = new Error("Presenter name is required to record explicit Digital Twin consent.");
    error.status = 400;
    throw error;
  }

  const record = {
    presenterName,
    voiceProfileId: String(input?.voiceProfileId || "").trim().slice(0, 64),
    consentConfirmed: true,
    consentStatement: String(input?.consentStatement || DEFAULT_CONSENT_STATEMENT).trim().slice(0, 400),
    consentUpdatedAt: now
  };

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempFile = filePath + "." + process.pid + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(tempFile, JSON.stringify(record, null, 2), { encoding: "utf8", flag: "wx" });
    fs.renameSync(tempFile, filePath);
  } catch (error) {
    try { fs.rmSync(tempFile, { force: true }); } catch { /* Preserve original write error. */ }
    throw new Error("Unable to save presenter consent record: " + error.message, { cause: error });
  }
  return record;
}

/**
 * Return true when explicit Digital Twin consent has been confirmed and recorded.
 */
export function isPresenterConsentValid(record) {
  return Boolean(record && record.consentConfirmed === true && String(record.presenterName || "").trim().length > 0);
}

/**
 * Validate uploaded binary presenter video bytes (MP4/MOV ISO-BMFF or WebM EBML).
 */
export function validateUploadedPresenterVideo(buffer, contentType = "") {
  if (!Buffer.isBuffer(buffer) || buffer.length < 1024) {
    const error = new Error("Presenter video file खाली है या valid नहीं है।");
    error.status = 400;
    throw error;
  }
  if (buffer.length > MAX_PRESENTER_VIDEO_BYTES) {
    const error = new Error("Presenter video file 150 MB से छोटी रखें।");
    error.status = 413;
    throw error;
  }

  const normalizedType = String(contentType || "").toLowerCase().split(";")[0].trim();
  const hasIsoFtyp = buffer.length >= 12 && buffer.toString("ascii", 4, 8) === "ftyp";
  const hasEbml = buffer.length >= 4 &&
    buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;

  if (normalizedType === "video/webm" && hasEbml) {
    return { extension: "webm", mimeType: "video/webm" };
  }
  if (hasIsoFtyp) {
    return { extension: "mp4", mimeType: "video/mp4" };
  }
  if (hasEbml) {
    return { extension: "webm", mimeType: "video/webm" };
  }

  const error = new Error("केवल valid MP4 या WebM presenter video अपलोड करें।");
  error.status = 400;
  throw error;
}
