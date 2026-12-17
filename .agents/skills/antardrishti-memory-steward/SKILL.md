---
name: antardrishti-memory-steward
description: >-
  Maintain Antardrishti AI Development Team shared project memory and
  specialist playbooks. Use after architectural decisions, bug fixes, or QA
  postmortems.
---

# Antardrishti Memory Steward

Maintain shared and specialist knowledge safely according to [MEMORY_GUIDELINES.md](../../../docs/ai-team/MEMORY_GUIDELINES.md).

## Steps

1. **Verify Facts Only:** Record only file paths, symbol names, limits, and behaviors directly observed in repo files or tool output.
2. **Sanitize Secrets:** Confirm no `.env` keys, OAuth tokens, passwords, or private user job records appear anywhere in documentation.
3. **Update Shared Memory (`docs/ai-team/`):**
   * Add architectural choices to [DECISIONS.md](../../../docs/ai-team/DECISIONS.md) as numbered ADRs.
   * Add verified bug root causes and invariants to [LESSONS_LEARNED.md](../../../docs/ai-team/LESSONS_LEARNED.md).
   * Keep [ARCHITECTURE.md](../../../docs/ai-team/ARCHITECTURE.md) phase status accurate.
4. **Update Specialist Playbooks (`docs/ai-team/specialists/`):** Keep domain checklists concise and linked to exact owned files and verification commands.
