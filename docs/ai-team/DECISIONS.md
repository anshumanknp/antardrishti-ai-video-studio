# Antardrishti AI Development Team — Architectural Decision Records (ADRs)

## ADR-001: Phase 1 Built on Native Antigravity Customizations
* **Date:** 2026-12-16
* **Status:** Accepted
* **Context:** Antardrishti AI Video Studio needs a structured multi-agent development team without destabilizing existing video production, Buffer Auto-Refill, Cloudinary, or Meta Ads workflows.
* **Decision:** Implement Phase 1 purely through Antigravity's native customization system (`AGENTS.md` workspace rules, `.agents/skills/*/SKILL.md` progressive-disclosure skills) and `docs/ai-team/` architecture documentation, reusing `define_subagent`, `invoke_subagent`, `send_message`, `manage_subagents`, and `run_workflow`. Defer runtime team queue, budget ledger, and `public/team.html` dashboard to Phases 2–4.
* **Consequences:** Zero runtime risk to `src/`, `public/`, `.env`, `data/`, or `outputs/`, while immediately enabling Manager-coordinated specialist workflows.

## ADR-002: Strict Isolation of Secrets, User Data, and External Quotas
* **Date:** 2026-12-16
* **Status:** Accepted
* **Context:** The repository hosts live credentials (`.env`), 34+ production video jobs and encrypted Meta tokens (`data/`), rendered media (`outputs/`), and free-tier external quotas (Gemini, Cloudflare 10k Neurons/day, Buffer rate limits).
* **Decision:** Enforce via `AGENTS.md` and QA policy that `.gitignore` ignores `data/` and `.env`, automated tests must mock external APIs (`fetchImpl`), and any change to auth, OAuth, publishing guards, or Meta campaign controls requires explicit Human Owner approval.
* **Consequences:** Prevents accidental secret leaks, quota exhaustion, or unintended social/ad mutations during autonomous agent development.
