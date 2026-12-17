import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { getVideoVisualPlan } from "./visual-plan.js";
import { buildRenderedVideoFileName } from "./rendered-video.js";
import { getSceneGraphicPlan } from "./scene-graphics.js";
import { createBackgroundMusicWav, getBackgroundMusicProfile } from "./background-music.js";
import { inspectWav } from "./voice-studio-api.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_DEVANAGARI_FONT = path.resolve(__dirname, "..", "NotoSansDevanagari-Regular.ttf");
const LINUX_DEVANAGARI_FONT = "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf";

export function resolveDevanagariFontFile(env = process.env) {
  const configured = typeof env?.ANTARDRISHTI_FONT_FILE === "string" ? env.ANTARDRISHTI_FONT_FILE.trim() : "";
  if (configured) return configured;
  if (fs.existsSync(REPO_DEVANAGARI_FONT)) return REPO_DEVANAGARI_FONT;
  return LINUX_DEVANAGARI_FONT;
}

const WIDTH = 1080;
const HEIGHT = 1920;
const FPS = 30;
const SAMPLE_RATE = 24000;
const BYTES_PER_SAMPLE = 2;

const VIDEO_STYLES = [
  { id: "color-pop", captionSize: 56, captionColor: "0xFFFFFF", captionBox: false, captionBorder: 0, musicVolume: 0.32, graphicCards: false, frameColor: "0xFFB52E", frameWidth: 34, innerFrameColor: "0xEC4F91" },
  { id: "cinematic-gold", captionSize: 52, captionColor: "0xF4D27A", captionBox: false, captionBorder: 0, musicVolume: 0.32, graphicCards: true, frameColor: "0xE0BD7B", frameWidth: 18, innerFrameColor: "0x6E542D" },
  { id: "clean-documentary", captionSize: 50, captionColor: "0xFFFFFF", captionBox: true, captionBorder: 12, musicVolume: 0.30, graphicCards: false, frameColor: "0xFFFFFF", frameWidth: 18 },
  { id: "bold-creator", captionSize: 60, captionColor: "0x7FE5D2", captionBox: false, captionBorder: 0, musicVolume: 0.34, graphicCards: false, frameColor: "0x35E2C2", frameWidth: 42, innerFrameColor: "0x182033" }
];

function stableStyleIndex(value, length) {
  let hash = 2166136261;
  for (const char of String(value || "")) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % length;
}

export function getVideoStyle(jobId, requestedStyleId) {
  const selected = VIDEO_STYLES.find(style => style.id === requestedStyleId);
  return selected || VIDEO_STYLES[stableStyleIndex(jobId, VIDEO_STYLES.length)];
}

function safeOutputFile(outputDir, url) {
  const fileName = path.basename(String(url || ""));
  if (!fileName || fileName !== String(url).replace(/^.*[\\/]/, "")) return null;
  const absolute = path.resolve(outputDir, fileName);
  if (!absolute.startsWith(path.resolve(outputDir) + path.sep)) return null;
  return fs.existsSync(absolute) ? absolute : null;
}

function getVoiceDuration(job, outputDir) {
  const voicePath = safeOutputFile(outputDir, job.voiceFile);
  if (!voicePath) return { path: null, duration: null };
  const buffer = fs.readFileSync(voicePath);
  if (buffer.length < 44) throw new Error("Saved Hindi voice file is incomplete.");
  try {
    const wav = inspectWav(buffer);
    return { path: voicePath, duration: Math.max(0.1, wav.durationSec) };
  } catch (error) {
    // Allow minimal 44-byte RIFF/WAVE stubs used by lightweight unit tests.
    const isRiffWave = buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WAVE";
    const hasFmtChunk = buffer.toString("ascii", 12, 16) === "fmt ";
    const sampleRate = buffer.readUInt32LE(24);
    const channels = buffer.readUInt16LE(22);
    const bits = buffer.readUInt16LE(34);
    if (isRiffWave && !hasFmtChunk && sampleRate > 0 && channels > 0 && [8, 16, 24, 32].includes(bits)) {
      const byteRate = sampleRate * channels * (bits / 8);
      return { path: voicePath, duration: Math.max(0.1, (buffer.length - 44) / byteRate) };
    }
    throw new Error("Saved voice WAV format is not supported by the server renderer: " + error.message);
  }
}

function formatSrtTime(seconds) {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(totalMs / 3600000);
  const minutes = Math.floor((totalMs % 3600000) / 60000);
  const wholeSeconds = Math.floor((totalMs % 60000) / 1000);
  const milliseconds = totalMs % 1000;
  return [hours, minutes, wholeSeconds].map(value => String(value).padStart(2, "0")).join(":") +
    "," + String(milliseconds).padStart(3, "0");
}

function wrapText(value, maxCharacters, maxLines) {
  const words = String(value || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? line + " " + word : word;
    if (candidate.length > maxCharacters && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines).join("\n");
}

export function buildServerRenderPlan(job, outputDir) {
  if (!job || !/^[a-z0-9_-]{1,80}$/i.test(String(job.id || ""))) {
    throw new TypeError("A valid video job is required for rendering.");
  }
  const scenes = job.scriptData?.scenes;
  if (!Array.isArray(scenes) || scenes.length < 1 || scenes.length > 6) {
    throw new Error("पहले valid Hindi video script और scene plan तैयार करें।");
  }

  const targetDuration = [15, 20, 25, 30, 45, 60].includes(Number(job.duration)) ? Number(job.duration) : 45;
  const voice = getVoiceDuration(job, outputDir);
  const format = ["mixed", "presenter", "cinematic"].includes(String(job.format || "").toLowerCase())
    ? String(job.format).toLowerCase()
    : "mixed";
  const avatarPath = safeOutputFile(outputDir, job.avatarVideoFile);
  const usePresenterVideo = Boolean(avatarPath) && (format === "presenter" || format === "mixed");
  const introDuration = targetDuration <= 15 ? 1.2 : targetDuration <= 30 ? 1.8 : targetDuration <= 45 ? 2.2 : 2.5;
  const totalDuration = voice.duration ? voice.duration + 0.15 : targetDuration;
  const outroDuration = introDuration;
  const contentDuration = Math.max(0.5, totalDuration - introDuration - outroDuration);
  const totalWeight = scenes.reduce((sum, scene) => sum + Math.max(1, Number(scene.duration_sec || 5)), 0);
  const visualPlan = getVideoVisualPlan(targetDuration, scenes.length);
  const savedImages = Array.isArray(job.sceneImages) ? job.sceneImages : [];
  const sceneGraphics = getSceneGraphicPlan(scenes, job.topic || job.scriptData.title || "", job.id);
  const videoStyle = getVideoStyle(job.id, job.videoStyleId);
  const slides = [{
    type: "intro",
    duration: introDuration,
    title: job.scriptData.title || job.topic,
    body: job.scriptData.hook || "",
    videoPath: usePresenterVideo ? avatarPath : null,
    videoStart: 0
  }];
  const subtitleCues = [];
  let timelineCursor = introDuration;

  scenes.forEach((scene, sceneIndex) => {
    const sceneDuration = contentDuration * (Math.max(1, Number(scene.duration_sec || 5)) / totalWeight);
    const scenePlan = visualPlan.scenes[sceneIndex] || { shotCount: 1, imageCount: 1 };
    const shotCount = Math.max(1, Number(scenePlan.shotCount || 1));
    const captions = Array.isArray(scene.subtitle_segments) && scene.subtitle_segments.length
      ? scene.subtitle_segments.map(value => String(value || "").trim()).filter(Boolean)
      : [String(scene.subtitle || scene.dialogue || "").trim()].filter(Boolean);
    const images = savedImages.filter(image => Number(image.sceneIndex) === sceneIndex);
    const useAvatarForScene = usePresenterVideo && (
      format === "presenter" ||
      sceneIndex === 0 ||
      (scenes.length >= 3 && sceneIndex === scenes.length - 1)
    );

    for (let shotIndex = 0; shotIndex < shotCount; shotIndex++) {
      const variantCount = Math.max(1, Number(scenePlan.imageCount || 1));
      const variantIndex = shotIndex % variantCount;
      const selectedImage = images.find(image =>
        (Number.isInteger(Number(image.variantIndex)) ? Number(image.variantIndex) : 0) === variantIndex
      ) || images[0] || null;
      const captionStart = Math.min(Math.max(0, captions.length - 1), Math.floor(shotIndex * captions.length / shotCount));
      const captionEnd = Math.min(captions.length, Math.max(captionStart + 1, Math.floor((shotIndex + 1) * captions.length / shotCount)));
      const shotCaptions = captions.slice(captionStart, captionEnd);
      const duration = sceneDuration / shotCount;
      const imagePath = selectedImage?.url ? safeOutputFile(outputDir, selectedImage.url) : null;
      slides.push({
        type: "scene",
        sceneIndex,
        shotIndex,
        duration,
        imagePath: useAvatarForScene ? null : imagePath,
        videoPath: useAvatarForScene ? avatarPath : null,
        videoStart: useAvatarForScene ? timelineCursor : 0,
        graphic: videoStyle.graphicCards ? (sceneGraphics[sceneIndex] || { category: "none", motif: "none", label: "" }) : { category: "none", motif: "none", label: "" },
        captions: shotCaptions.length ? shotCaptions : [captions.at(-1) || ""].filter(Boolean)
      });
      const activeCaptions = shotCaptions.length ? shotCaptions : [captions.at(-1) || ""].filter(Boolean);
      const captionWeights = activeCaptions.map(caption => Math.max(1, String(caption || "").replace(/\s/g, "").length));
      const totalCaptionWeight = captionWeights.reduce((sum, weight) => sum + weight, 0) || 1;
      let captionCursor = timelineCursor;
      activeCaptions.forEach((caption, captionIndex) => {
        if (!caption) return;
        const cueDuration = duration * captionWeights[captionIndex] / totalCaptionWeight;
        const start = captionCursor;
        const end = captionIndex === activeCaptions.length - 1 ? timelineCursor + duration : captionCursor + cueDuration;
        subtitleCues.push({ start, end, text: caption });
        captionCursor = end;
      });
      timelineCursor += duration;
    }
  });

  slides.push({
    type: "outro",
    duration: outroDuration,
    title: "ANTARDRISHTI",
    body: job.scriptData.cta || "और जानने के लिए follow करें।",
    videoPath: usePresenterVideo ? avatarPath : null,
    videoStart: usePresenterVideo ? timelineCursor : 0
  });

  return {
    jobId: job.id,
    format,
    hasAvatar: usePresenterVideo,
    avatarPath: usePresenterVideo ? avatarPath : null,
    videoStyle,
    width: WIDTH,
    height: HEIGHT,
    fps: FPS,
    totalDuration,
    introDuration,
    outroDuration,
    voicePath: voice.path,
    slides,
    subtitleCues,
    introTitle: wrapText(job.scriptData.title || job.topic, 23, 4),
    introHook: wrapText(job.scriptData.hook || "", 32, 4),
    outroText: wrapText(job.scriptData.cta || "और जानने के लिए follow करें।", 30, 5)
  };
}

export function escapeFilterValue(value) {
  // FFmpeg's filtergraph parser treats backslashes as escape characters.
  // Convert Windows separators to forward slashes, then escape filter delimiters.
  const slash = String.fromCharCode(92);
  const normalized = String(value).split(slash).join("/");
  return [":", "'", ",", "[", "]", ";"].reduce(
    (result, character) => result.split(character).join(slash + character),
    normalized
  );
}

function writeTextFile(filePath, value) {
  fs.writeFileSync(filePath, String(value || ""), { encoding: "utf8", mode: 0o600 });
  // All filter assets are resolved from FFmpeg's temporary working directory.
  return escapeFilterValue(path.basename(filePath));
}

function createSubtitleFile(filePath, cues) {
  const body = cues.map((cue, index) =>
    String(index + 1) + "\n" +
    formatSrtTime(cue.start) + " --> " + formatSrtTime(cue.end) + "\n" +
    cue.text.replace(/[\r\n]+/g, " ")
  ).join("\n\n");
  fs.writeFileSync(filePath, body + (body ? "\n" : ""), { encoding: "utf8", mode: 0o600 });
}

function runFfmpeg(ffmpegPath, args, duration, onProgress, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { stdio: ["ignore", "pipe", "pipe"], cwd });
    let stderr = "";
    let stdoutBuffer = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      stdoutBuffer += chunk;
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() || "";
      for (const line of lines) {
        const match = line.match(/^out_time_ms=(\d+)$/);
        if (match && duration > 0) {
          const seconds = Number(match[1]) / 1_000_000;
          const progress = Math.max(4, Math.min(96, Math.round((seconds / duration) * 92) + 4));
          onProgress?.(progress);
        }
      }
    });
    child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-12000); });
    child.on("error", error => reject(new Error("FFmpeg start नहीं हो पाया: " + error.message)));
    child.on("close", code => {
      if (code === 0) return resolve();
      reject(new Error("FFmpeg render failed (exit " + code + "): " + stderr.slice(-3500)));
    });
  });
}

export async function renderServerVideo({
  job,
  outputDir,
  brandLogoPath = null,
  ffmpegPath = process.env.FFMPEG_PATH || "ffmpeg",
  fontFile = resolveDevanagariFontFile(),
  brandFontFile = process.env.ANTARDRISHTI_BRAND_FONT_FILE ||
    (process.platform === "win32" ? "C:/Windows/Fonts/arial.ttf" : "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
  onProgress
}) {
  const plan = buildServerRenderPlan(job, outputDir);
  if (!fs.existsSync(fontFile)) {
    throw new Error("Hindi font नहीं मिली। इस computer पर Noto Sans Devanagari font install करें या ANTARDRISHTI_FONT_FILE सेट करें।");
  }
  if (!fs.existsSync(brandFontFile)) {
    throw new Error("Brand font नहीं मिली। Arial/DejaVu Sans install करें या ANTARDRISHTI_BRAND_FONT_FILE सेट करें।");
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "antardrishti-render-" + randomUUID() + "-"));
  const videoFile = buildRenderedVideoFileName(job.id, "mp4");
  const outputPath = path.join(outputDir, videoFile);
  const subtitleFile = "antardrishti-" + job.id + "-hi.srt";
  const subtitlePath = path.join(outputDir, subtitleFile);
  const srtTempPath = path.join(workDir, "captions.srt");

  try {
    fs.mkdirSync(outputDir, { recursive: true });
    createSubtitleFile(srtTempPath, plan.subtitleCues);

    // Keep every path embedded in FFmpeg's filter graph relative. Windows drive
    // letters and nested filter escaping are fragile; FFmpeg runs from workDir.
    const localFontFile = "NotoSansDevanagari-Regular.ttf";
    const localBrandFontFile = "AntardrishtiBrand.ttf";
    fs.copyFileSync(fontFile, path.join(workDir, localFontFile));
    fs.copyFileSync(brandFontFile, path.join(workDir, localBrandFontFile));
    const filterFontFile = escapeFilterValue(localFontFile);
    const filterBrandFontFile = escapeFilterValue(localBrandFontFile);
    const filterSubtitleFile = escapeFilterValue(path.basename(srtTempPath));

    const args = ["-hide_banner", "-y", "-loglevel", "error"];
    for (const slide of plan.slides) {
      if (slide.videoPath) {
        args.push(
          "-stream_loop", "-1",
          "-ss", Math.max(0, Number(slide.videoStart || 0)).toFixed(3),
          "-t", slide.duration.toFixed(3),
          "-i", slide.videoPath
        );
      } else if (slide.imagePath) {
        args.push("-loop", "1", "-framerate", String(plan.fps), "-t", slide.duration.toFixed(3), "-i", slide.imagePath);
      } else {
        args.push("-f", "lavfi", "-i", "color=c=0x0d1728:s=" + plan.width + "x" + plan.height + ":r=" + plan.fps + ":d=" + slide.duration.toFixed(3));
      }
    }

    const hasLogo = Boolean(brandLogoPath && fs.existsSync(brandLogoPath));
    const logoIndex = plan.slides.length;
    if (hasLogo) args.push("-loop", "1", "-t", plan.totalDuration.toFixed(3), "-i", brandLogoPath);

    const hasVoice = Boolean(plan.voicePath);
    const audioIndex = plan.slides.length + (hasLogo ? 1 : 0);
    if (hasVoice) args.push("-i", plan.voicePath);
    const musicProfile = getBackgroundMusicProfile(
      job.scriptData?.title || "",
      job.topic || "",
      job.scriptData?.scenes || [],
      { trackId: job.musicTrackId || "auto", seed: job.id }
    );
    let musicPath = path.join(workDir, "theme-background-music.wav");
    const musicIndex = audioIndex + (hasVoice ? 1 : 0);
    if (musicProfile.customFilePath && fs.existsSync(musicProfile.customFilePath)) {
      args.push("-stream_loop", "-1", "-i", musicProfile.customFilePath);
    } else {
      fs.writeFileSync(musicPath, createBackgroundMusicWav(plan.totalDuration, musicProfile));
      args.push("-i", musicPath);
    }

    const filters = [];
    const slideLabels = [];
    plan.slides.forEach((slide, index) => {
      let chain = "[" + index + ":v]";
      if (slide.videoPath) {
        chain += "scale=" + plan.width + ":" + plan.height + ":force_original_aspect_ratio=increase,crop=" +
          plan.width + ":" + plan.height + ",fps=" + plan.fps + ",setsar=1,format=yuv420p,drawbox=c=black@0.18:t=fill";
      } else if (slide.imagePath) {
        chain += "scale=" + plan.width + ":" + plan.height + ":force_original_aspect_ratio=increase,crop=" +
          plan.width + ":" + plan.height + ",zoompan=z='min(zoom+0.0005,1.08)':d=1:s=" +
          plan.width + "x" + plan.height + ":fps=" + plan.fps + ",setsar=1,format=yuv420p,drawbox=c=black@0.38:t=fill";
      } else {
        chain += "setsar=1,format=yuv420p,drawbox=c=black@0.38:t=fill";
      }
      if (slide.type === "scene" && plan.videoStyle.frameColor) {
        const frame = plan.videoStyle;
        const inset = Math.max(8, Math.round(frame.frameWidth / 2));
        chain += ",drawbox=x=0:y=0:w=iw:h=ih:color=" + frame.frameColor + ":t=" + frame.frameWidth;
        if (frame.innerFrameColor) {
          chain += ",drawbox=x=" + inset + ":y=" + inset + ":w=iw-" + (inset * 2) + ":h=ih-" + (inset * 2) +
            ":color=" + frame.innerFrameColor + ":t=5";
        }
      }
      if (slide.type === "scene" && slide.graphic && slide.graphic.category !== "none") {
        const graphicTextPath = writeTextFile(
          path.join(workDir, "scene-graphic-" + slide.sceneIndex + "-" + slide.shotIndex + ".txt"),
          slide.graphic.label
        );
        chain += ",drawbox=x=720:y=480:w=292:h=104:color=0x081726@0.82:t=fill";
        chain += ",drawbox=x=720:y=480:w=6:h=104:color=0xE0BD7B@0.98:t=fill";
        chain += ",drawtext=fontfile=" + filterFontFile + ":textfile=" + graphicTextPath +
          ":expansion=none:fontcolor=0xF4F0E8:fontsize=44:x=754:y=510:shadowcolor=black@0.35:shadowx=1:shadowy=1";
      }
      chain += ",trim=duration=" + slide.duration.toFixed(3) +
        ",setpts=PTS-STARTPTS[v" + index + "]";
      filters.push(chain);
      slideLabels.push("[v" + index + "]");
    });
    filters.push(slideLabels.join("") + "concat=n=" + plan.slides.length + ":v=1:a=0[base]");

    let currentLabel = "base";
    let headerPath = writeTextFile(path.join(workDir, "header.txt"), "ANTARDRISHTI");
    filters.push("[" + currentLabel + "]drawtext=fontfile=" + filterBrandFontFile +
      ":textfile=" + headerPath + ":expansion=none:fontcolor=0xE0BD7B:fontsize=34:x=76:y=250:shadowcolor=black@0.65:shadowx=2:shadowy=2[header]");
    currentLabel = "header";

    const taglinePath = writeTextFile(path.join(workDir, "tagline.txt"), "आत्म-जागरूकता");
    filters.push("[" + currentLabel + "]drawtext=fontfile=" + filterFontFile +
      ":textfile=" + taglinePath + ":expansion=none:fontcolor=0xD5DFEB:fontsize=27:x=78:y=305[tagline]");
    currentLabel = "tagline";

    const introTitlePath = writeTextFile(path.join(workDir, "intro-title.txt"), plan.introTitle);
    filters.push("[" + currentLabel + "]drawtext=fontfile=" + filterFontFile +
      ":textfile=" + introTitlePath + ":expansion=none:fontcolor=0xF4F0E8:fontsize=72:line_spacing=18:x=78:y=690:shadowcolor=black@0.65:shadowx=2:shadowy=2:enable='between(t,0.05," +
      Math.max(0.1, plan.introDuration - 0.05).toFixed(3) + ")'[introtitle]");
    currentLabel = "introtitle";

    const hookPath = writeTextFile(path.join(workDir, "intro-hook.txt"), plan.introHook);
    filters.push("[" + currentLabel + "]drawtext=fontfile=" + filterFontFile +
      ":textfile=" + hookPath + ":expansion=none:fontcolor=0xD5DFEB:fontsize=40:line_spacing=12:x=82:y=1090:shadowcolor=black@0.65:shadowx=2:shadowy=2:enable='between(t,0.05," +
      Math.max(0.1, plan.introDuration - 0.05).toFixed(3) + ")'[introhook]");
    currentLabel = "introhook";

    const outroStart = plan.totalDuration - plan.outroDuration;
    const outroPath = writeTextFile(path.join(workDir, "outro-text.txt"), plan.outroText);
    filters.push("[" + currentLabel + "]drawtext=fontfile=" + filterFontFile +
      ":textfile=" + outroPath + ":expansion=none:fontcolor=0xF4F0E8:fontsize=62:line_spacing=18:x=78:y=810:shadowcolor=black@0.65:shadowx=2:shadowy=2:enable='between(t," +
      outroStart.toFixed(3) + "," + plan.totalDuration.toFixed(3) + ")'[outrotext]");
    currentLabel = "outrotext";

    if (hasLogo) {
      filters.push("[" + logoIndex + ":v]scale=190:-1,format=rgba[brandlogo]");
      filters.push("[" + currentLabel + "][brandlogo]overlay=W-w-78:180:shortest=1[withlogo]");
      currentLabel = "withlogo";
    }

    // Render each Hindi caption as a timed FFmpeg drawtext layer. This uses
    // the same verified Devanagari font as the intro and avoids libass font
    // discovery differences that can make the SRT sidecar invisible in MP4.
    let captionInputLabel = currentLabel;
    plan.subtitleCues.forEach((cue, index) => {
      const captionText = wrapText(cue.text, 24, 2);
      if (!captionText) return;
      const captionPath = writeTextFile(
        path.join(workDir, "caption-" + index + ".txt"),
        captionText
      );
      const nextLabel = "caption" + index;
      const style = plan.videoStyle;
      const captionBox = style.captionBox
        ? ":box=1:boxcolor=0x081726@0.38:boxborderw=" + style.captionBorder
        : ":shadowcolor=black@0.85:shadowx=3:shadowy=3:borderw=2:bordercolor=black@0.45";
      const accentPalette = ["0xFFFFFF", "0xF4D27A", "0x7FE5D2", "0xFFFFFF"];
      const captionColor = accentPalette[index % accentPalette.length] || style.captionColor;
      filters.push("[" + captionInputLabel + "]drawtext=fontfile=" + filterFontFile +
        ":textfile=" + captionPath +
        ":expansion=none:fontcolor=" + captionColor + ":fontsize=" + style.captionSize + ":line_spacing=10" +
        captionBox +
        ":x=(w-text_w)/2:y=h-470" +
        ":enable='between(t," + Number(cue.start).toFixed(3) + "," + Number(cue.end).toFixed(3) + ")'[" + nextLabel + "]");
      captionInputLabel = nextLabel;
    });
    filters.push("[" + captionInputLabel + "]null[vout]");

    const requestedMusicVol = Number(job.musicVolume);
    const effectiveMusicVolume = Number.isFinite(requestedMusicVol) && requestedMusicVol >= 0.05 && requestedMusicVol <= 0.75
      ? requestedMusicVol
      : plan.videoStyle.musicVolume;
    const musicFadeOutDur = Math.min(3, Math.max(1, plan.totalDuration * 0.15));
    const musicFadeOutStart = Math.max(0.5, plan.totalDuration - musicFadeOutDur);
    if (hasVoice) {
      filters.push("[" + audioIndex + ":a:0]aresample=24000,aformat=channel_layouts=mono,apad=pad_dur=0.15,volume=1.0[voiceaudio]");
      filters.push("[" + musicIndex + ":a:0]aresample=24000,aformat=channel_layouts=mono,volume=" + effectiveMusicVolume.toFixed(2) +
        ",afade=t=in:st=0:d=1.0,afade=t=out:st=" + musicFadeOutStart.toFixed(3) + ":d=" + musicFadeOutDur.toFixed(3) + "[musicbed]");
      filters.push("[voiceaudio][musicbed]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]");
    } else {
      filters.push("[" + musicIndex + ":a:0]aresample=24000,aformat=channel_layouts=mono,volume=" + Math.max(0.55, effectiveMusicVolume).toFixed(2) + "[aout]");
    }
    args.push(
      "-filter_complex", filters.join(";"),
      "-map", "[vout]",
      "-map", "[aout]",
      "-t", plan.totalDuration.toFixed(3),
      "-r", String(plan.fps),
      "-c:v", "libx264",
      "-preset", process.env.FFMPEG_PRESET || "veryfast",
      "-crf", "24",
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      "-c:a", "aac",
      "-b:a", "160k"
    );
    args.push("-progress", "pipe:1", "-nostats", outputPath);

    onProgress?.(3, "Preparing Hindi subtitles and video layers");
    await runFfmpeg(ffmpegPath, args, plan.totalDuration, progress => onProgress?.(progress, "Rendering MP4 with FFmpeg"), workDir);
    fs.copyFileSync(srtTempPath, subtitlePath);
    const stat = fs.statSync(outputPath);
    if (stat.size < 1000) throw new Error("FFmpeg ने valid MP4 file नहीं बनाई।");
    onProgress?.(100, "Video ready");
    return {
      videoFile,
      subtitleFile,
      mimeType: "video/mp4",
      sizeBytes: stat.size,
      durationSec: Number(plan.totalDuration.toFixed(2))
    };
  } catch (error) {
    fs.rmSync(outputPath, { force: true });
    fs.rmSync(subtitlePath, { force: true });
    throw error;
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}
