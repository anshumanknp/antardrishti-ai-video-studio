import test from "node:test";
import assert from "node:assert/strict";
import { createBackgroundMusicWav, getBackgroundMusicProfile } from "../src/background-music.js";

test("background music profile follows the title and scene theme", () => {
  assert.equal(getBackgroundMusicProfile("ॐ का उच्चारण", "", []).mood, "spiritual");
  assert.equal(getBackgroundMusicProfile("क्वांटम भौतिकी", "", []).mood, "science");
  assert.equal(getBackgroundMusicProfile("एक अनसुलझा रहस्य", "", []).mood, "mystery");
  assert.equal(getBackgroundMusicProfile("आत्मविश्वास और सफलता", "", []).mood, "uplifting");
  assert.equal(getBackgroundMusicProfile("सामान्य जानकारी", "", []).mood, "neutral");
  assert.ok(getBackgroundMusicProfile("ॐ का उच्चारण", "", []).id);
});

test("background music WAV has valid PCM metadata and requested duration", () => {
  const profile = getBackgroundMusicProfile("ध्यान और श्वास", "", []);
  const wav = createBackgroundMusicWav(3, profile);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.length, 44 + 3 * 24000 * 2);
});
