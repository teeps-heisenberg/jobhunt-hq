# JobHunt HQ guide

From nothing installed to your first tailored CV. You type a few commands once. After that you talk to your AI tool and use the dashboard.

You can open this guide at any time:

- in the dashboard, under **Help**
- in a terminal, with `pnpm jh guide`
- in your AI tool, by asking "how do I use this?"

## 1. Install what you need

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

It reads your CV and asks about the roles you want, where you can work, visa, languages and salary. It also checks for the two optional apps and offers to install them. Nothing is installed unless you say yes.

Read the summary it shows you and correct anything that is wrong. Every CV it makes later comes from these answers.

## 5. Find jobs and apply

Say what you want in plain words, or use the skill name. In Codex, type `$` instead of `/`.

| You want to | Say something like | Skill |
|---|---|---|
| Find jobs | "Find me backend roles in Germany" | `/job-search` |
| Check one job | "Score this job" and paste the link | `/score-job` |
| Get a CV for a job | "Make a CV for the Acme job" | `/tailor-resume` |
| Get a cover note and answers | "Write the cover note for Acme" | `/pack` |
| Fill in the form | "Fill in the form for Acme" | `/apply-assist` |
| Follow up | "Who should I follow up with today?" | `/follow-ups` |
| Contact people | "Who can I contact about the Acme job?" | |
| Change your answers | "Change my target salary" | `/setup-profile` |
| Get help | "What should I do next?" | `/guide` |

You always send things yourself. The kit never presses Submit, ticks a consent box or types a password.

## 6. Use your dashboard

```bash
pnpm dev
```

Open [localhost:3000](http://localhost:3000). Keep the terminal open while you use it. New jobs appear by themselves while a search runs.

- **Yellow means it is your turn**: a follow-up is due, or new wording in a CV needs your check.
- **Jobs** shows every job by stage. Open one to see its score, why it fits, what is missing, and its CV to download.
- When you apply, press **Applied**. The follow-up date is set for you.
- **Outreach** lists the people you are contacting and the next step for each.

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
- **The form does not open**: install Google Chrome, and approve the `playwright` browser server when your AI tool asks.
- **ChatGPT in the browser cannot do any of this**: a normal chat cannot reach your folder. Use Codex.

Still stuck? [Open an issue](https://github.com/teeps-heisenberg/jobhunt-hq/issues).

## Your data

Your profile, CV, jobs and generated files are saved in `config`, `data` and `output` on your computer. To back up or move to another computer, copy those three folders.

Your AI tool reads these files to do its work, so their content is sent to the company behind that tool, under its privacy terms. JobHunt HQ itself has no server and no account.
