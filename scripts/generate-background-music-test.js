import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBackgroundMusicWav, getBackgroundMusicProfile } from "../src/background-music.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = path.join(root, "outputs");
fs.mkdirSync(outputDir, { recursive: true });

const durationSec = 20;
const profile = getBackgroundMusicProfile("Antardrishti background music test", "neutral educational ambient", []);
const wav = createBackgroundMusicWav(durationSec, profile);

let peak = 0;
let sumSquares = 0;
let count = 0;
for (let offset = 44; offset + 1 < wav.length; offset += 2) {
  const sample = wav.readInt16LE(offset) / 32768;
  peak = Math.max(peak, Math.abs(sample));
  sumSquares += sample * sample;
  count++;
}
const rms = Math.sqrt(sumSquares / Math.max(1, count));
const output = path.join(outputDir, "background-music-test.wav");
fs.writeFileSync(output, wav);

console.log("Background music standalone test created.");
console.log("Profile:", profile.label);
console.log("Duration:", durationSec, "seconds");
console.log("Peak level:", (peak * 100).toFixed(1) + "%");
console.log("RMS level:", (rms * 100).toFixed(1) + "%");
console.log("File:", output);
console.log("Open this WAV file directly. It contains no narration and does not use the video renderer.");
