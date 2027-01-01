---
name: guide
description: Explain how to use JobHunt HQ and what to do next. Use for "how do I use this", "what now", "help me get started", or when the user seems stuck.
---
# Guide

Goal: the user knows their one next step. `docs/GUIDE.md` is the full walkthrough and the source for every answer here. `pnpm jh guide` prints it.

1. Read `docs/GUIDE.md`.
2. Run `pnpm jh doctor`. If the command cannot start, the user has not installed the kit yet: take them through sections 1 and 2 of the guide.
3. Pick the next step:
   - A required item is `todo` or `FAIL`: offer to run the `setup-profile` skill now.
   - Setup is complete and `pnpm jh list` shows no jobs: offer the `job-search` skill. Section 5 of the guide walks through a first application.
   - There are jobs: run `pnpm jh followups` and `pnpm jh contacts --due`, and name what is due. If nothing is, suggest the best Shortlisted job without a CV.
   - `Daily search` is `opt`: mention once that the kit can find jobs and prepare CVs every day, and that the "Every day" section of the `job-search` skill turns it on. It is off unless they turned it on.
4. Reply in a few short lines: what is ready, the next step and the exact words to type for it. If they asked a specific question, answer that first, from the guide.
5. End with where the instructions live: the Help page in the dashboard (`pnpm dev`), `pnpm jh guide`, or asking you.

Do not paste the whole guide into the chat unless the user asks for it.
