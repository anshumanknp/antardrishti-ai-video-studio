import test from "node:test";
import assert from "node:assert/strict";
import {
  assertBufferPublishAllowed,
  findDailyChannelPostingConflict,
  findNextAvailableChannelSchedule,
  findExistingBufferQueuePost,
  recordBufferQueuePost,
  resetBufferApprovalIfContentChanged
} from "../src/publishing-guard.js";

const videoUrl = "https://cdn.example.com/short.mp4";

test("Buffer queue requires an explicitly approved video job", () => {
  for (const status of ["brief_created", "review", "published"]) {
    assert.throws(
      () => assertBufferPublishAllowed({ id: "job-1", status }, {
        channelId: "ig-1",
        videoUrl
      }),
      /set this job's dashboard status to Approved/i
    );
  }
  for (const status of ["approved", "exported", "partially_published"]) {
    assert.equal(
    assertBufferPublishAllowed({ id: "job-1", status }, {
      channelId: "ig-1",
      videoUrl
    }).length,
    64
    );
  }
});

test("same video cannot be queued twice to the same Buffer channel", () => {
  const job = { id: "job-1", status: "approved", bufferQueuedPosts: [] };
  const videoFingerprint = assertBufferPublishAllowed(job, { channelId: "ig-1", videoUrl });
  recordBufferQueuePost(job, {
    videoFingerprint,
    postId: "post-1",
    channelId: "ig-1",
    channelName: "Instagram",
    platform: "instagram",
    dueAt: "2026-11-19T10:00:00.000Z",
    queuedAt: "2026-11-18T12:00:00.000Z"
  });

  assert.throws(
    () => assertBufferPublishAllowed(job, { channelId: "ig-1", videoUrl }),
    /already been added/i
  );
});

test("existing Buffer queue entry can be reused without creating a duplicate", () => {
  const job = { id: "job-1", status: "approved", bufferQueuedPosts: [] };
  const fingerprint = assertBufferPublishAllowed(job, { channelId: "ig-1", videoUrl });
  const saved = recordBufferQueuePost(job, {
    videoFingerprint: fingerprint,
    postId: "post-existing",
    channelId: "ig-1",
    channelName: "Instagram",
    platform: "instagram"
  });

  assert.equal(
    findExistingBufferQueuePost(job, { channelId: "ig-1", videoUrl }).postId,
    "post-existing"
  );
  assert.equal(findExistingBufferQueuePost(job, {
    channelId: "fb-1",
    videoUrl
  }), null);
  assert.equal(saved.postId, "post-existing");
});

test("same video can be queued to a different Buffer channel", () => {
  const job = { id: "job-1", status: "approved", bufferQueuedPosts: [] };
  const fingerprint = assertBufferPublishAllowed(job, { channelId: "fb-1", videoUrl });
  recordBufferQueuePost(job, {
    videoFingerprint: fingerprint,
    postId: "post-1",
    channelId: "fb-1",
    channelName: "Facebook",
    platform: "facebook"
  });

  assert.equal(
    assertBufferPublishAllowed(job, { channelId: "ig-1", videoUrl }).length,
    64
  );
});

test("content edits move an approved or exported job back to review", () => {
  const approved = { status: "approved" };
  const exported = { status: "exported" };
  const draft = { status: "script_ready" };

  assert.equal(resetBufferApprovalIfContentChanged(approved), true);
  assert.equal(approved.status, "review");
  assert.equal(resetBufferApprovalIfContentChanged(exported), true);
  assert.equal(exported.status, "review");
  assert.equal(resetBufferApprovalIfContentChanged(draft), false);
  assert.equal(draft.status, "script_ready");
});

test("queue records keep the video URL fingerprint, not the raw URL", () => {
  const job = { id: "job-1", bufferQueuedPosts: [] };
  const fingerprint = assertBufferPublishAllowed({ status: "approved" }, {
    channelId: "yt-1",
    videoUrl
  });
  const record = recordBufferQueuePost(job, {
    videoFingerprint: fingerprint,
    postId: "post-yt-1",
    channelId: "yt-1",
    channelName: "YouTube Shorts",
    platform: "youtube"
  });

  assert.equal(record.videoFingerprint, fingerprint);
  assert.equal("videoUrl" in record, false);
  assert.equal(job.bufferQueuedPosts.length, 1);
});

test("content changes clear the hosted media URL so a new render must be uploaded", () => {
  const job = { status: "approved", bufferVideoUrl: "https://cdn.example.com/old.mp4" };
  assert.equal(resetBufferApprovalIfContentChanged(job), true);
  assert.equal(job.status, "review");
  assert.equal("bufferVideoUrl" in job, false);
});


test("video-source edits invalidate saved local render and hosted media", () => {
  const job = { status:"approved", bufferVideoUrl:"https://cdn.example.com/old.mp4",
    renderedVideoFile:"antardrishti-job-1-final.mp4", renderedVideoMimeType:"video/mp4",
    renderedVideoSizeBytes:12345, renderedVideoSavedAt:"2026-11-18T10:00:00.000Z" };
  assert.equal(resetBufferApprovalIfContentChanged(job,{invalidateRenderedVideo:true}),true);
  assert.equal(job.status,"review");
  assert.equal("bufferVideoUrl" in job,false);
  assert.equal("renderedVideoFile" in job,false);
  assert.equal("renderedVideoMimeType" in job,false);
  assert.equal("renderedVideoSizeBytes" in job,false);
  assert.equal("renderedVideoSavedAt" in job,false);
});
test("social-copy edits can reset approval without deleting an unchanged render", () => {
  const job={status:"approved",renderedVideoFile:"antardrishti-job-1-final.mp4",renderedVideoMimeType:"video/mp4"};
  assert.equal(resetBufferApprovalIfContentChanged(job),true);
  assert.equal(job.status,"review");
  assert.equal(job.renderedVideoFile,"antardrishti-job-1-final.mp4");
});


test("daily posting limit is per channel and uses the channel calendar date", () => {
  const jobs = [{
    topic: "First reel",
    bufferQueuedPosts: [{
      postId: "post-1",
      channelId: "fb-1",
      channelName: "Facebook",
      dueAt: "2026-12-04T05:00:00.000Z",
      dailyLimitDate: "2026-12-04T05:00:00.000Z",
      queuedAt: "2026-12-03T12:00:00.000Z"
    }]
  }];
  assert.ok(findDailyChannelPostingConflict(jobs, {
    channelId: "fb-1",
    scheduledAt: "2026-12-04T12:00:00.000Z",
    timeZone: "Asia/Kolkata"
  }));
  assert.equal(findDailyChannelPostingConflict(jobs, {
    channelId: "ig-1",
    scheduledAt: "2026-12-04T12:00:00.000Z",
    timeZone: "Asia/Kolkata"
  }), null);
  assert.equal(findDailyChannelPostingConflict(jobs, {
    channelId: "fb-1",
    scheduledAt: "2026-12-05T12:00:00.000Z",
    timeZone: "Asia/Kolkata"
  }), null);
});


test("automatic schedule selects the next free local date for one channel", () => {
  const bufferPosts = [
    { id: "a", channelId: "ig-1", status: "scheduled", dueAt: "2026-12-04T04:30:00.000Z" },
    { id: "b", channelId: "ig-1", status: "sent", dueAt: "2026-12-05T04:30:00.000Z" },
    { id: "c", channelId: "fb-1", status: "scheduled", dueAt: "2026-12-04T04:30:00.000Z" }
  ];
  const result = findNextAvailableChannelSchedule({
    channelId: "ig-1",
    timeZone: "Asia/Kolkata",
    bufferPosts,
    now: "2026-12-03T04:00:00.000Z"
  });
  assert.equal(result.date, "2026-12-03");
  assert.equal(result.dueAt, "2026-12-03T04:30:00.000Z");
});

test("automatic schedule skips occupied dates and uses channel local time", () => {
  const result = findNextAvailableChannelSchedule({
    channelId: "ig-1",
    timeZone: "Asia/Kolkata",
    bufferPosts: [
      { id: "a", channelId: "ig-1", status: "scheduled", dueAt: "2026-12-03T04:30:00.000Z" },
      { id: "b", channelId: "ig-1", status: "scheduled", dueAt: "2026-12-04T04:30:00.000Z" }
    ],
    now: "2026-12-03T04:00:00.000Z"
  });
  assert.equal(result.date, "2026-12-05");
  assert.equal(result.dueAt, "2026-12-05T04:30:00.000Z");
});

test("automatic schedule conservatively treats unknown Buffer statuses with due dates as occupied", () => {
  const result = findNextAvailableChannelSchedule({
    channelId: "ig-1",
    timeZone: "Asia/Kolkata",
    bufferPosts: [
      { id: "a", channelId: "ig-1", status: "pending_approval", dueAt: "2026-12-03T04:30:00.000Z" },
      { id: "b", channelId: "ig-1", status: "publishing", dueAt: "2026-12-04T04:30:00.000Z" },
      { id: "c", channelId: "ig-1", status: "cancelled", dueAt: "2026-12-05T04:30:00.000Z" },
      { id: "d", channelId: "ig-1", status: "failed", dueAt: "2026-12-06T04:30:00.000Z" }
    ],
    now: "2026-12-03T04:00:00.000Z"
  });
  assert.equal(result.date, "2026-12-05");
});

test("automatic schedule ignores other channels and cancelled Buffer posts", () => {
  const result = findNextAvailableChannelSchedule({
    channelId: "ig-1",
    timeZone: "Asia/Kolkata",
    bufferPosts: [
      { id: "a", channelId: "fb-1", status: "scheduled", dueAt: "2026-12-03T04:30:00.000Z" },
      { id: "b", channelId: "ig-1", status: "cancelled", dueAt: "2026-12-03T04:30:00.000Z" }
    ],
    now: "2026-12-03T04:00:00.000Z"
  });
  assert.equal(result.date, "2026-12-03");
});
