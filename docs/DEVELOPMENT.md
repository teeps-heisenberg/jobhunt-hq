# Development guide

How the packages fit together and how to work on them. The user-facing docs are in the [README](../README.md).

## Workspace
pnpm workspaces: `packages/core`, `packages/resume`, `apps/dashboard`. Node 22 and pnpm 12.

```
pnpm install
pnpm typecheck     # tsc -b across every workspace
pnpm lint          # ESLint (flat config, typescript-eslint)
pnpm format:check  # Prettier, code files only
pnpm test          # Vitest, including the .gitignore guard in tests/
pnpm test:e2e      # Playwright fixture test for apply-assist (needs Chromium)
pnpm check         # all of the above, same as CI
pnpm dev           # dashboard on http://localhost:3000 (builds packages/core first)
pnpm demo          # dashboard on a throwaway database seeded from data/examples
pnpm jh            # the CLI, see below
```

CI runs typecheck, lint, format check, unit tests and the Playwright fixture test on every push and pull request (`.github/workflows/ci.yml`), with LibreOffice and Chromium installed on the runner.

## Core package
`packages/core/src/schema.ts` holds the zod schemas for every boundary: `JobInput` (what a job-scout returns and `jh add-jobs` accepts), `Job`, `JobStatus`, `Artifact`, `Event`, `SearchRun`, `Profile` and `Rules`. `loadConfig()` in `config.ts` reads `config/profile.yaml` and `config/rules.yaml`, fills defaults, and throws a `ConfigError` that names the file and every invalid field. The example files in `config/` are validated in tests.

## Tracker database
SQLite via Drizzle and better-sqlite3, at `data/jobhunt.db` (override with `JH_DB`). `openDb()` in `packages/core/src/db/client.ts` creates the file and applies the SQL migrations in `packages/core/drizzle/` on every open. Tables: `jobs`, `artifacts`, `events` (the audit trail), `searches`. Repository functions in `db/repo.ts` (`insertJobs`, `listJobs`, `setStatus`, `addNote`, `addArtifact`, `recordSearch`, `getStats`) validate every row with zod on the way out. After changing `db/tables.ts`, run `pnpm --filter @jobhunt-hq/core db:generate` and commit the new migration.

## Dedupe
`packages/core/src/dedupe.ts` decides whether a scouted posting is already tracked, strongest evidence first: the same ATS job id (Greenhouse, Lever, Ashby, Workable, Workday, SmartRecruiters), the same normalised URL, the same normalised company + title + location, then a fuzzy title match at the same company and location (reposts with small wording changes). Google, Amazon, Microsoft, Apple, Netflix and Meta job ids count too. When both postings have ids from one site and the ids differ, they only merge if the titles name the same work, brackets included. Seniority words never merge. The same title at the same company in another location is reported as a regional variant, not dropped. `makeJobId()` builds the `company-title-city` slug used as the tracker id.

## Places
`packages/core/src/places.ts` reads cities, countries, US states, Canadian provinces and regions such as "EU" or "EMEA" in job locations and rules. Country names and codes come from JavaScript's own `Intl` list. Add a city to `CITY_COUNTRY` when postings name it without its country. A rule for one country never covers its neighbours, but a posting open to a whole region fits everyone in it. `places.test.ts` is a table of real locations: add a row for every one that is read wrongly.

## Scoring
`packages/core/src/scoring.ts` computes the number; the LLM writes the why and gap text. `findBlockers()` returns a reason for each hard blocker (years above `rules.experience.maxYearsBar`, excluded location, security clearance, citizenship or work authorisation the user lacks, a required language below professional level); any blocker means `Skipped` with score 0. Otherwise five factors (skills overlap with the master CV, where a general requirement such as "APIs" is met by any skill of that kind and lines that are not skills are left out, years fit, location and visa, recency, salary against `rules.salary`) are weighted by `rules.scoring.weights` into a 0 to 5 score, and `rules.scoring.shortlistAt` (default 4) decides between `Shortlisted` and `New`. Every factor carries a one-line note so the dashboard can explain the number.

## CLI (`pnpm jh`)
Skills call these; nothing else writes to the database.

```
pnpm jh add-jobs <file.json> [--focus text] [--dry-run] [--no-link-check] [--json]
pnpm jh list [--status S]... [--min-score N] [--company C] [--source S] [--batch B] [--due] [--limit N] [--format table|json|ids]
pnpm jh set-status <id> <status> [--note text] [--follow-up YYYY-MM-DD]
pnpm jh note <id> <text>
pnpm jh score <id> [--from file.json] [--why text] [--gap text] [--visa-note text] [--min-years N] [--requirements "a, b"]
pnpm jh rescore [--dry-run] [--json]
pnpm jh show <id> [--json]
pnpm jh tailor <id|generic> [--variant spec.json] [--no-pdf] [--json]
pnpm jh pack <id> --from pack.json [--json]
pnpm jh stats [--json]
pnpm jh export-csv [file]
pnpm jh import-cv <file.docx|.pdf|.txt> [--out file.txt]
pnpm jh doctor [--json]
pnpm jh sources [--json]
pnpm jh scout-brief <group> [--focus text] [--out file]
pnpm jh daily-search [on|off|run] [--at HH:MM] [--tool claude|codex|grok] [--json]
```

`add-jobs` accepts a JSON array of scout rows or `{jobs, rejected}`, validates them against `JobInput`, dedupes against the tracker and within the batch, leaves out postings that are gone (`isGone()`; an error or a block counts as open), scores each new row with the rules and `data/master.json`, and records a search run. Moving a job to `Applied` sets the follow-up date from `rules.followUpDays` unless `--follow-up` is given. Global options: `--db <path>` (or `JH_DB`), `--config-dir <dir>`, `--master <file>`.

## Resume package
`packages/resume` turns `data/master.json` into a tailored CV without inventing anything:
- `Master` (zod) is the master CV schema; `data/examples/master.json` is a fictional example.
- `buildVariant(master, spec)` applies a `VariantSpec` (title, summary by key or text, skill order and overrides, project order and cap, bullets per position) and returns the resume plus `newClaims`: every piece of text that is not in the master, for the "Verify before sending" list.
- `renderDocx(resume)` is the prototype `scripts/resume/build-docx.js` ported to TypeScript (Letter, Arial, navy headings).
- `convertToPdf(docx)` runs `soffice --headless --convert-to pdf`. It needs LibreOffice: install it or set `SOFFICE` to the binary. `checkPages(pdf, rules.style.maxPages)` counts pages with pdf-lib and insists on the exact count.
- `lintText(text, { bannedCharacters, bannedPhrases })` flags em dashes by default plus anything from `rules.style`, with line and column.
- `renderCoverLetterDocx(letter)` and `renderDocumentDocx(doc)` are the other two prototype renderers ported: a one-page cover letter and a generic title, sections, bullets and key-value document. `documentToMarkdown` renders the same document as Markdown.
- `renderPackMarkdown(pack)` is the `pack.md` template (SPEC F6): posting links and file paths, posting rules to read first, the cover note, why this role, screening answers with their source, and the "Verify before sending" list. `packFolder(company, role)` gives `output/<company>/<role>`.

## Setup checks and the guide
`docs/GUIDE.md` is the only walkthrough. GitHub, `pnpm jh guide`, the dashboard's Help page and the `guide` skill all show or read that file, so change a step there and nowhere else. `tests/ai-tools.test.ts` checks that every skill, command and script it names exists.

`checkSetup()` in `packages/core/src/setup.ts` decides what is ready, not made yet, broken or optional, and holds the install commands for LibreOffice and Google Chrome. `pnpm jh doctor` prints it and the Help page shows it without any details from the user's files. A file that is not made yet is a normal first run and exits 0; a broken file exits 1.

## Setup skill (`/setup-profile`)
`.claude/skills/setup-profile/SKILL.md` walks a new user from an existing CV to validated config: `pnpm jh import-cv <cv>` extracts the text (DOCX via the zip, PDF via pdf.js) into `data/imports/`, Claude drafts `data/master.json` from it without embellishing, interviews for what the CV does not hold, writes `config/profile.yaml` and `config/rules.yaml` from the examples, and `pnpm jh doctor` validates all three files, opens the database and checks for LibreOffice.

## Search skill (`/job-search`)
`.claude/skills/job-search/SKILL.md` fans out one `job-scout` subagent per source group. `pnpm jh sources` lists the groups (`bigTech`, `ats`, `remote`, `research`, `custom`) with their enabled state from `rules.sources`; `pnpm jh scout-brief <group>` writes `data/scout/<group>.md`, the brief every scout reads: where to look, the candidate summary, the rules in priority order with the recency cut-off date, every tracked role to skip, and the exact JSON output shape. Before that it runs `readFeeds()` (`feeds.ts`), which reads the public job lists of Amazon, Microsoft, Netflix, Stripe, Cloudflare, Databricks, himalayas.app and remoteok.com without AI and puts the postings that fit in the brief, so scouts do not have to guess addresses. Only target titles and places are sent. `BIG_TECH_ADDRESSES` in `search.ts` holds search addresses checked by hand; when a site moves, fix them there. Scouts return JSON only; `pnpm jh add-jobs` validates, dedupes, scores and stores it.

## Daily search (`pnpm jh daily-search`)
`packages/core/src/daily.ts`. `on` adds one entry to the user's own scheduler (Task Scheduler on Windows, launchd on Mac, cron on Linux) that starts `daily-search run` from `packages/core`. Nothing is scheduled until the user turns it on.

Nobody watches these runs and they read untrusted pages, so the AI tool gets as little as possible: no shell, no file tools, no MCP servers, and an empty temporary folder to start in. It answers with text, and this package does everything else. One run:

1. `skipClosed()` opens each New or Shortlisted posting without AI. Only a clear "gone" (404, 410, or Greenhouse and Workable sending the visitor to a page without the job) moves a job to Skipped.
2. Each source group gets the same brief as a `job-scout`. `parseReply()` keeps the rows that pass `JobInput`, and `add-jobs` dedupes, scores and stores them as one search run.
3. `prepareBest()` takes up to `rules.dailyCvs` Shortlisted jobs without files, best score first. For each one (`prepare.ts`): read the posting, write a variant and cover note, check every claim, fit the page limit, then the same `writeCv()` and `writePack()` as `jh tailor` and `jh pack`.

**A call gets the web or the CV, never both** (`web` in `askTool()`), so a web page cannot make it send the CV anywhere. What the check does not clear goes back to the master's wording, an id it leaves out counts as not cleared, and without a check nothing is saved. An unusable answer counts towards `tries` (two per job); a failure of the AI tool itself, such as a usage limit, does not, and stops the rest until the next run. Keep it that way: do not add a flag that skips permissions, and do not let the AI tool run `pnpm jh` here.

`TOOLS` holds the arguments per tool. They are fixed text; anything that varies goes through stdin or the prompt file, because npm's `.cmd` files on Windows pass arguments through `cmd.exe`. `data/daily-search.json` (git-ignored) keeps the time, the tool, its path, the `PATH` it was turned on with (schedulers start with a shorter one) and the last run. The jobs page reads it to say when the last search failed, or that the daily search exists if it was never used. `jh doctor` and the Help page show it too.

## Score skill (`/score-job`)
`.claude/skills/score-job/SKILL.md` adds a pasted URL through `jh add-jobs` when needed, reads the posting against the rules with the hard blockers first, writes `data/scout/<id>.score.json` (why, gap, visa note, the posting's must-haves as it names them, minimum years, salary, posting date) and runs `pnpm jh score <id> --from <that file>`. The engine computes the number and suggests the status; the skill never sets a score by hand, and a disputed number is fixed by correcting the inputs or the rules.

## Tailor skill (`/tailor-resume`) and claim checker
`.claude/skills/tailor-resume/SKILL.md` writes a `VariantSpec` (title, summary, skill order and overrides, project order and cap, at most three re-phrased bullets) and runs `pnpm jh tailor <id> --variant <spec>`. The command renders `output/<company>/<role>/cv.docx` and `cv.pdf`, checks the exact page count against `rules.style.maxPages`, runs the style lint, records both files as artifacts, and prints every piece of text that is not in `data/master.json` as "verify before sending". It exits non-zero until pages and lint pass. The `claim-checker` subagent (`.claude/agents/claim-checker.md`) then classifies every sentence as supported, rephrased or new, and the two lists are merged into the pack's verify section. `pnpm jh tailor generic` renders the untailored master for a layout check.

## Pack skill (`/pack`)
`.claude/skills/pack/SKILL.md` writes `data/scout/<id>.pack.json` (cover note paragraphs, why this role, extra screening answers, posting notes, verify items) and runs `pnpm jh pack <id> --from <that file>`. The command adds the standard screening answers from the rules (years from the profile, the `rules.salary` band for the job's location with "flexible", notice period, work authorisation), merges the verify items the tailored CV already carries, renders `output/<company>/<role>/pack.md` and `cover.docx`, lints the text, and records both as artifacts.

## Supporting several AI tools
Skills and subagents are written once, in `.claude/`. `pnpm sync:skills` copies the skills to `.agents/skills` and converts the subagents to `.codex/agents/*.toml`. Never edit those copies; `tests/ai-tools.test.ts` fails when they differ, when a skill's frontmatter is not valid YAML, or when a skill names one AI tool.

| | Instructions | Skills | Subagents | Browser server |
|---|---|---|---|---|
| Claude Code | `CLAUDE.md`, which imports `AGENTS.md` | `.claude/skills` | `.claude/agents` | `.mcp.json` |
| Codex | `AGENTS.md` | `.agents/skills` | `.codex/agents` | `.codex/config.toml` |
| Cursor | `AGENTS.md` | `.agents/skills`, `.claude/skills` | `.claude/agents` | `.cursor/mcp.json` |

To see exactly what Codex loads, run `codex debug prompt-input "hi"` and `codex mcp list` in the repo. Keep `AGENTS.md` under 32 KiB, where Codex stops reading.

## Dashboard
`apps/dashboard` is a Next.js 15 app (App Router, Tailwind 4) on the same SQLite file as the CLI, read and written only through `@jobhunt-hq/core`. Pages: jobs (`/`), outreach, board, table, stats, and one page per job. Fonts are bundled, so nothing loads from the network.

Colour carries meaning and stays rare: green is progress and match strength, yellow (`.marked`, `--mark`) means the user should act, red is a rejection or an error. Use the tokens in `globals.css` (`bg-surface`, `text-muted`), which also handle the dark theme, not fixed Tailwind colours. The pipeline (`components/pipeline.tsx`) gives each job a sheet with a stable `layoutId`, so a status change is seen as that sheet moving.

`/files/<artifact id>?job=<job id>` serves generated files and refuses any path outside `output/`. The server listens on localhost only, because it can read your CVs. The page refreshes every five seconds while visible. `pnpm demo` uses `data/demo/jobhunt.db`; delete that folder to seed it again. Set `JH_DB` to point the dashboard at another file.

## Outreach contacts
`packages/core/src/contacts.ts` defines a contact and works out the next step and its due date; `db/contacts.ts` stores them and skips people already listed. The kit never sends anything: the dashboard and `jh contact-step` only record what the user did.

## Demo video
`pnpm record:demo` renders the film from the live dashboard on fictional data and writes `output/video/jobhunt-hq-demo.mp4` (1920x1080, 60 fps, about five minutes to render). `scripts/film/stage.html` is the set: titles, camera and pointer, all drawn as a function of time. `scripts/film/record.mjs` steps the clock one frame at a time and performs the real actions in between. `scripts/film/score.mjs` synthesises the soundtrack, so there is no music to license. The form in the film is the fixture from `tests/apply`; the render fails if Submit or consent is ever clicked.

Use `--draft` for a one-minute preview, `--skip-build` to reuse the last build, and `--docs` to refresh the GIF, the small video and the screenshots in `docs/images`. The README links to the video through jsDelivr, because GitHub does not play video files from a repository. It needs ffmpeg with libx264 on `PATH`, or `FFMPEG=<path>`.
