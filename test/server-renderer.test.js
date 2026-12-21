import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildServerRenderPlan, escapeFilterValue, getVideoStyle } from "../src/server-renderer.js";

function temporaryOutput(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "antardrishti-render-plan-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function basicJob(overrides = {}) {
  return {
    id: "job-123",
    topic: "मन की शांति",
    duration: 15,
    scriptData: {
      title: "मन को शांत कैसे करें",
      hook: "कुछ पल खुद के लिए निकालें",
      cta: "ऐसी और जानकारी के लिए जुड़ें",
      scenes: [
        { duration_sec: 5, subtitle: "अपने विचारों को समझें", subtitle_segments: ["पहला विचार", "दूसरा विचार"], dialogue: "विचारों को देखें" },
        { duration_sec: 5, subtitle: "धीरे से साँस लें", subtitle_segments: ["धीरे से साँस लें"], dialogue: "साँस पर ध्यान दें" },
        { duration_sec: 5, subtitle: "खुद को समय दें", subtitle_segments: ["खुद को समय दें"], dialogue: "खुद को समय दें" }
      ]
    },
    sceneImages: [],
    voiceFile: "",
    ...overrides
  };
}

test("render plan makes intro, planned shots and outro", t => {
  const plan = buildServerRenderPlan(basicJob(), temporaryOutput(t));
  assert.equal(plan.slides[0].type, "intro");
  assert.equal(plan.slides.at(-1).type, "outro");
  assert.equal(plan.slides.filter(slide => slide.type === "scene").length, 5);
  assert.equal(plan.totalDuration, 15);
});

test("render plan distributes scene duration and subtitle timing across shots", t => {
  const plan = buildServerRenderPlan(basicJob(), temporaryOutput(t));
  const sceneSlides = plan.slides.filter(slide => slide.type === "scene");
  assert.ok(Math.abs(sceneSlides.reduce((sum, slide) => sum + slide.duration, 0) - (15 - 2.4)) < 0.001);
  assert.ok(plan.subtitleCues.length >= 3);
  assert.ok(plan.subtitleCues.every(cue => cue.start < cue.end));
  assert.ok(plan.subtitleCues[0].start >= plan.introDuration);
});

test("render plan rejects a missing or malformed script", t => {
  assert.throws(() => buildServerRenderPlan({ id: "job-1" }, temporaryOutput(t)), /valid Hindi video script/);
  assert.throws(() => buildServerRenderPlan(basicJob({ id: "../outside" }), temporaryOutput(t)), /valid video job/);
});

test("render plan uses actual saved WAV duration when available", t => {
  const outputDir = temporaryOutput(t);
  const wavPath = path.join(outputDir, "job-123.wav");
  const pcmBytes = 24000 * 2 * 6;
  const wav = Buffer.alloc(44 + pcmBytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + pcmBytes, 4);
  wav.write("WAVE", 8);
  wav.writeUInt32LE(24000, 24);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt16LE(16, 34);
  fs.writeFileSync(wavPath, wav);
  const plan = buildServerRenderPlan(basicJob({ voiceFile: "/outputs/job-123.wav" }), outputDir);
  assert.equal(plan.voicePath, wavPath);
  assert.equal(plan.totalDuration, 6.15);
});


test("FFmpeg filter paths normalize Windows separators and escape drive colons", () => {
  assert.equal(
    escapeFilterValue("C:\\Users\\anshu\\AppData\\Local\\Antardrishti\\fonts\\NotoSansDevanagari-Regular.ttf"),
    "C\\:/Users/anshu/AppData/Local/Antardrishti/fonts/NotoSansDevanagari-Regular.ttf"
  );
});

test("FFmpeg filter paths keep POSIX paths and escape filter delimiters", () => {
  assert.equal(
    escapeFilterValue("/tmp/render,part[1]/font.ttf"),
    "/tmp/render\\,part\\[1\\]/font.ttf"
  );
});

test("video style selection is stable per job and rotates across jobs", () => {
  const first = getVideoStyle("job-style-a");
  assert.equal(getVideoStyle("job-style-a").id, first.id);
  const ids = new Set(Array.from({ length: 40 }, (_, index) => getVideoStyle("style-job-" + index).id));
  assert.equal(ids.size, 4);
  assert.ok(first.captionSize >= 50);
  assert.ok(first.musicVolume >= 0.16);
});

test("render plan accepts 20 and 25 second reel presets", t => {
  for (const duration of [20, 25]) {
    const plan = buildServerRenderPlan(basicJob({ duration }), temporaryOutput(t));
    assert.equal(plan.totalDuration, duration);
    assert.ok(plan.videoStyle.id);
  }
});

test("render plan supports 44.1kHz stereo VoiceStudio WAVs and ignores whitespace in caption weighting", t => {
  const outputDir = temporaryOutput(t);
  const wavPath = path.join(outputDir, "voicestudio-44k.wav");
  const sampleRate = 44100;
  const channels = 2;
  const bits = 16;
  const durationSec = 8;
  const dataBytes = sampleRate * channels * (bits / 8) * durationSec;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write("WAVE", 8);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * channels * (bits / 8), 28);
  wav.writeUInt16LE(channels * (bits / 8), 32);
  wav.writeUInt16LE(bits, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(dataBytes, 40);
  fs.writeFileSync(wavPath, wav);

  const plan = buildServerRenderPlan(basicJob({
    voiceFile: "/outputs/voicestudio-44k.wav",
    scriptData: {
      title: "मन",
      hook: "रोकें",
      cta: "जुड़ें",
      scenes: [
        { duration_sec: 5, subtitle: "स", subtitle_segments: ["अ     ब", "कख"], dialogue: "अ ब कख" },
        { duration_sec: 5, subtitle: "द", subtitle_segments: ["ग घ"], dialogue: "ग घ" },
        { duration_sec: 5, subtitle: "न", subtitle_segments: ["च छ"], dialogue: "च छ" }
      ]
    }
  }), outputDir);
  assert.equal(plan.totalDuration, 8.15);
  const firstDur = plan.subtitleCues[0].end - plan.subtitleCues[0].start;
  const secondDur = plan.subtitleCues[1].end - plan.subtitleCues[1].start;
  assert.ok(Math.abs(firstDur - secondDur) < 0.001);
});
