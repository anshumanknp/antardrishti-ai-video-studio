# Shared & Specialist Memory Guidelines

## 1. Purpose

Memory prevents repeated mistakes across sessions and specialists while protecting secrets and runtime data.

## 2. Shared Project Memory (Git-Tracked)

Stored in `docs/ai-team/` and maintained by the Team Manager / Memory Steward:
* `docs/ai-team/ARCHITECTURE.md` — System structure, module boundaries, and phased roadmap status.
* `docs/ai-team/DECISIONS.md` — Architectural Decision Records (ADRs) explaining *why* a design choice was made.
* `docs/ai-team/LESSONS_LEARNED.md` — Verified production issues, root causes, and regression prevention rules.

### Rules for Shared Memory
1. Record only **verified facts** observed in files or tool outputs.
2. Never store `.env` values, OAuth tokens, personal emails/passwords, or raw `data/jobs.json` contents.
3. Update `DECISIONS.md` whenever a cross-module design or contract changes.
4. Update `LESSONS_LEARNED.md` whenever a bug is fixed or QA catches a recurring failure pattern.

## 3. Individual Specialist Memory (Domain Playbooks)

* **Phase 1 (Current):** Domain-specific guidance and checklists live in `docs/ai-team/specialists/` (Git-tracked Markdown, containing only engineering patterns and never secrets).
* **Phase 2 (Planned):** Per-agent runtime notes will live in `data/team/memory/<role>.json` (local-only, covered by `data/` in `.gitignore`).

### Specialist Memory Entry Format
Every specialist handoff or memory update should concisely capture:
* **Domain:** (e.g., `ffmpeg-media`, `meta-ads`, `buffer-publishing`, `frontend-ui`)
* **Files Owned:** Exact paths touched or watched
* **Invariants / Gotchas:** Constraints that must never be violated
* **Verification Command:** Exact command/test used to validate changes
