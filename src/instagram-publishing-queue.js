import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

function read(filePath) {
  try {
    const value = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!Array.isArray(value)) throw new Error("Instagram publishing queue must be a JSON array.");
    return value;
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}
function write(filePath, items) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = filePath + "." + process.pid + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(temp, JSON.stringify(items, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
    fs.renameSync(temp, filePath);
  } catch (error) {
    try { fs.rmSync(temp, { force: true }); } catch {}
    throw error;
  }
}
export function createInstagramPublishingQueue(filePath, { now = () => Date.now() } = {}) {
  function list() { return read(filePath); }
  function enqueue({ jobId, scheduledAt, videoUrl, caption } = {}) {
    const due = Date.parse(String(scheduledAt || ""));
    if (!Number.isFinite(due) || !/[zZ]|[+-]\d{2}:?\d{2}$/.test(String(scheduledAt))) {
      const error = new Error("Instagram schedule में explicit timezone आवश्यक है।"); error.status = 400; throw error;
    }
    if (due <= now()) { const error = new Error("Instagram schedule future में होना चाहिए।"); error.status = 400; throw error; }
    const items = list();
    const existing = items.find(item => item.jobId === String(jobId) && ["Scheduled", "Processing", "NeedsVerification", "Published"].includes(item.status));
    if (existing) return { item: existing, alreadyExists: true };
    const item = {
      id: randomUUID(), jobId: String(jobId), platform: "instagram",
      scheduledAt: new Date(due).toISOString(), videoUrl: String(videoUrl),
      caption: String(caption), status: "Scheduled", createdAt: new Date(now()).toISOString(),
      attempts: 0, error: null
    };
    items.push(item); write(filePath, items);
    return { item, alreadyExists: false };
  }
  function update(id, patch) {
    const items = list(), index = items.findIndex(item => item.id === id);
    if (index < 0) return null;
    items[index] = { ...items[index], ...patch, updatedAt: new Date(now()).toISOString() };
    write(filePath, items); return items[index];
  }
  function claimDue() {
    const items = list(), due = items.find(item => item.status === "Scheduled" && Date.parse(item.scheduledAt) <= now());
    if (!due) return null;
    due.status = "Processing"; due.startedAt = new Date(now()).toISOString(); due.attempts = Number(due.attempts || 0) + 1;
    write(filePath, items); return due;
  }
  function recoverInterrupted() {
    const items = list(); let recovered = 0;
    for (const item of items) if (item.status === "Processing") {
      item.status = "NeedsVerification";
      item.error = "Server restart के समय publish request की स्थिति अज्ञात थी। Instagram पर जाँच किए बिना retry न करें।";
      item.updatedAt = new Date(now()).toISOString(); recovered++;
    }
    if (recovered) write(filePath, items);
    return recovered;
  }
  return { list, enqueue, update, claimDue, recoverInterrupted };
}
