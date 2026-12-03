import { createHash } from "node:crypto";

const BUFFER_PUBLISHABLE_STATUSES = new Set(["approved", "exported"]);


function calendarDateInZone(value, timeZone) {
  const timestamp = Date.parse(String(value || ""));
  if (!Number.isFinite(timestamp)) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(new Date(timestamp));
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.year + "-" + values.month + "-" + values.day;
  } catch {
    throw new Error("Buffer channel timezone is invalid.");
  }
}

export function findDailyChannelPostingConflict(jobs, {
  channelId,
  scheduledAt = null,
  timeZone = "Asia/Kolkata",
  now = new Date().toISOString()
}) {
  const targetDate = calendarDateInZone(scheduledAt || now, timeZone);
  if (!targetDate) throw new Error("Could not determine the selected publishing date.");
  for (const job of Array.isArray(jobs) ? jobs : []) {
    for (const post of Array.isArray(job?.bufferQueuedPosts) ? job.bufferQueuedPosts : []) {
      if (String(post.channelId) !== String(channelId)) continue;
      const existingDate = calendarDateInZone(post.dailyLimitDate || post.dueAt || post.queuedAt, timeZone);
      if (existingDate === targetDate) {
        return {
          date: targetDate,
          channelName: post.channelName || "",
          topic: job.topic || "",
          postId: post.postId || ""
        };
      }
    }
  }
  return null;
}

function fingerprintVideoUrl(videoUrl) {
  return createHash("sha256").update(String(videoUrl || "").trim()).digest("hex");
}

export function resetBufferApprovalIfContentChanged(job, { invalidateRenderedVideo = false } = {}) {
  if (!job || typeof job !== "object") return false;
  let changed = false;
  if (job.status === "approved" || job.status === "exported") {
    job.status = "review";
    changed = true;
  }
  // A hosted video belongs to one exact render. Content changes require a fresh upload.
  if (job.bufferVideoUrl) {
    delete job.bufferVideoUrl;
    changed = true;
  }
  if (invalidateRenderedVideo && job.renderedVideoFile) {
    delete job.renderedVideoFile;
    delete job.renderedVideoMimeType;
    delete job.renderedVideoSizeBytes;
    delete job.renderedVideoSavedAt;
    changed = true;
  }
  return changed;
}

export function findExistingBufferQueuePost(job, { channelId, videoUrl }) {
  const safeChannelId = String(channelId || "").trim();
  const safeVideoUrl = String(videoUrl || "").trim();
  if (!safeChannelId || !safeVideoUrl) return null;
  const fingerprint = fingerprintVideoUrl(safeVideoUrl);
  return (Array.isArray(job?.bufferQueuedPosts) ? job.bufferQueuedPosts : [])
    .find(item => item.channelId === safeChannelId && item.videoFingerprint === fingerprint) || null;
}

export function assertBufferPublishAllowed(job, { channelId, videoUrl }) {
  if (!job || typeof job !== "object") {
    throw new Error("A valid video job is required before Buffer publishing.");
  }
  if (!BUFFER_PUBLISHABLE_STATUSES.has(job.status)) {
    throw new Error("Buffer publishing blocked: first review the final video and captions, then set this job's dashboard status to Approved or keep its already-exported approval.");
  }
  const safeChannelId = String(channelId || "").trim();
  const safeVideoUrl = String(videoUrl || "").trim();
  if (!safeChannelId) throw new Error("Select a Buffer channel.");
  if (!safeVideoUrl) throw new Error("A public video URL is required.");

  const videoFingerprint = fingerprintVideoUrl(safeVideoUrl);
  const alreadyQueued = (Array.isArray(job.bufferQueuedPosts) ? job.bufferQueuedPosts : [])
    .some(item => item.channelId === safeChannelId && item.videoFingerprint === videoFingerprint);
  if (alreadyQueued) {
    throw new Error("This video has already been added to this Buffer channel's queue. Use a different video URL to queue a revised export.");
  }
  return videoFingerprint;
}

export function recordBufferQueuePost(job, {
  videoFingerprint,
  postId,
  channelId,
  channelName,
  platform,
  dueAt = null,
  dailyLimitDate = null,
  queuedAt = new Date().toISOString()
}) {
  if (!job || typeof job !== "object") throw new Error("A valid video job is required.");
  if (!videoFingerprint || !postId || !channelId) {
    throw new Error("The Buffer queue record is missing required post details.");
  }
  if (!Array.isArray(job.bufferQueuedPosts)) job.bufferQueuedPosts = [];
  const duplicate = job.bufferQueuedPosts.some(item =>
    item.channelId === channelId && item.videoFingerprint === videoFingerprint
  );
  if (duplicate) {
    throw new Error("This video is already recorded in this Buffer channel's queue.");
  }
  const record = {
    postId: String(postId),
    channelId: String(channelId),
    channelName: String(channelName || ""),
    platform: String(platform || "").toLowerCase(),
    dueAt: dueAt ? String(dueAt) : null,
    dailyLimitDate: dailyLimitDate ? String(dailyLimitDate) : null,
    queuedAt: String(queuedAt),
    videoFingerprint
  };
  job.bufferQueuedPosts.push(record);
  if (job.bufferQueuedPosts.length > 50) job.bufferQueuedPosts.splice(0, job.bufferQueuedPosts.length - 50);
  return record;
}
