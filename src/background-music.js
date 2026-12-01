const SAMPLE_RATE = 24000;

const PROFILES = {
  spiritual: {
    id: "spiritual",
    label: "Calm spiritual ambient",
    bpm: 58,
    chords: [[110, 130.81, 164.81], [98, 123.47, 146.83], [87.31, 110, 130.81], [98, 123.47, 146.83]]
  },
  science: {
    id: "science",
    label: "Thoughtful science ambient",
    bpm: 72,
    chords: [[130.81, 164.81, 196], [110, 146.83, 174.61], [123.47, 155.56, 185], [98, 130.81, 164.81]]
  },
  mystery: {
    id: "mystery",
    label: "Soft cinematic mystery",
    bpm: 64,
    chords: [[110, 130.81, 164.81], [116.54, 138.59, 174.61], [98, 116.54, 146.83], [103.83, 123.47, 155.56]]
  },
  uplifting: {
    id: "uplifting",
    label: "Gentle uplifting instrumental",
    bpm: 76,
    chords: [[130.81, 164.81, 196], [146.83, 185, 220], [110, 146.83, 174.61], [123.47, 155.56, 196]]
  },
  neutral: {
    id: "neutral",
    label: "Neutral educational ambient",
    bpm: 68,
    chords: [[123.47, 146.83, 185], [110, 138.59, 164.81], [130.81, 155.56, 196], [110, 130.81, 164.81]]
  }
};

export function getBackgroundMusicProfile(title = "", topic = "", scenes = []) {
  const text = [title, topic, ...scenes.flatMap(scene => [scene?.dialogue, scene?.visual_direction])]
    .filter(Boolean).join(" ").toLocaleLowerCase("hi");
  let id = "neutral";
  const words = text.split(/[^\p{L}\p{M}]+/u);
  if (/ॐ|आध्यात्म|मंत्र|ध्यान|मेडिटेशन|प्राणायाम|चक्र|साधना|spiritual|meditat|mantra|breath|yoga/u.test(text) || words.includes("श्वास")) id = "spiritual";
  else if (/रहस्य|अनसुलझा|डर|रोमांच|कहानी|इतिहास|mystery|secret|mysterious|story|ancient/.test(text)) id = "mystery";
  else if (/विज्ञान|क्वांटम|भौतिक|मस्तिष्क|न्यूरो|अंतरिक्ष|तकनीक|science|quantum|physics|brain|neuron|space|technology/.test(text)) id = "science";
  else if (/प्रेरणा|सफलता|आत्मविश्वास|लक्ष्य|उम्मीद|प्रेरित|motivat|success|confidence|inspire|goal/.test(text)) id = "uplifting";
  return { ...PROFILES[id] };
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

export function createBackgroundMusicWav(durationSec, profile) {
  const duration = Math.max(1, Math.min(600, Number(durationSec) || 30));
  const sampleCount = Math.ceil(duration * SAMPLE_RATE);
  const output = Buffer.alloc(44 + sampleCount * 2);
  writeWavHeader(output, sampleCount * 2);
  const chords = Array.isArray(profile?.chords) && profile.chords.length ? profile.chords : PROFILES.neutral.chords;
  const beatSeconds = 60 / Math.max(40, Math.min(100, Number(profile?.bpm) || 68));
  const chordSeconds = beatSeconds * 4;
  const fadeIn = Math.min(3, duration * 0.18);
  const fadeOut = Math.min(4, duration * 0.22);

  let peak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const t = i / SAMPLE_RATE;
    const chordIndex = Math.floor(t / chordSeconds) % chords.length;
    const chord = chords[chordIndex];
    const chordPosition = (t % chordSeconds) / chordSeconds;
    const chordFade = Math.min(1, chordPosition * 5, (1 - chordPosition) * 5);
    const edgeFade = Math.min(1, t / fadeIn, (duration - t) / fadeOut);
    const swell = 0.82 + 0.18 * Math.sin(2 * Math.PI * t / 11);
    let sample = 0;
    for (let n = 0; n < chord.length; n++) {
      const frequency = chord[n];
      const phase = 2 * Math.PI * frequency * t;
      sample += Math.sin(phase) * 0.38;
      sample += Math.sin(phase * 2 + n * 0.3) * 0.07;
      sample += Math.sin(phase * 0.5) * 0.12;
    }
    const value = Math.max(-0.9, Math.min(0.9, sample / chord.length * chordFade * edgeFade * swell * 0.42));
    const pcm = Math.round(value * 32767);
    output.writeInt16LE(pcm, 44 + i * 2);
    peak = Math.max(peak, Math.abs(pcm));
  }

  // Normalize the generated bed to a safe peak without hard clipping.
  // Final mix gain is applied separately so narration remains dominant.
  const targetPeak = Math.round(32767 * 0.62);
  if (peak > 0) {
    const gain = targetPeak / peak;
    for (let offset = 44; offset < output.length; offset += 2) {
      const normalized = Math.max(-targetPeak, Math.min(targetPeak, Math.round(output.readInt16LE(offset) * gain)));
      output.writeInt16LE(normalized, offset);
    }
  }
  return output;
}
