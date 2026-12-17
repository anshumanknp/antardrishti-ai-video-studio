# Independent QA, Self-Healing & Security Policy

## 1. Independent QA Policy

1. **Separation of Duties:** The agent that implemented a code change cannot be the sole verifier. A separate Independent QA agent (or dedicated QA workflow turn) must validate the integrated changes.
2. **Mandatory Verification Checklist:**
   * JavaScript syntax checks (`node --check` on changed `src/*.js` and `test/*.js`).
   * Inline `<script>` syntax verification on `public/index.html`, `public/publishing.html`, and `public/meta-ads.html` (matching `.github/workflows/video-studio-checks.yml`).
   * Full automated suite: `npm test` (confirming 0 failures; checking whether FFmpeg integration test passed or why it skipped).
   * Git safety verification: `git status -sb` confirms `.env`, `data/`, and `outputs/` are untracked/ignored and untouched.
   * Scope & secret audit: No hardcoded keys, no real external network calls inside unit tests, no unguarded route bypasses.
   * Optional UI verification: When UI changed, invoke the `browser` subagent (`Model: "flash"`) against the local server to verify layout, console errors, and interactions.
3. **Reusable Skill:** `.agents/skills/antardrishti-independent-qa/SKILL.md`

## 2. Self-Healing & Escalation Workflow

1. **Attempt 1 (Original Specialist):** Manager passes exact failing test/stderr output via `send_message` to the implementing specialist to fix within scope.
2. **Attempt 2 (Diagnostic Refinement):** If still failing, Manager checks assumptions/dependencies (e.g., `LESSONS_LEARNED.md`) and gives targeted constraints.
3. **Attempt 3 (Model Escalation):** Manager escalates to a `pro`-tier specialist or debugging subagent for root-cause resolution.
4. **Human Escalation Gate:** After 3 failed healing cycles—or immediately if blocked by missing credentials, OAuth permissions, external service outage, or a Human Approval Gate—stop automated retries, mark the task `escalated`, and report:
   * Root cause and exact error observed
   * What was already attempted
   * Safe options for the Human Owner to approve

## 3. Security & Approval Matrix

| Action Category | Autonomy Level | Examples |
| --- | --- | --- |
| Read-only audit & docs | Autonomous | Code survey, `docs/ai-team/` updates, test analysis |
| Scoped code/UI + mocked tests on feature branch | Autonomous + Independent QA | Bug fixes, renderer improvements, UI updates |
| `.env` or credential changes | **Human Approval Required** | API keys, `ADMIN_PASSWORD`, `META_TOKEN_ENCRYPTION_KEY` |
| Auth, OAuth & security middleware | **Human Approval Required** | `src/auth.js`, cookie `SameSite`/CSRF rules, `/api/meta/callback` |
| Publishing guards & Ad-spend mutations | **Human Approval Required** | `src/publishing-guard.js`, Auto-Refill schedule rules, Meta campaign activation |
| Destructive Git or `main` merge | **Human Approval Required** | Merging to `main`, `git reset`, deleting branches/user data |
