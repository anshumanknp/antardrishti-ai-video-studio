import assert from "node:assert/strict";
import test from "node:test";
import {
  getPexelsStatus,
  pickBestPortraitPhoto,
  searchPexelsPortraitPhoto
} from "../src/pexels-fallback.js";

test("getPexelsStatus reports missing and configured states without leaking the key", () => {
  const missing = getPexelsStatus({});
  assert.equal(missing.configured, false);
  const ready = getPexelsStatus({ PEXELS_API_KEY: "super-secret-key" });
  assert.equal(ready.configured, true);
  assert.equal(ready.message.includes("super-secret-key"), false);
});

test("pickBestPortraitPhoto prefers portrait images over landscape images", () => {
  const chosen = pickBestPortraitPhoto([
    { id: 1, width: 1920, height: 1080, src: { large: "https://images.pexels.com/landscape.jpg" } },
    { id: 2, width: 1080, height: 1920, photographer: "Asha", url: "https://pexels.com/photo/2", src: { portrait: "https://images.pexels.com/portrait.jpg" } }
  ]);
  assert.equal(chosen.id, 2);
  assert.equal(chosen.imageUrl, "https://images.pexels.com/portrait.jpg");
  assert.equal(chosen.provider, "pexels");
});

test("searchPexelsPortraitPhoto sends portrait orientation query and Authorization header", async () => {
  let seenUrl = null;
  let seenAuth = null;
  const fetchImpl = async (url, options) => {
    seenUrl = String(url);
    seenAuth = options?.headers?.Authorization;
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          photos: [{
            id: 42,
            width: 1080,
            height: 1920,
            photographer: "Ravi",
            url: "https://pexels.com/photo/42",
            src: { portrait: "https://images.pexels.com/42-portrait.jpg" }
          }]
        };
      }
    };
  };

  const result = await searchPexelsPortraitPhoto({
    query: "calm meditation morning sunlight",
    apiKey: "test-key-123",
    fetchImpl
  });
  assert.match(seenUrl, /orientation=portrait/);
  assert.match(seenUrl, /query=calm\+meditation\+morning\+sunlight/);
  assert.equal(seenAuth, "test-key-123");
  assert.equal(result.id, 42);
});

test("searchPexelsPortraitPhoto fails cleanly when key is missing or API returns 429", async () => {
  await assert.rejects(
    () => searchPexelsPortraitPhoto({ query: "peaceful forest", apiKey: "" }),
    err => err.status === 503
  );
  await assert.rejects(
    () => searchPexelsPortraitPhoto({
      query: "peaceful forest",
      apiKey: "k",
      fetchImpl: async () => ({ ok: false, status: 429, async json() { return { error: "Rate limit" }; } })
    }),
    err => err.status === 429
  );
});
