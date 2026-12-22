import test from "node:test";
import assert from "node:assert/strict";
import { resolveYouTubePublishingStatus } from "../src/publishing-status.js";

test("unapproved or unrendered jobs are not shown as awaiting YouTube schedule", () => {
  assert.equal(resolveYouTubePublishingStatus({ status: "brief_created" }).status, "Not Ready");
  assert.equal(resolveYouTubePublishingStatus({ status: "review", renderedVideoFile: "video.mp4" }).status, "Not Ready");
  assert.equal(resolveYouTubePublishingStatus({ status: "approved" }).status, "Not Ready");
});

test("approved rendered jobs without a saved YouTube record await scheduling", () => {
  assert.deepEqual(
    resolveYouTubePublishingStatus({ status: "approved", renderedVideoFile: "video.mp4" }),
    { status: "Awaiting Schedule", videoId: null, publishAt: null }
  );
  assert.equal(resolveYouTubePublishingStatus({ status: "exported", renderedVideoFile: "video.mp4" }).status, "Awaiting Schedule");
});

test("saved publishing state is retained when no matching channel video is found", () => {
  assert.deepEqual(
    resolveYouTubePublishingStatus({ status: "exported", renderedVideoFile: "video.mp4", youtubePublishing: { status: "Scheduled", videoId: "yt123", publishAt: "2026-12-25T04:30:00.000Z" } }),
    { status: "Scheduled", videoId: "yt123", publishAt: "2026-12-25T04:30:00.000Z" }
  );
});

test("matched public or unlisted YouTube video is reported as Published", () => {
  assert.equal(resolveYouTubePublishingStatus({ status: "approved" }, { id: "yt123", privacyStatus: "public" }).status, "Published");
  assert.equal(resolveYouTubePublishingStatus({ status: "approved" }, { id: "yt124", privacyStatus: "unlisted" }).status, "Published");
});

test("matched private video with publishAt is reported as Scheduled", () => {
  const result = resolveYouTubePublishingStatus({}, { id: "yt125", privacyStatus: "private", publishAt: "2026-12-26T04:30:00.000Z" });
  assert.equal(result.status, "Scheduled");
  assert.equal(result.videoId, "yt125");
});
