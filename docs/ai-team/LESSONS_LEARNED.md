# Antardrishti AI Video Studio — Lessons Learned

Verified engineering lessons from the existing codebase to guide all AI Team specialists:

1. **Respect `.env` Configuration Over Hardcoded Models (`src/gemini-config.js`, `src/server.js`):**
   * Hardcoding `GEMINI_TEXT_MODEL` ignored `process.env.GEMINI_MODEL` and only failed over on `503` capacity errors. Always read env overrides via `resolveGeminiTextModel()` and fail over cleanly on `404` / invalid-model `400` errors (never retry `401`/`403`/`429`).
2. **Keep `SameSite=Strict` Admin Cookies Compatible with OAuth Redirects (`src/auth.js`, `src/server.js`):**
   * Cross-site redirects from `facebook.com` to `/api/meta/callback` omit `SameSite=Strict` session cookies. Allow `GET /meta/callback` through `apiMiddleware` while relying on the one-time `SameSite=Lax` browser-bound `meta_oauth_state` cookie (`src/meta-ads.js`), keeping `POST` and all other `/api/*` routes locked behind Admin Auth + CSRF.
3. **Handle Revoked/Expired Meta Tokens Explicitly (`src/meta-ads.js`, `public/meta-ads.html`):**
   * Meta Graph API often returns HTTP `400` with `error.code === 190` when a token is revoked or unauthorized. Surface `401` + `requiresReconnect: true` so the UI offers an immediate `Reconnect Meta` action instead of staying stuck on `Connected`.
4. **Cloudinary Unsigned Presets Reject `overwrite` (`src/server.js`):**
   * Never send `overwrite` in server-side unsigned Cloudinary uploads (`ensureBufferHostedVideo`); generate a unique `public_id` per upload attempt.
5. **FFmpeg Windows Paths, Font Discovery, and VoiceStudio WAV Formats (`src/server-renderer.js`):**
   * Keep FFmpeg filter asset paths relative inside `workDir` and escape delimiters with `escapeFilterValue()`.
   * Use `resolveDevanagariFontFile()` so Windows and CI both find `NotoSansDevanagari-Regular.ttf`.
   * Support any valid WAV sample rate/channel layout from VoiceStudio via `inspectWav()` and normalize audio in FFmpeg with `aresample=24000,aformat=channel_layouts=mono`.
   * Avoid double-escaped regexes like `/\\s/g` in JS regex literals; use `/\s/g`.
6. **Protect All `data/` Runtime State in `.gitignore`:**
   * Ignoring only `data/jobs.json` leaves `data/meta-ads.json`, `data/buffer-auto-refill.json`, `data/render-queue.json`, and backup files exposed to accidental staging. Keep `data/` ignored as a whole.
7. **Keep Duration Presets & Job Statuses Synchronized Across Backend & UI:**
   * Ensure supported reel presets (`15, 20, 25, 30, 45, 60`) match across `src/server.js`, `src/visual-plan.js`, `src/server-renderer.js`, and `public/index.html` (`getActiveVisualPlan` and browser fallback).
   * Keep `partially_published` aligned across `src/publishing-guard.js`, `syncPublishedBufferStatuses`, Auto-Refill, and UI filters.
