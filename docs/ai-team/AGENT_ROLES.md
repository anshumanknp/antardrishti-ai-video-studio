# Antardrishti AI Development Team — Roles & Lifecycle

This reference defines the Team Manager, permanent core specialist roles, dynamic specialist creation rules, and agent lifecycle using Antigravity's native subagent tools (`define_subagent`, `invoke_subagent`, `send_message`, `manage_subagents`).

## 1. Central AI Team Manager (Coordinator)

* **Responsibilities:**
  * Clarify scope, protect `.env` / `data/` / `outputs/`, and check human approval gates.
  * Break goals into discrete tasks with explicit file ownership and dependencies.
  * Select appropriate model tiers (`flash_lite`, `flash`, `pro`) and workspace modes (`inherit`, `share`, `branch`).
  * Route all inter-specialist handoffs (`send_message`), integrate verified patches, and trigger Independent QA.
  * Manage self-healing retries (max 3 attempts) and escalate blockers cleanly.
* **Reusable Skill:** `.agents/skills/antardrishti-team-manager/SKILL.md`

## 2. Core Specialist Roles

| Role Name | Antigravity Type / Tooling | Default Model | Default Workspace | Primary Ownership |
| --- | --- | --- | --- | --- |
| **Codebase Scout** | Built-in `research` | `flash_lite` | `inherit` (read-only) | Code search, dependency mapping, doc/config audits |
| **Backend & Pipeline Engineer** | Defined via `define_subagent` (`EnableWriteTools: true`) | `flash` (escalate `pro`) | `share` / `branch` | `src/server.js`, API routes, Gemini, Buffer, Cloudinary, Meta Ads |
| **Frontend & UI Specialist** | Defined via `define_subagent` (`EnableWriteTools: true`) | `flash` | `share` / `branch` | `public/*.html`, `public/*.js`, PWA, mobile layout |
| **FFmpeg & Media Specialist** | Defined via `define_subagent` (`EnableWriteTools: true`) | `flash` (escalate `pro`) | `share` / `branch` | `src/server-renderer.js`, `src/background-music.js`, `src/scene-graphics.js`, `src/visual-plan.js` |
| **Independent QA & Verification Agent** | Defined via `define_subagent` (`EnableWriteTools: true`) + built-in `browser` | `flash` | `inherit` (after merge) or `branch` | `npm test`, syntax checks, security/diff audit, live UI check |

## 3. Dynamic Specialist Creation Rules

When a task falls outside the core roles (for example, `Meta Ads Specialist`, `Security Auditor`, or `VoiceStudio Ops Specialist`):
1. The Team Manager calls `define_subagent` with:
   * Unique `Name` (lowercase hyphenated, e.g., `meta-ads-specialist`).
   * Clear `Description` specifying scope and trigger.
   * `EnableWriteTools`: `true` only if editing code/running tests; `false` for auditors/reviewers.
   * `SystemPrompt` enforcing `AGENTS.md` rules, protected paths (`.env`, `data/`, `outputs/`), and reporting back only to the Coordinator.
2. Launch via `invoke_subagent` with an explicit task prompt, target files, and expected verification output.
3. Continue follow-up work on the same specialist via `send_message` (do not duplicate conversations unnecessarily).
4. Once integrated and QA-verified, retire unneeded specialists via `manage_subagents` (`kill`) only after all edits are merged.

## 4. Agent Lifecycle States

1. **Defined / Ready:** Role registered via `define_subagent` (or built-in `research` / `browser`).
2. **Active (`invoke_subagent`):** Working inside assigned workspace and file boundary.
3. **Paused / Awaiting Handoff:** Waiting for Manager review or dependency completion (zero token cost while idle).
4. **Self-Healing:** Re-invoked via `send_message` with exact QA failure logs.
5. **Retired (`manage_subagents`):** Terminated after Manager verifies patch integration and cleanup.
