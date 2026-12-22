import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInstagramPublishingQueue } from "../src/instagram-publishing-queue.js";

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "antardrishti-ig-queue-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let now = Date.parse("2026-12-22T08:00:00.000Z");
  return { queue: createInstagramPublishingQueue(path.join(dir, "instagram-queue.json"), { now: () => now }), setNow: value => { now = Date.parse(value); } };
}

test("persists a future Instagram schedule and prevents duplicate active schedules per job", t => {
  const { queue } = setup(t);
  const input = { jobId: "job-1", scheduledAt: "2026-12-22T09:00:00.000Z", videoUrl: "https://cdn.example.com/reel.mp4", caption: "हिंदी caption" };
  const first = queue.enqueue(input);
  const second = queue.enqueue(input);
  assert.equal(first.alreadyExists, false);
  assert.equal(second.alreadyExists, true);
  assert.equal(queue.list().length, 1);
  assert.equal(queue.list()[0].status, "Scheduled");
});

test("rejects past schedules and timestamps without an explicit timezone", t => {
  const { queue } = setup(t);
  assert.throws(() => queue.enqueue({ jobId: "a", scheduledAt: "2026-12-22T07:00:00", videoUrl: "https://cdn.example.com/a.mp4", caption: "x" }), /explicit timezone/);
  assert.throws(() => queue.enqueue({ jobId: "a", scheduledAt: "2026-12-22T07:00:00.000Z", videoUrl: "https://cdn.example.com/a.mp4", caption: "x" }), /future/);
});

test("claims only due items and marks a claimed item Processing", t => {
  const { queue, setNow } = setup(t);
  const { item } = queue.enqueue({ jobId: "job-1", scheduledAt: "2026-12-22T09:00:00.000Z", videoUrl: "https://cdn.example.com/reel.mp4", caption: "caption" });
  assert.equal(queue.claimDue(), null);
  setNow("2026-12-22T09:00:00.000Z");
  const claimed = queue.claimDue();
  assert.equal(claimed.id, item.id);
  assert.equal(claimed.status, "Processing");
  assert.equal(claimed.attempts, 1);
  assert.equal(queue.claimDue(), null);
});

test("recovers interrupted processing as NeedsVerification without auto-retrying", t => {
  const { queue, setNow } = setup(t);
  const { item } = queue.enqueue({ jobId: "job-1", scheduledAt: "2026-12-22T09:00:00.000Z", videoUrl: "https://cdn.example.com/reel.mp4", caption: "caption" });
  setNow("2026-12-22T09:00:00.000Z");
  queue.claimDue();
  assert.equal(queue.recoverInterrupted(), 1);
  assert.equal(queue.list()[0].status, "NeedsVerification");
  assert.equal(queue.claimDue(), null);
});
