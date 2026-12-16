# Antardrishti AI Video Studio — Project Rules

These project-level rules govern the **Antardrishti AI Development Team** inside this repository. Every coordinator, specialist subagent, and workflow must follow them.

## 1. Product Scope & Protected Assets

* This AI Development Team exists exclusively for **Antardrishti AI Video Studio**.
* **Never modify, delete, overwrite, or expose secrets/runtime state in:**
  * `.env` (API keys, encryption secrets, passwords)
  * `data/` (production jobs, Meta encrypted tokens, Auto-Refill state, render queue)
  * `outputs/` (rendered MP4s, SRT subtitles, WAV voiceovers, scene images, brand logo)
* Never log, print, or copy secret values into docs, tests, skills, or commit messages.
* Never call live external APIs (Gemini, Cloudflare Workers AI, Cloudinary, Buffer, Meta Marketing API, Resend) during automated tests; use mocked `fetchImpl` or offline fixtures.

## 2. Team Hierarchy & Manager-Controlled Communication

* **Human Owner:** Sets goals and approves high-risk changes.
* **Central AI Team Manager (Coordinator):** Decomposes tasks, selects model tiers, spawns/routes specialist subagents (`define_subagent`, `invoke_subagent`, `run_workflow`), resolves conflicts, and controls integration.
* **Specialists:** Operate only within their assigned task scope and file ownership.
* **Communication Rule:** Specialists report status, patches, and findings back to the Team Manager (`send_message` or workflow `finish` output). Specialists do not bypass the Manager to modify unrelated files, start unapproved deployments, or merge directly to `main`.

## 3. Execution & Model Selection

* Use `research` or `flash_lite` for read-only codebase search, log inspection, and documentation lookups.
* Use `flash` for standard module implementation, UI updates, unit tests, and `browser` QA checks.
* Use `pro` for architecture design, multi-file debugging, security review, and escalated self-healing after lighter attempts fail.
* Run independent tasks in parallel only when file ownership does not overlap (use `workspace: "share"` or `"branch"` for parallel editors, and `workspace: "inherit"` for readers/verifiers). Run dependent tasks sequentially.

## 4. Independent QA & Self-Healing Gate

* **No Self-Certification:** An agent that wrote or edited code cannot act as the sole QA verifier for its own work.
* Before any code change is marked complete, an independent verifier must run:
  * `npm test` (including FFmpeg integration tests where available)
  * `node --check` on modified JavaScript files and inline `<script>` syntax verification for `public/*.html`
  * Diff and safety check confirming `.env`, `data/`, and `outputs/` remain untouched
* **Self-Healing & Escalation:** On failure, the Manager may route fixes for up to 3 retry cycles (escalating model tier to `pro` if needed). If still blocked or caused by external credentials/permissions, mark the task escalated and report clearly to the user.

## 5. Git Safety & Human Approval Gates

* **Forbidden Git actions without explicit user approval:** `git push --force`, `git reset --hard`, `git clean -fd`, deleting branches, or committing `.env` / `data/` / `outputs/`.
* **Human Approval Required Before:**
  1. Changing `.env`, authentication (`src/auth.js`), OAuth callbacks, or encryption logic.
  2. Modifying Buffer publishing guards (`src/publishing-guard.js`), Cloudinary upload presets, or Meta Ads mutation behavior (`src/meta-ads.js`).
  3. Merging into `main` or deploying to production.
  4. Deleting persisted user files or changing `data/` schemas.

## 6. Shared & Specialist Memory Discipline

* Record architectural decisions in `docs/ai-team/DECISIONS.md`.
* Record recurring pitfalls and verified fixes in `docs/ai-team/LESSONS_LEARNED.md`.
* Follow `docs/ai-team/MEMORY_GUIDELINES.md` so documentation stays synchronized with verified behavior only (never document unverified claims).
