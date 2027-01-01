# JobHunt HQ

**An open-source job-search kit for Claude Code, Codex (ChatGPT) and Cursor.** Describe yourself once. Your AI tool finds roles you can realistically get, every day if you like. It scores them honestly, tailors a truthful CV and cover note for the best ones, helps fill application forms without ever submitting, and tracks everything in a local dashboard.

[![JobHunt HQ in 50 seconds: asking for new jobs every morning, jobs landing in the pipeline, a scored role with its reason and gap, new CV wording marked with a highlighter, a job moving to Applied, a form filled up to the Submit button, and the built-in guide](docs/images/demo.gif)](https://cdn.jsdelivr.net/gh/teeps-heisenberg/jobhunt-hq@main/docs/images/demo.mp4)

[Watch it with sound](https://cdn.jsdelivr.net/gh/teeps-heisenberg/jobhunt-hq@main/docs/images/demo.mp4) (50 seconds, made-up jobs and people)

> It started as a personal workflow. This repo turns it into a kit anyone can run with their own preferences.

## Why
Most job tools match keywords. JobHunt HQ filters for what actually blocks you (visa, location, years bar, language, clearance) and tells you the gap before you spend an hour on an application. Everything it writes comes from your own master CV, and every sentence it cannot trace back is listed for you to verify.

## Every morning, if you want it
Turn on the daily run once, and your computer does this by itself:

1. **Finds** new jobs that fit your location, visa and experience, and moves closed ones to Skipped.
2. **Scores** each one from 0 to 5, with the reason and the gap.
3. **Prepares** a CV, a cover note and screening answers for up to 4 of the best, and checks every claim against your master CV.
4. **Reports** on your dashboard: new jobs, CVs ready to send, and follow-ups due.

You read, correct and apply. [How to turn it on](docs/GUIDE.md#6-get-new-jobs-every-day-if-you-like).

## Quick start
**New to this? Follow the [step-by-step guide](docs/GUIDE.md).** It goes from nothing installed to your first tailored CV, then the daily run, its reports and every page of the dashboard, for Windows and Mac.

1. **Install** [Git](https://git-scm.com/downloads), [Node 22 or newer](https://nodejs.org), then pnpm with `npm install -g pnpm`.
2. **Download the kit:**
   ```bash
   git clone https://github.com/teeps-heisenberg/jobhunt-hq.git
   cd jobhunt-hq
   pnpm install
   ```
3. **Look around** with made-up jobs, if you like: `pnpm demo`, then open http://localhost:3000.
4. **Set up your profile.** Open the `jobhunt-hq` folder in your AI tool and send the first message. It reads your CV, asks a few questions, and offers to install the two optional apps: LibreOffice for PDF files and Google Chrome for filling in forms.

   | Tool | Open the folder in | First message |
   |---|---|---|
   | **Claude Code** | the terminal (`claude`), desktop app or IDE extension | `/setup-profile` |
   | **Codex**, included with ChatGPT | the ChatGPT desktop app, CLI (`codex`) or IDE extension. Choose "trust" when asked. | `$setup-profile` |
   | **Cursor** | the editor (File, Open Folder), in Agent chat | `/setup-profile` |

5. **Find jobs:** ask "find me backend roles", then run `pnpm dev` to see them in your dashboard.
6. **Get new jobs and CVs every day**, if you like: `pnpm jh daily-search on --at 08:00`. It is off until you turn it on. [How it works](docs/GUIDE.md#6-get-new-jobs-every-day-if-you-like).

**Lost?** The guide is always at hand: **Help** in the dashboard, `pnpm jh guide` in a terminal, or ask your AI tool "what should I do next?". `pnpm jh doctor` shows what is missing and how to install it.

## The skills
You can use the names below or plain words.

| Step | Skill | What happens |
|---|---|---|
| 1 | `setup-profile` | Imports your CV (DOCX or PDF), interviews you, writes `config/profile.yaml`, `config/rules.yaml` and `data/master.json`, validates them. |
| 2 | `job-search [focus]` | One scout per source group searches official careers pages and public ATS boards. The CLI dedupes, scores and stores the rows. |
| 3 | `score-job <id or URL>` | Scores one posting against your rules: hard blockers first, then a 0 to 5 number with why and gap. |
| 4 | `tailor-resume <id>` | Builds a variant of your master CV for the role, renders DOCX and PDF, checks the page count and style, flags every new claim. |
| 5 | `pack <id>` | Writes `output/<company>/<role>/pack.md`: cover note, why this role, screening answers from your rules, and the verify list. |
| 6 | `apply-assist <id>` | Opens the form in a browser, fills the fields it knows, and stops. You attach files, tick boxes and submit. |
| 7 | `follow-ups` | Lists due follow-ups and drafts short messages. You send them. |
| Any time | `guide` | Answers questions about the kit and tells you your next step. |

## Your dashboard
Run `pnpm dev` and open http://localhost:3000. It works the same whichever AI tool you use, and updates by itself while a search runs.

![The jobs page: a headline with what needs you today, every job as a sheet in its stage, the list, and one job open beside it](docs/images/dashboard-jobs.png)

| Outreach | Board |
|---|---|
| ![The outreach page: people to contact, an invite to copy, and the next step for each](docs/images/dashboard-outreach.png) | ![The board: jobs as cards in columns, from New to Offer](docs/images/dashboard-board.png) |

![The Help page: what is ready on this computer, beside the step-by-step guide](docs/images/dashboard-help.png)

- **Jobs**: the headline says what needs you today. Every job is a sheet in the pipeline, and yellow means it is your turn. Open one to see its score, why it fits, the gap, the tailored CV, and any wording to check before you send it.
- **Outreach**: people you are contacting, the invite to copy, and when each next step is due. You send every message.
- **Board**, **Table** and **Stats**: drag jobs between stages, filter everything, and see where answers come from.
- **Help**: the full guide, and what is still missing on your computer.

Just looking? `pnpm demo` starts it with fictional data and leaves yours alone.

## Tool notes
- **ChatGPT**: use Codex. A normal chat on chatgpt.com cannot run the kit, because it has no access to the folder on your computer.
- **Codex** loads this repo's settings (live web search and the form-filling browser) only after you trust the folder.
- **Cursor** was renamed Grok Build in November 2026. The editor works as before; its terminal command, which the daily search needs, is now `grok`.
- **Cursor** may list a skill twice, because it reads both `.agents/skills` and `.claude/skills`. They are identical, so either works.
- **Form filling** (`apply-assist`) uses the Playwright browser server in this repo. Approve it when your tool asks. It needs Google Chrome.
- **Other tools** that read `AGENTS.md` and `.agents/skills`, such as Gemini CLI, may work but are not tested.

## How it works
```
Your AI tool (Claude Code, Codex or Cursor)
  ├─ AGENTS.md             the shared rules every tool follows
  ├─ .claude/skills/*      the workflows (copied to .agents/skills for other tools)
  ├─ .claude/agents/*      subagents: job-scout (one per source group), claim-checker
  ├─ Playwright MCP        fills application forms, never submits
  └─ pnpm jh <command>     everything that must be exact and repeatable
        ├─ packages/core    zod schemas, scoring, dedupe, SQLite tracker (Drizzle), the CLI
        ├─ packages/resume  master CV schema, variant builder, DOCX, PDF, page check, style lint
        └─ apps/dashboard   Next.js on the same SQLite file: jobs, outreach, board, table, stats

config/   profile.yaml, rules.yaml     your preferences (git-ignored; *.example.yaml committed)
data/     master.json, jobhunt.db      your CV and tracker (git-ignored)
output/   <company>/<role>/            cv.docx, cv.pdf, cover.docx, pack.md (git-ignored)
```

The split is deliberate. The language model does judgment: reading postings, writing why and gap lines, choosing which bullets to lead with. The TypeScript CLI does everything that must be exact: validation, dedupe, the score, database writes, rendering, page counts, the style lint. Skills call the CLI; they never hand-edit the database or make up a number.

## Safety principles
- **You submit.** The kit never clicks Submit, Send or Apply, never ticks consent or terms boxes, never types passwords, national IDs, dates of birth or payment details. A Playwright test against Greenhouse, Lever and Ashby style forms proves the filler never submits.
- **No invented claims.** CVs and notes are generated only from `data/master.json` and `config/profile.yaml`. Anything new is listed under "Verify before sending", and a claim-checker agent reviews every sentence.
- **Local first.** Your profile, CV, tracker and generated files are saved on your machine, and a test asserts they are git-ignored. The kit has no server. Your AI tool does send what it reads, including your CV, to its provider.
- **Plays fair.** Official careers pages and public ATS boards only. No login-walled scraping, no CAPTCHA solving, no LinkedIn automation, no bulk auto-apply. A daily application cap lives in your rules.
- **Respects employers' AI rules.** If a posting says not to use AI for answers, the kit says so and does not write them.

## Configuration reference
All three files are yours and git-ignored. Start from the examples in `config/` and `data/examples/`; `pnpm jh doctor` validates them.

### `config/profile.yaml`
| Field | Meaning |
|---|---|
| `name`, `contact.email`, `contact.phone`, `contact.location`, `contact.links` | As they should appear on applications. |
| `citizenship` | Countries or blocs (`EU`) where you can work without sponsorship. |
| `yearsExperience` | The number you would give on a screening form. |
| `languages` | `{name, level}` with level `basic`, `conversational`, `professional`, `fluent` or `native`. |
| `targetTitles` | Three to six titles the scouts search for. |
| `noticePeriod`, `currentSalary`, `targetSalary` | Used in screening answers. Optional. |
| `neverClaim` | Things you do not want claimed even if a posting asks for them. |

### `config/rules.yaml`
| Field | Meaning |
|---|---|
| `locations.remoteFrom` | Where you can take remote roles (countries, or regions such as `EU`). |
| `locations.relocate` | Cities or countries where you would work on site, your own city included. |
| `locations.exclude` | Never, for example where a visa is unrealistic. |
| `visa.needsSponsorshipOutside` | Blocs where you do not need sponsorship, for example `[EU]`. |
| `visa.skipIf` | Phrases that mark a hard blocker, such as `citizenship required`. |
| `experience.maxYearsBar` | Skip roles asking for more years than this. |
| `hardBlockers.languagesRequired` | Languages that block a role when fluency is required and your profile lists you below professional. |
| `recencyDays` | Ignore postings older than this. |
| `salary` | Bands per location key (`remote`, a city or a country), free text such as `EUR 50-60K`. Used for the salary factor and screening answers, always with "flexible". |
| `style.maxPages`, `style.bannedCharacters`, `style.bannedPhrases`, `style.projectOrder` | CV page target (exact), banned characters (the em dash by default) and phrases, default project order. |
| `caps.dailyApplications`, `caps.<company>` | Application caps, for example `google: {applications: 3, perDays: 30}`. |
| `sources` | `bigTech`, `ats` (board names), `remote` (sites), `research`, `custom` (your boards). |
| `scoring.weights`, `scoring.shortlistAt` | Factor weights (must add up to 1) and the score at which a job is suggested as Shortlisted. |
| `followUpDays` | Days after applying before a follow-up is due. |
| `dailyCvs` | How many CVs the daily run prepares, 4 by default. 0 means it only finds jobs. |

### `data/master.json`
Your master CV: `name`, `title`, `contact` lines, `summary` (plus optional `summaries` keyed alternatives), `skills` as `[group, "a, b, c"]` pairs, `experience` with bullets, `projects`, `education`, `certifications`, `additional`. See `data/examples/master.json` and the schema in `packages/resume/src/schema.ts`. Every tailored CV is a reordering or re-phrasing of this file; nothing is added without being flagged.

## The CLI
Skills call these; you can too.

```
pnpm jh doctor                      what is ready, what is missing, how to install it
pnpm jh guide                       the whole walkthrough
pnpm jh import-cv <file>            CV text for /setup-profile
pnpm jh sources                     source groups for /job-search
pnpm jh scout-brief <group>         the brief one scout reads
pnpm jh add-jobs <file.json>        validate, dedupe, score and insert scouted rows
pnpm jh rescore                     score earlier search results again after an update or new rules
pnpm jh daily-search [on|off|run]   find jobs and prepare CVs once a day (--at 08:00, --tool)
pnpm jh list [filters]              table, json or ids
pnpm jh show <id>                   one job with timeline and artifacts
pnpm jh score <id> --from file.json store why and gap, re-run the engine
pnpm jh tailor <id> --variant spec  DOCX, PDF, page check, style lint, verify list
pnpm jh pack <id> --from pack.json  pack.md and cover.docx
pnpm jh apply-plan <id>             fields the browser may fill, and what is left for you
pnpm jh set-status <id> <status>    with --note and --follow-up
pnpm jh note <id> <text>
pnpm jh followups [--days N]        due follow-ups
pnpm jh followup-sent <id>          record one and set the next date
pnpm jh add-contacts <file.json>    people you will contact by hand
pnpm jh contacts [--due]            outreach list and next steps
pnpm jh contact-step <id> <step>    record a step you did
pnpm jh stats, export-csv [file]
```
Global options: `--db <path>` (or `JH_DB`), `--config-dir <dir>`, `--master <file>`, `--json`.

## FAQ
**Does it apply for me?** No, and it never will. It fills the fields it knows from your profile and pack, then stops. You attach files, read the consent boxes, and click Submit. Auto-apply gets people blacklisted and wastes everyone's time.

**Can it run by itself every day?** Yes, if you turn it on with `pnpm jh daily-search on`. It finds and scores new jobs, skips closed ones, and prepares a CV and cover note for up to 4 of the best. Your computer's own scheduler starts it, so the computer has to be on. It cannot open your files, run commands or apply to anything, and the steps that read web pages never see your CV.

**I set this up a while ago. How do I get new features?** Run `git pull` in the `jobhunt-hq` folder, then `pnpm install`. Your profile, jobs and CVs are git-ignored, so they stay as they are.

**Will it make my CV sound better than I am?** It only reorders, selects and re-phrases what is in your master CV. If a sentence is new, it appears under "Verify before sending" and you decide. The claim-checker agent is deliberately strict: "led" is not "used", and a number must match exactly.

**Why is a role Skipped with a score of 0?** A hard blocker: citizenship or clearance you do not have, a required language below your level, more years than your bar, or an excluded location. The reason is stored in the job's gap text. Blockers are not low scores; they are a no.

**Can I change a score?** Not by hand. Fix the inputs (`pnpm jh score <id> --from ...` with the posting's requirements) or your rules (weights, salary bands, years bar), then re-run. That keeps scores comparable.

**Where is my data?** In `config/`, `data/` and `output/` on your machine. They are git-ignored and a test checks that they stay so. The kit itself uploads nothing. Your AI tool sends what it reads, including your CV, to the company behind it, under that company's privacy terms.

**The PDF step says LibreOffice is missing.** Run `pnpm jh doctor` for the install command, or point `SOFFICE` at the binary. DOCX rendering, the page count on existing PDFs and everything else keep working.

**A job site stopped working.** Open a "Job source problem" issue with the board URL and what the scout reported. Sources are pluggable; ATS JSON endpoints are preferred because they change least.

**Which AI tool or plan do I need?** Claude Code, Codex or Cursor, on a plan that includes it. The kit needs no API keys of its own.

## Contributing
See [CONTRIBUTING.md](CONTRIBUTING.md) for the ground rules (the human submits, no invented claims, local first), the setup, and how to propose changes. Development notes per package are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md); the product spec is [docs/SPEC.md](docs/SPEC.md) and the build plan is [docs/TASKS.md](docs/TASKS.md). This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).

## License
MIT
