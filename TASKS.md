# Antardrishti AI Video Studio — Task List

Last updated: 2026-12-22  
Branch: `feature/meta-ads-integration`

## Working rules

- Update this file whenever task scope or status changes.
- Add a dated entry to [WORK_LOG.md](WORK_LOG.md) for each work session, code change, investigation result, test run, failure, or deployment-relevant action.
- A task is **Done** only after the change is committed and the stated verification has been completed.
- Record the relevant commit SHA in the work log. Keep credentials, tokens, personal data, and runtime data out of Git.
- Do not delete or cancel existing Buffer-scheduled posts as part of this migration. Retire Buffer from the active workflow only after the replacement is ready.

## Priority work — complete these before continuing the publishing migration

| Priority | ID | Task | Status | Acceptance |
|---|---|---|---|---|
| 1 | MOB-001 | Update the mobile dashboard | In Progress | Mobile navigation/layout refinements committed; added source-level regression coverage for responsive layout. Local test execution and browser/device verification remain. No separate stale destination was found in the inspected dashboard markup. |
| 2 | VIS-001 | Restore the previous visual dashboard design | In Progress | Stat-card accent CSS fixed. Added month previous/next/Today navigation, selected-month job count, distinct status colours and corrected YouTube Awaiting Schedule display conditions. Added regression tests for month navigation, status colours, YouTube awaiting logic, inline script syntax and mobile CSS. Local test execution and browser verification remain. The month metric currently counts job creation month. |

## Active workstream: replace Buffer with direct Meta publishing

| ID | Task | Status | Notes |
|---|---|---|---|
| META-001 | Inspect Git history and recover the previous per-channel scheduling workflow | Done | Verified historical UI, timezone conversion, API payload, backend validation, calendar, and guarded reschedule/cancel behaviour in commit `a6e2961c4e937b1a46b2c55f22a3b0eacdc1b1c7` |
| META-002 | Inspect current job schema, media URLs, approval state, and dashboard navigation | Done | `/api/jobs` returns job records; statuses include `brief_created`, `script_ready`, `in_production`, `review`, `approved`, `exported`, `partially_published`, `published`, `on_hold`. Per-channel Buffer attempts are in `bufferQueueBatches[].items[]`; no generic job `pending` status. Current dashboard still has Buffer UI. Meta organic service is analytics-only. |
| META-003 | Add/verify Meta publishing OAuth permissions | In Progress | Code and local automated tests are complete. Remaining acceptance work: user must reconnect the actual Meta account, grant both publishing permissions, then verify `/api/meta-organic/status` reports `publishingReady: true` and both publishing permissions as granted. This cannot be completed with mocked tests. |
| META-004 | Implement safe Facebook Page publishing and scheduled publishing | In Progress | Backend endpoint and service are implemented; all four dedicated tests pass. Remaining acceptance work: exercise the endpoint against the reconnected Meta account using an approved test job and confirm the scheduled video appears in Meta Business Suite. Requires live permissions, a hosted test video, and explicit approval before creating a real scheduled post. |
| META-005 | Implement durable Instagram publishing queue and due-time worker | Done | Reel publishing service, durable queue, due-time worker, restart recovery and uncertain-result guard are implemented; the user's full test run passed the Instagram service and queue tests. Live Meta publishing verification remains in META-010.
| META-006 | Restore per-channel scheduling controls in the dashboard | In Progress | Direct Meta channel selection, India-local date/time input, confirmation and schedule requests added to Script Studio; local browser/API workflow verification remains.
| META-007 | Show Pending, Scheduled, Published, Failed states and actionable errors | Pending | Do not mark posts published until Meta confirms success |
| META-008 | Retire Buffer controls from the active dashboard and publishing centre | Pending | Keep existing Buffer records untouched; do not cancel external scheduled posts |
| META-009 | Verify syntax, routes, scheduling, duplicate guards, and regression behaviour | Pending | Record exact checks and outcomes; do not claim unrun tests |
| META-010 | Document setup/reconnect steps and user-side rollout | Pending | Include required Meta permission grant and server restart steps |
| META-011 | Update the outdated link shown on the mobile interface | Pending | Locate the mobile UI link, verify its intended destination, and replace the stale URL |

## Status definitions

- **Pending** — not started.
- **In Progress** — actively being investigated or implemented.
- **Blocked** — cannot proceed; the blocker must be recorded in WORK_LOG.md.
- **Done** — implementation committed and verification recorded.

## Scope boundaries

- Preserve existing script generation, Hindi voice, visuals, rendering, subtitles, social copy/SEO, approvals, and YouTube workflows.
- The immediate publishing migration covers Facebook and Instagram.
- Do not commit `.env`, access tokens, runtime queue files, job data, or private user data.


## Priority execution rule

- MOB-001 and VIS-001 take precedence over META-003 through META-010.
- Do not remove or replace existing dashboard sections while updating the mobile interface or restoring the visual design.
- Keep the mobile link destination evidence-based; do not guess a URL.
- A task remains In Progress until code is committed and the relevant viewport/browser checks are recorded.
