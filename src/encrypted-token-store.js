import fs from "node:fs";
import path from "node:path";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Create an Error with an HTTP status code attached.
 */
export function createHttpError(message, status = 502) {
  const error = new Error(message);
  error.status = status;
  return error;
}

/**
 * AES-256-GCM encrypted JSON token store for OAuth credentials in data/.
 */
export function createEncryptedTokenStore({
  filePath,
  domainLabel,
  encryptionSecret = "",
  now = () => Date.now()
}) {
  const cleanSecret = String(encryptionSecret || "").trim();
  const key = cleanSecret
    ? createHash("sha256").update(String(domainLabel || "antardrishti-token-v1:")).update(cleanSecret).digest()
    : null;

  function readRaw() {
    try {
      const saved = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (!saved?.iv || !saved?.tag || !saved?.encryptedPayload) return null;
      return saved;
    } catch {
      return null;
    }
  }

  function write(payload, publicMetadata = {}) {
    if (!key) {
      throw createHttpError("Encryption secret (ADMIN_SESSION_SECRET या META_TOKEN_ENCRYPTION_KEY) सेट करें।", 503);
    }
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const encryptedPayload = Buffer.concat([
      cipher.update(JSON.stringify(payload), "utf8"),
      cipher.final()
    ]).toString("base64");
    const envelope = {
      version: 1,
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      encryptedPayload,
      updatedAt: new Date(now()).toISOString(),
      ...publicMetadata
    };

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tempFile = filePath + "." + process.pid + "." + randomBytes(6).toString("hex") + ".tmp";
    try {
      fs.writeFileSync(tempFile, JSON.stringify(envelope, null, 2) + "\n", { mode: 0o600, flag: "wx" });
      try { fs.chmodSync(tempFile, 0o600); } catch { /* Windows ACLs managed by OS */ }
      fs.renameSync(tempFile, filePath);
    } catch (error) {
      try { fs.rmSync(tempFile, { force: true }); } catch { /* Preserve original write error */ }
      throw error;
    }
    return envelope;
  }

  function readDecrypted() {
    const saved = readRaw();
    if (!saved) return null;
    if (!key) {
      throw createHttpError("Token decryption secret configured नहीं है।", 503);
    }
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(saved.iv, "base64"));
      decipher.setAuthTag(Buffer.from(saved.tag, "base64"));
      const json = Buffer.concat([
        decipher.update(Buffer.from(saved.encryptedPayload, "base64")),
        decipher.final()
      ]).toString("utf8");
      return { payload: JSON.parse(json), metadata: saved };
    } catch {
      throw createHttpError("Saved OAuth token decrypt नहीं हो पाया। Encryption secret बदल गया है या फाइल खराब है।", 500);
    }
  }

  function clear() {
    try { fs.rmSync(filePath, { force: true }); } catch { /* Already cleared */ }
  }

  return {
    get configured() { return Boolean(key); },
    hasSavedToken: () => Boolean(readRaw()),
    readMetadata: () => readRaw(),
    readDecrypted,
    write,
    clear
  };
}
