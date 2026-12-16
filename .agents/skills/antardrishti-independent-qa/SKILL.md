---
name: antardrishti-independent-qa
description: >-
  Run independent quality assurance, syntax verification, test execution, and
  safety checks for Antardrishti AI Video Studio. Use after any specialist
  completes implementation and before reporting work as done.
---

# Antardrishti Independent QA Verification

Perform independent verification as a separate agent or context from the implementer, following [QA & Security Policy](../../../docs/ai-team/QA_AND_SECURITY_POLICY.md).

## Checklist

1. **JavaScript & Inline HTML Script Syntax:**
   * Run `node --check` on modified `src/*.js` and `test/*.js` files.
   * Extract and compile inline `<script>` blocks in `public/index.html`, `public/publishing.html`, and `public/meta-ads.html` (matching `.github/workflows/video-studio-checks.yml`).
2. **Automated Test Suite:**
   * Run `npm test` after the final edit and confirm `0` failures. Note whether the FFmpeg integration test passed or skipped.
   * Confirm tests mock external APIs (`fetchImpl`) rather than making live calls to Gemini, Cloudflare, Cloudinary, Buffer, Meta, or Resend.
3. **Data, Secret & Diff Safety:**
   * Run `git status -sb` and `git diff --stat` to confirm `.env`, `data/`, and `outputs/` are untouched and not staged.
   * Check diffs for secret leaks, missing CSRF/auth checks, or unintended edits outside task scope.
4. **Live UI Check (When Frontend Changed):**
   * When HTML/JS UI changed and a local server is running or requested, delegate visual and console verification to the `browser` subagent (`Model: "flash"`).
5. **Report Result:**
   * Return `PASS` (with exact command outputs/counts) or `FAIL` (with exact file, line, and error details) to the Team Manager for self-healing or escalation.
