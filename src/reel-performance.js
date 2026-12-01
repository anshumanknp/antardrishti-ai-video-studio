import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

const numericFields = ["views", "reach", "threeSecondViews", "averageWatchSeconds", "holdRate", "saves", "shares", "comments", "whatsappEnquiries"];

export function validatePerformanceEntry(input) {
  const errors = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) return ["Entry must be an object."];
  if (typeof input.title !== "string" || !input.title.trim()) errors.push("Reel title is required.");
  if (!["facebook", "instagram", "youtube"].includes(input.platform)) errors.push("Choose a supported platform.");
  if (!["organic", "paid", "mixed"].includes(input.trafficType)) errors.push("Choose organic, paid or mixed traffic.");
  if (input.postedAt && Number.isNaN(Date.parse(input.postedAt))) errors.push("Post date is invalid.");
  for (const field of numericFields) {
    if (input[field] !== undefined && input[field] !== null && input[field] !== "" &&
        (!Number.isFinite(Number(input[field])) || Number(input[field]) < 0)) errors.push(field + " must be zero or greater.");
  }
  if (Number(input.views || 0) < Number(input.threeSecondViews || 0)) errors.push("3-second views cannot exceed total views.");
  return errors;
}

export function readPerformanceEntries(filePath) {
  try {
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!Array.isArray(data)) throw new Error("Performance store must be an array.");
    return data;
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export function writePerformanceEntries(filePath, entries) {
  if (!Array.isArray(entries)) throw new TypeError("Performance entries must be an array.");
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = filePath + "." + process.pid + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(temp, JSON.stringify(entries, null, 2), { flag: "wx" });
    fs.renameSync(temp, filePath);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}

export function buildPerformanceSummary(entries) {
  const valid = Array.isArray(entries) ? entries : [];
  const organic = valid.filter(item => item.trafficType === "organic");
  const paid = valid.filter(item => item.trafficType === "paid");
  const avg = (items, key) => items.length
    ? Number((items.reduce((sum, item) => sum + Number(item[key] || 0), 0) / items.length).toFixed(2))
    : null;
  const total = key => valid.reduce((sum, item) => sum + Number(item[key] || 0), 0);
  const recommendations = [];
  if (valid.length < 3) recommendations.push("कम-से-कम 3 Reels के आँकड़े दर्ज करें; अभी trend का निष्कर्ष निकालना जल्दबाज़ी होगी।");
  const organicHookRates = organic.filter(item => Number(item.views) > 0).map(item => Number(item.threeSecondViews || 0) / Number(item.views) * 100);
  const organicHookRate = organicHookRates.length
    ? Number((organicHookRates.reduce((sum, value) => sum + value, 0) / organicHookRates.length).toFixed(2))
    : null;
  if (organicHookRate !== null && organicHookRate < 25) recommendations.push("Organic Hook rate 25% से कम है। अगले परीक्षण में पहले 1 सेकंड का सवाल और opening visual बदलें।");
  if (avg(organic, "averageWatchSeconds") !== null && avg(organic, "averageWatchSeconds") < 4) recommendations.push("Organic average watch 4 सेकंड से कम है। Reel के पहले 3 सेकंड और pacing पर काम करें।");
  if (avg(organic, "holdRate") !== null && avg(organic, "holdRate") < 5) recommendations.push("Organic hold rate कम है। अगले वीडियो में बीच के हिस्से में visual या caption change जल्दी लाएँ।");
  if (organic.length && avg(organic, "saves") === 0 && avg(organic, "shares") === 0) recommendations.push("अब तक Organic Reels पर saves/shares दर्ज नहीं हैं। एक उपयोगी छोटा अभ्यास और स्पष्ट save/share CTA test करें।");
  if (paid.length && organic.length) recommendations.push("Paid और Organic आँकड़े अलग compare करें; paid reach को organic performance का प्रमाण न मानें।");
  if (!recommendations.length) recommendations.push("अभी दर्ज आँकड़ों में कोई स्पष्ट कमजोर संकेत नहीं मिला। एक बार में केवल एक variable बदलकर अगला परीक्षण करें।");
  return {
    reelCount: valid.length,
    organicCount: organic.length,
    paidCount: paid.length,
    totals: { views: total("views"), reach: total("reach"), saves: total("saves"), shares: total("shares"), comments: total("comments"), whatsappEnquiries: total("whatsappEnquiries") },
    averages: {
      organicWatchSeconds: avg(organic, "averageWatchSeconds"),
      organicHookRate,
      organicHoldRate: avg(organic, "holdRate"),
      organicThreeSecondViews: avg(organic, "threeSecondViews"),
      paidWatchSeconds: avg(paid, "averageWatchSeconds")
    },
    recommendations
  };
}
