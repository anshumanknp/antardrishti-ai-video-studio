# Antardrishti AI Development Team — Architecture (Phase 1)

This document defines the Phase 1 technical architecture for the **Antardrishti AI Development Team**, built exclusively for **Antardrishti AI Video Studio**.

## 1. Current Scope vs. Future Phases

| Component | Status | Implementation Basis |
| --- | --- | --- |
| Project-level rules (`AGENTS.md`) | **Phase 1 (Active)** | Antigravity workspace rule discovery |
| Reusable Team Manager, QA & Memory skills (`.agents/skills/`) | **Phase 1 (Active)** | Antigravity workspace skills |
| Architecture, Roles, QA/Security, Memory & ADR docs (`docs/ai-team/`) | **Phase 1 (Active)** | Version-controlled Markdown |
| Persistent local task queue, memory store & budget ledger (`src/team-*.js`, `data/team/`) | **Phase 2 (Planned — Not Started)** | Express + atomic JSON queue pattern from `src/render-queue.js` |
| Centralized Team Dashboard (`public/team.html`) & Dashboard-only notifications | **Phase 3 (Planned — Not Started)** | Studio UI + `public/auth.js` + `public/pwa.js` |
| Automated QA/Self-Healing runner & Git rollback helper | **Phase 4 (Planned — Not Started)** | Built on Phase 2–3 state stores |

## 2. Existing Capabilities Reused

### Antigravity Platform Capabilities
* **Workspace Rules & Skills:** `AGENTS.md` (always active) and `.agents/skills/<name>/SKILL.md` (loaded on demand via progressive disclosure).
* **Dynamic Subagent Management:** `define_subagent` (custom specialist definitions), `invoke_subagent` (background execution with `Model` tiering and `Workspace` isolation), `send_message` (coordinator-controlled follow-ups), and `manage_subagents` (`list`, `kill`, `kill_all`).
* **Built-in Subagents:** `research` (read-only codebase/web exploration), `browser` (live UI inspection in authenticated webviews), `image-generator`.
* **Workflow Orchestration:** `run_workflow` (Python orchestration with `agent`, `parallel`, `pipeline`, `phase` for structured multi-agent execution) and native `/swarm` when explicitly invoked by the user.
* **Background Timers:** `schedule` and `manage_task` for bounded monitoring when needed.

### Existing Antardrishti Repository Foundations
* **Server & Protected Routes:** `src/server.js`, `src/auth.js` (session cookies, CSRF protection, rate limiting).
* **Atomic Persistence Pattern:** `src/render-queue.js` and `src/job-store.js` (temp-file atomic writes, crash recovery, strict array validation).
* **Quota & Model Resilience:** `src/gemini-config.js` (`GEMINI_MODEL` resolution and model failover) and `src/cloudflare-errors.js` (daily Neurons cap & error classification).
* **Verification Harness:** `npm test` (`node --test` — 131 tests) and `.github/workflows/video-studio-checks.yml`.

## 3. Agent Hierarchy & Orchestration Flow

```text
Human Owner (Goal + High-Risk Approvals)
        │
        ▼
Central AI Team Manager (Coordinator)
  ├── Reuses: define_subagent, invoke_subagent, send_message, run_workflow
  │
  ├──► Codebase Scout (`research`, Model: flash_lite, Workspace: inherit)
  ├──► Backend & Pipeline Engineer (Model: flash/pro, Workspace: share/branch)
  ├──► Frontend & UI Specialist (Model: flash, Workspace: share/branch)
  ├──► FFmpeg & Media Specialist (Model: flash/pro, Workspace: share/branch)
  ├──► Dynamic On-Demand Specialists (`define_subagent`, scoped role)
  └──► Independent QA & Verification Agent (separate context, `npm test` + `browser`)
```

### Orchestration Rules
1. **Manager-Controlled Communication:** Specialists communicate only with the Team Manager (`send_message` / `finish` schema), preventing uncoordinated multi-agent edits.
2. **Hybrid Parallel + Sequential Execution:**
   * Independent read-only scans or disjoint file edits (`src/<module>.js` vs `public/<page>.html`) run concurrently in isolated `share` or `branch` workspaces.
   * Contract-dependent tasks (`API schema -> backend -> frontend -> independent QA -> integration`) run sequentially.
3. **Zero Silent Mutation:** Parallel `branch` or `share` workspaces are integrated by the Manager only after diff inspection and independent QA pass.

## 4. Protected Integrations & Workspace Boundaries

The Team Manager and all specialists must preserve without side effects:
* **Secrets & Runtime Data:** `.env`, `data/` (jobs, Meta OAuth encrypted tokens, Buffer Auto-Refill state, render queue), `outputs/` (rendered MP4/SRT/WAV/images/brand logo).
* **Production Integrations:** Gemini Script & TTS, VoiceStudio (`voxcpm2`), Cloudflare Workers AI FLUX, FFmpeg (`src/server-renderer.js`), Cloudinary unsigned upload, Buffer GraphQL & Auto-Refill (`src/publishing-guard.js`), Meta Ads (`src/meta-ads.js`), and Resend alerts (`src/email-alerts.js`).

## 5. Model Tiering & API Budget Governance

| Tier | Antigravity Model Option | Intended Work |
| --- | --- | --- |
| Lightweight | `flash_lite` | Read-only discovery, log summarization, doc checks |
| Standard | `flash` | Feature edits, unit tests, UI pages, `browser` QA |
| Deep Reasoning | `pro` | Architecture changes, security reviews, escalated debugging |

* Automated tests must mock external HTTP calls (`fetchImpl`) so CI and QA never spend Gemini, Cloudflare, Buffer, Cloudinary, or Meta quotas.

## 6. Git & Rollback Strategy

* **Mainline Protection:** `main` stays stable; active integration happens on feature branches (e.g. `feature/buffer-auto-refill-safety`).
* **Isolated Workspaces:** Parallel editors run in `share` or `branch` workspaces and never push directly to `origin`.
* **Non-Destructive Rollback:** Revert unwanted merges using `git revert -m 1 <merge-sha>` rather than `git reset --hard` or `git push --force`.
