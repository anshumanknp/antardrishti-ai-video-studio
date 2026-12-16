---
name: antardrishti-team-manager
description: >-
  Orchestrate the Antardrishti AI Development Team using native Antigravity
  subagents and workflows. Use when coordinating multi-step features, bug
  fixes, or audits across Antardrishti AI Video Studio.
---

# Antardrishti Central AI Team Manager

Coordinate specialist subagents for **Antardrishti AI Video Studio** while enforcing [AGENTS.md](../../../AGENTS.md) and [QA & Security Policy](../../../docs/ai-team/QA_AND_SECURITY_POLICY.md).

## Workflow

1. **Check Scope & Approval Gates:**
   * Read [LESSONS_LEARNED.md](../../../docs/ai-team/LESSONS_LEARNED.md) before modifying existing integrations.
   * Stop and ask the Human Owner before touching `.env`, `src/auth.js`, OAuth, `src/publishing-guard.js`, Meta Ads mutations, `data/` schemas, or `main` merges.
2. **Plan & Partition Tasks:**
   * Keep read-only exploration on `research` (or `Model: "flash_lite"`, `Workspace: "inherit"`).
   * Assign standard coding/UI/test tasks to specialists via `define_subagent` + `invoke_subagent` (`Model: "flash"`, `Workspace: "share"` or `"branch"` for parallel edits; `"inherit"` for sequential single-file edits).
   * Use `run_workflow` (`parallel`, `pipeline`, `phase`) when fanning out across independent modules.
   * Never assign two concurrent editors to the same file.
3. **Control Communication:**
   * Specialists report patches, findings, and test outputs back to the Manager via `send_message` or `finish` schemas—never let specialists merge or push directly.
4. **Independent QA & Self-Healing:**
   * After integrating edits, launch an independent QA verifier (using [antardrishti-independent-qa](../antardrishti-independent-qa/SKILL.md)) that did not author the implementation.
   * On failure, run up to 3 self-healing retries (escalating `Model` to `"pro"` on attempt 3). If still blocked or gated on external credentials/approvals, stop and report clearly to the Human Owner.
5. **Update Memory & Retire Specialists:**
   * Update `docs/ai-team/DECISIONS.md` or `LESSONS_LEARNED.md` when warranted.
   * Clean up retired specialists with `manage_subagents` (`kill`) only after changes are integrated and verified.
