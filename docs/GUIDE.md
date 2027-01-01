# JobHunt HQ guide

From nothing installed to your first tailored CV, and new jobs every morning if you want them. You type a few commands once. After that you talk to your AI tool and use the dashboard.

| Step | What you get | Sections |
|---|---|---|
| Install it | The kit on your computer, and a look around with made-up jobs | 1 to 3 |
| Set up once | Your profile, your rules and your master CV | 4 |
| Apply to your first job | Jobs that fit you, a CV and cover note, a filled-in form | 5 |
| Make it daily | New jobs and CVs ready every day, and a report of each run | 6 |
| Stay on top of it | Dashboard, follow-ups and people to contact | 7 and 8 |

You can open this guide at any time:

- in the dashboard, under **Help**
- in a terminal, with `pnpm jh guide`
- in your AI tool, by asking "how do I use this?"

## 1. Install what you need

You type commands in a terminal. On Windows, open the Start menu and type `cmd` to find Command Prompt. On a Mac, open the app called Terminal. Paste a command, press Enter and wait until it is done before the next one.

You need all four of these:

| What | Where to get it |
|---|---|
| Git | [git-scm.com](https://git-scm.com/downloads) |
| Node 22 or newer | [nodejs.org](https://nodejs.org) |
| pnpm | After Node, run `npm install -g pnpm` |
| An AI tool | Claude Code, Codex (included with ChatGPT) or Cursor |

These two are optional. You can add them later:

| What | Why | Windows | Mac |
|---|---|---|---|
| [LibreOffice](https://www.libreoffice.org/download) | Turns your CVs into PDF. Without it you still get Word files. | `winget install -e --id TheDocumentFoundation.LibreOffice` | `brew install --cask libreoffice` |
| [Google Chrome](https://www.google.com/chrome) | Lets your AI tool fill in application forms. Everything else works without it. | `winget install -e --id Google.Chrome` | `brew install --cask google-chrome` |

On Linux, or without `winget` or `brew`, use the download links.

To check the first three, open a new terminal and run these one at a time. Each one prints a version number. Node has to be 22 or higher.

```bash
git --version
```

```bash
node --version
```

```bash
pnpm --version
```

## 2. Download JobHunt HQ

Open a terminal in the folder where you want to keep it, then run these one at a time. The last one can take a few minutes.

```bash
git clone https://github.com/teeps-heisenberg/jobhunt-hq.git
```

```bash
cd jobhunt-hq
```

```bash
pnpm install
```

## 3. Look around first, if you like

This opens the dashboard with made-up jobs, so you can see what you will get. It never touches your own data.

```bash
pnpm demo
```

Open [localhost:3000](http://localhost:3000) in your browser. Press Ctrl+C in the terminal to stop it.

## 4. Set up your profile

Have your current CV ready as a Word or PDF file. Open the `jobhunt-hq` folder in your AI tool and send the first message:

| Tool | How to open the folder | First message |
|---|---|---|
| Claude Code | Run `claude` in the folder, or open it in the desktop app | `/setup-profile` |
| Codex | Open it in the ChatGPT desktop app, or run `codex` in the folder. Choose "trust" when asked. | `$setup-profile` |
| Cursor | File, Open Folder, then use the Agent chat | `/setup-profile` |

It takes up to 30 minutes, and you can stop and continue later. This is what happens:

1. It asks where your CV file is and reads it.
2. It asks a few questions at a time: the roles you want, where you can work, visa, languages, years of experience and salary.
3. It offers to install the two optional apps if they are missing. Nothing is installed unless you say yes.
4. It saves your answers in three files on your computer: `config/profile.yaml` (about you), `config/rules.yaml` (which jobs fit) and `data/master.json` (your master CV, with everything you have done).
5. It makes one plain CV, so you can check how it looks.

Read the summary it shows you and correct anything that is wrong. Every CV it makes later comes from these answers.

**Answer the location questions with care.** They decide most of what you will see. Name every place where you would take a remote job, and every city or country where you would work on site, your own city included.

To check that setup is complete, run this. The first four lines should say `ok`:

```bash
pnpm jh doctor
```

## 5. Apply to your first job

Type these in the chat of your AI tool, one after the other. Wait for each to finish.

1. **Find jobs.** Say "Find me backend roles in Germany", with your own role and place. It takes several minutes. Every job gets a score from 0 to 5. Jobs with 4 or more are **Shortlisted**, the rest are **New**, and jobs you cannot take are **Skipped**, with the reason.
2. **Look at them.** Open your dashboard (section 7) and read why each job fits and what is missing.
3. **Get a CV.** Say "Make a CV for the Acme job". It uses only what is in your master CV, and lists any new wording under **Verify before sending**. Read that list.
4. **Get a cover note.** Say "Write the cover note for Acme". You also get answers to common questions, such as notice period and salary.
5. **Fill in the form.** Say "Fill in the form for Acme". It opens the form in a browser, fills in what it knows and stops. You attach your CV, tick the boxes, check everything and press Submit.
6. **Press Applied** on the job in your dashboard. It reminds you to follow up, 10 days later unless you changed that.

Your files are in the `output` folder, in a folder per company and role: `cv.pdf`, `cv.docx`, `cover.docx` and `pack.md`, which has the cover note, the answers and the list to check. You can download them from the dashboard too.

You always send things yourself. The kit never presses Submit, ticks a consent box or types a password.

### Everything you can ask for

Use plain words or the skill name. In Codex, type `$` instead of `/`.

| You want to | Say something like | Skill |
|---|---|---|
| Find jobs | "Find me backend roles in Germany" | `/job-search` |
| Get jobs and CVs every day | "Search for new jobs every morning" | `/job-search` |
| Check one job | "Score this job" and paste the link | `/score-job` |
| Get a CV for a job | "Make a CV for the Acme job" | `/tailor-resume` |
| Get a cover note and answers | "Write the cover note for Acme" | `/pack` |
| Fill in the form | "Fill in the form for Acme" | `/apply-assist` |
| Follow up | "Who should I follow up with today?" | `/follow-ups` |
| Contact people | "Who can I contact about the Acme job?" | |
| Change your answers | "Change my target salary" | `/setup-profile` |
| Get help | "What should I do next?" | `/guide` |

## 6. Get new jobs every day, if you like

Nothing runs by itself until you turn this on. Then once a day it:

1. moves jobs whose posting has closed to Skipped
2. finds new jobs that fit your answers, scores them and puts them on your dashboard
3. prepares a CV, a cover note and screening answers for up to 4 of the best Shortlisted jobs that have none yet, and checks every claim against your master CV
4. tells you which follow-ups are due

You read what it made, change what you like and apply yourself. If you want a CV for another job, move that job to Shortlisted and the next run prepares it.

**Did you set up the kit before this existed?** Run `git pull` in the `jobhunt-hq` folder, then `pnpm install`, and follow the steps below. Your profile, jobs and CVs stay as they are.

### Turn it on

**Step 1. Install the terminal command of your AI tool and sign in.** The desktop app or editor alone is not enough. Install it, open a new terminal, run the command once and sign in:

| Tool | Command | Install |
|---|---|---|
| Claude Code | `claude` | [Claude Code setup](https://code.claude.com/docs/en/setup) |
| Codex | `codex` | [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) |
| Cursor, now called Grok Build | `grok` | [Grok Build](https://docs.grok.com/build/overview) |

**Step 2. Turn on the daily run**, with the time you want. Run this in the `jobhunt-hq` folder:

```bash
pnpm jh daily-search on --at 08:00
```

It answers "Daily search is on: every day at 08:00". If you have more than one of these tools, it asks you to choose: add `--tool claude`, `--tool codex` or `--tool grok`.

**Step 3. Test it.** This does one full run now. It can take 10 to 30 minutes:

```bash
pnpm jh daily-search run
```

It ends with "Done", the number of new jobs, and the jobs that have a CV and cover note ready. From now on it runs by itself. You do not have to keep a terminal, your AI tool or the dashboard open.

### Read the report of each run

On your dashboard, the top of the **Jobs** page shows when the last search was, how many new roles it found and how many CVs are ready to send. If the daily run failed, it says so there.

For the full report, run:

```bash
pnpm jh daily-search
```

| The report says | What it means |
|---|---|
| New jobs | How many jobs were added to your dashboard |
| CV and cover note ready | Jobs you can read, check and apply to now |
| No CV for | The job that got no CV, and why |
| Stopped preparing CVs | Why it stopped early, for example your plan's limit |
| Posting closed, moved to Skipped | Jobs that are gone |
| Not searched | A source that could not be searched this time, and why |

There is no email or pop-up. Open the dashboard, or ask your AI tool "What did the last daily search find?".

### Change or stop it

To change the time, turn it on again with the new time. To stop it:

```bash
pnpm jh daily-search off
```

### Good to know

- **Your computer has to be on**, and you have to be signed in to it. If it was asleep at that time, Windows and Mac search when it wakes up. Linux waits for the next day.
- **Each run uses some of your AI plan.** To use less, change `dailyCvs` in `config/rules.yaml` (add the line `dailyCvs: 2`, or `dailyCvs: 0` to only find jobs) or turn off sources there.
- **Read every CV and cover note before you use it.** Nobody checked them but the AI tool. If a claim is not in your master CV, your own wording is kept, or the claim is listed under "Verify before sending".
- **It cannot open your files, fill in forms or send anything.** The steps that read web pages get your target titles, location, languages, job rules and the jobs you already track, but never your CV. The steps that write get your CV without your name and contact details, and have no web access.
- **It never writes over a CV you already have**, and it writes nothing for a posting that does not allow AI-written applications.
- **If you move the `jobhunt-hq` folder**, turn it on again from the new place.

## 7. Use your dashboard

Run this in the `jobhunt-hq` folder:

```bash
pnpm dev
```

Open [localhost:3000](http://localhost:3000) in your browser. Keep the terminal open while you use it, and press Ctrl+C there to stop it. New jobs appear by themselves while a search runs. Only you can see it: it runs on your computer, not on the internet.

**Yellow means it is your turn**: a follow-up is due, or new wording in a CV needs your check.

| Page | What you do there |
|---|---|
| **Jobs** | See every job by stage and work on one at a time. Start here. |
| **Outreach** | Keep track of people you contact, and what to send next. |
| **Board** | Drag a job from one stage to the next. |
| **Table** | Filter all jobs by status, score, region, remote or date. |
| **Stats** | See how many applications got an answer or an interview, and which sources work best. |
| **Help** | Read this guide and see what is still missing on your computer. |

### The Jobs page

- The line at the top says what needs you today, for example "2 follow-ups due, 3 CVs ready to send".
- Under it is one small sheet per job, in its stage. The lighter the green, the better the match. Click a stage to see only those jobs.
- Pick a job in the list to see its score, **Why it fits**, **The gap**, the visa note and its history.
- **Download tailored CV** and **Open the posting** are the two buttons you need to apply. **Download all CVs to send** gets every CV that is ready.
- **Check these before you send it** lists wording that is not in your master CV. Read every line.
- Press the stage a job is in now: **Applied**, **Responded**, **Interview** or **Offer**. Press **Rejected** or **Skip this one** when it is over.
- Add a note, such as what the recruiter said, or change the follow-up date.

To open your jobs in Excel or Google Sheets, save them as a file:

```bash
pnpm jh export-csv output/jobs.csv
```

## 8. Follow up and contact people

**Follow-ups.** When you press **Applied**, the follow-up date is set for you. On that day the job turns yellow. Ask "Who should I follow up with today?" and your AI tool writes a short message for each. Send it yourself, then say "I sent it", so the next date is set.

**People.** Ask "Who can I contact about the Acme job?". People it finds on public company pages appear under **Outreach**, each with a short invite. You can add people there yourself too.

1. Press **Copy invite** and **Open profile**, and send the invite yourself.
2. Press **Invited**. The page then shows the next step and when to do it.
3. Press each step when you have done it, and **They replied?** when they answer.

## 9. Change what it looks for

Tell your AI tool, for example "Also look for remote jobs in Canada", or edit `config/rules.yaml` yourself:

| Line | What it does |
|---|---|
| `locations` | Where you take remote jobs (`remoteFrom`), work on site (`relocate`) or never work (`exclude`) |
| `experience.maxYearsBar` | Skips jobs that ask for more years than this |
| `recencyDays` | Skips jobs that were posted longer ago than this |
| `scoring.shortlistAt` | The score a job needs to be Shortlisted. It is 4 unless you change it. |
| `sources` | Which kinds of sites are searched |
| `followUpDays` | Days between applying and following up |
| `dailyCvs` | How many CVs the daily run prepares. 0 means it only finds jobs. |

Then score the jobs you already have again:

```bash
pnpm jh rescore
```

## Update to the newest version

In the `jobhunt-hq` folder, run these one at a time. Your profile, CV and jobs stay.

```bash
git pull
```

```bash
pnpm install
```

## If something goes wrong

Start with this. It lists what is ready, what is missing and how to install it:

```bash
pnpm jh doctor
```

- **"pnpm is not recognized" or "command not found"**: close the terminal, open a new one and try again. If that does not help, run `npm install -g pnpm`.
- **Windows says running scripts is disabled**: use Command Prompt instead of PowerShell.
- **The AI tool does not know the skill**: check that you opened the `jobhunt-hq` folder itself, not the folder around it. Then ask in plain words: "set up my profile".
- **Port 3000 is already in use**: the dashboard or the demo is already running in another terminal. Use that one, or stop it with Ctrl+C.
- **You only get Word files**: install LibreOffice, then ask for the CV again.
- **Nothing is Shortlisted**: the search names the closest jobs and what they are missing. Add skills you really have to `data/master.json`, check your places and years in `config/rules.yaml`, or lower `scoring.shortlistAt` there. Then run `pnpm jh rescore` to score the same jobs again.
- **The search mentions 404 pages**: those jobs have closed since the search engine saw them. The kit leaves them out.
- **The daily search finds nothing or makes no CV**: run `pnpm jh daily-search` to see why. Most often the AI tool needs you to sign in again, or your plan's limit was reached.
- **The form does not open**: install Google Chrome, and approve the `playwright` browser server when your AI tool asks.
- **ChatGPT in the browser cannot do any of this**: a normal chat cannot reach your folder. Use Codex.

Still stuck? [Open an issue](https://github.com/teeps-heisenberg/jobhunt-hq/issues).

## Your data

Your profile, CV, jobs and generated files are saved in `config`, `data` and `output` on your computer. To back up or move to another computer, copy those three folders.

Your AI tool reads these files to do its work, so their content is sent to the company behind that tool, under its privacy terms. JobHunt HQ itself has no server and no account.
