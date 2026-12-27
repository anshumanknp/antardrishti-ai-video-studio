# Meta Direct Publishing — Setup, Reconnect & Rollout Guide (`META-010`)

**Project:** `antardrishti-ai-video-studio`  
**Branch:** `feature/meta-ads-integration`  
**Updated:** 2026-12-27  

> **Security rule:** Keep all real keys, secrets, and tokens only in your local `.env` file (ignored by Git). Never commit `.env` or paste values into chat, issues, or docs.

---

## 1. Required `.env` Variables (names only)

| Variable | Purpose |
|---|---|
| `META_APP_ID` | Meta for Developers App ID |
| `META_APP_SECRET` | Meta App Secret (server-side only) |
| `META_API_VERSION` | Graph API version (e.g. `v27.0`) |
| `META_REDIRECT_URI` | `http://localhost:3460/api/meta/callback` (exact match in Meta App) |
| `META_ORGANIC_REDIRECT_URI` | `http://localhost:3460/api/meta-organic/callback` (exact match in Meta App) |
| `META_TOKEN_ENCRYPTION_KEY` | Private 32+ char key (falls back to `ADMIN_SESSION_SECRET` if blank) |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_UPLOAD_PRESET` | Video hosting URL required for Meta Reels publishing |

---

## 2. Required Meta OAuth Permissions

Confirm both publishing and insights permissions are granted:
- `pages_manage_posts` (Facebook Page Reels & scheduled posts)
- `instagram_content_publish` (Instagram Reels publishing)

---

## 3. Reconnect & Server Restart Steps

1. Update any changed keys only in your local `.env`.
2. Restart the local server:
   ```powershell
   npm start
   ```
3. Verify the live connection status endpoint:
   ```
   GET http://localhost:3460/api/meta-organic/status
   ```
   Confirm:
   - `connected: true`
   - `publishingReady: true`
   - `analyticsReady: true`
   - `missingPermissions: []`
   - `missingPublishingPermissions: []`
4. If permissions are missing, reconnect via the Studio Meta OAuth flow and approve all requested scopes.

---

## 4. Safe Rollout Verification Checklist (Before Retiring Buffer)

- [ ] Run `npm test` (confirm 0 failures).
- [ ] Pick one **approved** test job with a rendered MP4 and Cloudinary HTTPS URL.
- [ ] Schedule a single test post with explicit approval and confirm it appears in **Meta Business Suite**.
- [ ] Verify status transitions (`Pending` → `Scheduled` / `Queued` → `Published` / `Failed`) in Script Studio and Publishing Calendar (`/?tab=publishing`).
- [ ] Do **not** delete existing Buffer-scheduled posts until direct Meta publishing is verified end-to-end.
