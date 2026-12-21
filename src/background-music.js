import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MUSIC_ASSETS_DIR = path.resolve(__dirname, "..", "assets", "music");
const SAMPLE_RATE = 24000;

export const BUILTIN_MUSIC_PROFILES = Object.freeze([
  {
    id: "bansuri-dawn",
    label: "Morning Flute & Pad (भोर ध्यान)",
    mood: "spiritual",
    bpm: 64,
    instrument: "flute-pad",
    chords: [
      [220.0, 277.18, 329.63],
      [196.0, 246.94, 293.66],
      [174.61, 220.0, 261.63],
      [196.0, 246.94, 329.63]
    ],
    melody: [440.0, 554.37, 659.25, 554.37, 493.88, 440.0, 392.0, 440.0]
  },
  {
    id: "cosmic-mind",
    label: "Deep Cosmic Pulse (अंतर्दृष्टि स्पेस)",
    mood: "spiritual",
    bpm: 68,
    instrument: "bell-pad",
    chords: [
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [196.0, 246.94, 293.66],
      [164.81, 196.0, 246.94]
    ],
    melody: [523.25, 659.25, 587.33, 523.25, 440.0, 523.25, 493.88, 392.0]
  },
  {
    id: "calm-sitar-plucks",
    label: "Gentle Strings & Plucks (शांत तार)",
    mood: "neutral",
    bpm: 72,
    instrument: "pluck-pad",
    chords: [
      [261.63, 329.63, 392.0],
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [196.0, 246.94, 293.66]
    ],
    melody: [523.25, 440.0, 392.0, 440.0, 523.25, 587.33, 523.25, 392.0]
  },
  {
    id: "focus-science",
    label: "Modern Focus Rhythm (विचार प्रवाह)",
    mood: "science",
    bpm: 80,
    instrument: "marimba-pad",
    chords: [
      [246.94, 293.66, 369.99],
      [220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66],
      [220.0, 277.18, 329.63]
    ],
    melody: [493.88, 587.33, 659.25, 587.33, 440.0, 493.88, 587.33, 440.0]
  },
  {
    id: "mystery-shadows",
    label: "Cinematic Mystery (गहरा रहस्य)",
    mood: "mystery",
    bpm: 66,
    instrument: "shimmer-pad",
    chords: [
      [220.0, 261.63, 329.63],
      [233.08, 293.66, 349.23],
      [196.0, 233.08, 293.66],
      [207.65, 261.63, 311.13]
    ],
    melody: [440.0, 523.25, 466.16, 440.0, 392.0, 440.0, 466.16, 349.23]
  },
  {
    id: "sunrise-hope",
    label: "Uplifting Sunrise (नई ऊर्जा)",
    mood: "uplifting",
    bpm: 82,
    instrument: "bright-pluck",
    chords: [
      [261.63, 329.63, 392.0],
      [293.66, 369.99, 440.0],
      [220.0, 293.66, 349.23],
      [246.94, 311.13, 392.0]
    ],
    melody: [523.25, 587.33, 659.25, 783.99, 659.25, 587.33, 523.25, 587.33]
  },
  {
    id: "minimal-breath",
    label: "Soft Breath Meditation (गहरी साँस)",
    mood: "spiritual",
    bpm: 60,
    instrument: "warm-bell",
    chords: [
      [246.94, 293.66, 369.99],
      [220.0, 277.18, 329.63],
      [261.63, 329.63, 392.0],
      [220.0, 261.63, 329.63]
    ],
    melody: [440.0, 493.88, 554.37, 493.88, 440.0, 392.0, 440.0, 329.63]
  }
]);

const PROFILE_BY_ID = new Map(BUILTIN_MUSIC_PROFILES.map(profile => [profile.id, profile]));

function stableHash(value) {
  let hash = 2166136261;
  for (const ch of String(value || "")) {
    hash ^= ch.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * List available built-in and optional custom audio files from assets/music.
 */
export function listBackgroundMusicTracks(assetsMusicDir = DEFAULT_MUSIC_ASSETS_DIR) {
  const builtin = BUILTIN_MUSIC_PROFILES.map(profile => ({
    id: profile.id,
    label: profile.label,
    mood: profile.mood,
    bpm: profile.bpm,
    source: "builtin"
  }));

  const custom = [];
  if (assetsMusicDir && fs.existsSync(assetsMusicDir)) {
    try {
      const files = fs.readdirSync(assetsMusicDir, { withFileTypes: true })
        .filter(entry => entry.isFile() && /\.(mp3|wav|m4a)$/i.test(entry.name))
        .sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of files) {
        const cleanTitle = entry.name.replace(/\.(mp3|wav|m4a)$/i, "").replace(/[-_]+/g, " ").trim();
        custom.push({
          id: "file:" + entry.name,
          label: "Custom Track · " + cleanTitle,
          mood: "custom",
          bpm: 0,
          source: "file",
          filePath: path.join(assetsMusicDir, entry.name)
        });
      }
    } catch {
      // Ignore unreadable optional music directory cleanly.
    }
  }
  return [...custom, ...builtin];
}

/**
 * Resolve mood category from script/topic text.
 */
export function detectMusicMood(title = "", topic = "", scenes = []) {
  const text = [title, topic, ...scenes.flatMap(scene => [scene?.dialogue, scene?.visual_direction])]
    .filter(Boolean).join(" ").toLocaleLowerCase("hi");
  const words = text.split(/[^\p{L}\p{M}]+/u);
  if (/ॐ|आध्यात्म|मंत्र|ध्यान|मेडिटेशन|प्राणायाम|चक्र|साधना|spiritual|meditat|mantra|breath|yoga/u.test(text) || words.includes("श्वास")) {
    return "spiritual";
  }
  if (/रहस्य|अनसुलझा|डर|रोमांच|कहानी|इतिहास|mystery|secret|mysterious|story|ancient/.test(text)) {
    return "mystery";
  }
  if (/विज्ञान|क्वांटम|भौतिक|मस्तिष्क|न्यूरो|अंतरिक्ष|तकनीक|science|quantum|physics|brain|neuron|space|technology/.test(text)) {
    return "science";
  }
  if (/प्रेरणा|सफलता|आत्मविश्वास|लक्ष्य|उम्मीद|प्रेरित|motivat|success|confidence|inspire|goal/.test(text)) {
    return "uplifting";
  }
  return "neutral";
}

/**
 * Select a varied background music profile by explicit track ID or deterministic topic + job seed.
 */
export function getBackgroundMusicProfile(
  title = "",
  topic = "",
  scenes = [],
  { trackId = "auto", seed = "", assetsMusicDir = DEFAULT_MUSIC_ASSETS_DIR } = {}
) {
  const requested = String(trackId || "").trim();
  if (requested && requested !== "auto") {
    if (requested.startsWith("file:")) {
      const targetName = path.basename(requested.slice(5));
      const fullPath = assetsMusicDir ? path.join(assetsMusicDir, targetName) : "";
      if (fullPath && fs.existsSync(fullPath)) {
        return {
          id: "file:" + targetName,
          label: "Custom Track · " + targetName.replace(/\.(mp3|wav|m4a)$/i, ""),
          mood: "custom",
          bpm: 72,
          customFilePath: fullPath,
          chords: BUILTIN_MUSIC_PROFILES[0].chords,
          melody: BUILTIN_MUSIC_PROFILES[0].melody
        };
      }
    }
    const matched = PROFILE_BY_ID.get(requested);
    if (matched) return { ...matched, seed };
  }

  const mood = detectMusicMood(title, topic, scenes);
  const allTracks = listBackgroundMusicTracks(assetsMusicDir);
  const customFiles = allTracks.filter(item => item.source === "file");
  if (customFiles.length > 0 && seed) {
    const customPick = customFiles[stableHash(seed + ":custom") % customFiles.length];
    return {
      id: customPick.id,
      label: customPick.label,
      mood: "custom",
      bpm: 72,
      customFilePath: customPick.filePath,
      chords: BUILTIN_MUSIC_PROFILES[0].chords,
      melody: BUILTIN_MUSIC_PROFILES[0].melody
    };
  }

  const moodPool = BUILTIN_MUSIC_PROFILES.filter(p => p.mood === mood);
  const candidatePool = moodPool.length ? moodPool : BUILTIN_MUSIC_PROFILES;
  const pickIndex = stableHash((seed || title || topic || "default") + ":" + mood) % candidatePool.length;
  return { ...candidatePool[pickIndex], seed };
}

function writeWavHeader(buffer, dataBytes) {
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataBytes, 40);
}

/**
 * Synthesize an audible, warm, melodic ambient WAV track with peak normalization (~0.68).
 */
export function createBackgroundMusicWav(durationSec, profile) {
  const duration = Math.max(1, Math.min(600, Number(durationSec) || 30));
  const sampleCount = Math.ceil(duration * SAMPLE_RATE);
  const floatSamples = new Float32Array(sampleCount);
  const output = Buffer.alloc(44 + sampleCount * 2);
  writeWavHeader(output, sampleCount * 2);

  const chords = Array.isArray(profile?.chords) && profile.chords.length
    ? profile.chords
    : BUILTIN_MUSIC_PROFILES[0].chords;
  const melody = Array.isArray(profile?.melody) && profile.melody.length
    ? profile.melody
    : BUILTIN_MUSIC_PROFILES[0].melody;
  const bpm = Math.max(50, Math.min(100, Number(profile?.bpm) || 68));
  const beatSeconds = 60 / bpm;
  const chordSeconds = beatSeconds * 4;
  const noteSeconds = beatSeconds;
  const fadeIn = Math.min(2.2, duration * 0.15);
  const fadeOut = Math.min(3.0, duration * 0.2);
  const phaseOffset = (stableHash(profile?.seed || profile?.id || "") % 17) * 0.19;

  let peak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const t = i / SAMPLE_RATE;
    const chordIndex = Math.floor(t / chordSeconds) % chords.length;
    const chord = chords[chordIndex];
    const chordPosition = (t % chordSeconds) / chordSeconds;
    const chordFade = Math.min(1, chordPosition * 6, (1 - chordPosition) * 5);
    const edgeFade = Math.max(0, Math.min(1, t / fadeIn, (duration - t) / fadeOut));
    const swell = 0.85 + 0.15 * Math.sin(2 * Math.PI * t / 9 + phaseOffset);

    let pad = 0;
    for (let n = 0; n < chord.length; n++) {
      const freq = chord[n];
      const phase = 2 * Math.PI * freq * t + phaseOffset * n;
      pad += Math.sin(phase) * 0.42;
      pad += Math.sin(phase * 2 + 0.4) * 0.14;
      pad += Math.sin(phase * 0.5) * 0.18;
    }
    pad = (pad / chord.length) * chordFade * swell;

    // Add gentle plucked / flute-like melodic shimmer in audible 330-784 Hz range
    const noteStep = Math.floor(t / noteSeconds);
    const noteTime = t - noteStep * noteSeconds;
    const noteFreq = melody[noteStep % melody.length];
    const pluckEnv = Math.min(1, noteTime / 0.035) * Math.exp(-noteTime * (profile?.instrument === "flute-pad" ? 1.8 : 3.4));
    const notePhase = 2 * Math.PI * noteFreq * t;
    const melodyVoice = (Math.sin(notePhase) * 0.65 + Math.sin(notePhase * 2) * 0.18 + Math.sin(notePhase * 3) * 0.05) * pluckEnv * 0.34;

    const mixed = (pad * 0.66 + melodyVoice) * edgeFade;
    floatSamples[i] = mixed;
    const abs = Math.abs(mixed);
    if (abs > peak) peak = abs;
  }

  // Normalize to ~0.68 peak so FFmpeg mixing at musicVolume (~0.30) sits clearly beneath voice
  const gain = peak > 0.0001 ? Math.min(2.5, 0.68 / peak) : 1;
  for (let i = 0; i < sampleCount; i++) {
    const clamped = Math.max(-0.92, Math.min(0.92, floatSamples[i] * gain));
    output.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return output;
}
