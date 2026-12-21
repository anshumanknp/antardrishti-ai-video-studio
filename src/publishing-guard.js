import { createHash } from "node:crypto";

const BUFFER_PUBLISHABLE_STATUSES = new Set(["approved", "exported", "partially_published"]);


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
  if (job.status === "approved" || job.status === "exported" || job.status === "partially_published") {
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


function getZonedDateParts(value, timeZone) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("Could not determine the publishing date.");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone || "Asia/Kolkata",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
}

function zonedLocalDateTimeToIso(year, month, day, hour, minute, timeZone) {
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  for (let index = 0; index < 5; index += 1) {
    const local = getZonedDateParts(guess, timeZone);
    const represented = Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day),
      Number(local.hour), Number(local.minute));
    guess += target - represented;
  }
  const confirmed = getZonedDateParts(guess, timeZone);
  if (Number(confirmed.year) !== year || Number(confirmed.month) !== month ||
      Number(confirmed.day) !== day || Number(confirmed.hour) !== hour ||
      Number(confirmed.minute) !== minute) {
    throw new Error("Could not convert the selected channel's local publishing time.");
  }
  return new Date(guess).toISOString();
}

export function findNextAvailableChannelSchedule({
  channelId,
  timeZone = "Asia/Kolkata",
  bufferPosts = [],
  jobs = [],
  now = new Date().toISOString(),
  preferredHour = 10,
  preferredMinute = 0,
  maxDays = 365
}) {
  const zone = timeZone || "Asia/Kolkata";
  const nowDate = new Date(now);
  if (!Number.isFinite(nowDate.getTime())) throw new Error("Current time is invalid.");
  const occupiedDates = new Set();
  const inactiveStatuses = new Set(["cancelled", "deleted", "draft", "failed", "error"]);
  const postsById = new Map((Array.isArray(bufferPosts) ? bufferPosts : [])
    .filter(post => post?.id).map(post => [String(post.id), post]));

  for (const post of Array.isArray(bufferPosts) ? bufferPosts : []) {
    if (String(post?.channelId) !== String(channelId)) continue;
    if (inactiveStatuses.has(String(post.status || "").toLowerCase())) continue;
    const date = calendarDateInZone(post.dueAt || post.sentAt || post.createdAt, zone);
    if (date) occupiedDates.add(date);
  }
  for (const job of Array.isArray(jobs) ? jobs : []) {
    for (const post of Array.isArray(job?.bufferQueuedPosts) ? job.bufferQueuedPosts : []) {
      if (String(post.channelId) !== String(channelId)) continue;
      const livePost = post.postId ? postsById.get(String(post.postId)) : null;
      if (livePost && inactiveStatuses.has(String(livePost.status || "").toLowerCase())) continue;
      const date = calendarDateInZone(post.dailyLimitDate || post.dueAt || post.queuedAt, zone);
      if (date) occupiedDates.add(date);
    }
    for (const batch of Array.isArray(job?.bufferQueueBatches) ? job.bufferQueueBatches : []) {
      for (const item of Array.isArray(batch?.items) ? batch.items : []) {
        if (String(item.channelId) !== String(channelId)) continue;
        if (["failed", "cancelled"].includes(String(item.attemptStatus || "").toLowerCase())) continue;
        const date = calendarDateInZone(item.dueAt || item.requestedDueAt || item.submittedAt || batch.createdAt, zone);
        if (date) occupiedDates.add(date);
      }
    }
  }

  const localNow = getZonedDateParts(nowDate, zone);
  let year = Number(localNow.year), month = Number(localNow.month), day = Number(localNow.day);
  const todaySlot = zonedLocalDateTimeToIso(year, month, day, preferredHour, preferredMinute, zone);
  if (Date.parse(todaySlot) <= nowDate.getTime() + 60000) {
    const tomorrow = new Date(Date.UTC(year, month - 1, day + 1));
    year = tomorrow.getUTCFullYear();
    month = tomorrow.getUTCMonth() + 1;
    day = tomorrow.getUTCDate();
  }

  for (let offset = 0; offset < maxDays; offset += 1) {
    const candidate = new Date(Date.UTC(year, month - 1, day + offset));
    const candidateYear = candidate.getUTCFullYear();
    const candidateMonth = candidate.getUTCMonth() + 1;
    const candidateDay = candidate.getUTCDate();
    const dateKey = String(candidateYear).padStart(4, "0") + "-" +
      String(candidateMonth).padStart(2, "0") + "-" + String(candidateDay).padStart(2, "0");
    if (occupiedDates.has(dateKey)) continue;
    const dueAt = zonedLocalDateTimeToIso(candidateYear, candidateMonth, candidateDay,
      preferredHour, preferredMinute, zone);
    if (Date.parse(dueAt) > nowDate.getTime() + 60000) return { dueAt, date: dateKey, timeZone: zone };
  }
  throw new Error("अगले 365 दिनों में इस account के लिए कोई खाली publishing date नहीं मिली।");
}
