export function resolveYouTubePublishingStatus(job, match = null) {
  const saved = job?.youtubePublishing || {};
  if (match) {
    const privacy = String(match.privacyStatus || "").toLowerCase();
    const status = privacy === "public" || privacy === "unlisted"
      ? "Published"
      : match.publishAt ? "Scheduled" : "Awaiting Schedule";
    return {
      status,
      videoId: match.id || saved.videoId || null,
      publishAt: match.publishAt || saved.publishAt || null
    };
  }

  if (saved.status) {
    return {
      status: saved.status,
      videoId: saved.videoId || null,
      publishAt: saved.publishAt || null
    };
  }

  const eligible = ["approved", "exported"].includes(String(job?.status || "")) &&
    Boolean(job?.renderedVideoFile);
  return {
    status: eligible ? "Awaiting Schedule" : "Not Ready",
    videoId: null,
    publishAt: null
  };
}
