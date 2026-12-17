import { detectMusicMood, listBackgroundMusicTracks } from "./background-music.js";

export const VOICE_PRESET_POOL = Object.freeze([
  {
    voiceMode: "female",
    femaleVoice: "Kore",
    maleVoice: "Orus",
    ttsStyleInstruction: "Speak in a calm, warm, meditative Indian Hindi narrator style with gentle pacing and clear articulation."
  },
  {
    voiceMode: "male",
    femaleVoice: "Kore",
    maleVoice: "Charon",
    ttsStyleInstruction: "Speak in a deep, thoughtful, grounded Indian Hindi narrator style with steady thoughtful cadence."
  },
  {
    voiceMode: "female",
    femaleVoice: "Aoede",
    maleVoice: "Orus",
    ttsStyleInstruction: "Speak in an expressive, bright, engaging Indian Hindi storytelling style with natural warmth."
  },
  {
    voiceMode: "duet",
    femaleVoice: "Leda",
    maleVoice: "Puck",
    ttsStyleInstruction: "Speak as a natural, lively two-speaker Indian Hindi conversation."
  },
  {
    voiceMode: "male",
    femaleVoice: "Gacrux",
    maleVoice: "Algieba",
    ttsStyleInstruction: "Speak in a smooth, reflective, philosophical Indian Hindi voice with calm pauses."
  },
  {
    voiceMode: "female",
    femaleVoice: "Zephyr",
    maleVoice: "Sadaltager",
    ttsStyleInstruction: "Speak in a crisp, insightful, inspiring Indian Hindi narrator voice with clear emphasis."
  }
]);

export const VIDEO_STYLE_IDS = Object.freeze([
  "clean-documentary",
  "cinematic-gold",
  "color-pop",
  "bold-creator"
]);

export const VISUAL_ATMOSPHERES = Object.freeze([
  "Warm golden-hour sunlight, soft amber highlights, authentic Indian warmth",
  "Misty early dawn, cool indigo and silver mist, peaceful open space",
  "Warm diya and indoor lamp glow, deep cozy shadows, intimate stillness",
  "Bright crisp morning daylight, clean natural textures, airy minimalism",
  "Deep twilight indigo sky, calm horizon glow, contemplative depth",
  "Soft earthy monochrome and terracotta palette, tactile organic feel"
]);

function stableHash(value) {
  let hash = 2166136261;
  for (const ch of String(value || "")) {
    hash ^= ch.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function pickDifferent(pool, seed, avoidValues = []) {
  if (!pool.length) return null;
  const avoidSet = new Set(avoidValues.filter(Boolean));
  const filtered = pool.filter(item => !avoidSet.has(item));
  const activePool = filtered.length ? filtered : pool;
  return activePool[stableHash(seed) % activePool.length];
}

/**
 * Choose varied voice, music, video theme, and visual atmosphere settings for Smart Auto mode.
 */
export function selectAutoCreativePreset({
  jobId = "",
  topic = "",
  currentJob = null,
  existingJobs = [],
  salt = "",
  assetsMusicDir
} = {}) {
  const recentJobs = (Array.isArray(existingJobs) ? existingJobs : [])
    .filter(item => item && item.id !== jobId)
    .slice(0, 3);
  const lastJob = recentJobs[0] || null;
  const avoidVoices = [
    currentJob ? currentJob.voiceMode + ":" + currentJob.femaleVoice + ":" + currentJob.maleVoice : "",
    lastJob ? lastJob.voiceMode + ":" + lastJob.femaleVoice + ":" + lastJob.maleVoice : ""
  ];

  const seed = String(jobId || topic || "antardrishti") + ":" + String(salt || existingJobs.length);
  const voiceKeys = VOICE_PRESET_POOL.map(p => p.voiceMode + ":" + p.femaleVoice + ":" + p.maleVoice);
  const pickedVoiceKey = pickDifferent(voiceKeys, seed + ":voice", avoidVoices);
  const voicePreset = VOICE_PRESET_POOL[Math.max(0, voiceKeys.indexOf(pickedVoiceKey))];

  const videoStyleId = pickDifferent(
    VIDEO_STYLE_IDS,
    seed + ":style",
    [currentJob?.videoStyleId, lastJob?.videoStyleId]
  );

  const tracks = listBackgroundMusicTracks(assetsMusicDir);
  const mood = detectMusicMood("", topic, []);
  const moodTracks = tracks.filter(t => t.source === "file" || t.mood === mood);
  const trackPool = (moodTracks.length >= 2 ? moodTracks : tracks).map(t => t.id);
  const musicTrackId = pickDifferent(trackPool, seed + ":music", [currentJob?.musicTrackId, lastJob?.musicTrackId]);

  const visualAtmosphere = pickDifferent(
    VISUAL_ATMOSPHERES,
    seed + ":atmo",
    [currentJob?.visualAtmosphere, lastJob?.visualAtmosphere]
  );

  return {
    voiceProvider: "gemini",
    voiceMode: voicePreset.voiceMode,
    femaleVoice: voicePreset.femaleVoice,
    maleVoice: voicePreset.maleVoice,
    ttsStyleInstruction: voicePreset.ttsStyleInstruction,
    musicTrackId: musicTrackId || "bansuri-dawn",
    musicVolume: 0.32,
    videoStyleId: videoStyleId || "clean-documentary",
    visualAtmosphere
  };
}
