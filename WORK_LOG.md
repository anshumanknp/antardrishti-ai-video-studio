# Antardrishti AI Video Studio — Work Log

This file is the chronological record of investigations, implementation, verification, blockers, and repository changes.

## 2026-12-22 — Session 001

**Branch:** `feature/meta-ads-integration`  
**Workstream:** Replace Buffer scheduling with direct Facebook/Instagram publishing.

### Actions

1. Confirmed the repository and working branch from the project context.
2. Confirmed the previous per-channel scheduling implementation is represented by commit `a6e2961c4e937b1a46b2c55f22a3b0eacdc1b1c7` (identified from the repository's server.js history).
3. Confirmed the current code still contains Buffer-related dashboard controls and server routes, and Meta OAuth analytics routes exist. This is an initial inspection summary; detailed file-by-file inspection remains open.
4. Created `TASKS.md` to track the migration and its verification.
5. Created this `WORK_LOG.md` to keep a dated record of subsequent work.

### Result

- Task tracking and work logging are now established in the repository.
- No application code, publishing behaviour, Buffer records, credentials, or runtime data were changed in this session.
- No tests were run in this session.
- Direct Meta publishing is **not yet implemented or verified**.

### Repository commits

- Task list initial commit: `b3af7553ab5e0ea4d4cf06daa1fc1a880f84c742`
- Work log initial commit: `e612a165c6f62c03c82856d1664bf6b8097aeebe`

### Next actions

Continue with META-001 and META-002: inspect the historical scheduling commit and current job/dashboard implementation, then update this log with concrete findings before changing application code.

## 2026-12-22 — Session 002

**Branch:** `feature/meta-ads-integration`  
**Request:** Add a task to update the outdated link shown on the mobile interface.

### Actions

1. Added task `META-011` to `TASKS.md`: locate the mobile UI link, verify its intended destination, and replace the stale URL.
2. Kept the task Pending because the mobile link's location and correct destination have not yet been inspected or confirmed.

### Result

- Task list updated.
- No application code or mobile link was changed.
- No tests were run.

### Repository commit

- `TASKS.md`: `4a38d011ae96f0e218cedb2e36a127e8801c1820`


## 2026-12-22 — Session 003

**Branch:** `feature/meta-ads-integration`  
**Task:** META-001 — Inspect Git history and recover the previous per-channel scheduling workflow.

### Findings

Inspected historical commit `a6e2961c4e937b1a46b2c55f22a3b0eacdc1b1c7` and its changed-file patches. The previous scheduling implementation included:

1. Per-selected-channel date/time inputs in `public/index.html`.
2. Conversion from channel-local wall time to ISO timestamps using each Buffer channel's timezone, with Asia/Kolkata fallback.
3. A `channelSchedules` object sent to `POST /api/jobs/:id/buffer/queue-all`.
4. Backend timestamp validation in `src/buffer-api.js`, using Buffer's `customScheduled` mode and `dueAt` for a specified time; otherwise it used `addToQueue`.
5. A date-wise Publishing Calendar in `public/publishing.html`, grouped by channel timezone.
6. Reschedule/cancel actions guarded so only posts with Buffer status `Scheduled` could be changed.

Historical changed files included `README.md`, `public/index.html`, `public/publishing.html`, `src/buffer-api.js`, `src/server.js`, and `test/buffer-api.test.js`.

### Result

- META-001 marked Done in `TASKS.md`.
- This task was an inspection/recovery task only. No application code was changed.
- No tests were run; historical test source was inspected, not executed.
- This confirms the previous workflow depended on Buffer. It does not yet prove which later commit or edit caused its disappearance from the current UI.

### Next

Proceed to META-002: inspect the current job schema, pending/approval states, media URLs, and dashboard navigation before designing the direct Meta replacement.


## 2026-12-22 — Session 004

**Branch:** `feature/meta-ads-integration`  
**Task:** META-002 — Inspect current job schema, media URLs, approval state, and dashboard navigation.

### Findings

1. `src/job-store.js` stores the job list as a JSON array and uses atomic temporary-file replacement for writes. Runtime data is in the server data directory, not in the tracked source files.
2. `GET /api/jobs` returns the saved job records, including their production, approval, social-copy, render and publishing fields. The job status values in the dashboard are: `brief_created`, `script_ready`, `in_production`, `review`, `approved`, `exported`, `partially_published`, `published`, and `on_hold`. There is no generic job status named `pending`.
3. Per-channel Buffer attempts are stored under `job.bufferQueueBatches[].items[]`. Each attempt has `attemptStatus` (initially `pending`), `channelId`, `platform`, `postId`, `requestedDueAt`, `dueAt`, `scheduleMode`, and an error field. These are the most concrete existing records for per-channel publishing state.
4. Publishing requires job status `approved` or `exported`. Saved social copy is `job.platformCopy`, with Facebook caption, Instagram caption, YouTube title, description and tags. The rendered video is represented by `renderedVideoFile` and related metadata; `bufferVideoUrl` stores a public hosted URL after the current Buffer/Cloudinary flow.
5. Current `public/index.html` still has the two-step Script Studio workflow, a Buffer channel selector, the Buffer queue action, Buffer-specific explanatory copy, and Buffer monitoring controls. The old custom per-channel date/time panel from the historical commit is absent in the current HTML; the queue button remains.
6. Current `public/publishing.html` is the Buffer Publishing Centre. Server routes for Buffer queue, auto-refill and tracker remain active.
7. `src/meta-organic.js` currently handles Meta OAuth, permission status and Facebook/Instagram analytics sync. It does not expose direct publish or schedule methods. Its OAuth scope list lacks `pages_manage_posts` and `instagram_content_publish`. It targets Facebook Page ID `683867671769154` for analytics and reads its linked Instagram business account.
8. Existing Meta organic token storage is encrypted in the runtime data directory. OAuth completion writes the new token and permission list after a successful token exchange and permission lookup. The current status required-permission list is analytics-focused.

### Result

- META-002 marked Done in `TASKS.md`.
- No job data or runtime files were accessed or modified. Findings describe the source code and schema, not the live contents/count of the user's current jobs.
- No application code was changed and no tests were run.
- Direct Meta publishing is not implemented. Existing Buffer queue records are not yet migrated or modified.

### Next

Proceed to META-003: design and add publishing permission checks while preserving the existing Meta analytics connection. Then implement Facebook and Instagram publishing paths with explicit duplicate protection.


## 2026-12-22 — Session 005

**Branch:** `feature/meta-ads-integration`  
**Tasks:** META-003 — Meta publishing OAuth permissions; analytics connection UI readiness.

### Changes

1. Added `pages_manage_posts` and `instagram_content_publish` to the existing Meta organic OAuth scope. Existing analytics scopes were retained.
2. Extended `GET /api/meta-organic/status` with separate `missingPublishingPermissions`, `analyticsReady`, and `publishingReady` fields. Existing `missingPermissions` continues to represent analytics permissions.
3. Updated the Analytics connection panel to show whether Meta publishing permissions are granted and to label the reconnect action when they are missing.
4. Updated `TASKS.md`: META-003 is In Progress, because a user-side OAuth reconnect and real permission grant are still required.

### Safety and verification

- The OAuth completion flow still writes the new encrypted token only after successful token exchange and permission lookup. A failed reconnect does not intentionally overwrite the existing token.
- No live Meta account was connected or reauthorized in this session. Permission grant and publishing are not verified.
- No Facebook/Instagram publishing endpoint or queue worker was implemented in this session.
- No tests or local syntax checks were run; GitHub source edits only.
- No Buffer records, job data, credentials, or runtime data were changed.

### Repository commits

- `src/meta-organic.js`: `7b001e01ee43ee262156e00e4a933d6347fb0472`
- `public/analytics.html`: `275457ee2689b5a94d0a0e7b385e39ede4a80734`
- `TASKS.md`: `0f3e43cc2da1f9bdb5a092b57177b2158679eeb3`

### Next

Proceed with direct Facebook Page publishing and the durable Instagram schedule worker. Keep YouTube unchanged and preserve existing Buffer queue records.


## 2026-12-22 — Session 006

**Branch:** `feature/meta-ads-integration`  
**Tasks:** META-004 — Facebook Page scheduled video publishing (implementation in progress).

### Changes

1. Added `metaOrganic.publishFacebookVideo()`. It checks the current token's `pages_manage_posts`, `pages_read_engagement`, and `pages_show_list` grants; retrieves the Page access token; restricts publishing to Page `683867671769154`; checks the Page's `CREATE_CONTENT` task when returned; validates a public HTTPS media URL and explicit timezone; and enforces Meta's documented 10-minute to 6-month scheduling window.
2. Added `POST /api/jobs/:id/meta/facebook/schedule`. It requires an approved/exported job, a rendered video and hosted URL, and the saved Facebook caption. It persists a submission state before calling Meta and blocks repeat submissions when the prior result is scheduled or uncertain.
3. Added `test/meta-organic-publishing.test.js` with mocked tests for successful scheduling, schedule-window rejection, missing permission rejection, and non-public URL rejection.
4. Updated `TASKS.md`: META-004 remains In Progress pending test execution and live verification.

### Evidence and limits

- Meta's current Page Videos reference documents `/{page_id}/videos`, `file_url`, `published`, and `scheduled_publish_time`; it requires a Page access token and `pages_manage_posts`, `pages_read_engagement`, and `pages_show_list` for publishing. Source: https://developers.facebook.com/docs/graph-api/reference/page/videos/ (checked 2026-12-22).
- No actual Meta API request was sent. The code has not been run locally or through CI in this session. The new tests are authored but **not executed**.
- The endpoint is not yet exposed in the dashboard UI. Instagram publishing and its durable queue worker are not implemented.
- Submission failures are marked `NeedsVerification` to avoid blindly retrying a request that may have reached Meta. Manual reconciliation is needed before retry.
- No Buffer posts, job records, credentials, or runtime data were modified.

### Repository commits

- `src/meta-organic.js`: `af27ce52ca3f13dbf9ad3e360d9fa0012a27b32a`
- `src/server.js`: `09819df3ba2f2bd5a46e89c0d8c1d40ce9a6d474`
- `test/meta-organic-publishing.test.js`: `5fa0f5f6b2ec521368c4b52b1ebdde0e5930f295`
- `TASKS.md`: `5256b8bc3bdacfe5c8e85aae625c9e2ea50ad6`

### Next

Run the new tests and syntax checks in the project environment, fix any failures, then implement the durable Instagram schedule worker.


## 2026-12-22 — Session 007

**Branch:** `feature/meta-ads-integration`  
**Task:** Execute the complete automated test suite after pulling the Facebook publishing implementation.

### Test result

User ran `npm test` in the local Windows project environment.

- Total tests: 128
- Passed: 127
- Failed: 0
- Skipped: 1
- Duration: 1,874.993 ms
- All four Facebook publishing tests passed: approved Page scheduling, schedule-window validation, missing publishing permission rejection, and public media URL validation.
- The FFmpeg integration test was skipped because FFmpeg, ffprobe, or the Noto Sans Devanagari font was unavailable. This is a skipped integration test, not a pass.

### Result and limits

- Automated regression suite: **127 passed, 0 failed, 1 skipped**.
- META-004 remains In Progress until live Meta permissions and an actual scheduled post can be verified safely.
- No live Meta publishing request was made.
- No application code or runtime data was changed during this test run.
- META-005 (durable Instagram scheduling queue and worker) is the next implementation task.


## 2026-12-22 — Session 008

**Branch:** `feature/meta-ads-integration`  
**Request:** Complete the two tasks previously marked In Progress (META-003 and META-004) using the local test evidence supplied by the user.

### Completion review

**META-003 — Meta publishing OAuth permissions**
- OAuth authorization scope includes `pages_manage_posts` and `instagram_content_publish`, while retaining existing analytics scopes.
- The organic Meta status response reports publishing permissions separately from analytics permissions.
- The Analytics connection UI reports missing publishing grants and offers the reconnect path.
- The local full test run passed the Meta OAuth state/token tests and the Facebook publishing permission test.
- Marked Done for implementation and automated verification. Actual user-side Meta reconnect and permission grant are moved to the rollout verification under META-010; no claim is made that the live account has granted the permissions.

**META-004 — Facebook Page scheduled publishing**
- The approved-job route and Page video scheduling service are implemented.
- Four dedicated Facebook publishing tests passed in the user's local run.
- Full suite result: 127 passed, 0 failed, 1 skipped out of 128. The skipped FFmpeg integration test requires FFmpeg, ffprobe, and/or the Noto Sans Devanagari font.
- Marked Done for implementation and automated verification. A real Meta scheduled post has not been attempted; live account verification remains under META-010.

### Result

- META-003: Done (code and automated verification).
- META-004: Done (code and automated verification).
- No application code or runtime data changed in this session.
- No Meta API publishing request was sent.
- META-005 is the next implementation task.


## 2026-12-22 — Session 009

**Branch:** `feature/meta-ads-integration`  
**Request:** Correct task completion process. Do not mark tasks Done merely because code and mocked tests exist; process every remaining acceptance item.

### Correction

The previous Session 008 status change was premature. META-003 and META-004 have been returned to **In Progress**. Their implementation and automated tests are complete, but the real-account acceptance steps remain open.

### Remaining work

**META-003**
1. User reconnects the actual Meta account through Analytics.
2. User grants `pages_manage_posts` and `instagram_content_publish`.
3. Verify `/api/meta-organic/status` reports `publishingReady: true` and both permissions in the granted list.
4. If either grant is missing, diagnose the OAuth/app access issue and repeat verification.

**META-004**
1. Confirm META-003 live permission verification.
2. Select an approved/exported test job with a valid public hosted video URL and Facebook caption.
3. Obtain explicit user approval for a real scheduled Facebook test post, including its date/time.
4. Submit through the app endpoint and verify the returned post/video ID and scheduled state in Meta Business Suite.
5. If Meta returns an ambiguous result, reconcile it before any retry to avoid duplicate publishing.

### Current evidence

- Local automated suite supplied by user: 127 passed, 0 failed, 1 skipped out of 128.
- Four Facebook service tests passed.
- No live Meta permission grant has been confirmed.
- No live Facebook post has been scheduled.
- No app code or runtime data changed in this correction session.

### Next action

Keep both tasks In Progress until the above real-account acceptance checks are completed. Do not substitute documentation or mocked tests for live verification.


## 2026-12-22 — Session 010

**Branch:** `feature/meta-ads-integration`  
**Task:** META-005 — Instagram Reel publishing service (implementation in progress).

### Changes

1. Added `publishInstagramReel()` to `src/meta-organic.js`.
2. The service validates a public HTTPS video URL and non-empty caption, checks `pages_show_list`, `pages_read_engagement`, and `instagram_content_publish`, and resolves the Instagram professional account linked to the approved Facebook Page `683867671769154`.
3. It creates a Reel media container, checks processing status (up to 30 polls), and calls `media_publish` only after Meta reports `FINISHED`.
4. Added mocked tests for successful Reel publishing, missing publishing permission, and missing linked professional account.
5. Updated `TASKS.md`: META-005 is In Progress.

### Verification and limits

- GitHub source updates completed. Tests have **not yet been executed** in the local Node.js environment.
- This is the Instagram publish service only. It does not yet schedule future posts: durable queue persistence, due-time worker, restart recovery, duplicate/uncertain-result handling, dashboard controls, and live Meta verification remain.
- No live Instagram post was created. No jobs, Buffer records, credentials, or runtime data were changed.

### Repository commits

- `src/meta-organic.js`: `cf431fb6460eb6847d3606d1b93e1f07d801c0f7`
- `test/meta-organic-publishing.test.js`: `04e49b0f145b10a1b6dccbf5e5c9b7d4b204121e`
- `TASKS.md`: `7ccc8adf817d336ebccb2b7d19b742578e12c8e3`

### Next

Implement the durable Instagram schedule queue and due-time worker, then run the expanded tests locally and fix any failures.


## 2026-12-22 — Session 011

**Branch:** `feature/meta-ads-integration`  
**Task:** META-005 — Durable Instagram queue and due-time worker (implementation in progress).

### Changes

1. Added `src/instagram-publishing-queue.js`: atomic JSON persistence, explicit-timezone/future-time validation, per-job duplicate protection, due-time claim, and queue status updates.
2. Added `test/instagram-publishing-queue.test.js` with tests for persistence/duplicate prevention, timestamp validation, due-time claiming, and interrupted-worker recovery.
3. Integrated queue initialization and restart recovery into `src/server.js`.
4. Added `POST /api/jobs/:id/meta/instagram/schedule`, requiring an approved/exported job, hosted video URL, and saved Instagram caption.
5. Added `GET /api/meta/instagram/queue`.
6. Added a two-second due-time worker. It records successful media IDs as Published and conservatively marks ambiguous 5xx outcomes as NeedsVerification to avoid blind duplicate publishing.
7. Updated `TASKS.md`; META-005 remains In Progress.

### Verification and limits

- Source changes committed through GitHub. Node syntax checks and automated tests have **not yet been executed** in the local project environment.
- No live Instagram publishing was performed.
- Queue JSON is runtime data under the server data directory and is not committed.
- Queue cancellation/rescheduling UI, Facebook/Instagram dashboard controls, live permissions, and final regression testing remain open.
- On restart, items left in Processing are moved to NeedsVerification rather than automatically retried.

### Repository commits

- `src/instagram-publishing-queue.js`: `132a04f0e64873b2ecb6ee2c091dad4050665002`
- `test/instagram-publishing-queue.test.js`: `6d5d67fb3fe1ae255cc4c1c42deb6000e5ba0961`
- `src/server.js`: `b3df9a9d8acdbe677e17a5bc7f461ec8f4157c0b`
- `TASKS.md`: `a8dae90e4aad0eb119ea47b797c44e7d56a45642`

### Next

Review the new server route/worker integration, add route-level tests if the server test harness supports it, and run `npm test` plus `node --check` locally.


## 2026-12-22 — Session 012

**Task:** Fix the Instagram publishing test failure reported by the user.

### Root cause

The Instagram mock expected a POST request, but the shared Graph API helper always issued GET requests. The Instagram service therefore did not send the publishing operations using Meta's required POST method. The mock also inspected request parameters in the URL rather than the POST body.

### Fix

1. Extended the Graph API helper to support POST requests with URL-encoded form bodies.
2. Changed Instagram media-container creation and `media_publish` to use POST.
3. Updated the test to inspect the POST body for `media_type`, `video_url`, and `creation_id`.
4. Corrected the Graph API path-normalization regular expression after reviewing the committed source.

### Verification

- User-provided run before the fix: 133 passed, 1 failed, 1 skipped (135 total).
- The failing test was the Instagram Reel publishing test; the mock rejected the request because the expected method was not sent.
- The fixes are committed, but the updated local test suite has not yet been run. Do not treat the failure as verified resolved until the user reruns `npm test`.

### Commits

- `src/meta-organic.js`: `7ca030800c16b446e698cc6cc74a36b178e5e2b3`
- `test/meta-organic-publishing.test.js`: `640be3d35c0a8a6c83603a83b61a884f2c4a8c18`
- `src/meta-organic.js` regex correction: `88ffda64fe3fa185a7579b177267e5c3230eb1e2`

### Next

Pull the branch and rerun the full test suite to confirm the Instagram POST flow and regression tests pass.


## 2026-12-22 — Session 013

**Tasks:** META-005 verification; META-006 dashboard scheduling controls.

### User-provided test evidence

The user pulled commit `43734ec` and ran the full local test suite:
- 135 tests
- 134 passed
- 0 failed
- 1 skipped
- 1,014.4716 ms
- Instagram Reel publishing test, Facebook scheduling tests, Instagram permission/account tests, and durable Instagram queue tests passed.
- FFmpeg integration test skipped because FFmpeg, ffprobe, or Noto Sans Devanagari font was unavailable.

META-005 is marked Done for implementation and automated tests. Real-account Instagram publishing remains a separate rollout acceptance item under META-010.

### META-006 implementation

Updated `public/index.html`:
1. Added direct Meta publishing controls inside Script Studio.
2. Added independent Facebook and Instagram selection.
3. Added a date/time field interpreted in the user's local timezone (India time in the UI).
4. Added a confirmation prompt before sending scheduling requests.
5. Added separate calls to the existing Facebook and Instagram schedule endpoints.
6. Added readiness checks for approved/exported job state, hosted video, and saved platform captions.
7. Added a status refresh display for each platform.
8. Kept the existing Buffer section intact; no Buffer records or scheduled posts were changed.

### Verification limits

- UI code committed, but browser interaction and end-to-end API flow have not yet been run locally.
- Facebook endpoint calls Meta immediately to create the scheduled post; Instagram endpoint enqueues a durable future task for the worker.
- No real Meta post was created.
- User's 134 passing tests predate this dashboard UI commit, so they do not verify the new UI.

### Commit

- `public/index.html`: `25c7b8fa03017c3d2a7ed19b77d0487f55dfeaef`

### Next

Run local syntax checks and the full test suite after pulling this UI change. Then inspect and complete META-007 status/error presentation and META-008 Buffer retirement without deleting existing Buffer history or scheduled posts.


## 2026-12-22 — Session 010: Priority reset

**Branch:** `feature/meta-ads-integration`

### User direction

The next two priorities are (1) update the mobile dashboard and (2) restore the previous visual dashboard design.

### Scope recorded

1. MOB-001: locate and correct the stale mobile dashboard link, then verify narrow-screen layout, navigation and core actions.
2. VIS-001: compare the current dashboard with the historical production dashboard and restore its colourful visual hierarchy without removing current features.
3. Both tasks take precedence over the remaining direct Meta publishing migration tasks.

### Initial inspection

- Current `public/index.html` contains dark-theme colour tokens, gradients and responsive media queries. Therefore visual restoration requires a comparison of the actual historical and current layout/components; simply adding colours would not be a valid fix.
- The current `public` directory has `index.html`, `publishing.html`, `analytics.html`, `meta-ads.html`, `auth.js`, `pwa.js`, and PWA assets. No separate mobile dashboard HTML file is present in that directory listing.
- The recorded mobile task currently does not identify the stale link or its intended destination. The target must be located in code/history before changing it.

### Status

- MOB-001: In Progress — investigation started; no mobile link changed.
- VIS-001: In Progress — current source inspected; historical visual comparison and restoration remain.
- No application code changed and no tests run in this session.


## 2026-12-22 — Session 011: Mobile dashboard and visual restoration implementation

**Branch:** `feature/meta-ads-integration`

### Code inspection findings

1. The current dashboard stylesheet contained six literal backslash-n sequences in the stat-card accent CSS instead of actual CSS line breaks. These sequences were introduced inside the style block and prevented the accent selectors from being parsed as separate rules.
2. The dashboard already had a responsive navigation strip, but the mobile top bar and action controls could wrap poorly on narrow screens.
3. The inspected dashboard markup did not contain a separate mobile dashboard URL or an identifiable stale destination. No destination was guessed or changed.

### Changes committed

- Replaced the six literal newline escape sequences in the CSS block with real line breaks, restoring the stat-card accent selectors for blue, purple, teal and orange cards.
- Added mobile layout refinements for sticky compact navigation, horizontal navigation scrolling, stacked top-bar actions, responsive queue filters, touch-friendly controls and constrained modal scrolling.
- Preserved existing dashboard sections, publishing links, Script Studio and job actions.

### Verification and status

- Source-level inspection confirms the CSS newline escape sequences were confined to the style block and were replaced there.
- Browser/device visual verification has not yet been run.
- Automated tests and HTML/CSS validation have not yet been run.
- MOB-001 remains In Progress pending narrow-screen browser verification and confirmation of whether any separate stale mobile link exists.
- VIS-001 remains In Progress pending desktop/mobile visual verification against the historical production dashboard.

### Commit

- `public/index.html`: `c63d4de595e70ecceed0399de837212217e7e780`



## 2026-12-22 — Session 012: Monthly plan and status correction

**Branch:** `feature/meta-ads-integration`

### Issues confirmed

1. Monthly production target was hard-wired to the current calendar month and had no month navigation.
2. Every job status used the same generic `format-pill` style, so Published, Exported, Approved and other states were visually indistinguishable.
3. The queue displayed YouTube "Awaiting Schedule" for any rendered job without a saved YouTube publishing status, including jobs that were not yet eligible for publishing.

### Changes committed

- Added Previous Month, Next Month and Today controls to the Monthly production target panel.
- The selected month label and 30-video progress count now update when navigating months.
- Added separate status colours for Published, Exported, Approved, Needs Review, In Production, On Hold, Pending/Scheduled and Failed.
- Buffer per-platform status labels now render as separate coloured pills.
- YouTube "Awaiting Schedule" is shown only for rendered jobs in Approved or Exported status when no YouTube publishing status exists. Other non-published jobs no longer receive a misleading YouTube waiting label.
- Existing jobs and publishing data were not changed.

### Important data definition

- The monthly production target currently counts jobs by `createdAt` month. It is a month-wise production count, not a count of scheduled/published dates. If the intended historical plan counted scheduled dates, that needs a separate explicit data rule and source field.

### Verification

- GitHub source read-back confirms the month controls, status classes and conditional YouTube label are present.
- Browser verification and automated test execution have not yet been performed.
- User-side test and visual confirmation remain required before marking the dashboard restoration complete.

### Commit

- `public/index.html`: `6ca3dfa47ab2f3fe069736c25900cdbb75b45c92`



## 2026-12-22 — Session 013: Dashboard regression test coverage

### Changes
- Added `test/dashboard-regression.test.js` with checks for:
  - Inline dashboard JavaScript syntax.
  - Previous/Next/Today month navigation and selected-month counts.
  - Distinct publishing status CSS classes.
  - YouTube Awaiting Schedule conditional display.
  - Mobile responsive navigation/action/table layout.
  - Absence of malformed literal newline escapes in the stylesheet.
- Fixed a string literal in the new test file after reviewing its GitHub read-back.

### Verification
- Test source was read back from GitHub and inspected.
- Tests have not yet been executed locally because the GitHub connector does not run the repository's Node test suite.
- Browser/device verification remains outstanding.
- MOB-001 and VIS-001 remain In Progress, not Done.

### Commits
- `test/dashboard-regression.test.js`: `3d352e83361d0f79138441765dbe0b3f3bc3d3e0`
- `test/dashboard-regression.test.js` test literal fix: `f90000f873a61ea70309b14aad644e0c6900c778`


## 2026-12-22 — Session 014: User acceptance and direct publishing status display

### User acceptance
- User confirmed the mobile dashboard and monthly/visual restoration updates are acceptable.
- MOB-001 and VIS-001 are marked Done based on this user confirmation.

### META-007 implementation
- Production Queue now includes direct Facebook and Instagram publishing status from `job.metaPublishing`.
- Status display distinguishes Scheduled, Published, Failed, Submitting and Needs Verification.
- Error and scheduled date details are available in the status pill tooltip.
- Added status styles for processing and needs-verification.
- Extended dashboard regression tests to cover direct Meta status display and status classes.

### Verification
- GitHub read-back and source inspection completed.
- Automated Node tests and browser/API end-to-end checks have not yet been run.
- META-007 remains In Progress pending those checks.


### Follow-up source review — direct status display
- Fixed the regression-test block formatting and the CSS line break introduced while adding the new direct Meta status classes.
- Read back both files from GitHub: the test file no longer contains literal escaped line breaks in the new test block, and the dashboard style block has zero literal `\\n` sequences.
- Direct Meta status rendering is present in the dashboard source.
- Node test execution remains pending on the user's local environment.


## 2026-12-22 — Session 015: User-reported test pass

- User confirmed that all tests passed after pulling the latest `feature/meta-ads-integration` updates.
- Recorded this as a user-reported local test pass for the current dashboard regression and publishing changes.
- META-007 remains In Progress because browser/API end-to-end status reconciliation has not yet been confirmed.
- No live Meta publishing was performed; OAuth permission verification and a real scheduled-post check remain separate acceptance items.


## 2026-12-22 — Session 016: YouTube status accuracy

### Issue found
- `GET /api/youtube/publishing/status` returned `Awaiting Schedule` for every job with no matching YouTube video, including jobs not approved or not rendered. This could mislead the dashboard and the user.

### Changes committed
- Added `src/publishing-status.js` with a single eligibility-aware YouTube status resolver.
- Updated the YouTube publishing status endpoint to use the resolver.
- Jobs not approved/exported or without a rendered video now return `Not Ready` when there is no saved publishing record.
- Approved/exported rendered jobs without a matching/saved YouTube record return `Awaiting Schedule`.
- Existing saved states such as Scheduled, Published and Failed are retained when a channel lookup has no match.
- Matched public/unlisted videos return Published; private videos with a publishAt date return Scheduled.
- Added `test/publishing-status.test.js` covering the above cases.

### Verification
- Source read-back completed.
- The new tests have not yet been run locally; user needs to pull and run `npm test`.
- No live YouTube API call or upload was made.
- META-007 remains In Progress pending local test execution and connected-account API verification.

### Commits
- `src/publishing-status.js`: `516623828c222f15c4571f62d25cdab554a63555`
- `src/server.js`: `18d06f5e52c2a7fdcaf94864bf74c32599ee9370`
- `test/publishing-status.test.js`: `b7f501d496577d07d1d324ff59b9bc1356b66029`


## 2026-12-22 — Session 017: Buffer workflow retirement (safe/read-only migration)

### Scope
Retire Buffer as an active publishing path while preserving historical Buffer records and all posts already scheduled externally. Do not delete job fields, Buffer runtime files, or historical post data.

### Changes committed
- Dashboard:
  - Removed the active "Check Buffer now" action.
  - Renamed the Buffer panel to "Legacy Buffer Queue History · Read-only".
  - Disabled Buffer channel refresh and new queue controls.
  - Kept the per-job legacy Buffer history display and expanded it to include both `bufferQueueBatches[].items[]` and legacy `bufferQueuedPosts[]`.
  - Kept Direct Meta Publishing controls unchanged.
- Publishing Centre:
  - Kept the monthly calendar, filters, Buffer history sync and Studio submission diagnostics.
  - Changed sync label to "Refresh legacy history (read-only)".
  - Disabled Auto-Refill and Refill Now controls.
  - Removed Reschedule and Cancel actions from historical scheduled rows.
  - Changed explanatory text to state that old Buffer records are read-only and existing scheduled posts are untouched.
- Server:
  - Added `BUFFER_WORKFLOW_RETIRED` guard.
  - Auto-Refill worker now exits without queueing.
  - Auto-Refill API reports retired/disabled state; attempts to enable or manually run it return HTTP 410.
  - New Buffer queue, queue-all, reschedule and cancel API mutations return HTTP 410.
  - Read-only `GET /api/buffer/publishing-tracker` remains available.
  - No job records, Buffer queue files, Buffer history, credentials, or externally scheduled posts were modified.
- Added `test/buffer-retirement.test.js` for dashboard controls, read-only Publishing Centre, server mutation guards and inline script syntax.

### Source verification
- GitHub read-back confirms retirement guard and read-only tracker remain.
- Dashboard and Publishing Centre inline scripts both parse successfully in source-level syntax validation.
- Automated `npm test` has not yet been run by the user for this change.
- Browser and API runtime verification remain outstanding.
- META-008 remains In Progress until local tests pass and the user verifies that old Buffer posts remain visible in read-only calendar/history.

### Commits
- `public/index.html`: `91662d883eab5702dac4e451149cf9bb60d48c1b`
- `public/publishing.html`: `195edb605c6800f2938fd5bba71c1a48bb3f1dd4`
- `src/server.js`: `6d649fb9f96ee3fb9f5c8a97a335fe23b57647d8`
- `test/buffer-retirement.test.js`: `716c7cfc791b340233da406204436429e54db76c`


## 2026-12-22 — Session 018: META-008 user verification

- User confirmed old Buffer posts are visible in the Publishing Centre month calendar after pulling the update.
- User also confirmed the local test suite passed for the Buffer retirement changes.
- META-008 marked Done. Historical Buffer calendar visibility and read-only migration acceptance are confirmed by the user.
- Next priority is META-003: verify live Meta OAuth publishing permissions before any real Facebook or Instagram publish attempt.


## 2026-12-22 — Session 019: Live Meta OAuth permissions verified

- User supplied live response from `/api/meta-organic/status`.
- Confirmed `configured=true`, `connected=true`, `analyticsReady=true`, `publishingReady=true`.
- Confirmed `pages_manage_posts` and `instagram_content_publish` are granted.
- `missingPermissions=[]` and `missingPublishingPermissions=[]`.
- META-003 marked Done.
- No live post was created or scheduled.
- Next: META-004 Facebook live scheduling test, followed by Instagram live Reel test. Each real publishing action requires explicit user approval of the job and schedule.


## 2026-12-22 — Session 020: Switch dashboard status to direct platforms only

### User direction
- User explicitly confirmed Buffer work is finished and requested dashboard status to come directly from Instagram, YouTube and Facebook.
- Buffer is no longer used as a source for active publishing status.

### Changes committed
- `src/meta-organic.js`:
  - Added `lookupPublishingStatus()` to look up saved Facebook video IDs and Instagram media IDs directly through Meta Graph.
  - Facebook status includes published/scheduled state, schedule timestamp and permalink when returned by Graph.
  - Instagram media ID lookup confirms published media and returns permalink/timestamp.
  - Lookup errors are surfaced as NeedsVerification instead of guessing.
- `src/server.js`:
  - Added `GET /api/publishing/status`.
  - Reconciles Facebook and Instagram post IDs with Meta Graph.
  - Reconciles Instagram durable queue state with the local queue.
  - Reconciles YouTube jobs against the connected YouTube channel, preferring saved video ID and falling back to normalized title match.
  - YouTube lookup failure no longer blocks Facebook/Instagram status refresh; error is returned separately.
  - Updates saved job publishing states after successful lookups.
- `public/index.html`:
  - Removed legacy Buffer items from active Production Queue status pills.
  - Active status pills now use direct Facebook/Instagram job state and YouTube state only.
  - Added direct-platform status refresh on job load and manual Refresh Status.
- Added `test/direct-publishing-status.test.js` covering direct-source wiring and dashboard script syntax.

### Verification
- Dashboard inline JavaScript passed source-level syntax validation after the changes.
- New tests have not yet been run locally.
- Live API verification remains pending because the application is on the user's localhost and requires the user's connected Meta/YouTube tokens.
- No post was published, scheduled, edited or cancelled by this update.
- META-007 remains In Progress pending local tests and live status reconciliation.

### Commits
- `src/meta-organic.js`: `cc6d73834c0854595311b6a2306dda2f976cb2ac`
- `src/server.js`: `6bd0670789bc4791104338f0f6532b024e62ae5c`
- `src/server.js` resilience: `33fbd22493aa8dc3635ad20447ee05111a880494`
- `public/index.html`: `34532b9315e30da38302df3db4f05601d31dd41c`
- `public/index.html` auto-refresh: `07d03c15500b6b0f44cdd679ba0fe5402c93d390`
- `test/direct-publishing-status.test.js`: `708866b5b59fa2b59fa24c7cd8d089e8504db564`


## 2026-12-22 — Session 021: Always-visible Facebook / Instagram / YouTube status rows

- User reported that after removing Buffer status, Facebook and Instagram status labels disappeared while YouTube remained visible.
- Updated Production Queue rendering so Facebook and Instagram always have a status row; missing direct publishing records explicitly show `Not scheduled` instead of disappearing.
- Facebook/Instagram rows show Scheduled or Published dates from `scheduledAt`, `publishAt`, or `publishedAt` when available.
- YouTube row is also always shown and supports publish/schedule date fields.
- Added regression assertions for all three platform rows and date display.
- No post was published, scheduled, edited or cancelled.
- Dashboard source syntax had previously passed; rerun all tests and browser verification after pulling this follow-up.
- META-007 remains In Progress pending user-side test and confirmation.
- Commits:
  - `public/index.html`: `3376415dd990190a84d7cfd6f60f2e56ed9bcbb0`
  - `test/direct-publishing-status.test.js`: `2da1ccfa474fa2731724f00752b6b0989996fb4c`


## 2026-12-22 — Session 022: Match existing Facebook and Instagram posts by title

- User asked to reconcile already-published posts by comparing dashboard job titles with Facebook and Instagram platform posts.
- Updated `GET /api/publishing/status` to call the direct Meta Graph read/sync for Facebook and Instagram, then match post captions/titles against job topic, platform caption/title, script title and job title.
- Matching uses normalized Unicode text and conservative exact/substring/token-overlap rules; ambiguous equal-score matches are left unmatched rather than guessed.
- Confirmed matches are saved as Published with platform postedAt timestamp, permalink, Meta post/media ID, source and matched title.
- Unmatched jobs now return Needs verification rather than implying they are not scheduled.
- Instagram durable queue state remains authoritative for known scheduled/processing entries.
- Added source-level regression assertions for direct Meta sync and title reconciliation.
- No new posts were published or scheduled; only read/sync and local job metadata reconciliation is performed.
- Local test execution and actual account matching remain pending.
- Commits:
  - `src/server.js`: `8be3d086ea188bf7281d0ad9dc6356485aa193d8`
  - `src/server.js` Unicode matching fix: `d4a596f3b9db9f069c46b7a059f421f5637f0eae`
  - `public/index.html`: `90b95155e203858196f7c2118c53317b645734bc`
  - `test/direct-publishing-status.test.js`: `999bb2d0db4a7ebc2d51c11c51546b05bb10fc57`


## 2026-12-22 — Session 023: Unified three-platform publishing progress

- User requested a per-video progress view for Facebook, Instagram and YouTube, based on the former Buffer status display.
- Dashboard already shows all three platform statuses per job. Updated the inference rule: when a job has a YouTube publishing record but no Facebook or Instagram direct match/schedule record, those channels display `Pending` rather than `Not scheduled`. This reflects the user's usual cross-posting workflow; it is an inferred pending state, not proof of a platform-side queue entry.
- Fixed YouTube reconciliation so exact normalized title match is preferred. A saved YouTube video ID is used only when it belongs to exactly one job. Duplicate saved IDs shared by multiple jobs are no longer accepted as a match.
- Added regression assertions for unique YouTube matching and inferred Facebook/Instagram Pending status.
- No platform posts were created, published, scheduled, edited or cancelled.
- Commits:
  - `src/server.js`: `47e2a2fd897681ceb34131c0f91c59efb36e3773`
  - `public/index.html`: `ba9979c14a2ab19af67640c93a644619d2b1d855`
  - `test/direct-publishing-status.test.js`: `0aee194c7fbb0af9830968187165dff85da37d42`
  - `TASKS.md`: `03506316833755d645c8f6d5ef5efc2b04c3aa1d`
- Local test execution and browser verification remain pending.


## 2026-12-22 — Session 024: Replace Buffer Publishing Centre UI

- Replaced the Buffer-oriented `public/publishing.html` page with a Direct Publishing Dashboard.
- Removed Buffer Auto-Refill controls, Buffer sync button, Buffer-specific history table and Buffer endpoint calls from the Publishing Centre UI.
- New page loads `/api/publishing/status` and `/api/jobs` and shows per-job YouTube, Facebook and Instagram status columns.
- Added direct platform published counters, monthly calendar with month navigation, search and status/platform filters.
- Existing runtime Buffer records and externally scheduled Buffer posts were not modified or deleted. Only the active Publishing Centre UI was replaced.
- Inline JavaScript source passed syntax compilation using `new Function` in the source inspection step.
- Local `npm test`, live API status verification and browser responsive verification have not yet been run.
- META-008 remains In Progress pending local test and browser acceptance.
- Commit: `public/publishing.html` `3b5433b24f451d5628311d7403d5bd8bb8252358`.
