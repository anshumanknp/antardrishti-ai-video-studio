const PEXELS_SEARCH_URL = "https://api.pexels.com/v1/search";

function sanitizeQuery(raw) {
  return String(raw || "")
    .replace(/[^\p{L}\p{N}\s,-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function getPexelsStatus(env = process.env) {
  const apiKey = String(env.PEXELS_API_KEY || "").trim();
  return {
    provider: "Pexels Stock Fallback",
    configured: Boolean(apiKey),
    message: apiKey
      ? "Pexels free stock fallback ready."
      : "PEXELS_API_KEY set नहीं है (.env में free key जोड़ने पर AI quota fallback उपलब्ध होगा)।"
  };
}

export function pickBestPortraitPhoto(photos) {
  const rows = Array.isArray(photos) ? photos : [];
  if (!rows.length) return null;
  const portrait = rows.find(item => Number(item?.height) > Number(item?.width) && (item?.src?.large2x || item?.src?.portrait || item?.src?.large));
  const chosen = portrait || rows.find(item => item?.src?.large2x || item?.src?.large || item?.src?.original) || null;
  if (!chosen) return null;
  return {
    id: chosen.id ?? null,
    width: Number(chosen.width || 0),
    height: Number(chosen.height || 0),
    imageUrl: chosen.src?.portrait || chosen.src?.large2x || chosen.src?.large || chosen.src?.original || "",
    photographer: chosen.photographer || "",
    sourceUrl: chosen.url || "",
    provider: "pexels"
  };
}

export async function searchPexelsPortraitPhoto({
  query,
  apiKey = process.env.PEXELS_API_KEY || "",
  fetchImpl = fetch,
  perPage = 6
} = {}) {
  const key = String(apiKey || "").trim();
  if (!key) {
    const error = new Error("PEXELS_API_KEY configured नहीं है।");
    error.status = 503;
    throw error;
  }
  const cleanQuery = sanitizeQuery(query);
  if (!cleanQuery) {
    const error = new Error("Pexels search के लिए valid topic/prompt आवश्यक है।");
    error.status = 400;
    throw error;
  }
  const url = new URL(PEXELS_SEARCH_URL);
  url.searchParams.set("query", cleanQuery);
  url.searchParams.set("orientation", "portrait");
  url.searchParams.set("size", "large");
  url.searchParams.set("per_page", String(Math.max(1, Math.min(15, Number(perPage) || 6))));

  const response = await fetchImpl(url, {
    headers: { Authorization: key },
    signal: AbortSignal.timeout(20000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error("Pexels API error (" + response.status + "): " + String(payload?.error || "Request failed").slice(0, 180));
    error.status = response.status === 429 ? 429 : 502;
    throw error;
  }
  const photo = pickBestPortraitPhoto(payload?.photos);
  if (!photo || !photo.imageUrl) {
    const error = new Error("Pexels पर इस विषय के लिए कोई portrait image नहीं मिली।");
    error.status = 404;
    throw error;
  }
  return photo;
}
