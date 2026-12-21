import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

function readScheduleFile(filePath) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw new Error("Unable to read direct schedule queue: " + error.message, { cause: error });
  }
}

function writeScheduleFile(filePath, items) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempFile = filePath + "." + process.pid + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(tempFile, JSON.stringify(items, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
    fs.renameSync(tempFile, filePath);
  } catch (error) {
    try { fs.rmSync(tempFile, { force: true }); } catch { /* Preserve original write error */ }
    throw error;
  }
}

export function listDirectScheduleEntries(filePath) {
  return readScheduleFile(filePath);
}

/**
 * Add a future direct publishing task (e.g. Instagram Reels scheduled locally).
 */
export function enqueueDirectScheduleEntry(filePath, entry, nowIso = new Date().toISOString()) {
  const items = readScheduleFile(filePath);
  const record = {
    id: randomUUID(),
    jobId: String(entry.jobId || ""),
    topic: String(entry.topic || "").slice(0, 200),
    platform: String(entry.platform || ""),
    targetId: String(entry.targetId || ""),
    channelName: String(entry.channelName || ""),
    scheduledAt: String(entry.scheduledAt || nowIso),
    status: "scheduled",
    error: "",
    externalId: "",
    permalink: "",
    createdAt: nowIso,
    updatedAt: nowIso
  };
  items.push(record);
  writeScheduleFile(filePath, items.slice(-1000));
  return record;
}

export function findDueDirectScheduleEntries(filePath, nowMs = Date.now()) {
  return readScheduleFile(filePath).filter(item =>
    item.status === "scheduled" &&
    Number.isFinite(Date.parse(item.scheduledAt)) &&
    Date.parse(item.scheduledAt) <= nowMs
  );
}

export function updateDirectScheduleEntry(filePath, entryId, patch, nowIso = new Date().toISOString()) {
  const items = readScheduleFile(filePath);
  const target = items.find(item => item.id === entryId);
  if (!target) return null;
  Object.assign(target, patch, { updatedAt: nowIso });
  writeScheduleFile(filePath, items);
  return target;
}

export function removeDirectScheduleEntry(filePath, entryId) {
  const items = readScheduleFile(filePath);
  const idx = items.findIndex(item => item.id === entryId);
  if (idx < 0) return false;
  items.splice(idx, 1);
  writeScheduleFile(filePath, items);
  return true;
}
