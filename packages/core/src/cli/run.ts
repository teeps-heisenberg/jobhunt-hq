/**
 * `pnpm jh <command>`: the deterministic side of JobHunt HQ.
 * `run()` is pure with respect to process state so tests can drive it with a temp database.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { z } from 'zod';

import {
  buildVariant,
  checkPages,
  convertToPdf,
  type CoverLetter,
  findSoffice,
  formatIssue,
  importCv,
  lintText,
  Master,
  type NewClaim,
  Pack,
  packFolder,
  packToText,
  type PageCheck,
  renderPackMarkdown,
  resumeToText,
  type VariantSpec,
  writeCoverLetterDocx,
  writeDocx,
} from '@jobhunt-hq/resume';

import { buildApplyPlan } from '../apply.js';
import {
  CONTACT_STEP_LABEL,
  ContactInput,
  contactProgress,
  ContactStep,
  INVITE_LIMIT,
} from '../contacts.js';
import { ConfigError, loadConfig } from '../config.js';
import {
  askTool,
  DAILY_TOOLS,
  type DailyState,
  type DailyTool,
  dailyPrompt,
  findCommand,
  lastRunFailed,
  parseReply,
  parseTool,
  pathOf,
  readDailyState,
  type RunSystem,
  schedule,
  TOOLS,
  unschedule,
  writeDailyState,
} from '../daily.js';
import { openDb, type Tracker } from '../db/client.js';
import { addContacts, listContacts, setContactStep } from '../db/contacts.js';
import {
  addArtifact,
  addEvent,
  addNote,
  getJob,
  getStats,
  insertJobs,
  listArtifacts,
  listEvents,
  listJobKeys,
  listJobs,
  type NewJob,
  NotFoundError,
  recordSearch,
  setStatus,
  updateJob,
} from '../db/repo.js';
import { dedupeJobs, findDuplicate, makeJobId } from '../dedupe.js';
import {
  applyCheck,
  checkPrompt,
  fitPages,
  isGone,
  parseDraft,
  parsePosting,
  postingPrompt,
  variants,
  writePrompt,
} from '../prepare.js';
import {
  IsoDate,
  JOB_STATUSES,
  type Job,
  type JobInput,
  type JobStatus,
  ScoutOutput,
} from '../schema.js';
import { findBlockers, scoreJob } from '../scoring.js';
import { standardScreening } from '../screening.js';
import { readFeeds } from '../feeds.js';
import { scoutBrief, sourceGroups } from '../search.js';
import { checkSetup, DAILY_CHECK, readGuide } from '../setup.js';
import { csv, table, truncate } from './format.js';
import { loadCandidateSkills } from './skills.js';

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
  env?: Record<string, string | undefined>;
  cwd?: string;
  today?: string;
  /** Runs the computer's scheduler commands; tests replace it. */
  system?: RunSystem;
  /** Opens job postings to see whether they are gone; tests replace it. */
  fetch?: typeof fetch;
}

export const USAGE = `jh: JobHunt HQ CLI

Usage: jh <command> [options]

Commands
  add-jobs <file.json>       validate, dedupe, score and insert scouted jobs; leaves out
                             postings that are gone (--no-link-check to keep them)
  list                       list tracked jobs (--status, --min-score, --company, --source,
                             --batch, --due, --limit, --format table|json|ids)
  set-status <id> <status>   change status (--note, --follow-up YYYY-MM-DD)
  note <id> <text>           add a dated note
  score <id>                 store why/gap text and re-score (--from file.json, or --why,
                             --gap, --visa-note, --min-years, --requirements "a, b")
  rescore                    score jobs from earlier searches again, after an update of the
                             kit or a change to your rules or master CV
  show <id>                  one job with its events and artifacts
  tailor <id|generic>        render the CV for a job: DOCX, PDF, page check, style lint
                             (--variant spec.json, --no-pdf)
  pack <id> --from pack.json write output/<company>/<role>/pack.md and cover.docx with
                             screening answers from the rules and the verify list
  apply-plan <id>            fields the apply-assist skill may fill, with values and sources
                             (--from pack.json, --json)
  followups                  follow-ups due today (--days N for the coming days, --json)
  followup-sent <id>         record a sent follow-up and set the next date (--follow-up, --note,
                             --channel)
  add-contacts <file.json>   add people to contact by hand; skips anyone already listed
  contacts                   outreach list with each next step (--due, --json)
  contact-step <id> <step>   record a step you did today: invited, accepted, firstMessage,
                             followUp1, followUp2 or replied (--undo)
  stats                      funnel and follow-ups due
  export-csv [file]          export every job as CSV (stdout when no file)
  import-cv <file>           extract text from a DOCX, PDF or TXT CV into data/imports/
  sources                    source groups for a search, from rules.sources
  scout-brief <group>        write the brief one job-scout receives (--focus, --out)
  daily-search               is the daily search on, and how the last one went
  daily-search on            every day by itself: find new jobs and prepare a CV and cover
                             note for the best ones (--at 08:00, --tool ${DAILY_TOOLS.join('|')})
  daily-search run           do that now (--tool, --no-pdf)
  daily-search off           stop the daily search
  doctor                     what is set up, what is missing and how to install it
  guide                      the whole walkthrough, from install to daily use

Global options
  --db <path>                SQLite file (default: $JH_DB or data/jobhunt.db)
  --config-dir <dir>         profile.yaml and rules.yaml (default: config)
  --master <file>            master CV for skills matching (default: data/master.json)
  --dry-run                  add-jobs: report without writing
  --no-pdf                   tailor: skip the LibreOffice PDF step
  --json                     machine-readable output
  -h, --help                 this text

Statuses: ${JOB_STATUSES.join(', ')}
`;

const GLOBAL_OPTIONS = {
  db: { type: 'string' },
  'config-dir': { type: 'string' },
  master: { type: 'string' },
  'dry-run': { type: 'boolean', default: false },
  'no-link-check': { type: 'boolean', default: false },
  json: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
  // per command
  status: { type: 'string', multiple: true },
  'min-score': { type: 'string' },
  company: { type: 'string' },
  source: { type: 'string' },
  batch: { type: 'string' },
  due: { type: 'boolean', default: false },
  limit: { type: 'string' },
  format: { type: 'string', default: 'table' },
  note: { type: 'string' },
  'follow-up': { type: 'string' },
  focus: { type: 'string' },
  why: { type: 'string' },
  gap: { type: 'string' },
  'visa-note': { type: 'string' },
  'min-years': { type: 'string' },
  requirements: { type: 'string' },
  out: { type: 'string' },
  from: { type: 'string' },
  variant: { type: 'string' },
  'no-pdf': { type: 'boolean', default: false },
  days: { type: 'string' },
  channel: { type: 'string' },
  undo: { type: 'boolean', default: false },
  at: { type: 'string' },
  tool: { type: 'string' },
} as const;

class CliError extends Error {
  constructor(
    message: string,
    readonly code = 1,
  ) {
    super(message);
  }
}

type Values = ReturnType<
  typeof parseArgs<{ options: typeof GLOBAL_OPTIONS; allowPositionals: true }>
>['values'];

interface Ctx {
  values: Values;
  positionals: string[];
  io: Io;
  cwd: string;
  today: string;
  tracker: () => Tracker;
}

export async function run(argv: string[], io: Io): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: GLOBAL_OPTIONS,
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    io.err(error instanceof Error ? error.message : String(error));
    io.err(USAGE);
    return 2;
  }
  const { values, positionals } = parsed;
  const [command, ...rest] = positionals;
  if (values.help || !command) {
    io.out(USAGE);
    return command ? 0 : 2;
  }

  const cwd = io.cwd ?? process.cwd();
  const env = io.env ?? process.env;
  const today = io.today ?? new Date().toISOString().slice(0, 10);
  let opened: Tracker | undefined;
  const ctx: Ctx = {
    values,
    positionals: rest,
    io,
    cwd,
    today,
    tracker: () => {
      opened ??= openDb({ path: resolve(cwd, values.db ?? env['JH_DB'] ?? 'data/jobhunt.db') });
      return opened;
    },
  };

  try {
    const handler = COMMANDS[command];
    if (!handler) throw new CliError(`Unknown command: ${command}\n\n${USAGE}`, 2);
    await handler(ctx);
    return 0;
  } catch (error) {
    if (error instanceof CliError) {
      io.err(error.message);
      return error.code;
    }
    if (error instanceof NotFoundError || error instanceof ConfigError) {
      io.err(error.message);
      return 1;
    }
    throw error;
  } finally {
    opened?.close();
  }
}

type Handler = (ctx: Ctx) => void | Promise<void>;

const COMMANDS: Record<string, Handler> = {
  'add-jobs': addJobs,
  list,
  'set-status': setStatusCmd,
  note,
  score,
  rescore,
  show,
  tailor,
  pack,
  'apply-plan': applyPlan,
  followups,
  'followup-sent': followupSent,
  'add-contacts': addContactsCmd,
  contacts,
  'contact-step': contactStep,
  stats,
  'export-csv': exportCsv,
  'import-cv': importCvCmd,
  doctor,
  guide,
  sources,
  'scout-brief': scoutBriefCmd,
  'daily-search': dailySearch,
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function nowIso(today: string): string {
  const now = new Date().toISOString();
  return now.startsWith(today) ? now : `${today}T12:00:00.000Z`;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function loadRulesAndProfile(ctx: Ctx) {
  return loadConfig({ dir: resolve(ctx.cwd, ctx.values['config-dir'] ?? 'config') });
}

function parseStatus(s: string): JobStatus {
  const match = JOB_STATUSES.find((x) => x.toLowerCase() === s.toLowerCase());
  if (!match)
    throw new CliError(`Unknown status "${s}". Use one of: ${JOB_STATUSES.join(', ')}`, 2);
  return match;
}

function num(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new CliError(`--${name} must be a number`, 2);
  return n;
}

function requireJob(ctx: Ctx, id: string | undefined): Job {
  if (!id) throw new CliError('Missing <id>', 2);
  const job = getJob(ctx.tracker().db, id);
  if (!job) throw new NotFoundError('job', id);
  return job;
}

function jobRow(j: Job) {
  return [
    j.id,
    j.score.toFixed(1),
    j.status,
    truncate(j.company, 22),
    truncate(j.role, 34),
    truncate(j.location, 20),
    j.followUpAt ?? '',
  ];
}

const JOB_HEADERS = ['id', 'score', 'status', 'company', 'role', 'location', 'follow-up'];

// ---------------------------------------------------------------------------
// add-jobs
// ---------------------------------------------------------------------------

function readScoutFile(path: string): ScoutOutput {
  if (!existsSync(path)) throw new CliError(`File not found: ${path}`, 2);
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new CliError(
      `${path}: invalid JSON (${error instanceof Error ? error.message : String(error)})`,
      2,
    );
  }
  const shaped = Array.isArray(data) ? { jobs: data } : data;
  const result = ScoutOutput.safeParse(shaped);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new CliError(`${path}: rows do not match the Job schema.\n${issues}`, 2);
  }
  return result.data;
}

async function addJobs(ctx: Ctx): Promise<void> {
  const file = ctx.positionals[0];
  if (!file) throw new CliError('Usage: jh add-jobs <file.json>', 2);
  const scout = readScoutFile(resolve(ctx.cwd, file));
  const { profile, rules } = loadRulesAndProfile(ctx);
  const masterPath = resolve(ctx.cwd, ctx.values.master ?? 'data/master.json');
  const candidateSkills = loadCandidateSkills(masterPath);
  if (!candidateSkills)
    ctx.io.err(`warning: ${masterPath} not found, skills factor will be neutral`);

  const { db } = ctx.tracker();
  const existing = listJobKeys(db);
  const deduped = dedupeJobs(scout.jobs, existing);
  const gone = ctx.values['no-link-check']
    ? new Set<string>()
    : await findGone(
        deduped.unique.map((job) => job.url),
        ctx.io.fetch,
      );
  const taken = new Set(existing.map((j) => j.id));
  const at = nowIso(ctx.today);

  const rows: NewJob[] = [];
  const skillNotes = new Map<string, string>();
  const skipped: Array<{ input: JobInput; blockers: string[] }> = [];
  // dedupeJobs names earlier rows of the same batch `batch:<index>`; map those to real ids.
  const assigned = new Map<number, string>();
  const realId = (id: string) =>
    id.startsWith('batch:') ? (assigned.get(Number(id.slice(6))) ?? id) : id;
  for (const input of deduped.unique) {
    if (gone.has(input.url)) continue;
    const result = scoreJob({
      job: input,
      profile,
      rules,
      candidateSkills: candidateSkills ?? [],
      today: ctx.today,
    });
    const id = makeJobId(input, taken);
    taken.add(id);
    skillNotes.set(id, result.factors.skills.note);
    assigned.set(scout.jobs.indexOf(input), id);
    rows.push({
      id,
      company: input.company,
      role: input.role,
      location: input.location,
      region: input.region ?? null,
      remote: input.remote,
      visaNote: input.visaNote || result.visaNote,
      url: input.url,
      applyUrl: input.applyUrl ?? null,
      salaryText: input.salaryText ?? null,
      score: result.score,
      status: result.status,
      postedAt: input.postedAt ?? null,
      why: input.why,
      gaps: result.blockers.length
        ? [input.gap, ...result.blockers].filter(Boolean).join(' | ')
        : input.gap,
      source: input.source,
      batch: input.batch ?? `${ctx.today}-${input.source}`,
    });
    if (result.status === 'Skipped') skipped.push({ input, blockers: result.blockers });
  }

  if (!ctx.values['dry-run']) {
    insertJobs(db, rows, at);
    recordSearch(
      db,
      {
        focus: ctx.values.focus ?? null,
        sources: [...new Set(scout.jobs.map((j) => j.source))],
        found: scout.jobs.length,
        new: rows.length - skipped.length,
        skipped: deduped.duplicates.length + skipped.length + gone.size,
      },
      at,
    );
  }

  const summary = {
    dryRun: ctx.values['dry-run'],
    found: scout.jobs.length,
    inserted: rows.map((r) => ({ id: r.id, score: r.score, status: r.status })),
    duplicates: deduped.duplicates.map((d) => ({
      url: d.candidate.url,
      of: realId(d.match.existingId),
      reason: d.match.reason,
    })),
    variants: deduped.variants.map((v) => ({
      url: v.candidate.url,
      of: v.variants.map((x) => realId(x.existingId)),
    })),
    skipped: skipped.map((s) => ({ url: s.input.url, blockers: s.blockers })),
    gone: [...gone],
    rejectedByScout: scout.rejected,
  };

  if (ctx.values.json) {
    ctx.io.out(JSON.stringify(summary, null, 2));
    return;
  }

  const verb = ctx.values['dry-run'] ? 'Would insert' : 'Inserted';
  ctx.io.out(
    `${verb} ${rows.length} of ${scout.jobs.length} (${deduped.duplicates.length} duplicates, ${gone.size} no longer open, ${skipped.length} skipped by rules)`,
  );
  if (rows.length) {
    const inserted = rows.map((r) => [
      r.id,
      r.score!.toFixed(1),
      r.status!,
      truncate(r.company, 22),
      truncate(r.role, 34),
      truncate(r.location, 20),
    ]);
    ctx.io.out('');
    ctx.io.out(table(['id', 'score', 'status', 'company', 'role', 'location'], inserted));
  }
  const open = rows.filter((r) => r.status === 'New').sort((a, b) => b.score! - a.score!);
  if (open.length && !rows.some((r) => r.status === 'Shortlisted')) {
    ctx.io.out('');
    ctx.io.out(
      `None reached ${rules.scoring.shortlistAt}, the score for Shortlisted (rules.scoring.shortlistAt). Closest:`,
    );
    for (const r of open.slice(0, 3))
      ctx.io.out(`  ${r.score!.toFixed(1)} ${r.company}: ${r.role}: ${skillNotes.get(r.id!)}`);
  }
  if (gone.size) {
    ctx.io.out('');
    ctx.io.out('Not added, the posting is no longer open:');
    for (const j of deduped.unique.filter((j) => gone.has(j.url)))
      ctx.io.out(`  ${j.company}: ${j.role}`);
  }
  if (deduped.duplicates.length) {
    ctx.io.out('');
    ctx.io.out('Duplicates:');
    for (const d of deduped.duplicates)
      ctx.io.out(
        `  ${d.candidate.company}: ${d.candidate.role} = ${realId(d.match.existingId)} (${d.match.reason})`,
      );
  }
  if (deduped.variants.length) {
    ctx.io.out('');
    ctx.io.out('Regional variants of tracked roles (kept):');
    for (const v of deduped.variants)
      ctx.io.out(
        `  ${v.candidate.company}: ${v.candidate.role} in ${v.candidate.location}, see ${v.variants.map((x) => realId(x.existingId)).join(', ')}`,
      );
  }
  if (skipped.length) {
    ctx.io.out('');
    ctx.io.out('Skipped by rules:');
    for (const s of skipped)
      ctx.io.out(`  ${s.input.company}: ${s.input.role}: ${s.blockers.join('; ')}`);
  }
  if (scout.rejected.length) {
    ctx.io.out('');
    ctx.io.out('Rejected by the scout:');
    for (const r of scout.rejected) ctx.io.out(`  ${r.title}: ${r.reason}`);
  }
}

// ---------------------------------------------------------------------------
// list
// ---------------------------------------------------------------------------

function list(ctx: Ctx): void {
  const v = ctx.values;
  const jobs = listJobs(ctx.tracker().db, {
    ...(v.status ? { status: v.status.map(parseStatus) } : {}),
    ...(v['min-score'] !== undefined ? { minScore: num(v['min-score'], 'min-score')! } : {}),
    ...(v.company ? { company: v.company } : {}),
    ...(v.source ? { source: v.source as Job['source'] } : {}),
    ...(v.batch ? { batch: v.batch } : {}),
    ...(v.due ? { followUpDue: ctx.today, status: ['Applied', 'Responded', 'Interview'] } : {}),
    ...(v.limit !== undefined ? { limit: num(v.limit, 'limit')! } : {}),
  });

  const format = v.json ? 'json' : v.format;
  switch (format) {
    case 'json':
      ctx.io.out(JSON.stringify(jobs, null, 2));
      return;
    case 'ids':
      ctx.io.out(
        JSON.stringify(
          jobs.map((j) => ({
            id: j.id,
            company: j.company,
            role: j.role,
            location: j.location,
            url: j.url,
          })),
          null,
          2,
        ),
      );
      return;
    case 'table':
      ctx.io.out(jobs.length ? table(JOB_HEADERS, jobs.map(jobRow)) : 'No jobs match.');
      return;
    default:
      throw new CliError(`Unknown --format "${format}". Use table, json or ids.`, 2);
  }
}

// ---------------------------------------------------------------------------
// set-status, note, score
// ---------------------------------------------------------------------------

function setStatusCmd(ctx: Ctx): void {
  const [id, statusArg] = ctx.positionals;
  if (!id || !statusArg)
    throw new CliError(
      'Usage: jh set-status <id> <status> [--note text] [--follow-up YYYY-MM-DD]',
      2,
    );
  const status = parseStatus(statusArg);
  const { db } = ctx.tracker();
  requireJob(ctx, id);

  let followUpAt: string | null | undefined = ctx.values['follow-up'];
  if (followUpAt !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(followUpAt)) {
    throw new CliError('--follow-up must be YYYY-MM-DD', 2);
  }
  if (followUpAt === undefined && status === 'Applied') {
    let days = 10;
    try {
      days = loadRulesAndProfile(ctx).rules.followUpDays;
    } catch {
      ctx.io.err(`warning: config not found, using a ${days}-day follow-up`);
    }
    followUpAt = addDays(ctx.today, days);
  }

  const job = setStatus(
    db,
    id,
    status,
    {
      ...(ctx.values.note ? { note: ctx.values.note } : {}),
      ...(followUpAt !== undefined ? { followUpAt } : {}),
    },
    nowIso(ctx.today),
  );
  if (ctx.values.json) {
    ctx.io.out(JSON.stringify(job, null, 2));
    return;
  }
  ctx.io.out(`${job.id}: ${job.status}${job.followUpAt ? `, follow up on ${job.followUpAt}` : ''}`);
}

function note(ctx: Ctx): void {
  const [id, ...words] = ctx.positionals;
  const text = words.join(' ').trim();
  if (!id || !text) throw new CliError('Usage: jh note <id> <text>', 2);
  requireJob(ctx, id);
  const job = addNote(ctx.tracker().db, id, text, nowIso(ctx.today));
  ctx.io.out(ctx.values.json ? JSON.stringify(job, null, 2) : `${job.id}: note added`);
}

/** Fields `jh score --from <file.json>` accepts; command-line flags override them. */
const ScoreFile = z.object({
  why: z.string().optional(),
  gap: z.string().optional(),
  visaNote: z.string().optional(),
  minYears: z.number().int().min(0).max(40).optional(),
  keyRequirements: z.array(z.string().trim().min(1)).optional(),
  salaryText: z.string().optional(),
  postedAt: IsoDate.optional(),
  remote: z.boolean().optional(),
});

function score(ctx: Ctx): void {
  const [id] = ctx.positionals;
  const job = requireJob(ctx, id);
  const { profile, rules } = loadRulesAndProfile(ctx);
  const candidateSkills =
    loadCandidateSkills(resolve(ctx.cwd, ctx.values.master ?? 'data/master.json')) ?? [];

  let fromFile: z.infer<typeof ScoreFile> = {};
  if (ctx.values.from) {
    const path = resolve(ctx.cwd, ctx.values.from);
    if (!existsSync(path)) throw new CliError(`File not found: ${path}`, 2);
    const parsed = ScoreFile.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('\n');
      throw new CliError(`${path}: invalid score file.\n${issues}`, 2);
    }
    fromFile = parsed.data;
  }

  const flagRequirements = ctx.values.requirements
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const requirements = flagRequirements ?? fromFile.keyRequirements ?? [];
  const minYears = num(ctx.values['min-years'], 'min-years') ?? fromFile.minYears;
  const why = ctx.values.why ?? fromFile.why;
  const gap = ctx.values.gap ?? fromFile.gap;
  const visaNote = ctx.values['visa-note'] ?? fromFile.visaNote;
  const salaryText = fromFile.salaryText ?? job.salaryText;
  const postedAt = fromFile.postedAt ?? job.postedAt;
  const remote = fromFile.remote ?? job.remote;

  const result = scoreJob({
    job: {
      company: job.company,
      role: job.role,
      location: job.location,
      ...(job.region !== null ? { region: job.region } : {}),
      remote,
      visaNote: visaNote ?? job.visaNote,
      ...(postedAt !== null ? { postedAt } : {}),
      ...(minYears !== undefined ? { minYears } : {}),
      keyRequirements: requirements,
      ...(salaryText !== null ? { salaryText } : {}),
    },
    profile,
    rules,
    candidateSkills,
    today: ctx.today,
  });

  const keepStatus = !['New', 'Shortlisted', 'Skipped'].includes(job.status);
  const gaps = gap ?? job.gaps;
  const updated = updateJob(
    ctx.tracker().db,
    job.id,
    {
      score: result.score,
      ...(keepStatus ? {} : { status: result.status }),
      ...(why !== undefined ? { why } : {}),
      gaps: result.blockers.length ? [gaps, ...result.blockers].filter(Boolean).join(' | ') : gaps,
      visaNote: (visaNote ?? job.visaNote) || result.visaNote,
      salaryText,
      postedAt,
      remote,
    },
    nowIso(ctx.today),
  );

  if (ctx.values.json) {
    ctx.io.out(JSON.stringify({ job: updated, result }, null, 2));
    return;
  }
  ctx.io.out(`${updated.id}: score ${updated.score.toFixed(1)}, status ${updated.status}`);
  for (const [name, factor] of Object.entries(result.factors))
    ctx.io.out(`  ${name.padEnd(9)} ${factor.value.toFixed(2)}  ${factor.note}`);
  for (const b of result.blockers) ctx.io.out(`  blocker: ${b}`);
}

/**
 * Scores tracked jobs again from the saved search files. A status the user or the closed-posting
 * check set stays; so does text that `jh score` wrote.
 */
function rescore(ctx: Ctx): void {
  const { profile, rules } = loadRulesAndProfile(ctx);
  const candidateSkills =
    loadCandidateSkills(resolve(ctx.cwd, ctx.values.master ?? 'data/master.json')) ?? [];
  const { db } = ctx.tracker();
  const dir = resolve(ctx.cwd, 'data', 'scout');
  const files = existsSync(dir) ? readdirSync(dir) : [];
  const saved: JobInput[] = [];
  for (const file of files.filter((f) => f.endsWith('.result.json') || f === 'manual.json')) {
    try {
      saved.push(...readScoutFile(join(dir, file)).jobs);
    } catch (error) {
      ctx.io.err(`warning: ${file} left out: ${message(error)}`);
    }
  }

  const open = listJobs(db, { status: ['New', 'Shortlisted', 'Skipped'] });
  const changed: string[][] = [];
  let checked = 0;
  for (const job of open) {
    const row = saved.find((r) => {
      const reason = findDuplicate(r, [job])?.reason;
      return reason === 'url' || reason === 'ats-id';
    });
    // `jh score` read the posting more closely than the search did, so leave its result alone.
    if (!row || existsSync(join(dir, `${job.id}.score.json`))) continue;
    checked += 1;
    const result = scoreJob({ job: row, profile, rules, candidateSkills, today: ctx.today });
    const moved = listEvents(db, job.id).some((event) => event.type === 'status_change');
    const status = moved ? job.status : result.status;
    if (job.score === result.score && job.status === status) continue;
    changed.push([
      job.id,
      `${job.score.toFixed(1)} > ${result.score.toFixed(1)}`,
      job.status === status ? status : `${job.status} > ${status}`,
    ]);
    if (ctx.values['dry-run']) continue;
    const gaps = [row.gap, ...result.blockers].filter(Boolean).join(' | ');
    updateJob(db, job.id, { score: result.score, status, gaps }, nowIso(ctx.today));
  }

  const left = open.length - checked;
  if (ctx.values.json) {
    ctx.io.out(JSON.stringify({ checked, changed: changed.map(([id]) => id), left }, null, 2));
    return;
  }
  ctx.io.out(`Scored ${checked} job${checked === 1 ? '' : 's'} again, ${changed.length} changed.`);
  if (changed.length) ctx.io.out(table(['id', 'score', 'status'], changed));
  if (left) {
    ctx.io.out(
      `${left} left as they were: no saved search result, or already scored one by one. Use the score-job skill for those.`,
    );
  }
}

// ---------------------------------------------------------------------------
// stats, export-csv
// ---------------------------------------------------------------------------

function stats(ctx: Ctx): void {
  const s = getStats(ctx.tracker().db, ctx.today);
  if (ctx.values.json) {
    ctx.io.out(JSON.stringify(s, null, 2));
    return;
  }
  const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '-');
  ctx.io.out(`Tracked: ${s.total} jobs at ${s.companies} companies`);
  ctx.io.out(
    table(
      ['status', 'count'],
      JOB_STATUSES.map((st) => [st, s.byStatus[st]]),
    ),
  );
  ctx.io.out('');
  ctx.io.out(
    `Applied: ${s.applied}  Responded: ${s.responded} (${pct(s.responded, s.applied)} of applied)  Follow-ups due: ${s.followUpsDue}`,
  );
}

function exportCsv(ctx: Ctx): void {
  const jobs = listJobs(ctx.tracker().db);
  const headers = Object.keys(jobs[0] ?? { id: '' }) as Array<keyof Job>;
  const text = csv(
    headers,
    jobs.map((j) => headers.map((h) => j[h])),
  );
  const file = ctx.positionals[0];
  if (file) {
    const path = resolve(ctx.cwd, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, 'utf8');
    ctx.io.out(`Wrote ${jobs.length} jobs to ${path}`);
  } else {
    ctx.io.out(text.trimEnd());
  }
}

// ---------------------------------------------------------------------------
// show, import-cv, doctor
// ---------------------------------------------------------------------------

function show(ctx: Ctx): void {
  const job = requireJob(ctx, ctx.positionals[0]);
  const { db } = ctx.tracker();
  const events = listEvents(db, job.id);
  const artifacts = listArtifacts(db, job.id);
  if (ctx.values.json) {
    ctx.io.out(JSON.stringify({ job, events, artifacts }, null, 2));
    return;
  }
  const field = (k: string, v: string | number | boolean | null) => {
    if (v !== null && v !== '') ctx.io.out(`${k.padEnd(12)} ${String(v)}`);
  };
  ctx.io.out(`${job.company}: ${job.role}`);
  field('id', job.id);
  field('status', job.status);
  field('score', job.score.toFixed(1));
  field('location', `${job.location}${job.remote ? ' (remote)' : ''}`);
  field('region', job.region);
  field('url', job.url);
  field('apply', job.applyUrl);
  field('salary', job.salaryText);
  field('posted', job.postedAt);
  field('found', job.foundAt.slice(0, 10));
  field('applied', job.appliedAt);
  field('follow-up', job.followUpAt);
  field('source', `${job.source}${job.batch ? ` (${job.batch})` : ''}`);
  field('why', job.why);
  field('gaps', job.gaps);
  field('visa', job.visaNote);
  if (job.notes) {
    ctx.io.out('notes');
    for (const line of job.notes.split('\n')) ctx.io.out(`  ${line}`);
  }
  if (artifacts.length) {
    ctx.io.out('artifacts');
    for (const a of artifacts) {
      const verify = a.verifyItems.length ? ` (${a.verifyItems.length} to verify)` : '';
      ctx.io.out(`  ${a.createdAt.slice(0, 10)}  ${a.kind.padEnd(8)} ${a.path}${verify}`);
    }
  }
  if (events.length) {
    ctx.io.out('timeline');
    for (const e of events) {
      const p = e.payload;
      const detail =
        e.type === 'status_change'
          ? `${String(p['from'])} -> ${String(p['to'])}${p['note'] ? `: ${String(p['note'])}` : ''}`
          : e.type === 'note'
            ? String(p['note'] ?? '')
            : JSON.stringify(p);
      ctx.io.out(`  ${e.at.slice(0, 10)}  ${e.type.padEnd(13)} ${detail}`);
    }
  }
}

async function importCvCmd(ctx: Ctx): Promise<void> {
  const file = ctx.positionals[0];
  if (!file) throw new CliError('Usage: jh import-cv <file.docx|.pdf|.txt> [--out file.txt]', 2);
  const input = resolve(ctx.cwd, file);
  if (!existsSync(input)) throw new CliError(`File not found: ${input}`, 2);
  let imported;
  try {
    imported = await importCv(input);
  } catch (error) {
    throw new CliError(error instanceof Error ? error.message : String(error), 1);
  }
  const out = resolve(
    ctx.cwd,
    ctx.values.out ?? join('data', 'imports', `${basename(input, extname(input))}.txt`),
  );
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${imported.text}\n`, 'utf8');
  if (ctx.values.json) {
    ctx.io.out(JSON.stringify({ ...imported, out }, null, 2));
    return;
  }
  const pages =
    imported.pages !== undefined
      ? `, ${imported.pages} page${imported.pages === 1 ? '' : 's'}`
      : '';
  ctx.io.err(
    `Read ${imported.format.toUpperCase()}${pages}, ${imported.text.length} characters. Wrote ${out}`,
  );
  ctx.io.out(imported.text);
}

function doctor(ctx: Ctx): void {
  const dir = resolve(ctx.cwd, ctx.values['config-dir'] ?? 'config');
  const masterPath = resolve(ctx.cwd, ctx.values.master ?? 'data/master.json');
  const checks = checkSetup({
    configDir: dir,
    masterPath,
    env: ctx.io.env ?? process.env,
    daily: () => readDailyState(ctx.cwd),
    database: () => {
      const t = ctx.tracker();
      return `${t.path} (${getStats(t.db, ctx.today).total} jobs)`;
    },
  });

  if (ctx.values.json) {
    ctx.io.out(JSON.stringify(checks, null, 2));
  } else {
    for (const c of checks) {
      const [first, ...rest] = c.detail.split('\n');
      const label = c.ok ? 'ok  ' : c.optional ? 'opt ' : c.missing ? 'todo' : 'FAIL';
      ctx.io.out(`${label} ${c.name.padEnd(20)} ${first ?? ''}`);
      for (const line of rest) ctx.io.out(`     ${line}`);
      if (c.install) {
        const label = c.name === DAILY_CHECK ? 'Turn on' : 'Install';
        ctx.io.out(`     ${''.padEnd(20)} ${label}: ${c.install}`);
      }
    }
  }
  const failed = checks.filter((c) => !c.ok && !c.optional);
  if (failed.length && !ctx.values.json) {
    const setupMissing = failed.some((c) => c.missing);
    ctx.io.out('');
    ctx.io.out(
      setupMissing
        ? 'Next: open this folder in Claude Code, Codex or Cursor and ask: set up my profile. It imports your CV and writes these files.'
        : 'Next: fix the fields listed above, then run pnpm jh doctor again.',
    );
    ctx.io.out('Just looking? pnpm demo starts the dashboard on fictional example data.');
  } else if (!ctx.values.json) {
    ctx.io.out('');
    ctx.io.out('Ready. Ask your AI tool to find jobs, or run pnpm dev to open your dashboard.');
  }
  if (!ctx.values.json) ctx.io.out('Every step, with examples: pnpm jh guide');
  // Not set up yet is a normal first run, not an error.
  const broken = failed.filter((c) => !c.missing).length;
  if (broken) throw new CliError(`${broken} thing${broken === 1 ? '' : 's'} to fix`, 1);
}

function guide(ctx: Ctx): void {
  ctx.io.out(readGuide());
}

// ---------------------------------------------------------------------------
// sources, scout-brief
// ---------------------------------------------------------------------------

function sources(ctx: Ctx): void {
  const { rules } = loadRulesAndProfile(ctx);
  const groups = sourceGroups(rules);
  if (ctx.values.json) {
    ctx.io.out(JSON.stringify(groups, null, 2));
    return;
  }
  ctx.io.out(
    table(
      ['group', 'enabled', 'label', 'targets'],
      groups.map((g) => [
        g.key,
        g.enabled ? 'yes' : 'no',
        g.label,
        truncate(g.targets.join(', '), 60),
      ]),
    ),
  );
}

async function scoutBriefCmd(ctx: Ctx): Promise<void> {
  const key = ctx.positionals[0];
  const { profile, rules } = loadRulesAndProfile(ctx);
  const groups = sourceGroups(rules);
  const group = groups.find((g) => g.key.toLowerCase() === key?.toLowerCase());
  if (!group) {
    throw new CliError(
      `Usage: jh scout-brief <group> [--focus text] [--out file]. Groups: ${groups.map((g) => g.key).join(', ')}`,
      2,
    );
  }
  if (!group.enabled) ctx.io.err(`warning: ${group.key} is disabled in rules.sources`);
  const tracked = listJobKeys(ctx.tracker().db);
  const feeds = await readFeeds({
    group,
    profile,
    rules,
    tracked,
    today: ctx.today,
    fetch: ctx.io.fetch,
  });
  const brief = scoutBrief({
    group,
    profile,
    rules,
    tracked,
    focus: ctx.values.focus,
    feeds,
    today: ctx.today,
  });
  const out = resolve(ctx.cwd, ctx.values.out ?? join('data', 'scout', `${group.key}.md`));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, brief, 'utf8');
  if (ctx.values.json) {
    ctx.io.out(
      JSON.stringify(
        { group: group.key, out, tracked: tracked.length, open: feeds.jobs.length },
        null,
        2,
      ),
    );
    return;
  }
  ctx.io.out(out);
}

// ---------------------------------------------------------------------------
// daily-search
// ---------------------------------------------------------------------------

const GROUP_TIMEOUT_MS = 25 * 60_000;
/** Source groups searched at the same time: each one is a whole AI tool in memory. */
const GROUPS_AT_ONCE = 2;

async function dailySearch(ctx: Ctx): Promise<void> {
  const [action = 'status'] = ctx.positionals;
  if (action === 'on') dailyOn(ctx);
  else if (action === 'off') dailyOff(ctx);
  else if (action === 'run') await dailyRun(ctx);
  else if (action === 'status') dailyStatus(ctx);
  else throw new CliError('Usage: jh daily-search [on|off|run] [--at HH:MM] [--tool name]', 2);
}

type ToolChoice = Pick<DailyState, 'tool' | 'command' | 'path'>;

function pickTool(ctx: Ctx): ToolChoice {
  const saved = readDailyState(ctx.cwd);
  const path = pathOf(ctx.io.env ?? process.env);
  const asked = ctx.values.tool;
  const wanted = asked === undefined ? saved?.tool : parseTool(asked);
  if (asked !== undefined && !wanted) {
    throw new CliError(`Unknown --tool "${asked}". Use one of: ${DAILY_TOOLS.join(', ')}`, 2);
  }
  if (wanted) {
    if (saved?.tool === wanted && existsSync(saved.command)) {
      return { tool: wanted, command: saved.command, path: saved.path };
    }
    const command = findCommand(wanted, path);
    if (command) return { tool: wanted, command, path };
    const { label, install } = TOOLS[wanted];
    throw new CliError(
      `The daily search needs the \`${wanted}\` command of ${label}, which is not installed. The desktop app or editor alone is not enough.\nInstall it and sign in once: ${install}`,
    );
  }

  const found = DAILY_TOOLS.flatMap((tool): Array<{ tool: DailyTool; command: string }> => {
    const command = findCommand(tool, path);
    return command ? [{ tool, command }] : [];
  });
  if (found.length === 1) return { ...found[0]!, path };
  if (found.length > 1) {
    const choices = found.map(({ tool }) => `--tool ${tool} (${TOOLS[tool].label})`).join(' or ');
    throw new CliError(`Several AI tools are installed. Choose one: ${choices}`, 2);
  }
  throw new CliError(
    `The daily search needs the terminal command of one AI tool. Install one and sign in once:\n${DAILY_TOOLS.map((tool) => `  ${tool.padEnd(7)} ${TOOLS[tool].label}: ${TOOLS[tool].install}`).join('\n')}`,
  );
}

function dailyOn(ctx: Ctx): void {
  const saved = readDailyState(ctx.cwd);
  const at = ctx.values.at ?? saved?.at ?? '08:00';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) {
    throw new CliError('--at must be a time such as 08:00 or 18:30', 2);
  }
  const { dailyCvs } = loadRulesAndProfile(ctx).rules;
  const tool = pickTool(ctx);
  try {
    schedule(at, { root: ctx.cwd, system: ctx.io.system });
  } catch (error) {
    throw new CliError(`Could not add the daily search: ${message(error)}`);
  }
  writeDailyState(ctx.cwd, {
    ...tool,
    at,
    tries: saved?.tries ?? {},
    ...(saved?.lastRun ? { lastRun: saved.lastRun } : {}),
  });
  ctx.io.out(`Daily search is on: every day at ${at}, with ${TOOLS[tool.tool].label}.`);
  ctx.io.out(
    dailyCvs
      ? `It finds and scores new jobs, then prepares a CV and cover note for up to ${dailyCvs} of the best.`
      : 'It finds and scores new jobs. It prepares no CVs, because dailyCvs is 0 in config/rules.yaml.',
  );
  ctx.io.out('It never applies. You check everything and apply yourself.');
  ctx.io.out('The computer has to be on. Each run uses some of your AI plan.');
  ctx.io.out('');
  ctx.io.out('Check that it works now: pnpm jh daily-search run');
  ctx.io.out('Turn it off:             pnpm jh daily-search off');
}

function dailyOff(ctx: Ctx): void {
  try {
    unschedule({ root: ctx.cwd, system: ctx.io.system });
  } catch (error) {
    throw new CliError(`Could not remove the daily search: ${message(error)}`);
  }
  const saved = readDailyState(ctx.cwd);
  if (saved) writeDailyState(ctx.cwd, { ...saved, at: null });
  ctx.io.out('Daily search is off. Your jobs are still here.');
}

function dailyStatus(ctx: Ctx): void {
  const state = readDailyState(ctx.cwd);
  if (ctx.values.json) {
    const { at = null, tool = null, lastRun = null } = state ?? {};
    ctx.io.out(JSON.stringify({ at, tool, lastRun }, null, 2));
    return;
  }
  ctx.io.out(
    state?.at
      ? `Daily search is on: every day at ${state.at}, with ${TOOLS[state.tool].label}.`
      : 'Daily search is off. Turn it on: pnpm jh daily-search on',
  );
  if (state?.lastRun) {
    const { at, groups } = state.lastRun;
    const when = new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
    ctx.io.out(`Last search: ${when}`);
    reportRun(ctx, state.lastRun);
    for (const g of groups) if (g.error) ctx.io.out(`  Not searched: ${g.label}: ${g.error}`);
  } else if (state?.at) {
    ctx.io.out('It has not run yet. Try it now: pnpm jh daily-search run');
  }
}

type LastRun = NonNullable<DailyState['lastRun']>;

function reportRun(ctx: Ctx, run: LastRun): void {
  ctx.io.out(`  New jobs: ${run.new}`);
  ctx.io.out(`  CV and cover note ready: ${run.prepared.join(', ') || 'none'}`);
  for (const { id, reason } of run.notPrepared) ctx.io.out(`  No CV for ${id}: ${reason}`);
  if (run.stopped) ctx.io.out(`  Stopped preparing CVs: ${run.stopped}`);
  if (run.closed.length) {
    ctx.io.out(`  Posting closed, moved to Skipped: ${run.closed.join(', ')}`);
  }
}

async function dailyRun(ctx: Ctx): Promise<void> {
  const env = ctx.io.env ?? process.env;
  const { profile, rules } = loadRulesAndProfile(ctx);
  const tool = pickTool(ctx);
  const closed = await skipClosed(ctx);
  const tracked = listJobKeys(ctx.tracker().db);
  const queue = sourceGroups(rules).filter((group) => group.enabled);
  if (!queue.length) throw new CliError('Every source is turned off in config/rules.yaml.');
  ctx.io.out(
    `Searching ${queue.length} source group${queue.length === 1 ? '' : 's'} with ${TOOLS[tool.tool].label}. This can take several minutes.`,
  );

  const merged: ScoutOutput = { jobs: [], rejected: [] };
  const groups: LastRun['groups'] = [];
  const worker = async () => {
    for (let group = queue.shift(); group; group = queue.shift()) {
      const { key, label } = group;
      try {
        const input = { group, profile, rules, tracked, today: ctx.today };
        const feeds = await readFeeds({ ...input, fetch: ctx.io.fetch });
        const brief = scoutBrief({ ...input, feeds });
        const prompt = dailyPrompt(brief);
        const reply = await askTool({
          ...tool,
          prompt,
          web: true,
          env,
          timeoutMs: GROUP_TIMEOUT_MS,
        });
        const found = parseReply(reply, key);
        merged.jobs.push(...found.jobs);
        merged.rejected.push(...found.rejected);
        groups.push({ label });
        ctx.io.out(`  ${label}: ${found.jobs.length} found`);
      } catch (error) {
        groups.push({ label, error: message(error) });
        ctx.io.err(`  ${label}: not searched: ${message(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: GROUPS_AT_ONCE }, worker));

  let added = 0;
  if (groups.some((group) => !group.error)) {
    const file = join('data', 'scout', 'daily.result.json');
    mkdirSync(dirname(resolve(ctx.cwd, file)), { recursive: true });
    writeFileSync(resolve(ctx.cwd, file), JSON.stringify(merged, null, 2), 'utf8');
    const before = new Set(listJobKeys(ctx.tracker().db).map((job) => job.id));
    await addJobs({ ...ctx, positionals: [file] });
    added = listJobs(ctx.tracker().db).filter(
      (job) => !before.has(job.id) && job.status !== 'Skipped',
    ).length;
  }

  const searched = groups.some((group) => !group.error);
  const tries = { ...readDailyState(ctx.cwd)?.tries };
  const result = searched
    ? await prepareBest(ctx, tool, tries)
    : { closed: [], prepared: [], notPrepared: [] };

  // Read again: the user may have turned it on or off while this ran.
  const at = readDailyState(ctx.cwd)?.at ?? null;
  const lastRun: LastRun = {
    at: new Date().toISOString(),
    new: added,
    groups,
    ...result,
    closed: [...closed, ...result.closed],
  };
  const state: DailyState = {
    tool: tool.tool,
    command: tool.command,
    path: tool.path,
    at,
    lastRun,
    tries,
  };
  writeDailyState(ctx.cwd, state);
  if (lastRunFailed(state)) throw new CliError('No source could be searched.');
  ctx.io.out('');
  ctx.io.out('Done.');
  reportRun(ctx, lastRun);
  const due = getStats(ctx.tracker().db, ctx.today).followUpsDue;
  if (due) ctx.io.out(`  Follow-ups due: ${due}. See them with: pnpm jh followups`);
  ctx.io.out('See everything on your dashboard: pnpm dev');
}

/** Moves New and Shortlisted jobs whose posting is gone to Skipped, and returns their ids. */
async function skipClosed(ctx: Ctx): Promise<string[]> {
  const { db } = ctx.tracker();
  const jobs = listJobs(db, { status: ['New', 'Shortlisted'], limit: 300 });
  const gone = await findGone(
    jobs.map((job) => job.url),
    ctx.io.fetch,
  );
  const closed = jobs
    .filter((job) => gone.has(job.url))
    .map((job) => markSkipped(ctx, job.id, 'Posting closed'));
  if (closed.length) ctx.io.out(`Moved to Skipped, posting closed: ${closed.join(', ')}`);
  return closed;
}

/** The addresses whose posting is gone, checked without AI. */
async function findGone(urls: string[], get?: typeof fetch): Promise<Set<string>> {
  const queue = [...new Set(urls)];
  const gone = new Set<string>();
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      if (await isGone(url, get)) gone.add(url);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return gone;
}

function markSkipped(ctx: Ctx, id: string, note: string): string {
  setStatus(ctx.tracker().db, id, 'Skipped', { note }, nowIso(ctx.today));
  addNote(ctx.tracker().db, id, note, nowIso(ctx.today));
  return id;
}

const PREPARE_TIMEOUT_MS = 12 * 60_000;
/** Failed attempts before a job is left for the user. */
const MAX_TRIES = 2;

/**
 * Prepares a CV and cover note for the best Shortlisted jobs without one, new or not, so jobs
 * missed by an earlier run get their turn. Updates `tries`.
 */
async function prepareBest(
  ctx: Ctx,
  tool: ToolChoice,
  tries: Record<string, number>,
): Promise<Pick<LastRun, 'closed' | 'prepared' | 'notPrepared' | 'stopped'>> {
  const result: Pick<LastRun, 'closed' | 'prepared' | 'notPrepared' | 'stopped'> = {
    closed: [],
    prepared: [],
    notPrepared: [],
  };
  const { rules } = loadRulesAndProfile(ctx);
  if (!rules.dailyCvs) return result;

  let master: Master;
  try {
    master = Master.parse(loadMaster(ctx));
  } catch (error) {
    const reason = error instanceof CliError ? error.message : 'data/master.json is not valid';
    ctx.io.err(`No CVs prepared: ${reason}`);
    return { ...result, stopped: reason };
  }

  // Jobs with the same company and role share a folder: never write over files that are there.
  const { db } = ctx.tracker();
  const folders = new Set<string>();
  const queue = listJobs(db, { status: 'Shortlisted' }).filter((job) => {
    const folder = jobFolder(ctx, job);
    const used =
      folders.has(folder) ||
      ['cv.docx', 'cover.docx', 'pack.md'].some((file) => existsSync(join(folder, file)));
    if (used || (tries[job.id] ?? 0) >= MAX_TRIES || listArtifacts(db, job.id).length) return false;
    folders.add(folder);
    return true;
  });
  if (!queue.length) return result;
  ctx.io.out('');
  ctx.io.out(`Preparing a CV and cover note for up to ${rules.dailyCvs} of the best jobs.`);

  let slots = rules.dailyCvs;
  // Reading a posting costs a call even when it turns out to be closed.
  let reads = rules.dailyCvs * 3;
  const worker = async () => {
    while (slots > 0 && reads > 0 && queue.length && !result.stopped) {
      const job = queue.shift()!;
      slots -= 1;
      reads -= 1;
      const name = `  ${job.company}, ${job.role}`;
      try {
        const outcome = await prepareJob(ctx, tool, job, master);
        if (outcome.done) {
          result.prepared.push(job.id);
          delete tries[job.id];
          ctx.io.out(`${name}: CV and cover note ready`);
          continue;
        }
        // Nothing was written for this one, so the next job gets its place.
        slots += 1;
        if (outcome.closed) result.closed.push(job.id);
        else result.notPrepared.push({ id: job.id, reason: outcome.reason });
        if (!outcome.closed) tries[job.id] = MAX_TRIES;
        ctx.io.out(`${name}: ${outcome.reason}`);
      } catch (error) {
        const reason = message(error);
        if (error instanceof ToolError) {
          // Signed out, no internet or a usage limit: the next job would fail the same way.
          result.stopped ??= reason;
          ctx.io.err(`${name}: stopped: ${reason}`);
        } else {
          tries[job.id] = (tries[job.id] ?? 0) + 1;
          result.notPrepared.push({ id: job.id, reason });
          ctx.io.err(`${name}: not prepared: ${reason}`);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: GROUPS_AT_ONCE }, worker));
  return result;
}

/** The AI tool itself failed, as opposed to an answer that cannot be used. */
class ToolError extends Error {}

type Outcome = { done: true } | { done: false; closed: boolean; reason: string };

async function prepareJob(ctx: Ctx, tool: ToolChoice, job: Job, master: Master): Promise<Outcome> {
  const { profile, rules } = loadRulesAndProfile(ctx);
  const ask = async (prompt: string, web: boolean) => {
    const env = ctx.io.env ?? process.env;
    try {
      return await askTool({ ...tool, prompt, web, env, timeoutMs: PREPARE_TIMEOUT_MS });
    } catch (error) {
      throw new ToolError(message(error));
    }
  };

  const posting = parsePosting(await ask(postingPrompt(job), true));
  if (posting.state === 'closed') {
    markSkipped(ctx, job.id, 'Posting closed');
    return { done: false, closed: true, reason: 'posting closed, moved to Skipped' };
  }
  if (posting.state === 'unreadable') throw new Error('the posting could not be read');
  if (posting.forbidsAi) {
    const reason = 'the posting does not allow AI-written applications, so write this one yourself';
    addNote(ctx.tracker().db, job.id, `Daily search: ${reason}.`, nowIso(ctx.today));
    return { done: false, closed: false, reason };
  }
  const { minYears, keyRequirements } = posting;
  const visaNote = posting.visaNote ?? job.visaNote;
  const blockers = findBlockers({
    job: {
      company: job.company,
      role: job.role,
      location: job.location,
      ...(job.region !== null ? { region: job.region } : {}),
      remote: job.remote,
      visaNote,
      keyRequirements,
      ...(minYears != null ? { minYears } : {}),
    },
    profile,
    rules,
    candidateSkills: [],
  });
  if (blockers.length) {
    const reason = `ruled out by the full posting: ${blockers.join('; ')}`;
    markSkipped(ctx, job.id, reason);
    return { done: false, closed: false, reason };
  }

  const input = { job, posting, master, profile, rules };
  const written = parseDraft(await ask(writePrompt(input), false), master, rules);
  const { draft, verify } = applyCheck(
    written,
    await ask(checkPrompt(written, input), false),
    master,
  );

  // Trying lengths in a temporary folder keeps half-made files out of output/.
  const specs = variants(draft, master);
  const trial = mkdtempSync(join(tmpdir(), 'jobhunt-cv-'));
  let spec: VariantSpec;
  try {
    spec = await fitPages(specs, rules.style.maxPages, async (candidate) => {
      const { pages } = await renderCv(ctx, trial, candidate);
      return pages?.pages ?? 0;
    });
  } finally {
    rmSync(trial, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  const save = (kind: string, data: unknown) => {
    const path = resolve(ctx.cwd, 'data', 'scout', `${job.id}.${kind}.json`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(data, null, 2), 'utf8');
  };
  const cv = await writeCv(ctx, job, spec);
  const notes = [
    'The daily search made this CV and cover note without you. Read both before you use them.',
    ...posting.applyNotes,
    ...(cv.pages && !cv.pages.ok ? [`CV length: ${cv.pages.message}`] : []),
    ...cv.lint.slice(0, 3).map((issue) => `CV style: ${issue}`),
  ];
  const pack = PackInput.parse({
    coverNote: draft.coverNote,
    whyThisRole: draft.whyThisRole,
    notes,
    verify,
  });
  save('variant', spec);
  save('pack', pack);
  await writePack(ctx, job, pack);
  return { done: true };
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

// ---------------------------------------------------------------------------
// tailor
// ---------------------------------------------------------------------------

async function tailor(ctx: Ctx): Promise<void> {
  const [target] = ctx.positionals;
  if (!target) {
    throw new CliError(
      'Usage: jh tailor <id|generic> [--variant spec.json] [--no-pdf] [--json]',
      2,
    );
  }
  let spec: unknown = {};
  if (ctx.values.variant) {
    const path = resolve(ctx.cwd, ctx.values.variant);
    if (!existsSync(path)) throw new CliError(`File not found: ${path}`, 2);
    spec = JSON.parse(readFileSync(path, 'utf8'));
  }
  const job = target === 'generic' ? undefined : requireJob(ctx, target);
  const summary = await writeCv(ctx, job, spec);
  const { pages, newClaims, ok } = summary;

  if (ctx.values.json) {
    ctx.io.out(JSON.stringify(summary, null, 2));
  } else {
    ctx.io.out(`${summary.job}: ${ok ? 'OK' : 'NEEDS WORK'}`);
    ctx.io.out(`  docx   ${summary.docx}`);
    ctx.io.out(`  pdf    ${summary.pdf ?? summary.pdfNote ?? ''}`);
    if (pages) ctx.io.out(`  pages  ${pages.message}`);
    const count = summary.lint.length;
    ctx.io.out(count ? `  lint   ${count} issue${count === 1 ? '' : 's'}` : '  lint   clean');
    for (const issue of summary.lint) ctx.io.out(`    ${issue}`);
    if (newClaims.length) {
      ctx.io.out(`  verify before sending (${newClaims.length}, not in master.json):`);
      for (const c of newClaims) ctx.io.out(`    - ${c.where}: ${c.text}`);
    } else {
      ctx.io.out('  verify before sending: nothing, every sentence is in master.json');
    }
  }
  if (!ok) throw new CliError(pages && !pages.ok ? pages.message : 'style lint failed', 1);
}

function loadMaster(ctx: Ctx): unknown {
  const path = resolve(ctx.cwd, ctx.values.master ?? 'data/master.json');
  if (!existsSync(path)) {
    throw new CliError(
      `${path}: not found. Run the setup-profile skill to draft it from your CV.`,
      1,
    );
  }
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

interface RenderedCv {
  docxPath: string;
  pdfPath?: string;
  pages?: PageCheck;
  /** Why there is no PDF. */
  pdfNote?: string;
  lint: string[];
  newClaims: NewClaim[];
}

/** Writes cv.docx and, with LibreOffice, cv.pdf. Records nothing. */
async function renderCv(ctx: Ctx, folder: string, spec: unknown): Promise<RenderedCv> {
  const { style } = loadRulesAndProfile(ctx).rules;
  const master = loadMaster(ctx);
  let variant;
  try {
    variant = buildVariant(master, spec);
  } catch (error) {
    throw new CliError(`Variant could not be built: ${message(error)}`, 2);
  }
  const { resume, newClaims } = variant;
  mkdirSync(folder, { recursive: true });
  const docxPath = await writeDocx(resume, join(folder, 'cv.docx'));
  const lint = lintText(resumeToText(resume), {
    bannedCharacters: style.bannedCharacters,
    bannedPhrases: style.bannedPhrases,
  }).map(formatIssue);
  const base = { docxPath, lint, newClaims };

  if (ctx.values['no-pdf']) return { ...base, pdfNote: 'skipped (--no-pdf)' };
  if (!findSoffice()) {
    const pdfNote = 'skipped: LibreOffice (soffice) not found; install it or set SOFFICE';
    return { ...base, pdfNote };
  }
  const pdfPath = await convertToPdf(docxPath);
  return { ...base, pdfPath, pages: await checkPages(pdfPath, style.maxPages) };
}

const jobFolder = (ctx: Ctx, job: Job) => resolve(ctx.cwd, packFolder(job.company, job.role));

/** Renders the CV and records its files on the job. */
async function writeCv(ctx: Ctx, job: Job | undefined, spec: unknown) {
  const folder = job ? jobFolder(ctx, job) : resolve(ctx.cwd, 'output', 'generic');
  const cv = await renderCv(ctx, folder, spec);
  const docx = rel(ctx.cwd, cv.docxPath);
  const pdf = cv.pdfPath ? rel(ctx.cwd, cv.pdfPath) : null;

  if (job) {
    const { db } = ctx.tracker();
    const verifyItems = cv.newClaims.map((c) => `${c.where}: ${c.text}`);
    const at = nowIso(ctx.today);
    addArtifact(db, { jobId: job.id, kind: 'cv_docx', path: docx, verifyItems }, at);
    if (pdf) addArtifact(db, { jobId: job.id, kind: 'cv_pdf', path: pdf, verifyItems }, at);
  }
  return {
    job: job?.id ?? 'generic',
    folder: rel(ctx.cwd, folder),
    docx,
    pdf,
    pdfNote: cv.pdfNote ?? null,
    pages: cv.pages ?? null,
    lint: cv.lint,
    newClaims: cv.newClaims,
    ok: cv.lint.length === 0 && (cv.pages?.ok ?? true),
  };
}

function rel(cwd: string, path: string): string {
  return relative(cwd, path).split('\\').join('/');
}

// ---------------------------------------------------------------------------
// pack
// ---------------------------------------------------------------------------

/** What the pack skill writes; the CLI fills the job, files, date and standard screening. */
const PackInput = z.object({
  coverNote: z.array(z.string().trim().min(1)).min(1),
  whyThisRole: z.array(z.string().trim().min(1)).default([]),
  screening: z
    .array(
      z.object({
        question: z.string().trim().min(1),
        answer: z.string().trim().min(1),
        source: z.string().optional(),
      }),
    )
    .default([]),
  notes: z.array(z.string().trim().min(1)).default([]),
  verify: z
    .array(
      z.object({
        text: z.string().trim().min(1),
        where: z.string().optional(),
        reason: z.string().optional(),
      }),
    )
    .default([]),
  /** Cover letter addressee and subject; default to the hiring team and the role. */
  to: z.string().trim().min(1).optional(),
  re: z.string().trim().min(1).optional(),
});

async function pack(ctx: Ctx): Promise<void> {
  const [id] = ctx.positionals;
  if (!id || !ctx.values.from) {
    throw new CliError('Usage: jh pack <id> --from pack.json [--json]', 2);
  }
  const job = requireJob(ctx, id);
  const path = resolve(ctx.cwd, ctx.values.from);
  if (!existsSync(path)) throw new CliError(`File not found: ${path}`, 2);
  const parsed = PackInput.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new CliError(`${path}: invalid pack file.\n${issues}`, 2);
  }
  const summary = await writePack(ctx, job, parsed.data);
  const { screening, verify, cv, ok } = summary;

  if (ctx.values.json) {
    ctx.io.out(JSON.stringify(summary, null, 2));
  } else {
    ctx.io.out(`${job.id}: ${ok ? 'OK' : 'NEEDS WORK'}`);
    ctx.io.out(`  pack   ${summary.pack}`);
    ctx.io.out(`  cover  ${summary.cover}`);
    ctx.io.out(`  cv     ${cv.pdf ?? cv.docx ?? 'none yet: run jh tailor first'}`);
    const count = summary.lint.length;
    ctx.io.out(count ? `  lint   ${count} issue${count === 1 ? '' : 's'}` : '  lint   clean');
    for (const issue of summary.lint) ctx.io.out(`    ${issue}`);
    ctx.io.out(`  screening answers: ${screening.length}`);
    for (const s of screening)
      ctx.io.out(`    - ${s.question}: ${s.answer}${s.source ? ` (${s.source})` : ''}`);
    ctx.io.out(
      verify.length
        ? `  verify before sending (${verify.length}):`
        : '  verify before sending: nothing flagged',
    );
    for (const v of verify) ctx.io.out(`    - ${v.text}${v.where ? ` (${v.where})` : ''}`);
  }
  if (!ok) throw new CliError('style lint failed', 1);
}

/** Writes pack.md and cover.docx and records them on the job. */
async function writePack(ctx: Ctx, job: Job, input: z.output<typeof PackInput>) {
  const { profile, rules } = loadRulesAndProfile(ctx);
  const { db } = ctx.tracker();
  const artifacts = listArtifacts(db, job.id);
  const latest = (kind: string) => artifacts.find((a) => a.kind === kind)?.path;
  const folder = jobFolder(ctx, job);
  mkdirSync(folder, { recursive: true });

  // Standard answers from profile and rules; the skill's answers win on the same question.
  const provided = new Set(input.screening.map((s) => s.question.toLowerCase()));
  const screening = [
    ...standardScreening(job, profile, rules).filter(
      (s) => !provided.has(s.question.toLowerCase()),
    ),
    ...input.screening,
  ];

  // Verify list: the skill's items plus anything the CV artifacts flagged.
  const seen = new Set(input.verify.map((v) => v.text.toLowerCase()));
  const verify = [...input.verify];
  for (const item of artifacts.find((a) => a.kind === 'cv_docx')?.verifyItems ?? []) {
    const [where, ...rest] = item.split(': ');
    const text = rest.join(': ') || item;
    if (!seen.has(text.toLowerCase())) {
      seen.add(text.toLowerCase());
      verify.push({ text, where: `cv.${where}`, reason: 'not in master.json' });
    }
  }

  const coverPath = join(folder, 'cover.docx');
  const letter: CoverLetter = {
    from: {
      name: profile.name,
      contact: [profile.contact.location, profile.contact.email, profile.contact.phone]
        .filter((s): s is string => Boolean(s))
        .join(' | '),
    },
    date: longDate(ctx.today),
    to: input.to ?? `Hiring Team, ${job.company}`,
    re: input.re ?? job.role,
    paras: input.coverNote,
    closing: 'Kind regards,',
  };
  await writeCoverLetterDocx(letter, coverPath);

  const cvPdf = latest('cv_pdf');
  const cvDocx = latest('cv_docx');
  const packData: Pack = Pack.parse({
    job: {
      id: job.id,
      company: job.company,
      role: job.role,
      location: job.location,
      url: job.url,
      ...(job.applyUrl ? { applyUrl: job.applyUrl } : {}),
    },
    generatedAt: ctx.today,
    coverNote: input.coverNote,
    whyThisRole: input.whyThisRole,
    screening,
    notes: input.notes,
    verify,
    files: {
      ...(cvPdf ? { cvPdf } : {}),
      ...(cvDocx ? { cvDocx } : {}),
      coverDocx: rel(ctx.cwd, coverPath),
    },
  });
  const markdown = renderPackMarkdown(packData);
  const packPath = join(folder, 'pack.md');
  writeFileSync(packPath, markdown, 'utf8');

  const lintIssues = lintText(packToText(packData), {
    bannedCharacters: rules.style.bannedCharacters,
    bannedPhrases: rules.style.bannedPhrases,
  });

  const verifyItems = verify.map((v) => (v.where ? `${v.where}: ${v.text}` : v.text));
  const at = nowIso(ctx.today);
  addArtifact(db, { jobId: job.id, kind: 'cover', path: rel(ctx.cwd, coverPath), verifyItems }, at);
  addArtifact(db, { jobId: job.id, kind: 'pack', path: rel(ctx.cwd, packPath), verifyItems }, at);

  return {
    job: job.id,
    pack: rel(ctx.cwd, packPath),
    cover: rel(ctx.cwd, coverPath),
    cv: { pdf: cvPdf ?? null, docx: cvDocx ?? null },
    screening,
    verify,
    lint: lintIssues.map(formatIssue),
    ok: lintIssues.length === 0,
  };
}

function longDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

// ---------------------------------------------------------------------------
// apply-plan
// ---------------------------------------------------------------------------

const PackHints = z
  .object({
    coverNote: z.array(z.string()).optional(),
    screening: z.array(z.object({ question: z.string(), answer: z.string() })).optional(),
  })
  .passthrough();

function applyPlan(ctx: Ctx): void {
  const [id] = ctx.positionals;
  const job = requireJob(ctx, id);
  const { profile, rules } = loadRulesAndProfile(ctx);
  const artifacts = listArtifacts(ctx.tracker().db, job.id);
  const latest = (kind: string) => artifacts.find((a) => a.kind === kind)?.path;

  let hints: z.infer<typeof PackHints> = {};
  const packPath = resolve(
    ctx.cwd,
    ctx.values.from ?? join('data', 'scout', `${job.id}.pack.json`),
  );
  if (existsSync(packPath)) {
    const parsed = PackHints.safeParse(JSON.parse(readFileSync(packPath, 'utf8')));
    if (parsed.success) hints = parsed.data;
    else ctx.io.err(`warning: ${packPath} is not a pack file, ignoring it`);
  } else if (ctx.values.from) {
    throw new CliError(`File not found: ${packPath}`, 2);
  }

  const plan = buildApplyPlan({
    job,
    profile,
    rules,
    coverNote: hints.coverNote,
    screening: hints.screening,
    cvPath: latest('cv_pdf') ?? latest('cv_docx'),
    coverPath: latest('cover'),
  });

  if (ctx.values.json) {
    ctx.io.out(JSON.stringify(plan, null, 2));
    return;
  }
  ctx.io.out(`${job.id}: ${plan.applyUrl}`);
  ctx.io.out(`  fields (${plan.fields.length}):`);
  for (const f of plan.fields) {
    const value = f.value.includes('\n') ? `${f.value.split('\n')[0]}...` : f.value;
    ctx.io.out(`    ${f.key.padEnd(16)} ${truncate(value, 60).padEnd(60)} ${f.source}`);
  }
  ctx.io.out(
    plan.uploads.length
      ? '  uploads (attach yourself):'
      : '  uploads: none recorded, run jh tailor first',
  );
  for (const u of plan.uploads) ctx.io.out(`    ${u.key.padEnd(16)} ${u.path}`);
  ctx.io.out('  left for you:');
  for (const s of plan.stopBefore) ctx.io.out(`    - ${s}`);
}

// ---------------------------------------------------------------------------
// followups, followup-sent
// ---------------------------------------------------------------------------

const FOLLOW_UP_STATUSES: JobStatus[] = ['Applied', 'Responded', 'Interview'];

function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) /
      86_400_000,
  );
}

function followups(ctx: Ctx): void {
  const horizon = num(ctx.values.days, 'days') ?? 0;
  const until = addDays(ctx.today, horizon);
  const { db } = ctx.tracker();
  const rows = listJobs(db, { status: FOLLOW_UP_STATUSES, followUpDue: until }).map((job) => {
    const events = listEvents(db, job.id);
    const sent = events.filter((e) => e.type === 'follow_up_sent');
    const last = events[events.length - 1];
    return {
      id: job.id,
      company: job.company,
      role: job.role,
      status: job.status,
      url: job.url,
      appliedAt: job.appliedAt,
      followUpAt: job.followUpAt,
      overdueDays: job.followUpAt ? daysBetween(job.followUpAt, ctx.today) : 0,
      daysSinceApplied: job.appliedAt ? daysBetween(job.appliedAt, ctx.today) : null,
      followUpsSent: sent.length,
      lastEvent: last ? { at: last.at, type: last.type, payload: last.payload } : null,
      notes: job.notes,
    };
  });
  rows.sort((a, b) => b.overdueDays - a.overdueDays);

  if (ctx.values.json) {
    ctx.io.out(JSON.stringify(rows, null, 2));
    return;
  }
  if (rows.length === 0) {
    ctx.io.out(horizon ? `No follow-ups due within ${horizon} days.` : 'No follow-ups due today.');
    return;
  }
  ctx.io.out(
    table(
      ['id', 'status', 'company', 'role', 'applied', 'follow-up', 'overdue', 'sent'],
      rows.map((r) => [
        r.id,
        r.status,
        truncate(r.company, 22),
        truncate(r.role, 30),
        r.appliedAt?.slice(0, 10) ?? '',
        r.followUpAt ?? '',
        r.overdueDays > 0
          ? `${r.overdueDays}d`
          : r.overdueDays === 0
            ? 'today'
            : `in ${-r.overdueDays}d`,
        r.followUpsSent,
      ]),
    ),
  );
}

function followupSent(ctx: Ctx): void {
  const [id] = ctx.positionals;
  const job = requireJob(ctx, id);
  let days = 10;
  try {
    days = loadRulesAndProfile(ctx).rules.followUpDays;
  } catch {
    ctx.io.err(`warning: config not found, using a ${days}-day follow-up`);
  }
  const next = ctx.values['follow-up'] ?? addDays(ctx.today, days);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) throw new CliError('--follow-up must be YYYY-MM-DD', 2);
  const at = nowIso(ctx.today);
  const { db } = ctx.tracker();
  const payload: Record<string, unknown> = { channel: ctx.values.channel ?? 'email' };
  if (ctx.values.note) payload['note'] = ctx.values.note;
  addEvent(db, job.id, 'follow_up_sent', payload, at);
  const updated = updateJob(db, job.id, { followUpAt: next }, at);
  if (ctx.values.json) {
    ctx.io.out(JSON.stringify(updated, null, 2));
    return;
  }
  ctx.io.out(`${updated.id}: follow-up recorded, next on ${next}`);
}

// ---------------------------------------------------------------------------
// add-contacts, contacts, contact-step
// ---------------------------------------------------------------------------

function addContactsCmd(ctx: Ctx): void {
  const [file] = ctx.positionals;
  if (!file) throw new CliError('Usage: jh add-contacts <file.json>', 2);
  const path = resolve(ctx.cwd, file);
  if (!existsSync(path)) throw new CliError(`File not found: ${path}`, 2);
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new CliError(`${path}: invalid JSON (${(error as Error).message})`, 2);
  }
  const parsed = z.array(ContactInput).safeParse(data);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new CliError(`${path}: rows do not match the contact format.\n${issues}`, 2);
  }
  const result = addContacts(ctx.tracker().db, parsed.data, nowIso(ctx.today));
  if (ctx.values.json) {
    ctx.io.out(JSON.stringify(result, null, 2));
    return;
  }
  ctx.io.out(`Added ${result.added.length} contacts (${result.duplicates.length} already listed)`);
  for (const c of result.added) {
    ctx.io.out(`  ${c.id}`);
    if (c.invite.length > INVITE_LIMIT) {
      ctx.io.err(
        `warning: the invite for ${c.name} is ${c.invite.length}/${INVITE_LIMIT} characters`,
      );
    }
  }
}

function contacts(ctx: Ctx): void {
  const rows = listContacts(ctx.tracker().db)
    .map((c) => ({ ...c, ...contactProgress(c, ctx.today) }))
    .filter((c) => !ctx.values.due || c.state === 'due');
  if (ctx.values.json) {
    ctx.io.out(JSON.stringify(rows, null, 2));
    return;
  }
  if (rows.length === 0) {
    ctx.io.out(ctx.values.due ? 'No outreach steps due today.' : 'No contacts yet.');
    return;
  }
  ctx.io.out(
    table(
      ['id', 'name', 'company', 'state', 'next step', 'due'],
      rows.map((c) => [
        c.id,
        truncate(c.name, 24),
        truncate(c.company, 22),
        c.state,
        c.next ? CONTACT_STEP_LABEL[c.next] : '',
        c.dueOn ?? '',
      ]),
    ),
  );
}

function contactStep(ctx: Ctx): void {
  const [id, stepArg] = ctx.positionals;
  const step = ContactStep.safeParse(stepArg);
  if (!id || !step.success) {
    throw new CliError(
      `Usage: jh contact-step <id> <step> [--undo]. Steps: ${ContactStep.options.join(', ')}`,
      2,
    );
  }
  const { db } = ctx.tracker();
  const contact = setContactStep(db, id, step.data, ctx.values.undo ? null : ctx.today);
  const progress = contactProgress(contact, ctx.today);
  if (ctx.values.json) {
    ctx.io.out(JSON.stringify({ ...contact, ...progress }, null, 2));
    return;
  }
  const next = progress.next
    ? `next: ${CONTACT_STEP_LABEL[progress.next]}${progress.dueOn ? ` on ${progress.dueOn}` : ''}`
    : 'sequence closed';
  ctx.io.out(
    `${contact.id}: ${CONTACT_STEP_LABEL[step.data]} ${ctx.values.undo ? 'undone' : 'recorded'}, ${next}`,
  );
}
