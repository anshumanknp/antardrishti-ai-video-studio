import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { createAuthSecurity } from "./auth.js";
import { spawnSync } from "node:child_process";
import { readJobs as readJobStore, writeJobs as writeJobStore } from "./job-store.js";
import { getRecommendedSceneCount, preserveSceneProductionFields, validateScriptData } from "./script-validation.js";
import { buildCloudflareScenePrompt } from "./image-prompt.js";
import { getSceneImageType, getImageTypeSpec } from "./image-types.js";
import { getAlternateShotType, getVideoVisualPlan, getVisualImageTargets } from "./visual-plan.js";
import { classifyCloudflareImageError } from "./cloudflare-errors.js";
import { buildBufferVideoPostInput, validatePublicVideoUrl, validateScheduledAt } from "./buffer-api.js";
import { buildRenderedVideoFileName, getRenderedVideoExtension } from "./rendered-video.js";
import { enqueueRenderTask, readRenderQueue, recoverInterruptedRenderTasks, claimNextRenderTask, updateRenderTask } from "./render-queue.js";
import { renderServerVideo } from "./server-renderer.js";
import { assertBufferPublishAllowed, findDailyChannelPostingConflict, findExistingBufferQueuePost, findNextAvailableChannelSchedule, recordBufferQueuePost, resetBufferApprovalIfContentChanged } from "./publishing-guard.js";
import { generateVoiceStudioSpeech, getVoiceStudioStatus, listVoiceStudioProfiles } from "./voice-studio-api.js";
import { readPerformanceEntries, writePerformanceEntries, validatePerformanceEntry, buildPerformanceSummary } from "./reel-performance.js";
import { sendAutoRefillEmail } from "./email-alerts.js";
import { createMetaAdsService } from "./meta-ads.js";
import { createYouTubeAnalyticsService } from "./youtube-analytics.js";
import { createMetaOrganicService } from "./meta-organic.js";
import { createInstagramPublishingQueue } from "./instagram-publishing-queue.js";
import { resolveYouTubePublishingStatus } from "./publishing-status.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Read local .env without another package. Never commit the real .env file.
function loadLocalEnv() {
  const envPath = path.join(__dirname, "..", ".env");
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim().replace(/^\\uFEFF/, "");
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}
loadLocalEnv();

const app = express();
const PORT = Number(process.env.PORT || 3460);
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, "..", "data");
const OUTPUT_DIR = process.env.OUTPUT_DIR ? path.resolve(process.env.OUTPUT_DIR) : path.join(__dirname, "..", "outputs");
const JOBS_FILE = path.join(DATA_DIR, "jobs.json");
const BUFFER_AUTO_REFILL_FILE = path.join(DATA_DIR, "buffer-auto-refill.json");
const RENDER_QUEUE_FILE = path.join(DATA_DIR, "render-queue.json");
const INSTAGRAM_PUBLISHING_QUEUE_FILE = path.join(DATA_DIR, "instagram-publishing-queue.json");
const FFMPEG_PATH = process.env.FFMPEG_PATH || "ffmpeg";
const ANTARDRISHTI_FONT_FILE = process.env.ANTARDRISHTI_FONT_FILE || "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf";
const BRAND_LOGO_META_FILE = path.join(DATA_DIR, "brand-logo.json");
const GEMINI_TEXT_MODEL = "gemini-3.8-flash";
const GEMINI_TTS_MODEL = process.env.GEMINI_TTS_MODEL || "gemini-3.1-flash-tts-preview";
const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || "";
const CLOUDFLARE_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN || "";
const CLOUDFLARE_IMAGE_MODEL = process.env.CLOUDFLARE_IMAGE_MODEL || "@cf/black-forest-labs/flux-1-schnell";
const CLOUDFLARE_IMAGE_STEPS = Math.max(1, Math.min(4, Number(process.env.CLOUDFLARE_IMAGE_STEPS || 4)));
const CLOUDFLARE_IMAGE_DAILY_LIMIT = 30;
const IMAGE_USAGE_FILE = path.join(DATA_DIR, "cloudflare-image-usage.json");
const CLOUDFLARE_IMAGE_ENABLED = process.env.CLOUDFLARE_IMAGE_ENABLED === "true" &&
  Boolean(CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_API_TOKEN);
const BUFFER_API_KEY = process.env.BUFFER_API_KEY || "";
const BUFFER_WORKFLOW_RETIRED = true;
const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || "";
const CLOUDINARY_UPLOAD_PRESET = process.env.CLOUDINARY_UPLOAD_PRESET || "";
const FEMALE_TTS_VOICES = new Set(["Kore", "Aoede", "Leda", "Zephyr", "Gacrux"]);
const MALE_TTS_VOICES = new Set(["Orus", "Puck", "Charon", "Algieba", "Sadaltager"]);
const DEFAULT_FEMALE_VOICE = "Kore";
const DEFAULT_MALE_VOICE = "Orus";
const VOICE_STUDIO_MOODS = {
  natural: { label: "Natural / सहज", direction: "Speak natural Indian Hindi in a conversational, clear and warm voice. Keep the pace balanced and avoid artificial overacting." },
  calm: { label: "Calm / शांत", direction: "Speak natural Indian Hindi in a calm, meditative and reassuring delivery. Use gentle pacing, soft emphasis and natural pauses." },
  spiritual: { label: "Spiritual / आध्यात्मिक", direction: "Speak natural Indian Hindi like a thoughtful spiritual discourse. Use a serene, contemplative and dignified delivery, measured pacing and gentle emphasis." },
  serious: { label: "Serious / गंभीर", direction: "Speak natural Indian Hindi with a serious, confident and authoritative delivery. Keep the tone composed, clear and persuasive without shouting." },
  emotional: { label: "Emotional / भावुक", direction: "Speak natural Indian Hindi with a sensitive, heartfelt and emotionally warm delivery. Let key phrases carry feeling without melodrama." },
  energetic: { label: "Energetic / जोशीला", direction: "Speak natural Indian Hindi with lively energy, clear articulation and positive momentum. Emphasize key words while keeping the delivery natural." },
  storytelling: { label: "Storytelling / कहानी", direction: "Speak natural Indian Hindi like an engaging storyteller. Use expressive intonation, varied pacing and meaningful pauses to hold attention." }
};


fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(OUTPUT_DIR, { recursive: true });
if (!fs.existsSync(JOBS_FILE)) fs.writeFileSync(JOBS_FILE, "[]", "utf8");

if (!fs.existsSync(RENDER_QUEUE_FILE)) fs.writeFileSync(RENDER_QUEUE_FILE, "[]", "utf8");
const recoveredRenderTasks = recoverInterruptedRenderTasks(RENDER_QUEUE_FILE);
if (recoveredRenderTasks) {
  const recoveredJobs = readJobs();
  let changed = false;
  for (const task of readRenderQueue(RENDER_QUEUE_FILE).filter(item => item.status === "queued" && item.recoveredAt)) {
    const job = recoveredJobs.find(item => item.id === task.jobId);
    if (!job || job.renderTaskId !== task.id || job.renderStatus !== "processing") continue;
    job.renderStatus = "queued";
    job.renderProgress = 0;
    job.renderStage = task.stage;
    job.updatedAt = new Date().toISOString();
    changed = true;
  }
  if (changed) writeJobs(recoveredJobs);
}


app.use(express.json({ limit: "3mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

const authSecurity = createAuthSecurity({
  adminPassword: process.env.ADMIN_PASSWORD || "",
  sessionSecret: process.env.ADMIN_SESSION_SECRET || "",
  required: process.env.NODE_ENV === "production" || process.env.ADMIN_AUTH_REQUIRED === "true",
  secureCookies: process.env.NODE_ENV === "production"
});

app.get("/api/auth/session", authSecurity.sessionStatus);
app.post("/api/auth/login", authSecurity.login);
app.post("/api/auth/logout", authSecurity.logout);
app.use("/api", authSecurity.apiMiddleware);
app.use("/outputs", authSecurity.outputsMiddleware, express.static(OUTPUT_DIR));

const metaAds = createMetaAdsService({ dataDir: DATA_DIR });
const youtubeAnalytics = createYouTubeAnalyticsService({ dataDir: DATA_DIR });
const metaOrganic = createMetaOrganicService({ dataDir: DATA_DIR });
const instagramPublishingQueue = createInstagramPublishingQueue(INSTAGRAM_PUBLISHING_QUEUE_FILE);
const recoveredInstagramQueueItems = instagramPublishingQueue.recoverInterrupted();
if (recoveredInstagramQueueItems) console.warn("[instagram-publishing-worker] recovered " + recoveredInstagramQueueItems + " interrupted item(s) for manual verification.");

function readOAuthCookies(req) {
  return Object.fromEntries(String(req.headers.cookie || "").split(";").map(part => {
    const index = part.indexOf("=");
    return index < 0 ? ["", ""] : [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }).filter(([name]) => name));
}
function setOAuthCookie(res, name, value, maxAge=600) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", name + "=" + value + "; HttpOnly; SameSite=Lax; Path=/api; Max-Age=" + maxAge + secure);
}
app.get("/api/youtube/status", (_req,res)=>res.json(youtubeAnalytics.status()));
app.get("/api/youtube/connect", (_req,res)=>{
  try { const a=youtubeAnalytics.authorizationUrl(); setOAuthCookie(res,"youtube_oauth_state",a.state); return res.redirect(302,a.url); }
  catch(e){ return res.redirect("/?tab=analytics&youtube_error="+encodeURIComponent(e.message||"Google OAuth start failed.")); }
});
app.get("/api/youtube/callback", async(req,res)=>{
  const cookies=readOAuthCookies(req); setOAuthCookie(res,"youtube_oauth_state","",0);
  try { await youtubeAnalytics.complete({code:req.query.code,state:req.query.state,expectedState:cookies.youtube_oauth_state,error:req.query.error,errorDescription:req.query.error_description}); return res.redirect("/?tab=analytics&youtube=connected"); }
  catch(e){ console.error("[youtube-oauth] "+(e.message||"failed")); return res.redirect("/?tab=analytics&youtube_error="+encodeURIComponent(e.message||"YouTube connection failed.")); }
});
app.post("/api/youtube/disconnect",(_req,res)=>res.json(youtubeAnalytics.disconnect()));
app.post("/api/jobs/:id/meta/facebook/schedule",async(req,res)=>{
  const {jobs,job}=findJob(req.params.id);
  if(!job)return res.status(404).json({error:"Video brief not found."});
  if(!["approved","exported","partially_published","published"].includes(job.status))return res.status(409).json({error:"पहले final video और captions approve करें।"});
  if(!job.renderedVideoFile||!job.bufferVideoUrl)return res.status(409).json({error:"Final rendered video का public hosted URL उपलब्ध नहीं है। पहले video upload करें।"});
  const current=job.metaPublishing?.facebook;
  if(current?.status==="Scheduled")return res.json({ok:true,alreadyScheduled:true,publishing:current});
  if(["Submitting","NeedsVerification"].includes(current?.status))return res.status(409).json({error:"इस Facebook request का परिणाम अभी verify करना बाकी है। Duplicate post से बचने के लिए दोबारा submit नहीं किया गया।",publishing:current});
  const scheduledAt=String(req.body?.scheduledAt||"");
  const caption=String(job.platformCopy?.facebookCaption||"").trim();
  if(!caption)return res.status(409).json({error:"Approved Facebook caption उपलब्ध नहीं है।"});
  const activePageId=process.env.META_PAGE_ID||"683867671769154";
  job.metaPublishing=job.metaPublishing||{};
  job.metaPublishing.facebook={status:"Submitting",scheduledAt,startedAt:new Date().toISOString(),pageId:activePageId};
  job.updatedAt=new Date().toISOString();writeJobs(jobs);
  try{
    const result=await metaOrganic.publishFacebookVideo({videoUrl:job.bufferVideoUrl,caption,title:job.scriptData?.title||job.topic,scheduledAt,jobId:job.id});
    job.metaPublishing.facebook={...result,submittedAt:new Date().toISOString()};
    job.updatedAt=new Date().toISOString();writeJobs(jobs);
    return res.json({ok:true,publishing:job.metaPublishing.facebook,job});
  }catch(error){
    job.metaPublishing.facebook={status:"NeedsVerification",scheduledAt,attemptedAt:job.metaPublishing.facebook.startedAt,error:error.message||"Meta publishing result is unknown.",pageId:activePageId};
    job.updatedAt=new Date().toISOString();writeJobs(jobs);
    return res.status(error.status||502).json({error:error.message||"Facebook scheduling failed; verify Meta Business Suite before retrying.",publishing:job.metaPublishing.facebook});
  }
});

app.post("/api/jobs/:id/meta/instagram/schedule",(req,res)=>{
  const {jobs,job}=findJob(req.params.id);
  if(!job)return res.status(404).json({error:"Video brief not found."});
  if(!["approved","exported","partially_published","published"].includes(job.status))return res.status(409).json({error:"पहले final video और captions approve करें।"});
  if(!job.renderedVideoFile||!job.bufferVideoUrl)return res.status(409).json({error:"Final rendered video का public hosted URL उपलब्ध नहीं है। पहले video upload करें।"});
  const caption=String(job.platformCopy?.instagramCaption||"").trim();
  if(!caption)return res.status(409).json({error:"Approved Instagram caption उपलब्ध नहीं है।"});
  try{
    const result=instagramPublishingQueue.enqueue({jobId:job.id,scheduledAt:req.body?.scheduledAt,videoUrl:job.bufferVideoUrl,caption});
    job.metaPublishing=job.metaPublishing||{};
    job.metaPublishing.instagram={queueId:result.item.id,status:result.item.status,scheduledAt:result.item.scheduledAt,alreadyQueued:result.alreadyExists};
    job.updatedAt=new Date().toISOString();writeJobs(jobs);
    return res.status(result.alreadyExists?200:201).json({ok:true,alreadyQueued:result.alreadyExists,queueItem:result.item,job});
  }catch(error){return res.status(error.status||400).json({error:error.message||"Instagram schedule save नहीं हो पाया।"});}
});

app.post("/api/jobs/:id/youtube/schedule", async (req,res)=>{
  const {jobs,job}=findJob(req.params.id);
  if(!job)return res.status(404).json({error:"Video brief not found."});
  if(!youtubeAnalytics.status().publishingReady){
    return res.status(403).json({error:"YouTube Upload अनुमति अभी नहीं मिली है। Analytics & Meta Ads tab में YouTube को दोबारा Connect करें।"});
  }
  if(!["approved","exported","partially_published","published"].includes(job.status))return res.status(409).json({error:"पहले final video और captions approve करें।"});
  if(!job.renderedVideoFile)return res.status(409).json({error:"पहले video render करें।"});
  const current=job.youtubePublishing;
  if(["Scheduled","Published"].includes(current?.status)){
    return res.json({ok:true,alreadyScheduled:true,publishing:current,job});
  }
  const requestedAt=String(req.body?.scheduledAt||"").trim();
  let publishAt;
  if(requestedAt){
    const parsed=Date.parse(requestedAt);
    if(!Number.isFinite(parsed)||parsed<Date.now()+60*1000){
      return res.status(400).json({error:"YouTube publish time भविष्य का सही समय होना चाहिए।"});
    }
    publishAt=new Date(parsed).toISOString();
  }else{
    const istToday=new Date(Date.now()+330*60000).toISOString().slice(0,10);
    let nextDay=new Date(istToday+"T04:30:00.000Z");
    if(nextDay.getTime()<=Date.now()+15*60*1000)nextDay=new Date(nextDay.getTime()+86400000);
    publishAt=nextDay.toISOString();
  }
  const filePath=path.join(OUTPUT_DIR,path.basename(job.renderedVideoFile));
  if(!fs.existsSync(filePath))return res.status(404).json({error:"Rendered video file disk पर नहीं मिली।"});
  const title=String(job.platformCopy?.youtubeTitle||job.topic||"Antardrishti Video").slice(0,100);
  const description=String(job.platformCopy?.youtubeDescription||job.platformCopy?.instagramCaption||"").slice(0,5000);
  const tags=String(job.platformCopy?.youtubeTags||"").split(",").map(x=>x.trim()).filter(Boolean);
  job.youtubePublishing={status:"Uploading",publishAt,startedAt:new Date().toISOString()};
  job.updatedAt=new Date().toISOString();writeJobs(jobs);
  try{
    const upload=await youtubeAnalytics.uploadAndSchedule({filePath,title,description,tags,publishAt});
    job.youtubePublishing={status:"Scheduled",videoId:upload.videoId,publishAt:upload.publishAt,url:upload.url,scheduledAt:new Date().toISOString()};
    const fbPub=job.metaPublishing?.facebook?.status==="Published";
    const igPub=job.metaPublishing?.instagram?.status==="Published";
    if(job.status!=="published")job.status=(fbPub&&igPub)?"published":"partially_published";
    job.updatedAt=new Date().toISOString();writeJobs(jobs);
    return res.json({ok:true,publishing:job.youtubePublishing,job});
  }catch(error){
    job.youtubePublishing={status:"Failed",publishAt,error:error.message||"YouTube upload failed",failedAt:new Date().toISOString()};
    job.updatedAt=new Date().toISOString();writeJobs(jobs);
    return res.status(error.status||502).json({error:error.message||"YouTube scheduling पूरी नहीं हो सकी।",publishing:job.youtubePublishing});
  }
});
app.get("/api/meta/instagram/queue",(_req,res)=>res.json({items:instagramPublishingQueue.list()}));

app.get("/api/meta-organic/status",(_req,res)=>res.json(metaOrganic.status()));
app.get("/api/meta-organic/connect",(_req,res)=>{
  try { const a=metaOrganic.authorizationUrl(); setOAuthCookie(res,"meta_organic_oauth_state",a.state); return res.redirect(302,a.url); }
  catch(e){ return res.redirect("/?tab=analytics&meta_error="+encodeURIComponent(e.message||"Meta OAuth start failed.")); }
});
app.get("/api/meta-organic/callback",async(req,res)=>{
  const cookies=readOAuthCookies(req); setOAuthCookie(res,"meta_organic_oauth_state","",0);
  try { await metaOrganic.complete({code:req.query.code,state:req.query.state,expectedState:cookies.meta_organic_oauth_state,error:req.query.error,errorDescription:req.query.error_description}); return res.redirect("/?tab=analytics&meta=connected"); }
  catch(e){ console.error("[meta-organic-oauth] "+(e.message||"failed")); return res.redirect("/?tab=analytics&meta_error="+encodeURIComponent(e.message||"Meta connection failed.")); }
});
app.post("/api/meta-organic/disconnect",(_req,res)=>res.json(metaOrganic.disconnect()));

app.get("/api/meta/status", (_req, res) => {
  res.json(metaAds.status());
});

app.get("/api/meta/connect", (_req, res) => {
  try {
    const authorization = metaAds.createAuthorizationUrl();
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    res.setHeader("Set-Cookie", "meta_oauth_state=" + authorization.state +
      "; HttpOnly; SameSite=Lax; Path=/api/meta/callback; Max-Age=600" + secure);
    return res.redirect(302, authorization.url);
  } catch (error) {
    return res.redirect("/?tab=ads&error=" + encodeURIComponent(error.message || "Meta OAuth start failed."));
  }
});

app.get("/api/meta/callback", async (req, res) => {
  const cookies = Object.fromEntries(String(req.headers.cookie || "").split(";").map(part => {
    const index = part.indexOf("=");
    return index < 0 ? ["", ""] : [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }).filter(([name]) => name));
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", "meta_oauth_state=; HttpOnly; SameSite=Lax; Path=/api/meta/callback; Max-Age=0" + secure);
  try {
    await metaAds.completeAuthorization({
      code: req.query.code,
      state: req.query.state,
      expectedState: cookies.meta_oauth_state,
      error: req.query.error,
      errorDescription: req.query.error_description
    });
    return res.redirect("/?tab=ads&connected=1");
  } catch (error) {
    console.error("[meta-oauth] " + (error.message || "Authorization failed"));
    return res.redirect("/?tab=ads&error=" + encodeURIComponent(error.message || "Meta connection failed."));
  }
});

app.post("/api/meta/disconnect", async (_req, res) => {
  res.json(await metaAds.disconnect());
});

app.get("/api/meta/accounts", async (_req, res) => {
  try {
    res.json({ accounts: await metaAds.getAccounts() });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message || "Meta accounts load नहीं हो पाए।" });
  }
});

app.get("/api/meta/campaigns", async (req, res) => {
  try {
    res.json({ campaigns: await metaAds.getCampaigns(req.query.accountId) });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message || "Meta campaigns load नहीं हो पाए।" });
  }
});

app.get("/api/meta/insights", async (req, res) => {
  try {
    res.json({ insights: await metaAds.getInsights(req.query.accountId, req.query.datePreset || "last_30d") });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message || "Meta insights load नहीं हो पाए।" });
  }
});

app.post("/api/meta/campaigns/:id/status", async (req, res) => {
  try {
    const result = await metaAds.updateCampaignStatus(req.params.id, req.body?.status);
    res.json(result);
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message || "Campaign status update नहीं हो पाया।" });
  }
});


function readJobs() { return readJobStore(JOBS_FILE); }
function readBufferAutoRefillSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(BUFFER_AUTO_REFILL_FILE, "utf8"));
    return {
      enabled: saved.enabled === true,
      lastRunAt: saved.lastRunAt || null,
      lastCheckedDate: saved.lastCheckedDate || null,
      lastRunStatus: saved.lastRunStatus || "idle",
      lastRunMessage: saved.lastRunMessage || "",
      lastEmailAt: saved.lastEmailAt || null,
      lastEmailError: saved.lastEmailError || "",
      lastAlertFingerprint: saved.lastAlertFingerprint || ""
    };
  } catch {
    return {
      enabled: false, lastRunAt: null, lastCheckedDate: null,
      lastRunStatus: "idle", lastRunMessage: "", lastEmailAt: null,
      lastEmailError: "", lastAlertFingerprint: ""
    };
  }
}
function writeBufferAutoRefillSettings(settings) {
  fs.writeFileSync(BUFFER_AUTO_REFILL_FILE, JSON.stringify(settings, null, 2) + "\n", "utf8");
}
function writeJobs(jobs) { return writeJobStore(JOBS_FILE, jobs); }
function removeSavedRenderedVideo(job) {
  if (!job?.renderedVideoFile) return;
  fs.rmSync(path.join(OUTPUT_DIR, path.basename(job.renderedVideoFile)), { force: true });
  if (job.renderedSubtitleFile) fs.rmSync(path.join(OUTPUT_DIR, path.basename(job.renderedSubtitleFile)), { force: true });
}

function pcmToWav(pcm, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * bitsPerSample / 8;
  const blockAlign = channels * bitsPerSample / 8;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function readImageUsage() {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const usage = JSON.parse(fs.readFileSync(IMAGE_USAGE_FILE, "utf8"));
    if (usage.date === today && Number.isFinite(usage.count)) return usage;
  } catch { /* Start a fresh daily counter. */ }
  return { date: today, count: 0 };
}

function writeImageUsage(usage) {
  fs.writeFileSync(IMAGE_USAGE_FILE, JSON.stringify(usage, null, 2), "utf8");
}

function reserveImageUsageSlot() {
  const usage = readImageUsage();
  if (usage.count >= CLOUDFLARE_IMAGE_DAILY_LIMIT) {
    const error = new Error(
      "इस Studio की सुरक्षित daily image limit पूरी हो गई है (" +
      CLOUDFLARE_IMAGE_DAILY_LIMIT + " images)। यह free-tier limit की सुरक्षा के लिए है; कल UTC reset के बाद फिर कोशिश करें।"
    );
    error.status = 429;
    throw error;
  }
  usage.count += 1;
  writeImageUsage(usage);
  return usage;
}

function releaseImageUsageSlot() {
  const usage = readImageUsage();
  usage.count = Math.max(0, usage.count - 1);
  writeImageUsage(usage);
}

async function generateCloudflareSceneImage(prompt) {
  if (!CLOUDFLARE_IMAGE_ENABLED) {
    const error = new Error("Cloudflare Workers AI free image API configured नहीं है। .env में Account ID, API Token और CLOUDFLARE_IMAGE_ENABLED=true सेट करें।");
    error.status = 503;
    throw error;
  }

  const usageReservation = reserveImageUsageSlot();
  try {
    const endpoint =
      "https://api.cloudflare.com/client/v4/accounts/" +
      encodeURIComponent(CLOUDFLARE_ACCOUNT_ID) +
      "/ai/run/" + CLOUDFLARE_IMAGE_MODEL;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + CLOUDFLARE_API_TOKEN
      },
      body: JSON.stringify({
        prompt,
        steps: CLOUDFLARE_IMAGE_STEPS
      }),
      signal: AbortSignal.timeout(90000)
    });

    const contentType = response.headers.get("content-type") || "";
    if (!response.ok) {
      const messageBody = contentType.includes("application/json")
        ? await response.json().catch(() => ({}))
        : { errors: [{ message: (await response.text().catch(() => "")).slice(0, 300) }] };
      const details = classifyCloudflareImageError({
        httpStatus: response.status,
        payload: messageBody,
        retryAfterHeader: response.headers.get("retry-after")
      });
      const error = new Error(details.message);
      error.status = details.status;
      error.cloudflareErrorCode = details.code;
      error.retryAfterSeconds = details.retryAfterSeconds;
      error.cfRay = response.headers.get("cf-ray") || "";
      throw error;
    }

    if (contentType.startsWith("image/")) {
      const buffer = Buffer.from(await response.arrayBuffer());
      return { buffer, mimeType: contentType.split(";")[0] || "image/jpeg" };
    }

    const payload = await response.json().catch(() => ({}));
    const base64 = payload?.result?.image || payload?.image;
    if (typeof base64 !== "string" || !base64.length) {
      const error = new Error("Cloudflare Workers AI ने image data नहीं लौटाया।");
      error.status = 502;
      throw error;
    }
    return { buffer: Buffer.from(base64, "base64"), mimeType: "image/jpeg" };
  } catch (error) {
    releaseImageUsageSlot();
    throw error;
  }
}

function extractGeminiPcm(payload) {
  const parts = payload?.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find(part => part?.inlineData?.data || part?.inline_data?.data);
  const base64 = audioPart?.inlineData?.data || audioPart?.inline_data?.data;
  if (typeof base64 !== "string" || !base64.length) return null;
  return Buffer.from(base64, "base64");
}

async function generateGeminiTtsPcm(input, speechConfig) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "PASTE_YOUR_KEY_HERE") {
    const error = new Error("Gemini API key configured नहीं है। Project folder की .env file में GEMINI_API_KEY डालें और server restart करें।");
    error.status = 503;
    throw error;
  }

  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(GEMINI_TTS_MODEL) + ":generateContent",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: input }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { languageCode: "hi-IN", ...speechConfig }
        }
      }),
      signal: AbortSignal.timeout(90000)
    }
  );

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(apiError(response.status, payload));
    error.status = response.status === 429 ? 429 : response.status >= 500 ? 502 : response.status;
    throw error;
  }

  const pcm = extractGeminiPcm(payload);
  if (!pcm || !pcm.length) {
    const error = new Error("Gemini TTS ने audio data नहीं लौटाया।");
    error.status = 502;
    throw error;
  }
  return pcm;
}

function mixPcmMono(primary, secondary, primaryGain = 0.72, secondaryGain = 0.28) {
  const primaryLength = primary.length - (primary.length % 2);
  const secondaryLength = secondary.length - (secondary.length % 2);
  const frameCount = Math.max(primaryLength, secondaryLength) / 2;
  const output = Buffer.alloc(frameCount * 2);

  for (let frame = 0; frame < frameCount; frame++) {
    const offset = frame * 2;
    const first = frame * 2 < primaryLength ? primary.readInt16LE(offset) : 0;
    const second = frame * 2 < secondaryLength ? secondary.readInt16LE(offset) : 0;
    const mixed = Math.max(-32768, Math.min(32767, Math.round(first * primaryGain + second * secondaryGain)));
    output.writeInt16LE(mixed, offset);
  }
  return output;
}

function getModelText(payload) {
  if (typeof payload?.output_text === "string" && payload.output_text.trim()) return payload.output_text.trim();
  const parts = [];
  for (const step of payload?.steps || []) {
    if (step.type !== "model_output") continue;
    for (const block of step.content || []) {
      if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
    }
  }
  return parts.join("\n").trim();
}

function devanagariIssues(scriptData) {
  const audienceText = [
    ["title", scriptData.title],
    ["hook", scriptData.hook],
    ["voiceover", scriptData.voiceover],
    ["cta", scriptData.cta],
    ...(scriptData.scenes || []).flatMap((scene, index) => [
      ["scene " + (index + 1) + " dialogue", scene.dialogue],
      ["scene " + (index + 1) + " subtitle", scene.subtitle],
      ...((scene.subtitle_segments || []).map((caption, captionIndex) =>
        ["scene " + (index + 1) + " caption " + (captionIndex + 1), caption]
      ))
    ])
  ];

  const acronymPattern = /\b(?:AI|PLR|CTA|MP4|SEO|TTS|API|USA|TV|OK|FAQ)\b/g;
  const issues = [];
  for (const [label, value] of audienceText) {
    if (typeof value !== "string" || !value.trim()) {
      issues.push(label + " is empty");
      continue;
    }
    const withoutAcronyms = value.replace(acronymPattern, "");
    const letters = withoutAcronyms.match(/\p{L}/gu) || [];
    if (letters.length < 8) continue;
    const devanagari = withoutAcronyms.match(/\p{Script=Devanagari}/gu) || [];
    const ratio = devanagari.length / letters.length;
    if (ratio < 0.58) issues.push(label + " is not predominantly Devanagari Hindi");
  }
  return issues;
}

function apiError(status, payload) {
  const message = typeof payload?.error?.message === "string" ? payload.error.message : "";
  if (status === 401 || status === 403) return "Gemini API key या project permission सही नहीं है। अपनी local .env file में key जाँचें।";
  if (status === 429) return "Gemini Free Tier की rate limit पूरी हो सकती है। AI Studio में usage जाँचें और बाद में फिर कोशिश करें।";
  return message ? message.slice(0, 400) : "Gemini API request failed (HTTP " + status + ").";
}

async function callGemini(body) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "PASTE_YOUR_KEY_HERE") {
    const error = new Error("Gemini API key configured नहीं है। Project folder की .env file में GEMINI_API_KEY डालें और server restart करें।");
    error.status = 503;
    throw error;
  }

  const requestedModel = body.model || GEMINI_TEXT_MODEL;
  const isTextRequest = !/tts|speech/i.test(requestedModel);
  // Try the current general-purpose Flash model first. Keep both Lite models as
  // fallbacks because transient regional capacity issues can affect one model at a time.
  const modelsToTry = isTextRequest
    ? [...new Set([requestedModel, "gemini-3.1-flash-lite", "gemini-3.5-flash-lite"])]
    : [requestedModel];

  let lastError = null;
  for (let index = 0; index < modelsToTry.length; index++) {
    const model = modelsToTry[index];
    try {
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({ store: false, ...body, model }),
        signal: AbortSignal.timeout(20000)
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok) return payload;

      const message = typeof payload?.error?.message === "string" ? payload.error.message : "";
      const temporaryIssue = response.status === 503 &&
        /(high demand|overload|temporarily unavailable|try again later|capacity)/i.test(message);

      lastError = new Error(apiError(response.status, payload));
      lastError.status = response.status === 429 ? 429 : response.status >= 500 ? 502 : response.status;

      if (!temporaryIssue || index === modelsToTry.length - 1) throw lastError;
    } catch (error) {
      lastError = error;
      const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
      if (!timedOut || index === modelsToTry.length - 1) {
        if (!error.status && timedOut) {
          const timeoutError = new Error("Gemini ने 20 seconds में response नहीं दिया। अगला available model आज़माया जा रहा है।");
          timeoutError.status = 504;
          throw timeoutError;
        }
        throw error;
      }
      // Try one alternate lightweight model after a timeout.
    }
  }
  throw lastError || new Error("Gemini request failed.");
}

function findJob(id) {
  const jobs = readJobs();
  const job = jobs.find(item => item.id === id);
  if (job?.scriptData?.scenes?.length) {
    job.visualPlan = getVideoVisualPlan(job.duration, job.scriptData.scenes.length);
  }
  return { jobs, job };
}

function isServerRenderingAvailable() {
  const probe = spawnSync(FFMPEG_PATH, ["-version"], { stdio: "ignore", timeout: 5000 });
  return !probe.error && probe.status === 0 && fs.existsSync(ANTARDRISHTI_FONT_FILE);
}

function getBrandLogoPath() {
  try {
    const logo = JSON.parse(fs.readFileSync(BRAND_LOGO_META_FILE, "utf8"));
    const fileName = path.basename(String(logo?.fileName || ""));
    if (!fileName || fileName !== logo.fileName) return null;
    const filePath = path.join(OUTPUT_DIR, fileName);
    return fs.existsSync(filePath) ? filePath : null;
  } catch {
    return null;
  }
}

function renderSourceSignature(job) {
  return JSON.stringify({
    id: job.id,
    duration: job.duration,
    script: job.script,
    scriptData: job.scriptData,
    sceneImages: job.sceneImages,
    voiceFile: job.voiceFile
  });
}

let renderWorkerBusy = false;

async function processNextRenderTask() {
  if (renderWorkerBusy || !isServerRenderingAvailable()) return;
  const task = claimNextRenderTask(RENDER_QUEUE_FILE);
  if (!task) return;
  renderWorkerBusy = true;

  try {
    const { job } = findJob(task.jobId);
    if (!job) {
      updateRenderTask(RENDER_QUEUE_FILE, task.id, {
        status: "failed",
        stage: "Video job no longer exists",
        error: "इस video job को delete कर दिया गया है।",
        completedAt: new Date().toISOString()
      });
      return;
    }

    const sourceSignature = renderSourceSignature(job);
    const jobsAtStart = readJobs();
    const currentAtStart = jobsAtStart.find(item => item.id === task.jobId);
    if (currentAtStart) {
      currentAtStart.renderStatus = "processing";
      currentAtStart.renderProgress = 1;
      currentAtStart.renderStage = "Preparing video assets";
      currentAtStart.renderError = "";
      currentAtStart.renderTaskId = task.id;
      currentAtStart.updatedAt = new Date().toISOString();
      writeJobs(jobsAtStart);
    }

    const result = await renderServerVideo({
      job,
      outputDir: OUTPUT_DIR,
      brandLogoPath: getBrandLogoPath(),
      ffmpegPath: FFMPEG_PATH,
      fontFile: ANTARDRISHTI_FONT_FILE,
      onProgress: (progress, stage) => {
        updateRenderTask(RENDER_QUEUE_FILE, task.id, { progress, stage });
        const progressJobs = readJobs();
        const progressJob = progressJobs.find(item => item.id === task.jobId);
        if (progressJob) {
          progressJob.renderStatus = "processing";
          progressJob.renderProgress = progress;
          progressJob.renderStage = stage || "Rendering MP4 on Oracle Cloud";
          progressJob.updatedAt = new Date().toISOString();
          writeJobs(progressJobs);
        }
      }
    });

    const latestJobs = readJobs();
    const latestJob = latestJobs.find(item => item.id === task.jobId);
    if (!latestJob || renderSourceSignature(latestJob) !== sourceSignature) {
      fs.rmSync(path.join(OUTPUT_DIR, result.videoFile), { force: true });
      fs.rmSync(path.join(OUTPUT_DIR, result.subtitleFile), { force: true });
      throw new Error("Render के दौरान script, voice या scene images बदल गईं। नई content के साथ दोबारा render करें।");
    }

    latestJob.renderedVideoFile = result.videoFile;
    latestJob.renderedVideoMimeType = result.mimeType;
    latestJob.renderedVideoSizeBytes = result.sizeBytes;
    latestJob.renderedVideoSavedAt = new Date().toISOString();
    latestJob.renderedSubtitleFile = result.subtitleFile;
    latestJob.renderStatus = "completed";
    if (!["approved", "exported", "published"].includes(latestJob.status)) latestJob.status = "review";
    latestJob.renderProgress = 100;
    latestJob.renderStage = "Video ready";
    latestJob.renderError = "";
    latestJob.updatedAt = new Date().toISOString();
    writeJobs(latestJobs);

    updateRenderTask(RENDER_QUEUE_FILE, task.id, {
      status: "completed",
      stage: "Video ready",
      progress: 100,
      outputFile: result.videoFile,
      completedAt: new Date().toISOString()
    });
  } catch (error) {
    const failureJobs = readJobs();
    const failureJob = failureJobs.find(item => item.id === task.jobId);
    if (failureJob) {
      failureJob.renderStatus = "failed";
      failureJob.renderError = String(error?.message || "Server rendering failed.").slice(0, 1000);
      failureJob.renderStage = "Render failed";
      failureJob.updatedAt = new Date().toISOString();
      writeJobs(failureJobs);
    }
    updateRenderTask(RENDER_QUEUE_FILE, task.id, {
      status: "failed",
      stage: "Render failed",
      error: String(error?.message || "Server rendering failed.").slice(0, 1000),
      completedAt: new Date().toISOString()
    });
    console.error("[server-render] " + (error?.message || "Unknown rendering error"));
  } finally {
    renderWorkerBusy = false;
  }
}


app.get("/api/health", (_req, res) => {
  const imageUsageToday = readImageUsage().count;
  res.json({
    ok: true,
    app: "Antardrishti AI Video Studio",
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "PASTE_YOUR_KEY_HERE"),
    textModel: GEMINI_TEXT_MODEL,
    ttsModel: GEMINI_TTS_MODEL,
    imageGenerationEnabled: CLOUDFLARE_IMAGE_ENABLED,
    imageProvider: "Cloudflare Workers AI Free Tier",
    imageModel: CLOUDFLARE_IMAGE_MODEL,
    imageDailyLimit: CLOUDFLARE_IMAGE_DAILY_LIMIT,
    imageUsageToday,
    imageImagesRemaining: Math.max(0, CLOUDFLARE_IMAGE_DAILY_LIMIT - imageUsageToday),
    imageLimitType: "Studio safety cap; Cloudflare Neurons quota is separate",
    mediaHosting: {
      provider: "Cloudinary",
      configured: Boolean(CLOUDINARY_CLOUD_NAME && CLOUDINARY_UPLOAD_PRESET),
      cloudName: CLOUDINARY_CLOUD_NAME,
      uploadPreset: CLOUDINARY_UPLOAD_PRESET
    }
  });
});


let bufferApiQueue = Promise.resolve();
let bufferRateLimitUntil = 0;

async function callBufferApiOnce(query, variables = {}) {
  if (!BUFFER_API_KEY) {
    const error = new Error("Buffer API key configured नहीं है। local .env में BUFFER_API_KEY जोड़ें और server restart करें।");
    error.status = 503;
    throw error;
  }

  let response;
  try {
    response = await fetch("https://api.buffer.com", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + BUFFER_API_KEY
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(25000)
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      const timeoutError = new Error("Buffer API ने 25 seconds में जवाब नहीं दिया। Network और Buffer API status जाँचें, फिर एक बार कोशिश करें।");
      timeoutError.status = 504;
      throw timeoutError;
    }
    const networkError = new Error("Buffer API से connection नहीं बना: " + String(error?.message || "Network error").slice(0, 180));
    networkError.status = 502;
    throw networkError;
  }

  let payload;
  try { payload = await response.json(); }
  catch { throw new Error("Buffer API ने readable response नहीं दिया।"); }

  if (!response.ok) {
    const error = new Error("Buffer API request failed (HTTP " + response.status + ").");
    error.status = response.status === 401 || response.status === 403 ? 502 : response.status === 429 ? 429 : 503;
    const retryAfter = Number(response.headers.get("retry-after"));
    error.retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 0;
    throw error;
  }
  if (Array.isArray(payload.errors) && payload.errors.length) {
    const message = String(payload.errors[0]?.message || "Buffer API request failed.").slice(0, 500);
    const error = new Error(message);
    if (/rate.?limit|too many requests|429/i.test(message)) error.status = 429;
    throw error;
  }
  return payload.data || {};
}

function waitForBuffer(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function callBufferApi(query, variables = {}) {
  const request = async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const cooldown = Math.max(0, bufferRateLimitUntil - Date.now());
      if (cooldown) await waitForBuffer(cooldown);
      try {
        return await callBufferApiOnce(query, variables);
      } catch (error) {
        if (error?.status !== 429 || attempt === 3) throw error;
        const delay = error.retryAfterMs || [30000, 60000, 120000][attempt];
        bufferRateLimitUntil = Date.now() + delay;
        console.warn("[buffer-api] rate limited; retry " + (attempt + 1) + "/3 after " + Math.ceil(delay / 1000) + "s");
        await waitForBuffer(delay);
      }
    }
  };

  const result = bufferApiQueue.then(request, request);
  bufferApiQueue = result.then(() => undefined, () => undefined);
  return result;
}

async function fetchBufferOrganizationsAndChannels() {
  const accountData = await callBufferApi(
    "query BufferAccount { account { id organizations { id name } } }"
  );
  const account = accountData.account;
  if (!account) throw new Error("Buffer account response में account नहीं मिला।");

  const organizations = Array.isArray(account.organizations) ? account.organizations : [];
  const results = await Promise.all(organizations.map(async organization => {
    const query = "query BufferChannels { channels(input: { organizationId: " +
      JSON.stringify(organization.id) + " }) { id name service timezone isDisconnected isQueuePaused } }";
    const data = await callBufferApi(query);
    return {
      id: organization.id,
      name: organization.name,
      channels: Array.isArray(data.channels) ? data.channels : []
    };
  }));

  return { account: { id: account.id }, organizations: results };
}
async function fetchBufferPostsForOrganization(organization, channelIds, startDate) {
  const query = `query PublishingTrackerPosts($first: Int!, $after: String, $input: PostsInput!) {
    posts(first: $first, after: $after, input: $input) {
      edges {
        node {
          id
          text
          status
          dueAt
          createdAt
          updatedAt
          sentAt
          channelId
          channelService
          externalLink
          metrics { type name value unit }
          metricsUpdatedAt
          error { message supportUrl }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }`;

  const posts = [];
  let after = null;
  let pageCount = 0;
  let hasNextPage = true;
  const maxPages = 20;

  while (hasNextPage && pageCount < maxPages) {
    const variables = {
      first: 50,
      input: {
        organizationId: organization.id,
        filter: { startDate, channelIds },
        sort: [
          { field: "dueAt", direction: "desc" },
          { field: "createdAt", direction: "desc" }
        ]
      }
    };
    if (after) variables.after = after;

    const data = await callBufferApi(query, variables);
    const connection = data.posts;
    if (!connection || !Array.isArray(connection.edges)) {
      throw new Error("Buffer posts query ने expected list नहीं लौटाई।");
    }
    for (const edge of connection.edges) {
      if (edge?.node?.id) {
        posts.push({ ...edge.node, organizationId: organization.id, organizationName: organization.name });
      }
    }

    pageCount += 1;
    hasNextPage = Boolean(connection.pageInfo?.hasNextPage);
    after = connection.pageInfo?.endCursor || null;
    if (hasNextPage && !after) {
      throw new Error("Buffer pagination cursor नहीं मिला; incomplete sync को successful नहीं दिखाया जाएगा।");
    }
  }

  return { posts, pageCount, hasMore: hasNextPage };
}

function buildPublishingTrackerSnapshot(jobs, bufferPosts, channels, syncInfo) {
  const postsById = new Map(bufferPosts.map(post => [String(post.id), post]));
  const channelById = new Map(channels.map(channel => [String(channel.id), channel]));
  const attempts = [];
  const trackedPostIds = new Map();

  for (const job of jobs) {
    const batches = Array.isArray(job.bufferQueueBatches) ? job.bufferQueueBatches : [];
    for (const batch of batches) {
      for (const item of Array.isArray(batch.items) ? batch.items : []) {
        const attempt = {
          ...item,
          batchId: batch.batchId,
          batchCreatedAt: batch.createdAt,
          batchStatus: batch.status,
          jobId: job.id,
          topic: job.topic,
          videoStatus: job.status
        };
        if (item.postId) trackedPostIds.set(String(item.postId), attempt);
        attempts.push(attempt);
      }
    }

    const legacy = Array.isArray(job.bufferQueuedPosts) ? job.bufferQueuedPosts : [];
    for (const item of legacy) {
      if (item.postId && trackedPostIds.has(String(item.postId))) continue;
      const attempt = {
        ...item,
        batchId: item.batchId || null,
        batchCreatedAt: item.queuedAt || null,
        batchStatus: "legacy",
        attemptStatus: "submitted",
        jobId: job.id,
        topic: job.topic,
        videoStatus: job.status
      };
      if (item.postId) trackedPostIds.set(String(item.postId), attempt);
      attempts.push(attempt);
    }
  }

  const enrichedAttempts = attempts.map(attempt => {
    const bufferPost = attempt.postId ? postsById.get(String(attempt.postId)) : null;
    const channel = channelById.get(String(attempt.channelId));
    let verificationStatus = "submission_failed";
    const attemptStatus = String(attempt.attemptStatus || attempt.status || "").toLowerCase();
    if (attemptStatus === "cancelled") verificationStatus = "cancelled";
    else if (attempt.postId) verificationStatus = bufferPost ? "matched" : "not_found";
    else if (["pending", "processing", "submitted"].includes(attemptStatus)) {
      verificationStatus = "pending";
    }
    return {
      ...attempt,
      channelName: attempt.channelName || channel?.name || "",
      platform: attempt.platform || channel?.service || "",
      verificationStatus,
      bufferStatus: bufferPost?.status || null,
      dueAt: bufferPost?.dueAt || attempt.dueAt || null,
      sentAt: bufferPost?.sentAt || null,
      bufferError: bufferPost?.error?.message || null,
      externalLink: bufferPost?.externalLink || null
    };
  });

  const enrichedPosts = bufferPosts.map(post => {
    const tracked = trackedPostIds.get(String(post.id));
    const channel = channelById.get(String(post.channelId));
    return {
      ...post,
      channelName: channel?.name || "",
      isStudioTracked: Boolean(tracked),
      jobId: tracked?.jobId || null,
      topic: tracked?.topic || null,
      batchId: tracked?.batchId || null
    };
  });

  const statusCounts = { scheduled: 0, sent: 0, error: 0, other: 0 };
  for (const post of bufferPosts) {
    const status = String(post.status || "").toLowerCase();
    if (status === "scheduled") statusCounts.scheduled += 1;
    else if (status === "sent") statusCounts.sent += 1;
    else if (status === "error") statusCounts.error += 1;
    else statusCounts.other += 1;
  }

  return {
    ok: true,
    syncedAt: syncInfo.syncedAt,
    historyWindowDays: syncInfo.historyWindowDays,
    pageCount: syncInfo.pageCount,
    postCount: enrichedPosts.length,
    hasMore: syncInfo.hasMore,
    channels,
    summary: {
      studioAttempts: enrichedAttempts.length,
      confirmedInBuffer: enrichedAttempts.filter(item => item.verificationStatus === "matched").length,
      submissionFailed: enrichedAttempts.filter(item => item.verificationStatus === "submission_failed").length,
      notFoundInBuffer: enrichedAttempts.filter(item => item.verificationStatus === "not_found").length,
      pendingVerification: enrichedAttempts.filter(item => item.verificationStatus === "pending").length,
      cancelled: enrichedAttempts.filter(item => item.verificationStatus === "cancelled").length,
      ...statusCounts
    },
    attempts: enrichedAttempts,
    posts: enrichedPosts
  };
}


app.get("/api/buffer/auto-refill", (_req, res) => {
  res.json({ ...readBufferAutoRefillSettings(), enabled: false, retired: true, lastRunMessage: "Buffer auto-refill is retired. Existing scheduled posts are unchanged.", emailConfigured: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM) });
});

app.put("/api/buffer/auto-refill", async (req, res) => {
  if (BUFFER_WORKFLOW_RETIRED) return res.status(410).json({ error: "Buffer auto-refill has been retired. Existing scheduled posts are unchanged." });
  if (typeof req.body?.enabled !== "boolean") {
    return res.status(400).json({ error: "enabled must be true or false." });
  }
  const current = readBufferAutoRefillSettings();
  const next = { ...current, enabled: req.body.enabled, lastRunMessage: req.body.enabled
    ? "Auto-Refill enabled. Starting the initial refill now."
    : "Auto-Refill is paused. Existing Buffer posts are unchanged." };
  writeBufferAutoRefillSettings(next);
  if (req.body.enabled) {
    const result = await runBufferAutoRefill({ force: true });
    return res.status(result.ok === false && !result.skipped ? 502 : 200).json({
      ...readBufferAutoRefillSettings(),
      ...result,
      emailConfigured: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM)
    });
  }
  return res.json({ ...next, emailConfigured: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM) });
});

app.post("/api/buffer/auto-refill/run", async (_req, res) => {
  if (BUFFER_WORKFLOW_RETIRED) return res.status(410).json({ error: "Buffer auto-refill has been retired. Existing scheduled posts are unchanged." });
  try {
    const result = await runBufferAutoRefill({ force: true });
    return res.status(result.ok === false && !result.skipped ? 502 : 200).json({
      ...readBufferAutoRefillSettings(),
      ...result,
      emailConfigured: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM)
    });
  } catch (error) {
    return res.status(502).json({ error: error.message || "Auto-Refill could not run." });
  }
});

let bufferTrackerInFlight = null;
let bufferTrackerCache = null;
const BUFFER_TRACKER_CACHE_MS = 60 * 1000;

app.get("/api/buffer/publishing-tracker", async (_req, res) => {
  if (!BUFFER_API_KEY) {
    return res.status(503).json({ error: "BUFFER_API_KEY local .env में configure नहीं है।" });
  }

  if (bufferTrackerCache && Date.now() - bufferTrackerCache.cachedAt < BUFFER_TRACKER_CACHE_MS) {
    return res.json(bufferTrackerCache.snapshot);
  }

  if (!bufferTrackerInFlight) {
    bufferTrackerInFlight = (async () => {
      const startedAt = Date.now();
      const historyWindowDays = 730;
      const startDate = new Date(Date.now() - historyWindowDays * 24 * 60 * 60 * 1000).toISOString();
      const bufferData = await fetchBufferOrganizationsAndChannels();
      const channels = bufferData.organizations.flatMap(organization =>
        (organization.channels || []).map(channel => ({
          ...channel,
          organizationId: organization.id,
          organizationName: organization.name
        }))
      );
      const organizationResults = await Promise.all(bufferData.organizations.map(organization =>
        fetchBufferPostsForOrganization(
          organization,
          (organization.channels || []).map(channel => channel.id),
          startDate
        )
      ));
      const bufferPosts = organizationResults.flatMap(result => result.posts);
      const pageCount = organizationResults.reduce((total, result) => total + result.pageCount, 0);
      const hasMore = organizationResults.some(result => result.hasMore);

      // Reconcile saved records using the posts already fetched above. Do not
      // issue one additional Buffer API request for every saved Post ID.
      await syncPublishedBufferStatuses(bufferPosts);
      const jobs = readJobs();
      const snapshot = buildPublishingTrackerSnapshot(jobs, bufferPosts, channels, {
        syncedAt: new Date().toISOString(),
        historyWindowDays,
        pageCount,
        hasMore
      });
      console.info("[buffer-tracker] synced posts=" + bufferPosts.length +
        " attempts=" + snapshot.attempts.length + " pages=" + pageCount +
        " in " + (Date.now() - startedAt) + "ms");
      return snapshot;
    })().finally(() => {
      bufferTrackerInFlight = null;
    });
  }

  try {
    const snapshot = await bufferTrackerInFlight;
    bufferTrackerCache = { snapshot, cachedAt: Date.now() };
    return res.json(snapshot);
  } catch (error) {
    console.error("[buffer-tracker] failed: " + (error.message || "Unknown sync error"));
    return res.status(error.status || 502).json({
      error: error.message || "Buffer publishing records sync नहीं हो पाए।"
    });
  }
});

async function fetchBufferPostById(postId) {
  const query = `query PublishingTrackerPost($input: PostInput!) {
    post(input: $input) { id status dueAt channelId channelService }
  }`;
  const data = await callBufferApi(query, { input: { id: postId } });
  return data.post || null;
}

function updateLocalBufferPostRecords(postId, updater) {
  const jobs = readJobs();
  let changed = false;
  for (const job of jobs) {
    for (const batch of Array.isArray(job.bufferQueueBatches) ? job.bufferQueueBatches : []) {
      for (const item of Array.isArray(batch.items) ? batch.items : []) {
        if (String(item.postId || "") === String(postId)) {
          updater(item);
          changed = true;
        }
      }
    }
    for (const item of Array.isArray(job.bufferQueuedPosts) ? job.bufferQueuedPosts : []) {
      if (String(item.postId || "") === String(postId)) {
        updater(item);
        changed = true;
      }
    }
  }
  if (changed) writeJobs(jobs);
}

app.post("/api/buffer/posts/:id/reschedule", async (req, res) => {
  if (BUFFER_WORKFLOW_RETIRED) return res.status(410).json({ error: "Buffer post changes are retired. Existing scheduled posts are unchanged." });
  if (!BUFFER_API_KEY) return res.status(503).json({ error: "BUFFER_API_KEY local .env में configure नहीं है।" });
  const postId = String(req.params.id || "").trim();
  if (!postId) return res.status(400).json({ error: "Buffer Post ID जरूरी है।" });
  let dueAt;
  try {
    dueAt = validateScheduledAt(req.body?.dueAt);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  if (!dueAt) return res.status(400).json({ error: "नई publishing date और time चुनें।" });

  try {
    const existing = await fetchBufferPostById(postId);
    if (!existing) return res.status(404).json({ error: "यह post Buffer में नहीं मिली। पहले Sync with Buffer करें।" });
    if (String(existing.status || "").toLowerCase() !== "scheduled") {
      return res.status(409).json({ error: "केवल Scheduled post को reschedule किया जा सकता है। Published या failed post को यहाँ से नहीं बदलेंगे।" });
    }
    const mutation = `mutation ReschedulePost($input: EditPostInput!) {
      editPost(input: $input) {
        ... on PostActionSuccess { post { id status dueAt channelId } }
        ... on MutationError { message }
      }
    }`;
    const result = await callBufferApi(mutation, { input: { id: postId, mode: "customScheduled", dueAt } });
    const action = result.editPost;
    if (action?.message || !action?.post?.id) {
      throw new Error(action?.message || "Buffer ने updated post details वापस नहीं किए।");
    }
    updateLocalBufferPostRecords(postId, item => {
      item.dueAt = action.post.dueAt || dueAt;
      item.rescheduledAt = new Date().toISOString();
      item.scheduleMode = "custom";
    });
    return res.json({ ok: true, post: action.post });
  } catch (error) {
    console.error("[buffer-reschedule] " + (error.message || "Unknown reschedule error"));
    return res.status(error.status || 502).json({ error: error.message || "Buffer post reschedule नहीं हो पाई।" });
  }
});

app.delete("/api/buffer/posts/:id", async (req, res) => {
  if (BUFFER_WORKFLOW_RETIRED) return res.status(410).json({ error: "Buffer post cancellation is retired. Existing scheduled posts are unchanged." });
  if (!BUFFER_API_KEY) return res.status(503).json({ error: "BUFFER_API_KEY local .env में configure नहीं है।" });
  const postId = String(req.params.id || "").trim();
  if (!postId) return res.status(400).json({ error: "Buffer Post ID जरूरी है।" });

  try {
    const existing = await fetchBufferPostById(postId);
    if (!existing) return res.status(404).json({ error: "यह post Buffer में नहीं मिली। पहले Sync with Buffer करें।" });
    if (String(existing.status || "").toLowerCase() !== "scheduled") {
      return res.status(409).json({ error: "सिर्फ Scheduled और अभी publish न हुई post cancel की जा सकती है।" });
    }
    const mutation = `mutation CancelScheduledPost($input: DeletePostInput!) {
      deletePost(input: $input) {
        ... on DeletePostSuccess { id }
        ... on VoidMutationError { message }
      }
    }`;
    const result = await callBufferApi(mutation, { input: { id: postId } });
    const action = result.deletePost;
    if (action?.message || !action?.id) {
      throw new Error(action?.message || "Buffer ने cancellation confirm नहीं की।");
    }
    updateLocalBufferPostRecords(postId, item => {
      item.attemptStatus = "cancelled";
      item.cancelledAt = new Date().toISOString();
      item.error = "Cancelled in Buffer";
    });
    return res.json({ ok: true, id: action.id });
  } catch (error) {
    console.error("[buffer-cancel] " + (error.message || "Unknown cancel error"));
    return res.status(error.status || 502).json({ error: error.message || "Buffer post cancel नहीं हो पाई।" });
  }
});

app.get("/api/buffer/status", async (_req, res) => {
  if (!BUFFER_API_KEY) {
    return res.json({
      configured: false,
      connected: false,
      message: "BUFFER_API_KEY local .env में जोड़ें।"
    });
  }
  try {
    const data = await fetchBufferOrganizationsAndChannels();
    res.json({
      configured: true,
      connected: true,
      ...data,
      mediaHosting: {
        provider: "Cloudinary",
        configured: Boolean(CLOUDINARY_CLOUD_NAME && CLOUDINARY_UPLOAD_PRESET),
        cloudName: CLOUDINARY_CLOUD_NAME,
        uploadPreset: CLOUDINARY_UPLOAD_PRESET
      }
    });
  } catch (error) {
    console.error("[buffer-status] " + (error.message || "Unknown connection error"));
    res.status(error.status || 502).json({
      configured: true,
      connected: false,
      error: error.message || "Buffer से connect नहीं हो पाया।"
    });
  }
});


app.post("/api/monitoring/check", async (_req, res) => {
  if (!BUFFER_API_KEY) {
    return res.status(503).json({ ok: false, connected: false, message: "BUFFER_API_KEY local .env में configure नहीं है।" });
  }
  try {
    const data = await fetchBufferOrganizationsAndChannels();
    const channels = (data.organizations || []).flatMap(item => item.channels || []);
    return res.json({ ok: true, connected: true, channelCount: channels.length, message: "Buffer connected · " + channels.length + " channel(s) found" });
  } catch (error) {
    return res.status(error.status || 502).json({ ok: false, connected: false, message: error.message || "Buffer connection check failed" });
  }
});

app.post("/api/monitoring/test-email", async (_req, res) => {
  try {
    const result = await sendAutoRefillEmail({
      subject: "[Antardrishti] Test email",
      text: "This is a test email from Antardrishti AI Video Studio.\nTime: " + new Date().toISOString(),
      to: process.env.EMAIL_TO || "anshumanknp@gmail.com"
    });
    if (!result.sent) return res.status(503).json({ ok: false, error: result.reason || "Email is not configured." });
    return res.json({ ok: true, message: "Test email sent to " + (process.env.EMAIL_TO || "anshumanknp@gmail.com") + ".", id: result.id || null });
  } catch (error) {
    return res.status(502).json({ ok: false, error: error.message || "Test email failed." });
  }
});

app.post("/api/jobs/:id/generate-social-copy", async (req, res) => {
  const { jobs, job } = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Video brief not found." });
  const script = job.scriptData;
  if (!script || !String(script.voiceover || "").trim()) {
    return res.status(400).json({ error: "पहले Hindi video script generate करें।" });
  }

  const schema = {
    type: "object",
    properties: {
      facebookCaption: { type: "string" },
      instagramCaption: { type: "string" },
      youtubeTitle: { type: "string" },
      youtubeDescription: { type: "string" },
      youtubeTags: { type: "string", description: "8 to 12 comma-separated English lowercase YouTube search keyword phrases, no # symbols, under 500 characters." }
    },
    required: ["facebookCaption", "instagramCaption", "youtubeTitle", "youtubeDescription", "youtubeTags"]
  };

  try {
    const payload = await callGemini({
      model: GEMINI_TEXT_MODEL,
      input: [
        "Create platform-specific publishing copy for one Antardrishti Hindi self-awareness short video.",
        "Use the video script below as the only source. Preserve its meaning. Do not invent statistics, medical claims, diagnoses, cures or promises.",
        "Write natural Hindi in Devanagari, with roughly 90% Hindi and at most 10% natural English.",
        "All hashtags must be English lowercase words. Add a small relevant set; do not stuff hashtags.",
        "FACEBOOK: write a warm, readable caption with a strong first line, 2 short paragraphs, a clear CTA and 3 to 5 lowercase English hashtags. Aim for 50 to 90 words.",
        "INSTAGRAM: write a distinct Reel caption, not a copy of Facebook. Put a strong hook in the first line, keep it concise, include a natural CTA and 5 to 8 lowercase English hashtags. Use emojis sparingly.",
        "YOUTUBE SHORTS: write a clear Hindi title of no more than 80 characters (never exceed 100). Put the main search phrase naturally in the title and first two description lines. Write a separate description of 2 to 4 short lines with a CTA and 3 to 5 lowercase English hashtags.",
        "YOUTUBE SEO TAGS: create 8 to 12 precise English lowercase search keyword phrases, comma-separated, no # symbols, no duplicates, no broad unrelated words, under 500 characters total. They must match the video's actual topic. Buffer's API does not expose YouTube's native tags field, so weave the most important 2 to 4 phrases naturally into the title and first two description lines. Do not append a keyword dump to the description.",
        "Do not include platform labels, quotation marks around the copy, markdown code fences or explanations.",
        "Return only valid JSON matching this schema: " + JSON.stringify(schema),
        "VIDEO TOPIC: " + job.topic,
        "VIDEO TITLE: " + (script.title || ""),
        "OPENING HOOK: " + (script.hook || ""),
        "VOICEOVER: " + script.voiceover,
        "CALL TO ACTION: " + (script.cta || "")
      ].join("\n"),
      response_format: { type: "text", mime_type: "application/json", schema },
      generation_config: { max_output_tokens: 1400 }
    });

    let copy;
    try { copy = JSON.parse(getModelText(payload)); }
    catch { return res.status(502).json({ error: "Social Media Pack का response सही JSON नहीं था। फिर कोशिश करें।" }); }

    for (const field of schema.required) {
      if (typeof copy[field] !== "string" || !copy[field].trim()) {
        return res.status(502).json({ error: "Social Media Pack में " + field + " खाली है। फिर कोशिश करें।" });
      }
      copy[field] = copy[field].trim();
    }
    if (copy.youtubeTitle.length > 100) {
      return res.status(422).json({ error: "YouTube title 100 characters से लंबा आया। Social Media Pack फिर generate करें।" });
    }
    copy.youtubeTags = copy.youtubeTags.split(",").map(tag => tag.trim().toLowerCase()).filter(Boolean)
      .filter((tag, index, all) => all.indexOf(tag) === index).join(", ").slice(0, 500);
    if (!copy.youtubeTags) {
      return res.status(422).json({ error: "YouTube SEO tags खाली आए। Social Media Pack फिर generate करें।" });
    }

    job.platformCopy = copy;
    resetBufferApprovalIfContentChanged(job);
    job.updatedAt = new Date().toISOString();
    writeJobs(jobs);
    res.json({ ok: true, platformCopy: copy, job });
  } catch (error) {
    console.error("[social-copy] " + (error.message || "Unknown Gemini error"));
    res.status(error.status || 502).json({
      error: error.message || "Social Media Pack generate नहीं हो पाया।"
    });
  }
});

app.post("/api/jobs/:id/buffer/queue", async (req, res) => {
  if (BUFFER_WORKFLOW_RETIRED) return res.status(410).json({ error: "New Buffer scheduling is retired. Use Direct Meta Publishing or the YouTube workflow." });
  const { jobs, job } = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Video brief not found." });
  if (!BUFFER_API_KEY) {
    return res.status(503).json({ error: "पहले local .env में BUFFER_API_KEY जोड़ें और server restart करें।" });
  }

  const channelId = String(req.body?.channelId || "").trim();
  const videoUrl = String(req.body?.videoUrl || "").trim();
  if (!channelId) return res.status(400).json({ error: "Buffer channel चुनें।" });

  try {
    const videoFingerprint = assertBufferPublishAllowed(job, { channelId, videoUrl });
    const bufferData = await fetchBufferOrganizationsAndChannels();
    const channel = bufferData.organizations
      .flatMap(organization => organization.channels)
      .find(item => item.id === channelId);
    if (!channel) return res.status(400).json({ error: "Selected Buffer channel आपके connected account में नहीं मिला।" });

    // Single-channel Queue follows the same one-post-per-channel-per-local-day rule as Queue All.
    const organization = bufferData.organizations.find(item =>
      (item.channels || []).some(candidate => candidate.id === channel.id)
    );
    if (!organization) throw new Error("Selected Buffer channel का organization नहीं मिला।");
    const scheduleStartDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const scheduleLookup = await fetchBufferPostsForOrganization(organization, [channel.id], scheduleStartDate);
    if (scheduleLookup.hasMore) {
      throw new Error("Buffer की existing posts पूरी तरह नहीं पढ़ी जा सकीं। Duplicate daily scheduling से बचने के लिए Queue रोक दी गई है। Publishing Centre sync करके फिर कोशिश करें।");
    }
    const schedule = findNextAvailableChannelSchedule({
      channelId: channel.id,
      timeZone: channel.timezone || "Asia/Kolkata",
      bufferPosts: scheduleLookup.posts,
      jobs,
      now: new Date().toISOString(),
      preferredHour: 10,
      preferredMinute: 0
    });

    // Always publish the saved copy that was reviewed and approved; ignore unsaved browser edits.
    const platformCopy = job.platformCopy;
    const input = buildBufferVideoPostInput({
      channel,
      videoUrl,
      platformCopy,
      isAiGenerated: req.body?.isAiGenerated !== false,
      scheduledAt: schedule.dueAt,
      videoTitle: job.scriptData?.title || job.topic
    });

    const mutation = `mutation CreatePost($input: CreatePostInput!) {
      createPost(input: $input) {
        ... on PostActionSuccess {
          post { id text dueAt status channelId }
        }
        ... on MutationError { message }
      }
    }`;
    const result = await callBufferApi(mutation, { input });
    const action = result.createPost;
    if (action?.message) throw new Error(action.message);
    if (!action?.post?.id) throw new Error("Buffer ने post ID वापस नहीं किया।");
    recordBufferQueuePost(job, {
      videoFingerprint,
      postId: action.post.id,
      channelId: channel.id,
      channelName: channel.name,
      platform: channel.service,
      dueAt: action.post.dueAt || schedule.dueAt,
      dailyLimitDate: action.post.dueAt || schedule.dueAt
    });
    if (platformCopy && typeof platformCopy === "object") {
      const savedCopy = {};
      for (const field of ["facebookCaption", "instagramCaption", "youtubeTitle", "youtubeDescription", "youtubeTags"]) {
        if (typeof platformCopy[field] === "string") {
          savedCopy[field] = platformCopy[field].trim().slice(0, field === "youtubeTitle" ? 100 : 5000);
        }
      }
      job.platformCopy = savedCopy;
    }
    job.updatedAt = new Date().toISOString();
    writeJobs(jobs);
    res.json({
      ok: true,
      queued: true,
      platform: channel.service,
      channelName: channel.name,
      post: { ...action.post, dueAt: action.post.dueAt || schedule.dueAt },
      scheduleMode: "automatic_daily",
      scheduledLocalDate: schedule.date,
      channelTimezone: schedule.timeZone,
      job
    });
  } catch (error) {
    const existing = findExistingBufferQueuePost(job, { channelId, videoUrl });
    if (existing?.postId && /already been added|already recorded/i.test(error.message || "")) {
      let post = null;
      try { post = await fetchBufferPostById(existing.postId); } catch { /* Background sync can retry. */ }
      job.status = "exported";
      job.bufferExportedAt = job.bufferExportedAt || existing.queuedAt || new Date().toISOString();
      job.updatedAt = new Date().toISOString();
      writeJobs(jobs);
      return res.json({
        ok: true,
        queued: true,
        alreadyQueued: true,
        platform: channel?.service || existing.platform,
        channelName: channel?.name || existing.channelName,
        post: post || { id: existing.postId, status: "scheduled", dueAt: existing.dueAt || null },
        job
      });
    }
    res.status(error.status || 502).json({
      error: error.message || "Buffer Queue में post नहीं जा पाया।"
    });
  }
});


app.post("/api/jobs/:id/buffer/media", (req, res) => {
  const { jobs, job } = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Video brief not found." });
  if (!["approved", "exported", "partially_published", "published"].includes(job.status)) {
    return res.status(409).json({ error: "पहले final video review करके job को Approved करें।" });
  }
  try {
    const videoUrl = validatePublicVideoUrl(req.body?.videoUrl);
    job.bufferVideoUrl = videoUrl;
    job.updatedAt = new Date().toISOString();
    writeJobs(jobs);
    res.json({ ok: true, videoUrl, job });
  } catch (error) {
    res.status(400).json({ error: error.message || "Hosted video URL सही नहीं है।" });
  }
});

app.delete("/api/jobs/:id/buffer/media", (req, res) => {
  const { jobs, job } = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Video brief not found." });
  delete job.bufferVideoUrl;
  job.updatedAt = new Date().toISOString();
  writeJobs(jobs);
  res.json({ ok: true, job });
});

app.post("/api/jobs/:id/buffer/queue-all", async (req, res) => {
  if (BUFFER_WORKFLOW_RETIRED) return res.status(410).json({ error: "New Buffer scheduling is retired. Use Direct Meta Publishing or the YouTube workflow." });
  const { jobs, job } = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Video brief not found." });
  if (!BUFFER_API_KEY) {
    return res.status(503).json({ error: "पहले local .env में BUFFER_API_KEY जोड़ें और server restart करें।" });
  }
  if (!["approved", "exported"].includes(job.status)) {
    return res.status(409).json({ error: "Publishing blocked: final video और captions review करके status Approved करें।" });
  }

  const channelIds = Array.isArray(req.body?.channelIds)
    ? [...new Set(req.body.channelIds.map(value => String(value || "").trim()).filter(Boolean))]
    : [];
  if (!channelIds.length) return res.status(400).json({ error: "कम-से-कम एक Buffer channel चुनें।" });

  const rawChannelSchedules = req.body?.channelSchedules ?? {};
  if (!rawChannelSchedules || typeof rawChannelSchedules !== "object" || Array.isArray(rawChannelSchedules)) {
    return res.status(400).json({ error: "Per-channel schedule details सही format में नहीं हैं।" });
  }
  const channelSchedules = {};
  try {
    for (const channelId of channelIds) {
      const requested = rawChannelSchedules[channelId];
      channelSchedules[channelId] = requested ? validateScheduledAt(requested) : null;
    }
  } catch (error) {
    return res.status(400).json({ error: error.message || "एक या अधिक publishing times सही नहीं हैं।" });
  }

  let videoUrl;
  try {
    videoUrl = validatePublicVideoUrl(req.body?.videoUrl || job.bufferVideoUrl);
  } catch (error) {
    return res.status(400).json({ error: error.message || "Public video URL सही नहीं है।" });
  }

  const platformCopy = job.platformCopy;
  if (!platformCopy || !platformCopy.facebookCaption || !platformCopy.instagramCaption ||
      !platformCopy.youtubeTitle || !platformCopy.youtubeDescription || !platformCopy.youtubeTags) {
    return res.status(409).json({ error: "तीनों platforms की saved social copy और YouTube SEO pack पहले generate करके review करें।" });
  }

  const queueBatch = {
    batchId: randomUUID(),
    createdAt: new Date().toISOString(),
    completedAt: null,
    status: "processing",
    jobId: job.id,
    topic: job.topic,
    requestedChannelIds: channelIds,
    items: channelIds.map(channelId => ({
      channelId,
      channelName: "",
      platform: "",
      attemptStatus: "pending",
      scheduleMode: channelSchedules[channelId] ? "custom" : "queue",
      requestedDueAt: channelSchedules[channelId] || null,
      postId: null,
      dueAt: null,
      bufferStatus: null,
      error: null
    }))
  };
  if (!Array.isArray(job.bufferQueueBatches)) job.bufferQueueBatches = [];
  job.bufferQueueBatches.push(queueBatch);
  if (job.bufferQueueBatches.length > 100) {
    job.bufferQueueBatches.splice(0, job.bufferQueueBatches.length - 100);
  }
  writeJobs(jobs);

  const queueStartedAt = Date.now();
  console.info("[buffer-queue-all] started job=" + job.id + " selectedChannels=" + channelIds.length);
  try {
    const bufferData = await fetchBufferOrganizationsAndChannels();
    const availableChannels = bufferData.organizations.flatMap(organization => organization.channels);
    console.info("[buffer-queue-all] Buffer channel lookup completed in " + (Date.now() - queueStartedAt) + "ms; availableChannels=" + availableChannels.length);
    const selectedChannels = [];
    const failures = [];
    for (const channelId of channelIds) {
      const channel = availableChannels.find(item => item.id === channelId);
      const attempt = queueBatch.items.find(item => item.channelId === channelId);
      if (!channel) {
        const error = "यह Buffer channel connected account में नहीं मिला।";
        failures.push({ channelId, error });
        Object.assign(attempt || {}, { attemptStatus: "failed", error });
      } else if (!["facebook", "instagram", "youtube"].includes(String(channel.service || "").toLowerCase())) {
        const error = "यह platform इस publishing workflow में supported नहीं है।";
        failures.push({ channelId, error });
        Object.assign(attempt || {}, {
          channelName: channel.name,
          platform: channel.service,
          attemptStatus: "failed",
          error
        });
      } else {
        // The app assigns one free local calendar date per selected channel.
        Object.assign(attempt || {}, {
          channelName: channel.name,
          platform: channel.service,
          attemptStatus: "processing"
        });
        selectedChannels.push(channel);
      }
    }

    // Read existing Buffer posts before assigning a date to each selected channel.
    // Incomplete history is a hard stop: never guess and risk duplicate daily posts.
    const selectedIdsByOrganization = new Map();
    for (const channel of selectedChannels) {
      const organization = bufferData.organizations.find(item =>
        (item.channels || []).some(candidate => candidate.id === channel.id)
      );
      if (!organization) throw new Error("Selected Buffer channel का organization नहीं मिला।");
      if (!selectedIdsByOrganization.has(organization.id)) selectedIdsByOrganization.set(organization.id, []);
      selectedIdsByOrganization.get(organization.id).push(channel.id);
    }
    const scheduleStartDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const scheduleLookups = await Promise.all([...selectedIdsByOrganization.entries()].map(async ([organizationId, ids]) => {
      const organization = bufferData.organizations.find(item => item.id === organizationId);
      return fetchBufferPostsForOrganization(organization, ids, scheduleStartDate);
    }));
    if (scheduleLookups.some(result => result.hasMore)) {
      throw new Error("Buffer की existing posts पूरी तरह नहीं पढ़ी जा सकीं। Duplicate daily scheduling से बचने के लिए queue रोक दी गई है। Publishing Centre sync करके फिर कोशिश करें।");
    }
    const existingBufferPosts = scheduleLookups.flatMap(result => result.posts);
    for (const channel of selectedChannels) {
      const schedule = findNextAvailableChannelSchedule({
        channelId: channel.id,
        timeZone: channel.timezone || "Asia/Kolkata",
        bufferPosts: existingBufferPosts,
        jobs: jobs.map(candidate => candidate.id === job.id
          ? { ...candidate, bufferQueueBatches: (candidate.bufferQueueBatches || []).filter(batch => batch.batchId !== queueBatch.batchId) }
          : candidate),
        now: new Date().toISOString(),
        preferredHour: 10,
        preferredMinute: 0
      });
      channelSchedules[channel.id] = schedule.dueAt;
      const attempt = queueBatch.items.find(item => item.channelId === channel.id);
      Object.assign(attempt || {}, {
        scheduleMode: "automatic_daily",
        requestedDueAt: schedule.dueAt,
        scheduledLocalDate: schedule.date,
        channelTimezone: schedule.timeZone
      });
    }

    const mutation = `mutation CreatePost($input: CreatePostInput!) {
      createPost(input: $input) {
        ... on PostActionSuccess {
          post { id text dueAt status channelId }
        }
        ... on MutationError { message }
      }
    }`;
    const queueOutcomes = await Promise.all(selectedChannels.map(async channel => {
      const platform = String(channel.service || "channel").toLowerCase();
      console.info("[buffer-queue] started " + platform + " · " + channel.name);
      try {
        const videoFingerprint = assertBufferPublishAllowed(job, {
          channelId: channel.id,
          videoUrl
        });
        const scheduledAt = channelSchedules[channel.id] || null;
        const input = buildBufferVideoPostInput({
          channel,
          videoUrl,
          platformCopy,
          isAiGenerated: req.body?.isAiGenerated !== false,
          scheduledAt,
          videoTitle: job.scriptData?.title || job.topic
        });
        const result = await callBufferApi(mutation, { input });
        const action = result.createPost;
        if (action?.message) throw new Error(action.message);
        if (!action?.post?.id) throw new Error("Buffer ने post ID वापस नहीं किया।");
        const confirmedDueAt = action.post.dueAt || scheduledAt;
        const savedPost = recordBufferQueuePost(job, {
          videoFingerprint,
          postId: action.post.id,
          channelId: channel.id,
          channelName: channel.name,
          platform: channel.service,
          dueAt: confirmedDueAt,
          dailyLimitDate: confirmedDueAt
        });
        savedPost.batchId = queueBatch.batchId;
        savedPost.scheduleMode = "automatic_daily";
        const attempt = queueBatch.items.find(item => item.channelId === channel.id);
        Object.assign(attempt || {}, {
          attemptStatus: "submitted",
          scheduleMode: "automatic_daily",
          requestedDueAt: scheduledAt,
          postId: action.post.id,
          dueAt: confirmedDueAt,
          bufferStatus: action.post.status || "scheduled",
          submittedAt: new Date().toISOString(),
          error: null
        });
        writeJobs(jobs);
        console.info("[buffer-queue] queued " + platform + " · " + channel.name + " · " + action.post.id);
        return {
          result: {
            queued: true,
            postId: action.post.id,
            channelId: channel.id,
            channelName: channel.name,
            platform: channel.service,
            dueAt: confirmedDueAt,
            scheduleMode: "automatic_daily",
            requestedDueAt: scheduledAt
          },
          failure: null
        };
      } catch (error) {
        const existing = findExistingBufferQueuePost(job, { channelId: channel.id, videoUrl });
        if (existing?.postId && /already been added|already recorded/i.test(error.message || "")) {
          const attempt = queueBatch.items.find(item => item.channelId === channel.id);
          let existingPost = null;
          try { existingPost = await fetchBufferPostById(existing.postId); } catch { /* Keep the saved post ID; background sync will retry. */ }
          Object.assign(attempt || {}, {
            attemptStatus: "submitted",
            postId: existing.postId,
            dueAt: existingPost?.dueAt || existing.dueAt || null,
            bufferStatus: existingPost?.status || "scheduled",
            submittedAt: existing.queuedAt || new Date().toISOString(),
            alreadyQueued: true,
            error: null
          });
          writeJobs(jobs);
          console.info("[buffer-queue] reused existing " + platform + " · " + channel.name + " · " + existing.postId);
          return {
            result: {
              queued: true,
              alreadyQueued: true,
              postId: existing.postId,
              channelId: channel.id,
              channelName: channel.name,
              platform: channel.service,
              dueAt: existingPost?.dueAt || existing.dueAt || null,
              scheduleMode: "automatic_daily",
              requestedDueAt: channelSchedules[channel.id] || null
            },
            failure: null
          };
        }
        const message = error.message || "इस channel पर post queue नहीं हो पाई।";
        const attempt = queueBatch.items.find(item => item.channelId === channel.id);
        Object.assign(attempt || {}, {
          attemptStatus: "failed",
          failedAt: new Date().toISOString(),
          error: message
        });
        writeJobs(jobs);
        console.error("[buffer-queue] failed " + platform + " · " + channel.name + ": " + message);
        return {
          result: null,
          failure: {
            channelId: channel.id,
            channelName: channel.name,
            platform: channel.service,
            error: message
          }
        };
      }
    }));
    const results = queueOutcomes.map(item => item.result).filter(Boolean);
    failures.push(...queueOutcomes.map(item => item.failure).filter(Boolean));

    queueBatch.status = results.length === 0 ? "failed" : failures.length ? "partial" : "submitted";
    queueBatch.completedAt = new Date().toISOString();

    if (results.length) {
      job.bufferVideoUrl = videoUrl;
      job.status = "exported";
      job.bufferExportedAt = new Date().toISOString();
      job.updatedAt = new Date().toISOString();
      writeJobs(jobs);
    }
    const status = results.length === 0 ? 502 : failures.length ? 207 : 200;
    console.info("[buffer-queue-all] completed in " + (Date.now() - queueStartedAt) +
      "ms; queued=" + results.length + "; failed=" + failures.length);
    writeJobs(jobs);
    res.status(status).json({
      ok: results.length > 0 && failures.length === 0,
      queuedCount: results.length,
      failedCount: failures.length,
      results,
      failures,
      job
    });
  } catch (error) {
    queueBatch.status = "failed";
    queueBatch.completedAt = new Date().toISOString();
    for (const attempt of queueBatch.items) {
      if (["pending", "processing"].includes(attempt.attemptStatus)) {
        attempt.attemptStatus = "failed";
        attempt.failedAt = queueBatch.completedAt;
        attempt.error = error.message || "Buffer queue request पूरी नहीं हो सकी।";
      }
    }
    writeJobs(jobs);
    console.error("[buffer-queue-all] failed after " + (Date.now() - queueStartedAt) +
      "ms: " + (error.message || "Unknown queue error"));
    res.status(error.status || 502).json({
      error: error.message || "Buffer से channel list या queue request पूरी नहीं हो सकी।",
      job
    });
  }
});

app.get("/api/brand/logo", (_req, res) => {
  try {
    const brand = JSON.parse(fs.readFileSync(BRAND_LOGO_META_FILE, "utf8"));
    if (!brand?.fileName || !fs.existsSync(path.join(OUTPUT_DIR, brand.fileName))) {
      return res.json({ ok: true, logo: null });
    }
    return res.json({
      ok: true,
      logo: {
        url: "/outputs/" + brand.fileName,
        mimeType: brand.mimeType,
        fileName: brand.fileName,
        updatedAt: brand.updatedAt
      }
    });
  } catch {
    return res.json({ ok: true, logo: null });
  }
});

app.post("/api/brand/logo", (req, res) => {
  const dataUrl = req.body?.dataUrl;
  if (typeof dataUrl !== "string") {
    return res.status(400).json({ error: "Logo image upload नहीं हुई।" });
  }

  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return res.status(400).json({ error: "केवल PNG, JPG या WebP logo upload करें।" });
  }

  const mimeType = match[1];
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > 1.5 * 1024 * 1024) {
    return res.status(413).json({ error: "Logo file 1.5 MB से छोटी रखें।" });
  }

  const validSignature =
    (mimeType === "image/png" && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    (mimeType === "image/jpeg" && buffer[0] === 0xff && buffer[1] === 0xd8) ||
    (mimeType === "image/webp" && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP");
  if (!validSignature) {
    return res.status(400).json({ error: "Logo file format सही नहीं है। PNG, JPG या WebP चुनें।" });
  }

  const extension = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png";
  const fileName = "antardrishti-brand-logo." + extension;
  const previousName = (() => {
    try { return JSON.parse(fs.readFileSync(BRAND_LOGO_META_FILE, "utf8"))?.fileName || ""; }
    catch { return ""; }
  })();

  fs.writeFileSync(path.join(OUTPUT_DIR, fileName), buffer);
  if (previousName && previousName !== fileName) {
    fs.rmSync(path.join(OUTPUT_DIR, path.basename(previousName)), { force: true });
  }

  const logo = {
    fileName,
    mimeType,
    updatedAt: new Date().toISOString()
  };
  fs.writeFileSync(BRAND_LOGO_META_FILE, JSON.stringify(logo, null, 2), "utf8");
  res.json({
    ok: true,
    logo: {
      url: "/outputs/" + fileName,
      mimeType,
      fileName,
      updatedAt: logo.updatedAt
    }
  });
});

app.delete("/api/brand/logo", (_req, res) => {
  try {
    const logo = JSON.parse(fs.readFileSync(BRAND_LOGO_META_FILE, "utf8"));
    if (logo?.fileName) {
      fs.rmSync(path.join(OUTPUT_DIR, path.basename(logo.fileName)), { force: true });
    }
    fs.rmSync(BRAND_LOGO_META_FILE, { force: true });
  } catch { /* No saved brand logo. */ }
  res.json({ ok: true });
});


app.get("/api/voice-studio/status", async (_req, res) => {
  const status = await getVoiceStudioStatus();
  res.json(status);
});

app.get("/api/voice-studio/voices", async (_req, res) => {
  try {
    const profiles = await listVoiceStudioProfiles();
    res.json({ ok: true, profiles });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message || "VoiceStudio profiles load नहीं हो पाए।" });
  }
});

app.get("/api/rendering/mode", (_req, res) => {
  const serverSideAvailable = isServerRenderingAvailable();
  res.json({
    serverSideAvailable,
    engine: serverSideAvailable ? "ffmpeg" : "browser",
    message: serverSideAvailable
      ? "Server-side FFmpeg rendering is ready."
      : "Server FFmpeg या Hindi font उपलब्ध नहीं है; इस machine पर browser rendering इस्तेमाल होगी."
  });
});

app.post("/api/jobs/:id/render", (req, res) => {
  if (!isServerRenderingAvailable()) {
    return res.status(503).json({ error: "Server-side rendering अभी उपलब्ध नहीं है। इस computer पर FFmpeg और Noto Sans Devanagari install करें।" });
  }
  const { jobs, job } = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Video brief not found." });
  if (!job.scriptData?.scenes?.length) {
    return res.status(400).json({ error: "पहले Hindi script और scene plan तैयार करें।" });
  }
  const allowedVideoStyles = ["color-pop", "clean-documentary", "bold-creator", "cinematic-gold"];
  const requestedStyle = String(req.body?.videoStyleId || job.videoStyleId || "clean-documentary");
  if (!allowedVideoStyles.includes(requestedStyle)) {
    return res.status(400).json({ error: "Invalid video theme selected." });
  }
  job.videoStyleId = requestedStyle;
  try {
    const queued = enqueueRenderTask(RENDER_QUEUE_FILE, job.id);
    job.renderStatus = queued.task.status;
    job.renderTaskId = queued.task.id;
    job.renderProgress = queued.task.progress;
    job.renderStage = queued.task.stage;
    job.renderError = "";
    job.updatedAt = new Date().toISOString();
    writeJobs(jobs);
    res.status(202).json({ ok: true, created: queued.created, task: queued.task, job });
  } catch (error) {
    res.status(500).json({ error: error.message || "Render queue में video add नहीं हो पाई।" });
  }
});

app.get("/api/jobs/:id/render-status", (req, res) => {
  const { job } = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Video brief not found." });
  const tasks = readRenderQueue(RENDER_QUEUE_FILE).filter(task => task.jobId === job.id);
  const task = tasks.at(-1) || null;
  res.json({ ok: true, task, job });
});

const PERFORMANCE_FILE = path.join(DATA_DIR, "reel-performance.json");

function getBufferMetricMap(post) {
  const map = {};
  for (const metric of Array.isArray(post.metrics) ? post.metrics : []) {
    const key = String(metric.type || "").trim();
    const value = Number(metric.value);
    if (key && Number.isFinite(value)) map[key] = value;
  }
  return map;
}

function buildBufferPerformanceSummary(entries) {
  const sum = key => entries.reduce((total, item) => total + (Number.isFinite(Number(item[key])) ? Number(item[key]) : 0), 0);
  return {
    reelCount: entries.length,
    totals: {
      views: sum("views"),
      reach: sum("reach"),
      reactions: sum("reactions"),
      comments: sum("comments"),
      shares: sum("shares"),
      saves: sum("saves")
    },
    metricsUpdatedAt: entries.map(item => item.metricsUpdatedAt).filter(Boolean).sort().at(-1) || null,
    unavailableMetrics: ["3-second views", "average watch time", "hold rate", "WhatsApp enquiries"]
  };
}

async function syncBufferReelPerformance(platform = "all") {
  if (!BUFFER_API_KEY) {
    const error = new Error("Buffer API key configured नहीं है।");
    error.status = 503;
    throw error;
  }
  const { organizations } = await fetchBufferOrganizationsAndChannels();
  const startDate = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
  const results = await Promise.all(organizations.map(async organization => {
    const channelIds = (organization.channels || [])
      .filter(channel => ["facebook", "instagram", "youtube"].includes(String(channel.service || "").toLowerCase()))
      .filter(channel => platform === "all" || String(channel.service || "").toLowerCase() === platform)
      .map(channel => channel.id);
    if (!channelIds.length) return { posts: [], pageCount: 0, hasMore: false };
    return fetchBufferPostsForOrganization(organization, channelIds, startDate);
  }));
  const posts = results.flatMap(result => result.posts)
    .filter(post => String(post.status || "").toLowerCase() === "sent");

  const jobs = readJobs();
  const tracked = new Map();
  for (const job of jobs) {
    for (const batch of Array.isArray(job.bufferQueueBatches) ? job.bufferQueueBatches : []) {
      for (const item of Array.isArray(batch.items) ? batch.items : []) {
        if (item.postId) tracked.set(String(item.postId), { job, item });
      }
    }
    for (const item of Array.isArray(job.bufferQueuedPosts) ? job.bufferQueuedPosts : []) {
      if (item.postId && !tracked.has(String(item.postId))) tracked.set(String(item.postId), { job, item });
    }
  }

  const entries = [];
  for (const post of posts) {
    const match = tracked.get(String(post.id));
    if (!match) continue;
    const metrics = getBufferMetricMap(post);
    entries.push({
      id: String(post.id),
      jobId: match.job.id,
      title: String(match.job.topic || post.text || "Published video").slice(0, 160),
      platform: String(post.channelService || match.item.platform || "").toLowerCase(),
      postedAt: post.sentAt || match.item.sentAt || match.item.dueAt || null,
      externalLink: post.externalLink || null,
      views: metrics.views ?? metrics.impressions ?? null,
      reach: metrics.reach ?? null,
      reactions: metrics.reactions ?? metrics.likes ?? null,
      comments: metrics.comments ?? null,
      shares: metrics.shares ?? null,
      saves: metrics.saves ?? null,
      engagementRate: metrics.engagementRate ?? null,
      metricsUpdatedAt: post.metricsUpdatedAt || null,
      metricsAvailable: Object.keys(metrics)
    });
  }
  entries.sort((a, b) => String(b.postedAt || "").localeCompare(String(a.postedAt || "")));
  return { entries, summary: buildBufferPerformanceSummary(entries), syncedAt: new Date().toISOString(), source: "buffer", platform, experimental: true };
}

const PERFORMANCE_META_FILE = path.join(DATA_DIR, "reel-performance-meta.json");

function readPerformanceSyncMeta() {
  try { return JSON.parse(fs.readFileSync(PERFORMANCE_META_FILE, "utf8")); }
  catch { return {}; }
}

app.get("/api/reel-performance", (_req, res) => {
  const entries = readPerformanceEntries(PERFORMANCE_FILE);
  const meta = readPerformanceSyncMeta();
  res.json({ entries, summary: buildBufferPerformanceSummary(entries), syncedAt: meta.syncedAt || null, platformSync: meta.platformSync || {}, source: meta.sources ? "direct-platform-apis" : "saved-snapshot" });
});

app.post("/api/reel-performance/sync", async (req, res) => {
  const platform = String(req.body?.platform || "all").toLowerCase();
  if (!["all", "youtube", "instagram", "facebook"].includes(platform)) return res.status(400).json({ error: "Unsupported analytics platform." });
  try {
    const targets = platform === "all" ? ["youtube","instagram","facebook"] : [platform];
    const previous = readPerformanceEntries(PERFORMANCE_FILE);
    const force = req.body?.force === true;
    const results = [];
    for (const target of targets) {
      const knownEntries = previous.filter(item => String(item.platform || "").toLowerCase() === target);
      const result = target === "youtube" ? await youtubeAnalytics.sync(knownEntries) : await metaOrganic.sync(target, knownEntries, { force });
      results.push(result);
    }
    const incoming = results.flatMap(x => x.entries || []);
    const retained = previous.filter(item => !targets.includes(String(item.platform || "").toLowerCase()));
    const updated = [...retained, ...incoming].sort((a,b)=>String(b.postedAt||"").localeCompare(String(a.postedAt||""))).slice(0,1000);
    const saved = incoming.length ? updated : previous;
    if (incoming.length) writePerformanceEntries(PERFORMANCE_FILE,saved);
    const meta = readPerformanceSyncMeta(), stamp = new Date().toISOString();
    meta.syncedAt = stamp;
    meta.platformSync = {...(meta.platformSync||{})};
    for (const target of targets) meta.platformSync[target] = stamp;
    meta.sources = {...(meta.sources||{})};
    for (const target of targets) meta.sources[target] = target === "youtube" ? "youtube-analytics" : "meta-graph";
    fs.writeFileSync(PERFORMANCE_META_FILE,JSON.stringify(meta,null,2),"utf8");
    return res.json({entries:saved,summary:buildBufferPerformanceSummary(saved),syncedAt:stamp,platformSync:meta.platformSync,source:"direct-platform-apis",platform,cached:results.every(x=>Boolean(x.cached)),rateLimited:results.some(x=>Boolean(x.rateLimited)),retryAfterAt:results.map(x=>x.retryAfterAt).filter(Boolean)[0]||null,results:results.map(x=>({platform:x.platform,count:x.entries?.length||0,source:x.source,cached:Boolean(x.cached),rateLimited:Boolean(x.rateLimited),retryAfterAt:x.retryAfterAt||null,pagesChecked:x.pagesChecked||[],pagesAvailable:x.pagesAvailable||[],activePageIds:x.activePageIds||[],activePageLookup:x.activePageLookup||[]})),retainedPreviousSnapshot:!incoming.length});
  } catch(error) {
    console.error("[reel-performance-sync] "+(error.message||"Unknown error"));
    return res.status(error.status||502).json({error:error.message||"Direct platform analytics sync नहीं हो पाया। Saved data सुरक्षित है।"});
  }
});

const PUBLISHING_STATUS_CACHE_TTL_MS = 15 * 60 * 1000;
let publishingStatusCache = { at: 0, payload: null };
let publishingStatusInFlight = null;

app.get("/api/publishing/status", async (req,res)=>{
  const force = String(req.query?.force || "") === "1" || String(req.query?.force || "").toLowerCase() === "true";
  if (!force && publishingStatusCache.payload && Date.now() - publishingStatusCache.at < PUBLISHING_STATUS_CACHE_TTL_MS) {
    return res.json({ ...publishingStatusCache.payload, cached: true });
  }
  const runRefresh = async () => {
    const jobs=readJobs();
    const normalize=value=>String(value||"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
    const compact=value=>normalize(value).replace(/\s+/g," ");
    const tokens=value=>new Set(compact(value).split(" ").filter(word=>word.length>2));
    const matchPost=(job,posts,platform)=>{
      const candidates=[
        job.topic,
        job.platformCopy?.[platform+"Caption"],
        job.platformCopy?.[platform+"Title"],
        job.script?.title,
        job.title
      ].map(compact).filter(value=>value.length>=5);
      if(!candidates.length)return null;
      const scored=(posts||[]).map(post=>{
        const body=compact(post.title||post.caption||"");
        if(!body)return null;
        let score=0,matchedText="";
        for(const candidate of candidates){
          if(body===candidate||body.includes(candidate)||candidate.includes(body)&&body.length>=12){
            const next=Math.min(candidate.length,body.length)+100;
            if(next>score){score=next;matchedText=candidate}
          }else{
            const a=tokens(candidate),b=tokens(body);
            if(a.size<3)continue;
            const overlap=[...a].filter(word=>b.has(word)).length;
            const ratio=overlap/Math.max(a.size,1);
            if(overlap>=3&&ratio>=0.8&&overlap*10>score){score=overlap*10;matchedText=candidate}
          }
        }
        return score?{post,score,matchedText}:null;
      }).filter(Boolean).sort((a,b)=>b.score-a.score);
      if(!scored.length)return null;
      if(scored.length>1&&scored[0].score===scored[1].score)return null;
      return scored[0].post;
    };
    let youtubeVideos=[],youtubeLookupError=null;
    try{youtubeVideos=await youtubeAnalytics.listChannelVideos()}catch(error){youtubeLookupError=String(error.message||"YouTube status unavailable").slice(0,220)}
    const platformPosts={facebook:[],instagram:[]},platformErrors={};
    const platformCached={};
    let rateLimited=false,retryAfterAt=null;
    for(const platform of ["facebook","instagram"]){
      try{
        const sync=await metaOrganic.sync(platform,[],{skipInsights:true,force});
        platformPosts[platform]=sync.entries||[];
        platformCached[platform]=Boolean(sync.cached);
        if(sync.rateLimited){rateLimited=true;retryAfterAt=retryAfterAt||sync.retryAfterAt||null;}
      }catch(error){
        platformErrors[platform]=String(error.message||"Platform lookup failed").slice(0,220);
        if(error?.rateLimited||error?.status===429){rateLimited=true;retryAfterAt=retryAfterAt||error.retryAfterAt||null;}
      }
    }
    const queueItems=instagramPublishingQueue.list();
    const exclusiveTitleOwners=new Map();
    for(const candidate of jobs){
      const t=normalize(candidate.platformCopy?.youtubeTitle||candidate.topic);
      if(!t)continue;
      const ms=(youtubeVideos||[]).filter(v=>normalize(v.title)===t);
      if(ms.length===1)exclusiveTitleOwners.set(String(ms[0].id),candidate.id);
    }
    let changed=false;
    const items=[];
    for(const job of jobs){
      const saved=job.youtubePublishing||{};
      const youtubeTitle=normalize(job.platformCopy?.youtubeTitle||job.topic);
      const titleMatches=(youtubeVideos||[]).filter(video=>youtubeTitle&&normalize(video.title)===youtubeTitle);
      const savedIdOwners=jobs.filter(candidate=>String(candidate.youtubePublishing?.videoId||"")===String(saved.videoId||""));
      const savedIdIsUnique=Boolean(saved.videoId)&&savedIdOwners.length===1;
      const claimedElsewhere=saved.videoId&&exclusiveTitleOwners.has(String(saved.videoId))&&exclusiveTitleOwners.get(String(saved.videoId))!==job.id;
      const youtubeMatch=titleMatches.length===1
        ? titleMatches[0]
        : titleMatches.length>1
          ? (titleMatches.find(v=>["public","unlisted"].includes(String(v.privacyStatus||"").toLowerCase()))||titleMatches.find(v=>v.publishAt&&Date.parse(v.publishAt)>Date.now())||titleMatches[0])
          : (!titleMatches.length&&savedIdIsUnique&&!claimedElsewhere
            ? (youtubeVideos||[]).find(video=>String(video.id)===String(saved.videoId))
            : null);
      if(!youtubeMatch&&claimedElsewhere&&job.youtubePublishing){
        delete job.youtubePublishing;
        changed=true;
      }
      const yt=youtubeLookupError
        ? (saved.status?{status:saved.status,videoId:saved.videoId||null,publishAt:saved.publishAt||null,error:youtubeLookupError}:{status:"NeedsVerification",videoId:null,publishAt:null,error:youtubeLookupError})
        : resolveYouTubePublishingStatus(job,youtubeMatch);
      if(youtubeMatch){
        const isPub=yt.status==="Published";
        const resolvedPublishAt=isPub?null:(youtubeMatch.publishAt||yt.publishAt||null);
        const resolvedPublishedAt=isPub?(youtubeMatch.publishedAt||saved.publishedAt||null):null;
        const pastDue=!isPub&&resolvedPublishAt&&Date.parse(resolvedPublishAt)<Date.now()-600000;
        const nextYt={...saved,status:pastDue?"NeedsVerification":yt.status,videoId:yt.videoId,publishAt:resolvedPublishAt,publishedAt:resolvedPublishedAt,scheduledAt:isPub?null:(saved.scheduledAt||null),...(pastDue?{error:"Scheduled time passed ("+resolvedPublishAt+"); check YouTube Studio"}:{}),url:"https://www.youtube.com/watch?v="+yt.videoId,checkedAt:new Date().toISOString()};
        if(!pastDue&&nextYt.error)delete nextYt.error;
        if(JSON.stringify(saved)!==JSON.stringify(nextYt)){job.youtubePublishing=nextYt;changed=true}
      }else if(job.youtubePublishing?.status==="Published"&&job.youtubePublishing.publishAt&&Date.parse(job.youtubePublishing.publishAt)>Date.now()){
        job.youtubePublishing={...job.youtubePublishing,publishAt:null,scheduledAt:null};
        changed=true;
      }else if(job.youtubePublishing?.status==="Scheduled"&&job.youtubePublishing.publishAt&&Date.parse(job.youtubePublishing.publishAt)<Date.now()-600000){
        job.youtubePublishing={...job.youtubePublishing,status:"NeedsVerification",error:"Scheduled time passed; check YouTube Studio"};
        changed=true;
      }
      job.metaPublishing=job.metaPublishing||{};
      const meta=job.metaPublishing;
      for(const platform of ["facebook","instagram"]){
        const existing=meta[platform]||{};
        const matched=matchPost(job,platformPosts[platform],platform);
        if(matched){
          const publishedAt=matched.postedAt||matched.createdAt||null;
          const record={...existing,status:"Published",publishedAt,scheduledAt:null,error:null,postId:matched.id||existing.postId||null,videoId:platform==="facebook"?(matched.id||existing.videoId||null):existing.videoId||null,mediaId:platform==="instagram"?(matched.id||existing.mediaId||null):existing.mediaId||null,permalink:matched.externalLink||existing.permalink||null,source:"direct-platform-title-match",matchedTitle:matched.title||null,checkedAt:new Date().toISOString()};
          if(JSON.stringify(existing)!==JSON.stringify(record)){meta[platform]=record;changed=true}
        }else if(platformErrors[platform]&&!existing.status){
          meta[platform]={...existing,status:"NeedsVerification",error:platformErrors[platform],source:"direct-platform-api"};
          changed=true;
        }else if(!platformErrors[platform]&&existing.status==="NeedsVerification"&&existing.source==="direct-platform-api"){
          delete meta[platform];
          changed=true;
        }
      }
      const instagramQueued=queueItems.find(item=>String(item.jobId)===String(job.id));
      if(instagramQueued&&meta.instagram?.status!=="Published"){
        meta.instagram={...(meta.instagram||{}),queueId:instagramQueued.id,status:instagramQueued.status,scheduledAt:instagramQueued.scheduledAt,error:instagramQueued.error||null};
        changed=true;
      }
      const facebookId=meta.facebook?.videoId;
      const instagramId=meta.instagram?.mediaId;
      const needFbLookup=Boolean(facebookId)&&!(meta.facebook?.status==="Published"&&meta.facebook?.permalink);
      const needIgLookup=Boolean(instagramId)&&!(meta.instagram?.status==="Published"&&meta.instagram?.permalink);
      if(!rateLimited&&(needFbLookup||needIgLookup)){
        const lookup=await metaOrganic.lookupPublishingStatus({facebookVideoId:needFbLookup?facebookId:null,instagramMediaId:needIgLookup?instagramId:null});
        if(lookup.facebook)meta.facebook={...meta.facebook,...lookup.facebook};
        if(lookup.instagram)meta.instagram={...meta.instagram,...lookup.instagram};
        changed=true;
      }
      const fbPub=meta.facebook?.status==="Published";
      const igPub=meta.instagram?.status==="Published";
      const ytPub=job.youtubePublishing?.status==="Published";
      const anyActive=fbPub||igPub||ytPub||meta.facebook?.status==="Scheduled"||["Scheduled","Queued"].includes(meta.instagram?.status)||job.youtubePublishing?.status==="Scheduled";
      const derivedStatus=fbPub&&igPub&&ytPub?"published":anyActive?"partially_published":job.status;
      if(derivedStatus!==job.status&&["approved","exported","partially_published","published"].includes(job.status)){
        job.status=derivedStatus;
        job.updatedAt=new Date().toISOString();
        changed=true;
      }
      items.push({jobId:job.id,status:job.status,topic:job.topic,facebook:meta.facebook||{status:"Not verified",error:platformErrors.facebook||"No title match found"},instagram:meta.instagram||{status:"Not verified",error:platformErrors.instagram||"No title match found"},youtube:job.youtubePublishing||{status:yt.status},checkedAt:new Date().toISOString()});
    }
    if(changed)writeJobs(jobs);
    const payload={ok:true,source:"direct-platform-apis",cached:Boolean(platformCached.facebook&&platformCached.instagram),platformCached,rateLimited,retryAfterAt,platformErrors,youtubeLookupError,matchedCounts:{facebook:items.filter(x=>x.facebook?.status==="Published").length,instagram:items.filter(x=>x.instagram?.status==="Published").length,youtube:items.filter(x=>x.youtube?.status==="Published").length},checkedAt:new Date().toISOString(),items};
    publishingStatusCache={at:Date.now(),payload};
    return payload;
  };
  try{
    if(!publishingStatusInFlight){
      publishingStatusInFlight=runRefresh().finally(()=>{publishingStatusInFlight=null});
    }
    const result=await publishingStatusInFlight;
    res.json(result);
  }catch(error){res.status(error.status||502).json({error:error.message||"Direct publishing status refresh failed."})}
});

app.get("/api/youtube/publishing/status", async (_req,res)=>{
  try{
    const videos=await youtubeAnalytics.listChannelVideos();
    const jobs=readJobs();
    const normalized=value=>String(value||"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
    let changed=false;
    const matched=jobs.map(job=>{
      const title=job.platformCopy?.youtubeTitle||job.topic;
      const matches=videos.filter(video=>normalized(video.title)===normalized(title));
      const match=matches.find(v=>["public","unlisted"].includes(String(v.privacyStatus||"").toLowerCase()))||matches[0]||null;
      const resolved=resolveYouTubePublishingStatus(job,match);
      if(match){
        const isPub=resolved.status==="Published";
        job.youtubePublishing={...(job.youtubePublishing||{}),status:resolved.status,videoId:resolved.videoId,publishAt:isPub?null:resolved.publishAt,publishedAt:isPub?(match.publishedAt||job.youtubePublishing?.publishedAt||null):null,scheduledAt:isPub?null:(job.youtubePublishing?.scheduledAt||null),url:"https://www.youtube.com/watch?v="+resolved.videoId,checkedAt:new Date().toISOString()};
        changed=true;
      }
      return {jobId:job.id,title,status:resolved.status,videoId:resolved.videoId,publishAt:resolved.publishAt};
    });
    if(changed)writeJobs(jobs);
    res.json({connected:true,channelVideoCount:videos.length,items:matched});
  }catch(error){res.status(error.status||502).json({error:error.message||"YouTube status नहीं मिल पाया।"})}
});

app.post("/api/youtube/publishing/schedule", async (_req,res)=>{
  const jobs=readJobs();
  if(!youtubeAnalytics.status().publishingReady){
    return res.status(403).json({error:"YouTube Upload अनुमति अभी नहीं मिली है। /analytics.html खोलकर YouTube को एक बार फिर Connect करें और Upload permission स्वीकार करें।"});
  }
  try{
    const existing=await youtubeAnalytics.listChannelVideos();
    const norm=value=>String(value||"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
    const occupied=new Set(existing.filter(v=>v.publishAt).map(v=>new Date(new Date(v.publishAt).getTime()+330*60000).toISOString().slice(0,10)));
    const istToday=new Date(Date.now()+330*60000).toISOString().slice(0,10);
    let nextDay=new Date(istToday+"T04:30:00.000Z");
    if(nextDay.getTime()<=Date.now()+15*60*1000)nextDay=new Date(nextDay.getTime()+86400000);
    const results=[];
    const candidates=jobs.filter(job=>job.renderedVideoFile&&["approved","exported","partially_published","published"].includes(job.status)).sort((a,b)=>String(a.createdAt||"").localeCompare(String(b.createdAt||"")));
    for(const job of candidates){
      const title=String(job.platformCopy?.youtubeTitle||job.topic||"Antardrishti Video").slice(0,100);
      const already=existing.find(v=>norm(v.title)===norm(title));
      if(already){
        job.youtubePublishing={status:already.publishAt?"Scheduled":already.privacyStatus==="public"?"Published":"Scheduled",videoId:already.id,publishAt:already.publishAt||null,url:"https://www.youtube.com/watch?v="+already.id,checkedAt:new Date().toISOString()};
        results.push({jobId:job.id,status:job.youtubePublishing.status,videoId:already.id,reason:"पहले से YouTube पर मौजूद"});
        continue;
      }
      if(job.youtubePublishing?.status==="Scheduled"||job.youtubePublishing?.status==="Published"){
        results.push({jobId:job.id,status:job.youtubePublishing.status,videoId:job.youtubePublishing.videoId,reason:"पहले से लिंक किया गया"});continue;
      }
      let day;
      do{day=nextDay.toISOString().slice(0,10);nextDay=new Date(nextDay.getTime()+86400000)}while(occupied.has(day));
      occupied.add(day);
      const publishAt=day+"T04:30:00.000Z";
      job.youtubePublishing={status:"Uploading",publishAt,startedAt:new Date().toISOString()};
      writeJobs(jobs);
      try{
        const filePath=path.join(OUTPUT_DIR,path.basename(job.renderedVideoFile));
        const upload=await youtubeAnalytics.uploadAndSchedule({filePath,title,description:job.platformCopy?.youtubeDescription||"",tags:String(job.platformCopy?.youtubeTags||"").split(",").map(x=>x.trim()).filter(Boolean),publishAt});
        job.youtubePublishing={status:"Scheduled",videoId:upload.videoId,publishAt:upload.publishAt,url:upload.url,scheduledAt:new Date().toISOString()};
        existing.push({id:upload.videoId,title:upload.title,publishAt:upload.publishAt,privacyStatus:"private"});
        results.push({jobId:job.id,status:"Scheduled",videoId:upload.videoId,publishAt:upload.publishAt});
      }catch(error){
        job.youtubePublishing={status:"Failed",publishAt,error:error.message||"Upload failed",failedAt:new Date().toISOString()};
        results.push({jobId:job.id,status:"Failed",error:job.youtubePublishing.error});
      }
      writeJobs(jobs);
    }
    res.json({ok:true,results,scheduled:results.filter(x=>x.status==="Scheduled").length,failed:results.filter(x=>x.status==="Failed").length});
  }catch(error){res.status(error.status||502).json({error:error.message||"YouTube scheduling नहीं हो पाई।"})}
});

app.get("/api/jobs", (_req, res) => {
  const jobs = readJobs().map(job => ({
    ...job,
    visualPlan: job.scriptData?.scenes?.length
      ? getVideoVisualPlan(job.duration, job.scriptData.scenes.length)
      : null
  }));
  res.json(jobs);
});

app.post("/api/jobs", (req, res) => {
  const { topic, format = "mixed", duration = 45 } = req.body || {};
  if (typeof topic !== "string" || !topic.trim()) return res.status(400).json({ error: "Topic is required." });

  const allowedFormats = new Set(["mixed", "presenter", "cinematic"]);
  const selectedFormat = allowedFormats.has(format) ? format : "mixed";
  const numericDuration = Number(duration);
  const allowedDurations = new Set([15, 20, 25]);
  const selectedDuration = allowedDurations.has(numericDuration) ? numericDuration : 45;
  const job = {
    id: randomUUID(),
    topic: topic.trim().slice(0, 300),
    format: selectedFormat,
    duration: selectedDuration,
    language: "Hindi 90%, English 10%",
    aspectRatio: "9:16",
    status: "brief_created",
    script: "",
    scriptData: null,
    voiceFile: "",
    voiceDurationSec: null,
    voiceDurationMatchesTarget: null,
    sceneImages: [],
    voiceMode: "female",
    femaleVoice: DEFAULT_FEMALE_VOICE,
    maleVoice: DEFAULT_MALE_VOICE,
    voiceProvider: "gemini",
    voiceProfileId: "",
    voiceMood: "calm",
    voiceStudioStyle: "",
    videoFile: "",
    platforms: ["Instagram", "Facebook", "YouTube Shorts"],
    approvalRequired: true,
    createdAt: new Date().toISOString()
  };
  const jobs = readJobs();
  jobs.unshift(job);
  writeJobs(jobs);
  res.status(201).json(job);
});

app.post("/api/jobs/batch", (req, res) => {
  const rawTitles = req.body?.titles;
  if (!Array.isArray(rawTitles)) {
    return res.status(400).json({ error: "Titles की list भेजें।" });
  }

  const titles = rawTitles
    .map(title => typeof title === "string" ? title.trim() : "")
    .filter(Boolean);

  if (!titles.length) {
    return res.status(400).json({ error: "कम से कम एक video title डालें।" });
  }
  if (titles.length > 10) {
    return res.status(400).json({ error: "एक bulk batch में अधिकतम 10 titles स्वीकार हैं। जरूरत हो तो अगला batch बनाएँ।" });
  }
  if (titles.some(title => title.length > 300)) {
    return res.status(400).json({ error: "हर title अधिकतम 300 characters का हो सकता है।" });
  }

  const allowedFormats = new Set(["mixed", "presenter", "cinematic"]);
  const format = allowedFormats.has(req.body?.format) ? req.body.format : "mixed";
  const numericDuration = Number(req.body?.duration || 15);
  const duration = new Set([15, 20, 25]).has(numericDuration) ? numericDuration : 15;
  const batchId = randomUUID();
  const createdAt = new Date().toISOString();
  const newJobs = titles.map((topic, index) => ({
    id: randomUUID(),
    topic,
    format,
    duration,
    language: "Hindi 90%, English 10%",
    aspectRatio: "9:16",
    status: "brief_created",
    script: "",
    scriptData: null,
    voiceFile: "",
    voiceDurationSec: null,
    voiceDurationMatchesTarget: null,
    sceneImages: [],
    voiceMode: "female",
    femaleVoice: DEFAULT_FEMALE_VOICE,
    maleVoice: DEFAULT_MALE_VOICE,
    voiceProvider: "gemini",
    voiceProfileId: "",
    voiceMood: "calm",
    voiceStudioStyle: "",
    videoFile: "",
    platforms: ["Instagram", "Facebook", "YouTube Shorts"],
    approvalRequired: true,
    batchId,
    batchIndex: index + 1,
    batchSize: titles.length,
    createdAt
  }));

  const jobs = readJobs();
  jobs.unshift(...newJobs);
  writeJobs(jobs);
  res.status(201).json({ ok: true, batchId, count: newJobs.length, jobs: newJobs });
});

app.put("/api/jobs/:id/rendered-video", express.raw({ type: "video/*", limit: "250mb" }), async (req, res) => {
  const { jobs, job } = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Video brief not found." });
  if (!Buffer.isBuffer(req.body) || req.body.length < 1000) {
    return res.status(400).json({ error: "Rendered video upload खाली है या सही नहीं है।" });
  }
  let extension, fileName;
  try {
    extension = getRenderedVideoExtension(req.headers["content-type"]);
    fileName = buildRenderedVideoFileName(job.id, extension);
  } catch (error) {
    return res.status(415).json({ error: error.message || "Only MP4 and WebM videos are supported." });
  }
  try {
    const previousFile = job.renderedVideoFile;
    await fs.promises.writeFile(path.join(OUTPUT_DIR, fileName), req.body);
    resetBufferApprovalIfContentChanged(job);
    job.renderedVideoFile = fileName;
    job.renderedVideoMimeType = extension === "mp4" ? "video/mp4" : "video/webm";
    job.renderedVideoSizeBytes = req.body.length;
    job.renderedVideoSavedAt = new Date().toISOString();
    job.updatedAt = new Date().toISOString();
    writeJobs(jobs);
    if (previousFile && previousFile !== fileName) {
      fs.rmSync(path.join(OUTPUT_DIR, path.basename(previousFile)), { force: true });
    }
    for (const otherExtension of ["mp4", "webm"]) {
      const other = buildRenderedVideoFileName(job.id, otherExtension);
      if (other !== fileName) fs.rmSync(path.join(OUTPUT_DIR, other), { force: true });
    }
    res.json({ ok: true, job, video: { file: fileName, mimeType: job.renderedVideoMimeType, sizeBytes: job.renderedVideoSizeBytes } });
  } catch (error) {
    res.status(500).json({ error: error.message || "Rendered video project outputs folder में save नहीं हो पाई।" });
  }
});

app.post("/api/jobs/:id/generate-script", async (req, res) => {
  const { jobs, job } = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Video brief not found." });

  const expectedSceneCount = getRecommendedSceneCount(job.duration);
  const targetWordRanges = { 15: "28–36", 20: "38–46", 25: "47–55" };
  const targetWordRange = targetWordRanges[job.duration] ||
    (Math.round(Number(job.duration) * 1.8) + "–" + Math.round(Number(job.duration) * 2.1));
  const subtitleSegmentRange = Number(job.duration) <= 15 ? "2 or 3" : "3 or 4";
  const schema = {
    type: "object",
    properties: {
      title: { type: "string", description: "Hindi title written in Devanagari script. Only a few common English words if essential." },
      hook: { type: "string", description: "Spoken Hindi hook written in Devanagari script, not Roman Hindi." },
      voiceover: { type: "string", description: "Complete spoken narration in Devanagari Hindi. Do not write Hindi using English/Roman letters. Keep English words to at most about 10 percent." },
      scenes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            duration_sec: { type: "integer" },
            dialogue: { type: "string", description: "Presenter dialogue in Devanagari Hindi, never Roman Hindi." },
            visual_direction: { type: "string", description: "Internal visual prompt: exact subject, action, setting, culture, lighting and composition. Respect abstract-only directions." },
            image_type: {
              type: "string",
              enum: ["photorealistic", "digital-art", "3d-render", "infographics", "cinematic-concept-art", "historical-reconstruction", "watercolor-sketch", "abstract-symbolic"],
              description: "Automatically select the single best visual art type for this scene from the eight enabled types. Match the dialogue and visual direction; do not choose a type just for variety."
            },
            shot_type: { type: "string", description: "Choose an executable framing such as close-up, medium shot, wide shot, overhead or detail shot. The image prompt and renderer must use it." },
            camera_movement: { type: "string", description: "Choose an executable movement: slow push-in, pull-out, pan left/right, tilt up/down or gentle tracking. The renderer applies simulated motion to the still image." },
            transition: { type: "string", description: "Describe a simple edit transition into the next scene, such as hard cut, dissolve, match cut or whip pan." },
            audio_cue: { type: "string", description: "Short music or sound-effect cue that supports the scene without competing with Hindi dialogue." },
            subtitle: { type: "string", description: "A short central idea subtitle in Devanagari Hindi." },
            subtitle_segments: {
              type: "array",
              description: subtitleSegmentRange + " short Devanagari Hindi captions, in spoken order, each ideally 3 to 7 words. Together they should cover the scene dialogue, not add new claims.",
              items: { type: "string" }
            },
            graphic_type: {
              type: "string",
              enum: ["om-symbol", "breath-flow", "mind-map", "awareness", "meditation", "balance", "cycle", "connection", "energy", "none"],
              description: "Choose one graphic category only when it directly explains this scene. Use none when no graphic adds value. Never select Om unless the scene explicitly discusses Om, pranava or its mantra."
            },
            graphic_direction: {
              type: "string",
              description: "One short English production instruction describing a scene-specific diagram, icon, symbolic overlay or infographic. Do not include audience-facing text or ask the image model to render words."
            }
          },
          required: ["duration_sec", "dialogue", "visual_direction", "image_type", "shot_type", "camera_movement", "transition", "audio_cue", "subtitle", "subtitle_segments"]
        }
      },
      cta: { type: "string", description: "A short spoken call-to-action in Devanagari Hindi." },
      safety_note: { type: "string", description: "Internal accuracy note in Hindi or English." }
    },
    required: ["title", "hook", "voiceover", "scenes", "cta", "safety_note"]
  };

  const prompt = [
    "Create a complete short-form video script for Antardrishti.",
    "",
    "VIDEO BRIEF",
    "Topic: " + job.topic,
    "If the topic is typed in Roman Hindi, understand it and rewrite all audience-facing text in Devanagari Hindi.",
    "Duration: " + job.duration + " seconds",
    "Format: " + job.format,
    "Aspect ratio: vertical 9:16",
    "",
    "LANGUAGE",
    "- IMPORTANT SCRIPT RULE: All audience-facing Hindi must be written in Devanagari script. Never write Hindi in Roman/English letters.",
    "- The title, hook, voiceover, scene dialogue, subtitles and CTA must be in natural Hindi using Devanagari. Keep English words to at most about 10% and use them only when natural.",
    "- Correct style example: \"क्या आप जानते हैं कि आपका मन आपके अनुभवों को कैसे प्रभावित करता है?\" Incorrect style: \"Kya aap jaante hain ki aapka man...\"",
    "- Warm, grounded Indian Hindi voice. Use everyday language, not stiff translated Hindi.",
    "- Make the voiceover fit the selected duration. Aim for approximately " + targetWordRange + " spoken Hindi words, including hook and CTA, at a calm Indian Hindi narration pace. Do not pad with repetition.",
    "- Write a strong hook for the first 2–3 seconds.",
    "- Provide exactly " + expectedSceneCount + " scenes. Divide the selected duration across scenes in whole seconds, with durations adding up to exactly " + job.duration + " seconds. Use 3 scenes for 15, 20 and 25 second Reels.",
    "- Each scene needs dialogue in Devanagari Hindi, a short central subtitle, " + subtitleSegmentRange + " sequential subtitle_segments and a visual direction specific to that dialogue.",
    "- Specify shot_type, camera_movement, transition and audio_cue for every scene. These must be executable instructions, not labels only.",
    "- Each subtitle segment should be a natural spoken phrase of about 3–7 words. Keep the segments in the same order as the dialogue so they can appear one after another during that scene.",
    "- Do not put Scene 1, Scene 2, Scene 3, scene numbers, headings or labels in dialogue or subtitles.",
    "- Visual directions are internal production prompts, not audience copy. They may be written in clear English so future image/video models can understand them.",
    "- Move quickly from hook to explanation to one useful takeaway and CTA.",
    "- For each scene, automatically select exactly one image_type from: photorealistic, digital-art, 3d-render, infographics, cinematic-concept-art, historical-reconstruction, watercolor-sketch, abstract-symbolic. All eight types are enabled. Choose by each scene’s actual subject and purpose, not by variety.",
    "- Use photorealistic for real people and places; digital-art for illustrated stories and mythological scenes; 3d-render for science, anatomy and objects; infographics for factual explanations and comparisons; cinematic-concept-art for emotions and visual metaphors; historical-reconstruction for period-accurate history; watercolor-sketch for nature and hand-drawn scenes; abstract-symbolic for consciousness, energy and non-literal ideas.",
    "- image_type controls the actual image model art treatment. Return the exact enum value in image_type.",
    "- Visual directions may call for photorealistic Indian settings, people, objects or abstract animation. Follow the exact direction; never replace an abstract visual with an unrelated portrait.",
    "- When a person or real-world setting is relevant, use natural-looking Indian people and an authentic contemporary Indian environment. Avoid generic Western stock-photo styling and stereotypes.",
    "- Do not force people into a scene. If the direction says abstract, symbolic, graphic or object-only, keep it that way.",
    "- Use scene-specific shot types and camera moves that match the subject. A wide shot must establish the setting; a close-up must frame the subject closely.",
    "- For every scene, choose graphic_type and graphic_direction as a separate overlay that complements the AI scene image. The graphic may be a simple diagram, icon, symbolic mark, process flow or compact infographic.",
    "- Choose graphic_type from the schema. Make the choice scene-specific and directly relevant to that scene's dialogue and visual_direction. Use different categories across scenes where relevant; do not repeat a category in the same video.",
    "- Use none when a graphic would be decorative, forced or unrelated. Do not invent graphics just to fill every scene.",
    "- Use om-symbol only when the scene explicitly discusses Om/ॐ, pranava or Om mantra. Never add Om just because the overall topic is spiritual.",
    "- Keep graphic_direction concise and executable. Do not ask the image model to draw captions or lettering; the editor overlays Hindi text.",
    "- Use the Devanagari voiceover as exact narration text. Do not include scene headings inside voiceover.",
    "",
    "SAFETY AND ACCURACY",
    "- Do not claim hypnotherapy diagnoses, cures, or replaces medical or mental-health care.",
    "- Do not present past-life regression memories as scientific proof of literal past lives. Describe PLR as an experiential or introspective practice when relevant.",
    "- Do not invent studies, statistics, credentials or medical facts.",
    "- Do not ask viewers to stop medication or treatment.",
    "- Keep the content educational, careful and non-coercive.",
    "",
    "Before returning, check every audience-facing field. Hindi words must be in Devanagari, never Roman letters.",
    "Return only JSON matching the supplied schema."
  ].join("\n");

  try {
    const payload = await callGemini({
      model: GEMINI_TEXT_MODEL,
      input: prompt,
      response_format: { type: "text", mime_type: "application/json", schema },
      generation_config: { max_output_tokens: 2400 }
    });
    const text = getModelText(payload);
    if (!text) return res.status(502).json({ error: "Gemini ने खाली script response दिया।" });

    let scriptData;
    try { scriptData = JSON.parse(text); }
    catch { return res.status(502).json({ error: "Gemini response JSON format में नहीं था। Regenerate करके देखें।" }); }

    if (!scriptData.title || !scriptData.voiceover || !Array.isArray(scriptData.scenes) || !scriptData.scenes.length) {
      return res.status(502).json({ error: "Gemini script में जरूरी scene या voiceover fields नहीं मिले। Regenerate करें।" });
    }

    let languageIssues = devanagariIssues(scriptData);
    if (languageIssues.length) {
      // One short correction pass: keep the visual directions but rewrite all viewer-facing
      // Hindi copy into Devanagari before saving or showing it in the dashboard.
      const correction = await callGemini({
        model: GEMINI_TEXT_MODEL,
        input: [
          "Correct this video script. Its Hindi has been written in Roman letters.",
          "Rewrite title, hook, voiceover, every scene dialogue, every subtitle and CTA in natural Hindi using Devanagari script.",
          "Never use Roman Hindi. Common English words and acronyms may remain, but keep English below 10 percent.",
          "Keep visual_direction in English. Preserve the topic and meaning. Keep the selected duration of " + job.duration + " seconds and exactly " + expectedSceneCount + " scenes. Their integer durations must add up to " + job.duration + " seconds.",
          "Return JSON only, following this schema: " + JSON.stringify(schema),
          "SCRIPT TO CORRECT:",
          JSON.stringify(scriptData)
        ].join("\\n"),
        response_format: { type: "text", mime_type: "application/json", schema },
        generation_config: { max_output_tokens: 2400 }
      });
      const correctedText = getModelText(correction);
      try {
        const corrected = JSON.parse(correctedText);
        if (corrected?.title && corrected?.voiceover && Array.isArray(corrected.scenes)) {
          const correctedIssues = devanagariIssues(corrected);
          if (!correctedIssues.length) scriptData = corrected;
          else languageIssues = correctedIssues;
        }
      } catch {
        // Keep the original validation issues and do not store uncorrected Roman Hindi.
      }
    }

    languageIssues = devanagariIssues(scriptData);
    if (languageIssues.length) {
      return res.status(422).json({
        error: "Script में कुछ Hindi text अभी भी Roman letters में है। Generate Script फिर दबाएँ। प्रभावित हिस्से: " + languageIssues.slice(0, 4).join(", ")
      });
    }

    if (scriptData.scenes.length !== expectedSceneCount) {
      return res.status(422).json({
        error: "इस " + job.duration + " सेकंड के video के लिए " + expectedSceneCount +
          " scenes चाहिए। Generated script में " + scriptData.scenes.length +
          " scenes मिले। Generate Script फिर दबाएँ।"
      });
    }

    const scriptIssues = validateScriptData(scriptData, job.duration);
    if (scriptIssues.length) {
      return res.status(422).json({
        error: "Generated script का production check पास नहीं हुआ: " + scriptIssues.slice(0, 5).join(" ")
      });
    }

    for (const image of job.sceneImages || []) {
      const fileName = path.basename(String(image.url || ""));
      if (fileName.startsWith(job.id + "-scene-")) {
        fs.rmSync(path.join(OUTPUT_DIR, fileName), { force: true });
      }
    }
    removeSavedRenderedVideo(job);
    job.sceneImages = [];
    job.scriptData = scriptData;
    job.visualPlan = getVideoVisualPlan(job.duration, scriptData.scenes.length);
    job.script = scriptData.voiceover;
    job.voiceFile = "";
    job.voiceDurationSec = null;
    job.voiceDurationMatchesTarget = null;
    job.platformCopy = null;
    resetBufferApprovalIfContentChanged(job, { invalidateRenderedVideo: true });
    job.status = "script_ready";
    job.updatedAt = new Date().toISOString();
    writeJobs(jobs);
    res.json({ ok: true, job });
  } catch (error) {
    res.status(error.status || 502).json({
      error: error.name === "TimeoutError" ? "Gemini response में समय लग गया। फिर कोशिश करें।" : error.message || "Gemini से connect नहीं हो पाया।"
    });
  }
});

app.post("/api/jobs/:id/generate-scene-images", async (req, res) => {
  const { jobs, job } = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Video brief not found." });
  if (!CLOUDFLARE_IMAGE_ENABLED) {
    return res.status(403).json({
      error: "Cloudflare Workers AI free image API configured नहीं है। local .env में Cloudflare Account ID, API Token और CLOUDFLARE_IMAGE_ENABLED=true सेट करें; फिर server restart करें।"
    });
  }
  if (!job.scriptData || !Array.isArray(job.scriptData.scenes) || !job.scriptData.scenes.length) {
    return res.status(400).json({ error: "पहले video script generate करें।" });
  }

  const scenes = job.scriptData.scenes.slice(0, 6);
  const visualPlan = getVideoVisualPlan(job.duration, scenes.length);
  job.visualPlan = visualPlan;
  const allTargets = getVisualImageTargets(visualPlan);
  const hasTargetSelection = req.body?.sceneIndex !== undefined || req.body?.variantIndex !== undefined;
  const selectedSceneIndex = Number(req.body?.sceneIndex);
  const selectedVariantIndex = Number(req.body?.variantIndex ?? 0);
  if (hasTargetSelection && (
    !Number.isInteger(selectedSceneIndex) ||
    !Number.isInteger(selectedVariantIndex) ||
    !allTargets.some(target => target.sceneIndex === selectedSceneIndex && target.variantIndex === selectedVariantIndex)
  )) {
    return res.status(400).json({ error: "Selected scene image target valid नहीं है।" });
  }

  const targets = hasTargetSelection
    ? allTargets.filter(target => target.sceneIndex === selectedSceneIndex && target.variantIndex === selectedVariantIndex)
    : allTargets;
  const force = req.body?.force === true;
  const existingImages = Array.isArray(job.sceneImages) ? job.sceneImages : [];
  const savedImages = existingImages.map(item => ({
    ...item,
    variantIndex: Number.isInteger(Number(item.variantIndex)) ? Number(item.variantIndex) : 0
  })).filter(item =>
    Number(item.sceneIndex) >= 0 &&
    Number(item.sceneIndex) < scenes.length &&
    Number(item.variantIndex) >= 0
  );
  const results = [];
  const safeTopic = String(job.topic || "").replace(/[\r\n]+/g, " ").slice(0, 200);

  const pendingTargets = targets.filter(target => {
    const existing = savedImages.find(item =>
      Number(item.sceneIndex) === target.sceneIndex &&
      Number(item.variantIndex) === target.variantIndex &&
      item.url
    );
    const existsOnDisk = existing && fs.existsSync(path.join(OUTPUT_DIR, path.basename(existing.url)));
    return force || !existsOnDisk;
  });

  if (!pendingTargets.length) {
    return res.json({ ok: true, job, sceneImages: savedImages, generatedImages: 0, visualPlan });
  }

  const failedTargets = [];
  try {
    for (const target of pendingTargets) {
      try {
        const scene = scenes[target.sceneIndex];
        const visualDirection = String(scene.visual_direction || "").trim();
        const originalShotType = String(scene.shot_type || "medium shot").trim();
        const shotType = target.variantIndex === 0
          ? originalShotType
          : getAlternateShotType(originalShotType);
        const cameraMovement = target.variantIndex === 0
          ? String(scene.camera_movement || "gentle push-in").trim()
          : "slow pan with a gentle push-in";
        const dialogueContext = String(scene.dialogue || scene.subtitle || "").trim().slice(0, 500);
        const imageType = getSceneImageType(scene);
        const imageTypeSpec = getImageTypeSpec(imageType);
        const variantDirection = target.variantIndex === 0
          ? visualDirection || "Create a calm, reflective scene that matches the video topic."
          : "Create a distinct complementary cutaway for this same scene. Keep the same subject, setting and story, but change camera angle and visual composition. Director's scene direction: " +
            (visualDirection || "Create a calm, reflective scene that matches the video topic.");
        const prompt = buildCloudflareScenePrompt({
          topic: safeTopic, dialogueContext, visualDirection: variantDirection, shotType, cameraMovement, imageType
        });
        const generated = await generateCloudflareSceneImage(prompt);
        const extension = generated.mimeType.includes("jpeg") || generated.mimeType.includes("jpg")
          ? "jpg" : generated.mimeType.includes("webp") ? "webp" : "png";
        const fileName = job.id + "-scene-" + (target.sceneIndex + 1) +
          "-variant-" + (target.variantIndex + 1) + "." + extension;
        fs.writeFileSync(path.join(OUTPUT_DIR, fileName), generated.buffer);
        const item = {
          sceneIndex: target.sceneIndex, variantIndex: target.variantIndex, shotType, cameraMovement,
          imageType, imageTypeLabel: imageTypeSpec.label, url: "/outputs/" + fileName,
          mimeType: generated.mimeType, model: CLOUDFLARE_IMAGE_MODEL, generatedAt: new Date().toISOString()
        };
        const priorIndex = savedImages.findIndex(image =>
          Number(image.sceneIndex) === target.sceneIndex && Number(image.variantIndex) === target.variantIndex
        );
        if (priorIndex >= 0) {
          const previousFile = path.basename(String(savedImages[priorIndex].url || ""));
          if (previousFile && previousFile !== fileName && previousFile.startsWith(job.id + "-scene-")) {
            fs.rmSync(path.join(OUTPUT_DIR, previousFile), { force: true });
          }
          savedImages[priorIndex] = item;
        } else {
          savedImages.push(item);
        }
        results.push(item);
        job.sceneImages = savedImages;
        removeSavedRenderedVideo(job);
        resetBufferApprovalIfContentChanged(job, { invalidateRenderedVideo: true });
        job.updatedAt = new Date().toISOString();
        writeJobs(jobs);
      } catch (error) {
        failedTargets.push({
          sceneIndex: target.sceneIndex,
          variantIndex: target.variantIndex,
          error: String(error?.message || "AI image generation failed.").slice(0, 500),
          cloudflareErrorCode: error.cloudflareErrorCode || null,
          retryAfterSeconds: error.retryAfterSeconds ?? null,
          cfRay: error.cfRay || null
        });
      }
    }

    job.sceneImages = savedImages.sort((a, b) =>
      Number(a.sceneIndex) - Number(b.sceneIndex) || Number(a.variantIndex) - Number(b.variantIndex)
    );
    job.updatedAt = new Date().toISOString();
    writeJobs(jobs);
    const complete = allTargets.every(target => job.sceneImages.some(image =>
      Number(image.sceneIndex) === target.sceneIndex &&
      Number(image.variantIndex ?? 0) === target.variantIndex &&
      image.url && fs.existsSync(path.join(OUTPUT_DIR, path.basename(image.url)))
    ));
    res.json({
      ok: true, job, sceneImages: job.sceneImages, generatedImages: results.length,
      failedTargets, complete, visualPlan
    });
  } catch (error) {
    job.sceneImages = savedImages;
    job.updatedAt = new Date().toISOString();
    writeJobs(jobs);
    res.status(error.status || 502).json({
      error: error.message || "AI scene images generate नहीं हो पाईं।",
      generatedImages: results.length,
      failedTargets,
      cloudflareErrorCode: error.cloudflareErrorCode || null,
      retryAfterSeconds: error.retryAfterSeconds ?? null,
      cfRay: error.cfRay || null,
      job, sceneImages: savedImages, visualPlan
    });
  }
});

app.post("/api/jobs/:id/convert-to-devanagari", async (req, res) => {
  const { jobs, job } = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Video brief not found." });
  const subtitleSegmentRange = Number(job.duration) <= 15 ? "2 or 3" : "3 or 4";

  const original = job.scriptData || {
    title: job.topic,
    hook: "",
    voiceover: job.script || "",
    scenes: [],
    cta: "",
    safety_note: ""
  };
  if (!original.voiceover && !(original.scenes || []).length) {
    return res.status(400).json({ error: "पहले इस video की script generate करें।" });
  }

  const schema = {
    type: "object",
    properties: {
      title: { type: "string" },
      hook: { type: "string" },
      voiceover: { type: "string" },
      scenes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            duration_sec: { type: "integer" },
            dialogue: { type: "string" },
            visual_direction: { type: "string" },
            shot_type: { type: "string" },
            camera_movement: { type: "string" },
            transition: { type: "string" },
            audio_cue: { type: "string" },
            subtitle: { type: "string" },
            subtitle_segments: { type: "array", items: { type: "string" } }
          },
          required: [
            "duration_sec", "dialogue", "visual_direction", "shot_type",
            "camera_movement", "transition", "audio_cue", "subtitle", "subtitle_segments"
          ]
        }
      },
      cta: { type: "string" },
      safety_note: { type: "string" }
    },
    required: ["title", "hook", "voiceover", "scenes", "cta", "safety_note"]
  };

  try {
    const payload = await callGemini({
      model: GEMINI_TEXT_MODEL,
      input: [
        "TASK: Convert the existing Hindi video script from Roman Hindi (Hinglish typed in English letters) into proper Devanagari Hindi.",
        "This is a transliteration and natural-Hindi correction task. Preserve the exact meaning, message, tone, facts, scene order, scene durations and number of scenes. Do not summarise or invent new content.",
        "All audience-facing fields must be written in Devanagari: title, hook, voiceover, each dialogue, each subtitle, all subtitle_segments and CTA.",
        "If a scene has no subtitle_segments, create 3 or 4 short sequential Devanagari captions from its dialogue. Do not add new claims.",
        "Do not return Roman Hindi. Keep a few genuinely English words/acronyms only when natural, such as AI or PLR. Convert Hindi words such as man, aap, kya, jaante, shakti, pehchanein into मन, आप, क्या, जानते, शक्ति, पहचानें.",
        "Keep visual_direction exactly as supplied; it is an internal prompt and may remain in English.",
        "Preserve each scene's existing shot_type, camera_movement, transition and audio_cue exactly where present. These are internal production notes and should remain concise English where originally written.",
        "If any production note is missing in an older script, fill only that missing note with a simple practical choice based on visual_direction; do not change notes that already exist.",
        "Keep scene order, scene count and each duration_sec unchanged. Return " + subtitleSegmentRange + " non-empty subtitle_segments for every scene.",
        "Return only valid JSON matching this schema: " + JSON.stringify(schema),
        "EXISTING SCRIPT:",
        JSON.stringify(original)
      ].join("\n"),
      response_format: { type: "text", mime_type: "application/json", schema },
      generation_config: { max_output_tokens: 1600 }
    });

    const correctedText = getModelText(payload);
    if (!correctedText) return res.status(502).json({ error: "Hindi conversion से खाली response मिला।" });

    let corrected;
    try { corrected = JSON.parse(correctedText); }
    catch { return res.status(502).json({ error: "Hindi conversion का response सही JSON नहीं था। फिर कोशिश करें।" }); }

    if (!corrected.title || !corrected.voiceover || !Array.isArray(corrected.scenes)) {
      return res.status(502).json({ error: "Conversion में जरूरी script fields नहीं मिले।" });
    }

    corrected.scenes = preserveSceneProductionFields(corrected.scenes, original.scenes);

    const issues = devanagariIssues(corrected);
    if (issues.length) {
      return res.status(422).json({
        error: "कुछ हिस्से अभी भी Roman Hindi में हैं। Conversion दोबारा करें। प्रभावित हिस्से: " + issues.slice(0, 4).join(", ")
      });
    }

    const productionIssues = validateScriptData(corrected, job.duration);
    if (productionIssues.length) {
      return res.status(422).json({
        error: "Converted script का production check पास नहीं हुआ: " + productionIssues.slice(0, 5).join(" ")
      });
    }

    job.scriptData = corrected;
    job.visualPlan = getVideoVisualPlan(job.duration, corrected.scenes.length);
    job.script = corrected.voiceover;
    job.voiceFile = "";
    job.platformCopy = null;
    if (job.status === "approved" || job.status === "exported" || job.status === "published") {
      job.status = "review";
    } else {
      job.status = "script_ready";
    }
    job.updatedAt = new Date().toISOString();
    writeJobs(jobs);
    res.json({ ok: true, job });
  } catch (error) {
    res.status(error.status || 502).json({
      error: error.message || "देवनागरी conversion नहीं हो पाया।"
    });
  }
});

app.post("/api/jobs/:id/generate-voice", async (req, res) => {
  const { jobs, job } = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Video brief not found." });

  const narration = typeof req.body?.voiceover === "string"
    ? req.body.voiceover.trim()
    : String(job.scriptData?.voiceover || job.script || "").trim();

  if (!narration) return res.status(400).json({ error: "पहले Hindi script generate करें।" });
  if (narration.length > 12000) return res.status(400).json({ error: "Voiceover 12,000 characters से छोटा रखें।" });

  const voiceProvider = ["gemini", "voicestudio"].includes(req.body?.voiceProvider)
    ? req.body.voiceProvider
    : ["gemini", "voicestudio"].includes(job.voiceProvider) ? job.voiceProvider : "gemini";
  const voiceProfileId = typeof req.body?.voiceProfileId === "string"
    ? req.body.voiceProfileId.trim().slice(0, 64)
    : String(job.voiceProfileId || "").slice(0, 64);
  const voiceMood = Object.hasOwn(VOICE_STUDIO_MOODS, req.body?.voiceMood)
    ? req.body.voiceMood
    : Object.hasOwn(VOICE_STUDIO_MOODS, job.voiceMood) ? job.voiceMood : "calm";
  const voiceStudioStyle = typeof req.body?.voiceStudioStyle === "string"
    ? req.body.voiceStudioStyle.trim().slice(0, 1000)
    : String(job.voiceStudioStyle || "").slice(0, 1000);
  const allowedModes = new Set(["female", "male", "duet", "mix"]);
  const voiceMode = allowedModes.has(req.body?.voiceMode) ? req.body.voiceMode
    : allowedModes.has(job.voiceMode) ? job.voiceMode : "female";
  const femaleVoice = FEMALE_TTS_VOICES.has(req.body?.femaleVoice) ? req.body.femaleVoice
    : FEMALE_TTS_VOICES.has(job.femaleVoice) ? job.femaleVoice : DEFAULT_FEMALE_VOICE;
  const maleVoice = MALE_TTS_VOICES.has(req.body?.maleVoice) ? req.body.maleVoice
    : MALE_TTS_VOICES.has(job.maleVoice) ? job.maleVoice : DEFAULT_MALE_VOICE;

  try {
    let wav;
    let pcm;
    let audioDurationSec;
    let voiceModeLabel = "Female narrator";

    if (voiceProvider === "voicestudio") {
      const mood = VOICE_STUDIO_MOODS[voiceMood] || VOICE_STUDIO_MOODS.calm;
      const instructions = [
        mood.direction,
        voiceStudioStyle ? "Additional delivery direction: " + voiceStudioStyle : "",
        "Speak only the supplied Hindi narration. Preserve its meaning and wording. Do not translate, add an introduction or omit any sentence. Keep the selected cloned speaker's identity."
      ].filter(Boolean).join("\n\n");
      const speech = await generateVoiceStudioSpeech({ text: narration, voiceId: voiceProfileId, instructions });
      wav = speech.buffer;
      audioDurationSec = speech.durationSec;
      voiceModeLabel = "My cloned voice · VoxCPM2 · " + mood.label;
      job.voiceProvider = voiceProvider;
      job.voiceProfileId = voiceProfileId;
      job.voiceMood = voiceMood;
      job.voiceStudioStyle = voiceStudioStyle;
    } else {
      if (voiceMode === "female" || voiceMode === "male") {
        const voiceName = voiceMode === "female" ? femaleVoice : maleVoice;
        pcm = await generateGeminiTtsPcm(
          "Speak the following script in natural, warm, clear Indian Hindi. Use a calm, friendly educational narrator style, medium pace, and accurate Hindi pronunciation. Preserve the words; do not translate or add an introduction.\n\n" + narration,
          { voiceConfig: { prebuiltVoiceConfig: { voiceName } } }
        );
        voiceModeLabel = voiceMode === "female" ? "Female narrator · " + voiceName : "Male narrator · " + voiceName;
      } else if (voiceMode === "duet") {
        const dialogueSchema = {
          type: "object",
          properties: {
            turns: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  speaker: { type: "string", enum: ["Female", "Male"] },
                  text: { type: "string" }
                },
                required: ["speaker", "text"]
              }
            }
          },
          required: ["turns"]
        };
        const dialoguePayload = await callGemini({
          model: GEMINI_TEXT_MODEL,
          input: [
            "Convert the following Hindi narration into a natural two-person spoken conversation for a short educational video.",
            "Create 6 to 8 concise turns. Alternate speakers, starting with Female, then Male. Use only the speaker labels Female and Male.",
            "Preserve every main idea and factual meaning. Do not add claims, statistics, advice or new information. Do not omit the main takeaway or call to action.",
            "Each turn's spoken text must be natural Hindi in Devanagari script. Never write Roman Hindi. Keep genuinely English words only when needed.",
            "Return JSON only with a turns array matching the schema.",
            "NARRATION:", narration
          ].join("\n"),
          response_format: { type: "text", mime_type: "application/json", schema: dialogueSchema },
          generation_config: { max_output_tokens: 1200 }
        });
        let dialogue;
        try { dialogue = JSON.parse(getModelText(dialoguePayload)); }
        catch {
          return res.status(502).json({ error: "Duet dialogue तैयार नहीं हो पाया। फिर कोशिश करें।" });
        }
        const turns = Array.isArray(dialogue?.turns) ? dialogue.turns : [];
        if (turns.length < 4 || turns.length > 10 || turns.some(turn =>
          !["Female", "Male"].includes(turn.speaker) ||
          typeof turn.text !== "string" || !turn.text.trim()
        )) {
          return res.status(502).json({ error: "Duet dialogue में speaker turns सही नहीं मिले। फिर कोशिश करें।" });
        }
        const languageIssues = [];
        turns.forEach((turn, index) => {
          const probe = { title: "जाँच", hook: "जाँच", voiceover: turn.text, cta: "जाँच", scenes: [] };
          if (devanagariIssues(probe).length) languageIssues.push(index + 1);
        });
        if (languageIssues.length) {
          return res.status(422).json({ error: "Duet dialogue में कुछ Roman Hindi text मिला। फिर कोशिश करें।" });
        }

        const dialogueText = [
          "TTS the following natural Hindi conversation between a female and a male speaker.",
          "Use a calm, clear, warm Indian Hindi delivery. Speak only the words after each speaker label. Do not read the labels aloud.",
          ...turns.map(turn => turn.speaker + ": " + turn.text)
        ].join("\n");
        pcm = await generateGeminiTtsPcm(dialogueText, {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: [
              { speaker: "Female", voiceConfig: { prebuiltVoiceConfig: { voiceName: femaleVoice } } },
              { speaker: "Male", voiceConfig: { prebuiltVoiceConfig: { voiceName: maleVoice } } }
            ]
          }
        });
        job.voiceoverTurns = turns;
        voiceModeLabel = "Duet · " + femaleVoice + " + " + maleVoice;
      } else {
        const [femalePcm, malePcm] = await Promise.all([
          generateGeminiTtsPcm(
            "Speak the following Hindi script in a calm, warm, clear Indian Hindi narrator style. Preserve the words exactly.\n\n" + narration,
            { voiceConfig: { prebuiltVoiceConfig: { voiceName: femaleVoice } } }
          ),
          generateGeminiTtsPcm(
            "Speak the following Hindi script in a calm, warm, clear Indian Hindi narrator style. Preserve the words exactly.\n\n" + narration,
            { voiceConfig: { prebuiltVoiceConfig: { voiceName: maleVoice } } }
          )
        ]);
        pcm = mixPcmMono(femalePcm, malePcm, 0.72, 0.28);
        voiceModeLabel = "Blended voices · " + femaleVoice + " + " + maleVoice;
      }
      audioDurationSec = pcm.length / (24000 * 2);
      wav = pcmToWav(pcm, 24000);
      job.voiceProvider = "gemini";
    }

    const targetDurationSec = Number(job.duration || 45);
    const durationToleranceSec = Math.max(2, targetDurationSec * 0.08);
    const durationMatchesTarget =
      audioDurationSec >= targetDurationSec - durationToleranceSec &&
      audioDurationSec <= targetDurationSec + 0.05;
    const safeFile = job.id + ".wav";
    fs.writeFileSync(path.join(OUTPUT_DIR, safeFile), wav);
    job.script = narration;
    if (job.scriptData) job.scriptData.voiceover = narration;
    job.voiceFile = "/outputs/" + safeFile;
    removeSavedRenderedVideo(job);
    resetBufferApprovalIfContentChanged(job, { invalidateRenderedVideo: true });
    job.voiceDurationSec = Number(audioDurationSec.toFixed(2));
    job.voiceDurationMatchesTarget = durationMatchesTarget;
    job.voiceMode = voiceMode;
    job.femaleVoice = femaleVoice;
    job.maleVoice = maleVoice;
    job.voiceModeLabel = voiceModeLabel;
    job.updatedAt = new Date().toISOString();
    writeJobs(jobs);
    res.json({
      ok: true,
      voiceFile: job.voiceFile,
      mimeType: "audio/wav",
      voiceProvider,
      voiceMode: job.voiceMode,
      voiceModeLabel,
      audioDurationSec: job.voiceDurationSec,
      targetDurationSec: job.duration,
      durationMatchesTarget,
      job
    });
  } catch (error) {
    res.status(error.status || 502).json({
      error: error.name === "TimeoutError" || error.name === "AbortError"
        ? "Voice generation में समय लग गया। फिर कोशिश करें।"
        : error.message || "Hindi Voice Engine से connect नहीं हो पाया।"
    });
  }
});

app.patch("/api/jobs/:id", (req, res) => {
  const allowedStrings = new Set(["script", "status", "videoFile"]);
  const jobs = readJobs();
  const job = jobs.find(item => item.id === req.params.id);
  if (!job) return res.status(404).json({ error: "Job not found." });
  const previousReviewContent = JSON.stringify({
    script: job.script,
    scriptData: job.scriptData,
    platformCopy: job.platformCopy,
    sceneImages: job.sceneImages,
    voiceFile: job.voiceFile
  });
  const previousVoiceover = String(job.scriptData?.voiceover || job.script || "");
  const previousVideoSource = JSON.stringify({ script: job.script, scriptData: job.scriptData, sceneImages: job.sceneImages, voiceFile: job.voiceFile });
  const previousRenderedVideoFile = job.renderedVideoFile;
  const previousVisualPlan = JSON.stringify((job.scriptData?.scenes || []).map(scene =>
    [scene.visual_direction, scene.shot_type, scene.image_type]
  ));

  for (const [key, value] of Object.entries(req.body || {})) {
    if (allowedStrings.has(key) && typeof value === "string") job[key] = value.slice(0, 30000);
  }
  if (req.body?.platformCopy === null) {
    job.platformCopy = null;
  } else if (req.body?.platformCopy && typeof req.body.platformCopy === "object" && !Array.isArray(req.body.platformCopy)) {
    const copy = {};
    for (const key of ["facebookCaption", "instagramCaption", "youtubeTitle", "youtubeDescription", "youtubeTags"]) {
      const value = req.body.platformCopy[key];
      if (typeof value === "string") copy[key] = value.slice(0, key === "youtubeTitle" ? 100 : key === "youtubeTags" ? 500 : 5000);
    }
    job.platformCopy = copy;
  }
  if (["female", "male", "duet", "mix"].includes(req.body?.voiceMode)) job.voiceMode = req.body.voiceMode;
  if (["gemini", "voicestudio"].includes(req.body?.voiceProvider)) job.voiceProvider = req.body.voiceProvider;
  if (typeof req.body?.voiceProfileId === "string" && /^[a-zA-Z0-9_-]{0,64}$/.test(req.body.voiceProfileId.trim())) {
    job.voiceProfileId = req.body.voiceProfileId.trim();
  }
  if (Object.hasOwn(VOICE_STUDIO_MOODS, req.body?.voiceMood)) job.voiceMood = req.body.voiceMood;
  if (typeof req.body?.voiceStudioStyle === "string") job.voiceStudioStyle = req.body.voiceStudioStyle.trim().slice(0, 1000);
  if (FEMALE_TTS_VOICES.has(req.body?.femaleVoice)) job.femaleVoice = req.body.femaleVoice;
  if (MALE_TTS_VOICES.has(req.body?.maleVoice)) job.maleVoice = req.body.maleVoice;
  if (req.body?.scriptData && typeof req.body.scriptData === "object" && !Array.isArray(req.body.scriptData)) {
    const nextVoiceover = typeof req.body.scriptData.voiceover === "string"
      ? req.body.scriptData.voiceover.slice(0, 30000)
      : previousVoiceover;
    const nextVisualPlan = JSON.stringify((req.body.scriptData.scenes || []).map(scene =>
      [scene.visual_direction, scene.shot_type, scene.image_type]
    ));
    if (nextVoiceover !== previousVoiceover) {
      if (job.voiceFile) fs.rmSync(path.join(OUTPUT_DIR, path.basename(job.voiceFile)), { force: true });
      job.voiceFile = "";
      job.voiceDurationSec = null;
      job.voiceDurationMatchesTarget = null;
    }
    if (nextVisualPlan !== previousVisualPlan) {
      for (const image of job.sceneImages || []) {
        const fileName = path.basename(String(image.url || ""));
        if (fileName.startsWith(job.id + "-scene-")) fs.rmSync(path.join(OUTPUT_DIR, fileName), { force: true });
      }
      job.sceneImages = [];
    }
    job.scriptData = req.body.scriptData;
    if (typeof req.body.scriptData.voiceover === "string") job.script = nextVoiceover;
  }
  if (job.scriptData?.scenes?.length) {
    job.visualPlan = getVideoVisualPlan(job.duration, job.scriptData.scenes.length);
  }
  const nextVideoSource = JSON.stringify({ script: job.script, scriptData: job.scriptData, sceneImages: job.sceneImages, voiceFile: job.voiceFile });
  const nextReviewContent = JSON.stringify({
    script: job.script,
    scriptData: job.scriptData,
    platformCopy: job.platformCopy,
    sceneImages: job.sceneImages,
    voiceFile: job.voiceFile
  });
  if (nextReviewContent !== previousReviewContent) {
    const videoSourceChanged = nextVideoSource !== previousVideoSource;
    if (videoSourceChanged) removeSavedRenderedVideo({ renderedVideoFile: previousRenderedVideoFile });
    resetBufferApprovalIfContentChanged(job, { invalidateRenderedVideo: videoSourceChanged });
  }
  job.updatedAt = new Date().toISOString();
  writeJobs(jobs);
  res.json(job);
});

app.delete("/api/jobs/:id", (req, res) => {
  const jobId = String(req.params.id || "").trim();
  if (!jobId) return res.status(400).json({ error: "Video brief ID जरूरी है।" });

  const jobs = readJobs();
  const index = jobs.findIndex(item => item.id === jobId);
  if (index < 0) return res.status(404).json({ error: "Video brief नहीं मिला या पहले ही delete हो चुका है।" });

  const [deletedJob] = jobs.splice(index, 1);
  writeJobs(jobs);

  console.log("[job-delete] Removed local video brief " + jobId);
  return res.json({
    ok: true,
    id: jobId,
    topic: deletedJob.topic,
    message: "Video brief local dashboard से delete हो गया। पहले से Buffer में scheduled posts इससे cancel नहीं होते।"
  });
});

async function syncPublishedBufferStatuses(bufferPosts = []) {
  if (!BUFFER_API_KEY) return;
  const postsById = new Map((Array.isArray(bufferPosts) ? bufferPosts : []).map(post => [String(post.id), post]));
  const jobs = readJobs();
  let changed = false;
  for (const job of jobs) {
    const batches = Array.isArray(job.bufferQueueBatches) ? job.bufferQueueBatches : [];
    const legacy = Array.isArray(job.bufferQueuedPosts) ? job.bufferQueuedPosts : [];
    const records = new Map();
    for (const batch of batches) {
      for (const item of Array.isArray(batch.items) ? batch.items : []) {
        if (item?.postId) records.set(String(item.postId), item);
      }
    }
    for (const item of legacy) {
      if (item?.postId && !records.has(String(item.postId))) records.set(String(item.postId), item);
    }
    for (const [postId, item] of records) {
      const post = postsById.get(String(postId));
      if (!post) continue;
      const status = String(post.status || item.bufferStatus || "").toLowerCase();
      const syncedAt = new Date().toISOString();
      item.bufferStatus = status || item.bufferStatus;
      item.lastSyncedAt = syncedAt;
      if (["sent", "published"].includes(status)) {
        item.attemptStatus = "published";
        item.publishedAt = item.publishedAt || post.sentAt || syncedAt;
      } else if (["error", "failed"].includes(status)) {
        item.attemptStatus = "failed";
        item.error = item.error || post.error?.message || "Buffer post status: " + status;
      } else if (["scheduled", "pending"].includes(status)) {
        item.attemptStatus = "submitted";
      }
      changed = true;
    }
    for (const batch of batches) {
      const items = (Array.isArray(batch.items) ? batch.items : []).filter(item => item.postId);
      if (!items.length) continue;
      const published = items.filter(item => ["sent", "published"].includes(String(item.bufferStatus || "").toLowerCase()));
      const failed = items.filter(item => ["error", "failed"].includes(String(item.bufferStatus || "").toLowerCase()));
      const next = published.length === items.length ? "published"
        : failed.length === items.length ? "failed"
        : published.length || failed.length ? "partial" : "submitted";
      if (batch.status !== next) {
        batch.status = next;
        changed = true;
      }
    }
    const allItems = [...records.values()];
    const allPublished = allItems.length > 0 && allItems.every(item =>
      ["sent", "published"].includes(String(item.bufferStatus || "").toLowerCase())
    );
    if (allPublished && job.status !== "published") {
      job.status = "published";
      job.publishedAt = job.publishedAt || new Date().toISOString();
      job.updatedAt = new Date().toISOString();
      changed = true;
    }
  }
  if (changed) writeJobs(jobs);
}
let bufferAutoRefillRunning = false;

function getIndiaCalendarDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(date);
}

async function deliverAutoRefillEmail(subject, text) {
  try {
    const result = await sendAutoRefillEmail({ subject, text, to: "anshumanknp@gmail.com" });
    return result.sent ? { sent: true, error: "" } : { sent: false, error: result.reason };
  } catch (error) {
    return { sent: false, error: String(error.message || "Email delivery failed.").slice(0, 400) };
  }
}

async function runBufferAutoRefill({ force = false } = {}) {
  if (BUFFER_WORKFLOW_RETIRED) return { ok: false, skipped: true, retired: true, message: "Buffer auto-refill is retired. Existing scheduled posts are unchanged." };
  const settings = readBufferAutoRefillSettings();
  if (!settings.enabled) return { ok: false, skipped: true, message: "Auto-Refill is OFF." };
  if (!BUFFER_API_KEY) throw new Error("BUFFER_API_KEY local .env में configure नहीं है।");
  if (bufferAutoRefillRunning) return { ok: false, skipped: true, message: "Auto-Refill is already running." };
  const today = getIndiaCalendarDate();
  if (!force && settings.lastCheckedDate === today) {
    return { ok: true, skipped: true, message: "आज का automatic check पहले ही पूरा हो चुका है।" };
  }

  bufferAutoRefillRunning = true;
  const startedAt = new Date().toISOString();
  let queuedCount = 0;
  let waitingForSlot = false;
  const failures = [];
  const channelResults = [];
  try {
    const bufferData = await fetchBufferOrganizationsAndChannels();
    const channels = bufferData.organizations.flatMap(organization =>
      (organization.channels || []).map(channel => ({ ...channel, organizationId: organization.id }))
    ).filter(channel =>
      ["facebook", "instagram", "youtube"].includes(String(channel.service || "").toLowerCase()) &&
      !channel.isDisconnected && !channel.isQueuePaused
    );
    const organizations = new Map(bufferData.organizations.map(item => [item.id, item]));
    const postsByOrganization = new Map();
    const startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    for (const channel of channels) {
      const organization = organizations.get(channel.organizationId);
      if (!organization) continue;
      if (!postsByOrganization.has(organization.id)) {
        const lookup = await fetchBufferPostsForOrganization(
          organization, (organization.channels || []).map(item => item.id), startDate
        );
        if (lookup.hasMore) {
          throw new Error("Buffer history is incomplete; Auto-Refill stopped to prevent duplicate scheduling.");
        }
        postsByOrganization.set(organization.id, lookup.posts);
      }
    }

    for (const channel of channels) {
      const existingPosts = postsByOrganization.get(channel.organizationId) || [];
      let channelQueued = 0;
      let channelWaiting = false;
      // Fill every available Buffer slot, preserving one post per channel-local calendar day.
      for (let attempt = 0; attempt < readJobs().length + 1; attempt++) {
        const currentJobs = readJobs();
        const candidate = currentJobs.find(job => {
          if (!["approved", "exported"].includes(String(job.status || "").toLowerCase())) return false;
          if (!job.bufferVideoUrl || !job.platformCopy) return false;
          return !findExistingBufferQueuePost(job, {
            channelId: channel.id, videoUrl: job.bufferVideoUrl
          });
        });
        if (!candidate) break;

        try {
          const videoFingerprint = assertBufferPublishAllowed(candidate, {
            channelId: channel.id, videoUrl: candidate.bufferVideoUrl
          });
          const schedule = findNextAvailableChannelSchedule({
            channelId: channel.id,
            timeZone: channel.timezone || "Asia/Kolkata",
            bufferPosts: existingPosts,
            jobs: currentJobs,
            now: new Date().toISOString(),
            preferredHour: 10,
            preferredMinute: 0
          });
          const input = buildBufferVideoPostInput({
            channel,
            videoUrl: candidate.bufferVideoUrl,
            platformCopy: candidate.platformCopy,
            isAiGenerated: true,
            scheduledAt: schedule.dueAt,
            videoTitle: candidate.scriptData?.title || candidate.topic
          });
          const mutation = `mutation AutoRefillCreatePost($input: CreatePostInput!) {
            createPost(input: $input) {
              ... on PostActionSuccess { post { id text dueAt status channelId } }
              ... on MutationError { message }
            }
          }`;
          const result = await callBufferApi(mutation, { input });
          const action = result.createPost;
          if (action?.message) throw new Error(action.message);
          if (!action?.post?.id) throw new Error("Buffer did not return a post ID.");

          const freshJobs = readJobs();
          const freshCandidate = freshJobs.find(job => job.id === candidate.id);
          if (!freshCandidate) throw new Error("Video job disappeared before its Buffer record could be saved.");
          const confirmedDueAt = action.post.dueAt || schedule.dueAt;
          const record = recordBufferQueuePost(freshCandidate, {
            videoFingerprint,
            postId: action.post.id,
            channelId: channel.id,
            channelName: channel.name,
            platform: channel.service,
            dueAt: confirmedDueAt,
            dailyLimitDate: confirmedDueAt
          });
          record.scheduleMode = "auto_refill";
          freshCandidate.bufferVideoUrl = candidate.bufferVideoUrl;
          freshCandidate.status = "exported";
          freshCandidate.bufferExportedAt = freshCandidate.bufferExportedAt || new Date().toISOString();
          freshCandidate.updatedAt = new Date().toISOString();
          writeJobs(freshJobs);
          existingPosts.push({
            id: action.post.id, channelId: channel.id,
            status: action.post.status || "scheduled", dueAt: confirmedDueAt
          });
          queuedCount += 1;
          channelQueued += 1;
        } catch (error) {
          const message = String(error.message || "Buffer queue failed.");
          if (/(scheduled posts limit|limit reached|queue.*full|quota|too many scheduled|maximum.*scheduled)/i.test(message)) {
            waitingForSlot = true;
            channelWaiting = true;
            break;
          }
          failures.push(channel.name + ": " + message.slice(0, 300));
          break;
        }
      }
      channelResults.push({
        channel: channel.name,
        queued: channelQueued,
        status: channelWaiting ? "waiting_for_buffer_slot" : channelQueued ? "queued" : "no_eligible_content"
      });
    }

    const finishedAt = new Date().toISOString();
    const latest = readBufferAutoRefillSettings();
    const lastRunStatus = failures.length
      ? (queuedCount ? "partial" : "failed")
      : waitingForSlot ? (queuedCount ? "partially_filled" : "waiting_for_buffer_slot")
      : queuedCount ? "completed" : "no_eligible_content";
    const message = queuedCount + " post(s) queued." +
      (waitingForSlot ? " Buffer scheduled-post limit reached; remaining approved content is waiting for a slot." : "") +
      (failures.length ? " Errors: " + failures.join(" | ").slice(0, 700) : "");
    const nextSettings = {
      ...latest,
      lastRunAt: finishedAt,
      lastCheckedDate: today,
      lastRunStatus,
      lastRunMessage: message,
      lastAlertFingerprint: failures.length ? latest.lastAlertFingerprint : ""
    };
    writeBufferAutoRefillSettings(nextSettings);

    if (failures.length) {
      const fingerprint = failures.join("|").slice(0, 500);
      if (fingerprint !== latest.lastAlertFingerprint) {
        const email = await deliverAutoRefillEmail(
          "Antardrishti Auto-Refill error",
          "Auto-Refill में समस्या आई।\nसमय: " + finishedAt + "\nQueued: " + queuedCount +
          "\nErrors: " + failures.join("\n") + "\nPublishing Centre में details देखें।"
        );
        const afterEmail = readBufferAutoRefillSettings();
        writeBufferAutoRefillSettings({
          ...afterEmail,
          lastEmailAt: email.sent ? new Date().toISOString() : afterEmail.lastEmailAt,
          lastEmailError: email.error,
          lastAlertFingerprint: fingerprint
        });
      }
    }

    // Send one daily summary for the scheduled daily check. Manual Refill Now runs do not send routine mail.
    if (!force) {
      const email = await deliverAutoRefillEmail(
        "Antardrishti daily publishing status",
        "Daily Auto-Refill report\nDate: " + today + "\nStatus: " + lastRunStatus +
        "\nQueued posts: " + queuedCount + "\nBuffer slot waiting: " + (waitingForSlot ? "Yes" : "No") +
        "\n\nChannels:\n" + channelResults.map(item =>
          item.channel + ": " + item.queued + " queued (" + item.status + ")"
        ).join("\n") +
        (failures.length ? "\n\nErrors:\n" + failures.join("\n") : "") +
        "\n\nOpen Antardrishti Publishing Centre for details."
      );
      const afterEmail = readBufferAutoRefillSettings();
      writeBufferAutoRefillSettings({
        ...afterEmail,
        lastEmailAt: email.sent ? new Date().toISOString() : afterEmail.lastEmailAt,
        lastEmailError: email.error
      });
    }

    console.info("[buffer-auto-refill] " + message);
    return {
      ok: failures.length === 0,
      queuedCount,
      waitingForSlot,
      failures,
      channels: channelResults,
      lastRunStatus,
      lastRunMessage: message
    };
  } catch (error) {
    const finishedAt = new Date().toISOString();
    const message = String(error.message || "Auto-Refill failed.").slice(0, 800);
    const latest = readBufferAutoRefillSettings();
    writeBufferAutoRefillSettings({
      ...latest,
      lastRunAt: finishedAt,
      lastCheckedDate: today,
      lastRunStatus: "failed",
      lastRunMessage: message
    });
    const fingerprint = message.slice(0, 500);
    if (fingerprint !== latest.lastAlertFingerprint) {
      const email = await deliverAutoRefillEmail(
        "Antardrishti Auto-Refill stopped",
        "Auto-Refill रुक गया।\nसमय: " + finishedAt + "\nकारण: " + message +
        "\nPublishing Centre में details देखें।"
      );
      const afterEmail = readBufferAutoRefillSettings();
      writeBufferAutoRefillSettings({
        ...afterEmail,
        lastEmailAt: email.sent ? new Date().toISOString() : afterEmail.lastEmailAt,
        lastEmailError: email.error,
        lastAlertFingerprint: fingerprint
      });
    }
    console.error("[buffer-auto-refill] " + message);
    return { ok: false, queuedCount, waitingForSlot, failures: [message], lastRunStatus: "failed", lastRunMessage: message };
  } finally {
    bufferAutoRefillRunning = false;
  }
}

// The worker checks hourly but performs only one automatic check per India calendar day.
// The Publishing Centre's Refill Now action bypasses the daily guard.
const bufferAutoRefillInterval = setInterval(() => {
  runBufferAutoRefill().catch(error => console.error("[buffer-auto-refill] " + (error?.message || "Unknown error")));
}, 60 * 60 * 1000);
bufferAutoRefillInterval.unref?.();
runBufferAutoRefill().catch(error => console.error("[buffer-auto-refill] " + (error?.message || "Unknown error")));

let instagramPublishingWorkerRunning = false;
async function processInstagramPublishingQueue() {
  if (instagramPublishingWorkerRunning) return;
  instagramPublishingWorkerRunning = true;
  try {
    const item = instagramPublishingQueue.claimDue();
    if (!item) return;
    const jobs = readJobs();
    const job = jobs.find(record => String(record.id) === String(item.jobId));
    if (!job || !["approved","exported"].includes(job.status)) {
      instagramPublishingQueue.update(item.id,{status:"Failed",error:"Job अब approved/exported स्थिति में नहीं है; publish नहीं किया गया।",finishedAt:new Date().toISOString()});
      return;
    }
    try {
      const result = await metaOrganic.publishInstagramReel({videoUrl:item.videoUrl,caption:item.caption,jobId:item.jobId});
      instagramPublishingQueue.update(item.id,{...result,status:"Published",finishedAt:new Date().toISOString(),error:null});
      job.metaPublishing=job.metaPublishing||{};
      job.metaPublishing.instagram={...result,queueId:item.id,status:"Published"};
      job.updatedAt=new Date().toISOString();writeJobs(jobs);
      console.info("[instagram-publishing-worker] published job="+item.jobId+" media="+result.mediaId);
    } catch(error) {
      const status=error.status&&error.status<500?"Failed":"NeedsVerification";
      const message=String(error.message||"Instagram publishing failed.").slice(0,800);
      instagramPublishingQueue.update(item.id,{status,error:message,finishedAt:new Date().toISOString()});
      job.metaPublishing=job.metaPublishing||{};
      job.metaPublishing.instagram={queueId:item.id,status,error:message,scheduledAt:item.scheduledAt};
      job.updatedAt=new Date().toISOString();writeJobs(jobs);
      console.error("[instagram-publishing-worker] "+status+" job="+item.jobId+": "+message);
    }
  } catch(error) {
    console.error("[instagram-publishing-worker] "+(error.message||"Queue processing failed."));
  } finally {
    instagramPublishingWorkerRunning = false;
  }
}

const instagramPublishingWorkerInterval = setInterval(() => {
  processInstagramPublishingQueue().catch(error => console.error("[instagram-publishing-worker] " + (error?.message || "Unknown error")));
}, 2000);
instagramPublishingWorkerInterval.unref?.();

const renderWorkerInterval = setInterval(() => {
  processNextRenderTask().catch(error => console.error("[server-render-worker] " + (error?.message || "Unknown error")));
}, 2000);
renderWorkerInterval.unref?.();

const HOST = process.env.HOST || "127.0.0.1";

app.listen(PORT, HOST, () => {
  console.log("Antardrishti Studio running at http://" + HOST + ":" + PORT);
});
