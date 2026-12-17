import test from "node:test";
import assert from "node:assert/strict";
import { createBackgroundMusicWav, getBackgroundMusicProfile, listBackgroundMusicTracks } from "../src/background-music.js";
import { selectAutoCreativePreset } from "../src/auto-variety.js";
import { inspectWav } from "../src/voice-studio-api.js";

test("background music synthesizes audible normalized WAV tracks with distinct profiles", () => {
  const tracks = listBackgroundMusicTracks();
  assert.ok(tracks.length >= 7);

  const dawn = getBackgroundMusicProfile("सुबह का ध्यान", "meditation", [], { trackId: "bansuri-dawn", seed: "j1" });
  const science = getBackgroundMusicProfile("Brain focus", "science", [], { trackId: "focus-science", seed: "j2" });
  assert.notEqual(dawn.id, science.id);

  const wav = createBackgroundMusicWav(6, dawn);
  const info = inspectWav(wav);
  assert.equal(info.sampleRate, 24000);
  assert.ok(Math.abs(info.durationSec - 6) < 0.05);

  // Confirm signal peak is comfortably audible (~0.45 to 0.85 normalized full-scale)
  let maxSample = 0;
  for (let offset = 44; offset < wav.length; offset += 2) {
    const abs = Math.abs(wav.readInt16LE(offset)) / 32768;
    if (abs > maxSample) maxSample = abs;
  }
  assert.ok(maxSample >= 0.45 && maxSample <= 0.92, "expected audible peak 0.45..0.92, got " + maxSample);
});

test("selectAutoCreativePreset avoids repeating previous job voice, music, and visual style", () => {
  const first = selectAutoCreativePreset({
    jobId: "job-101",
    topic: "मन की शांति",
    existingJobs: []
  });
  const second = selectAutoCreativePreset({
    jobId: "job-102",
    topic: "मन की शांति और ध्यान",
    existingJobs: [{ id: "job-101", ...first }]
  });

  assert.ok(first.voiceMode);
  assert.ok(first.musicTrackId);
  assert.ok(first.videoStyleId);
  assert.ok(first.visualAtmosphere);
  assert.notEqual(second.videoStyleId, first.videoStyleId);
  assert.notEqual(second.musicTrackId, first.musicTrackId);
  assert.notEqual(
    second.voiceMode + ":" + second.femaleVoice + ":" + second.maleVoice,
    first.voiceMode + ":" + first.femaleVoice + ":" + first.maleVoice
  );
});
