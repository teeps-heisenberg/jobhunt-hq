---
name: job-search
description: Find new roles that fit the user's profile and rules, in parallel across source groups, deduped against the tracker. Use for "find jobs", "search", "pull new roles from big tech", "search every day".
---
# Job search

The CLI decides the source groups and writes one brief per group; you fan out one `job-scout` subagent per brief, then hand the rows back to the CLI, which validates, dedupes, scores and stores them.

## 1. Prepare
1. Run `pnpm jh doctor`. If profile, rules or master do not validate, stop and suggest the `setup-profile` skill.
2. Run `pnpm jh sources`. It lists the source groups with `enabled` from `rules.sources`. If the user named a group ("from big tech", "ATS only"), use only that one; otherwise use every enabled group.
3. For each chosen group run `pnpm jh scout-brief <group> [--focus "<focus>"]`. It reads the public job lists it knows (a few seconds), then writes `data/scout/<group>.md` (the brief: open postings to start with, where to look, candidate summary, rules, tracked roles, output shape) and prints the path.

## 2. Fan out
Start one `job-scout` subagent per brief, all at once so they run in parallel. Each prompt is one line: "Read `<brief path>` and follow it. Return JSON only." Do not paste the rules into the prompt; the brief has them.

If your tool has no subagents, read `.claude/agents/job-scout.md` and work through the briefs yourself, one group at a time. Save each group's result before starting the next.

## 3. Collect and store
1. For each scout result, save the JSON as `data/scout/<group>.result.json`. If a result is not valid JSON, ask that scout once to return JSON only; if it still fails, record the group as a coverage gap and continue.
2. Run `pnpm jh add-jobs data/scout/<group>.result.json --focus "<focus>"` per group. The CLI validates rows against the Job schema (fix or drop rows it rejects; never hand-edit the database), dedupes against the tracker and within the file, leaves out postings that are no longer open, scores each row, inserts it as Shortlisted, New or Skipped, and records the search run.
3. Keep the `rejected` lists from each result for the report.

## 4. Report
Run `pnpm jh list --status Shortlisted --status New --batch <today>-<group>` for each group, or `pnpm jh list --min-score 4` for the top picks, then tell the user:
- the top picks: score, role, company, location, why, gap, visa note (one line each)
- what was skipped and why: CLI blockers plus the scouts' `rejected` reasons (one line each)
- duplicates and regional variants the CLI reported
- how many postings were already closed, as one number. A 404 on a single posting means the job is gone. It is normal and not a coverage gap, so do not list them
- coverage gaps: whole sites a scout could not search, groups that failed
- if nothing was Shortlisted, say so first, then name the closest roles and what each one is missing (the CLI prints both). They can move one to Shortlisted with `pnpm jh set-status <id> Shortlisted`
- the next step: the `tailor-resume` skill for a pick, or `pnpm jh set-status <id> Skipped` to drop one
- that the new roles are on the dashboard (`pnpm dev`, http://localhost:3000)

## Every day
Nothing runs by itself unless the user turned it on. If they want new jobs every day, or ask whether the kit searches by itself:
1. Run `pnpm jh daily-search`. It says whether the daily search is on and how the last one went.
2. Tell them what it does: their computer's own scheduler starts one run a day, the computer has to be on, and each run uses some of their AI plan. It finds and scores jobs, skips closed postings, and prepares a claim-checked CV and cover note for up to 4 of the best Shortlisted jobs (`dailyCvs` in `config/rules.yaml`; 0 means only find jobs). They read everything and apply themselves.
3. Ask for the time, and turn it on only after a clear yes: `pnpm jh daily-search on --at <HH:MM>`. If it asks which AI tool to use or names a command to install, pass that on. The user installs it and signs in.
4. Suggest one test, `pnpm jh daily-search run`. It can take 10 to 30 minutes. If a source was not searched or a CV was not made, tell them the reason it printed.

When they ask what the last run did, run `pnpm jh daily-search`, then `pnpm jh show <id>` for each job with a new CV. Name what is under **Verify before sending** in its `pack.md`, and offer to improve the CV with the `tailor-resume` skill.

`pnpm jh daily-search off` stops it. Never add a schedule in any other way.

## After an update, or when the rules or master CV change
Run `pnpm jh rescore`. It scores the jobs from the saved search files again and keeps every status the user set.

## Rules
- Never log in to a site, never solve a CAPTCHA, never use LinkedIn automation, never auto-apply.
- Do not change a score by hand. If a score looks wrong, say why; `pnpm jh score <id> --why ... --gap ...` re-runs the engine with better inputs.
- `data/scout/` is git-ignored working space; it is safe to overwrite on each run.
