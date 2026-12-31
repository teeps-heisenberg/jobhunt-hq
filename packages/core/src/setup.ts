/**
 * What a new user still has to do, in one place: `pnpm jh doctor`, the setup-profile skill and the
 * dashboard's Help page all read these checks, and docs/GUIDE.md is the one walkthrough they show.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { findSoffice, Master } from '@jobhunt-hq/resume';

import { loadProfile, loadRules } from './config.js';
import { type DailyState, lastRunFailed } from './daily.js';

export interface SetupCheck {
  name: string;
  ok: boolean;
  detail: string;
  /** The kit works without it; `detail` says what is lost. */
  optional: boolean;
  /** Not there yet, as opposed to there but broken. */
  missing: boolean;
  /** How to install it on this computer, or the command that turns it on. */
  install?: string;
}

export interface SetupOptions {
  configDir: string;
  masterPath: string;
  /** Opens the tracker and describes it. */
  database: () => string;
  /** Settings of the daily search, undefined when it was never used. Leave out to skip the check. */
  daily?: () => DailyState | undefined;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}

export const DAILY_CHECK = 'Daily search';

export type OptionalApp = 'LibreOffice' | 'Google Chrome';

export const OPTIONAL_APPS: Record<
  OptionalApp,
  { why: string; win32: string; darwin: string; other: string }
> = {
  LibreOffice: {
    why: 'Turns your CVs into PDF. Without it you still get Word files.',
    win32: 'winget install -e --id TheDocumentFoundation.LibreOffice',
    darwin: 'brew install --cask libreoffice',
    other: 'https://www.libreoffice.org/download',
  },
  'Google Chrome': {
    why: 'Lets your AI tool fill in application forms. Everything else works without it.',
    win32: 'winget install -e --id Google.Chrome',
    darwin: 'brew install --cask google-chrome',
    other: 'https://www.google.com/chrome',
  },
};

export function installHint(app: OptionalApp, platform: NodeJS.Platform = process.platform) {
  const hints = OPTIONAL_APPS[app];
  return platform === 'win32' || platform === 'darwin' ? hints[platform] : hints.other;
}

/** Google Chrome where the form-filling browser server looks for it. */
export function findChrome(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const candidates =
    platform === 'win32'
      ? [env['LOCALAPPDATA'], env['PROGRAMFILES'], env['PROGRAMFILES(X86)']]
          .filter((dir) => dir !== undefined && dir !== '')
          .map((dir) => join(dir!, 'Google', 'Chrome', 'Application', 'chrome.exe'))
      : platform === 'darwin'
        ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
        : ['/opt/google/chrome/chrome'];
  return candidates.find((path) => existsSync(path));
}

export function checkSetup(options: SetupOptions): SetupCheck[] {
  const { env = process.env, platform = process.platform } = options;

  const required = (name: string, run: () => string, file?: string): SetupCheck => {
    try {
      return { name, ok: true, detail: run(), optional: false, missing: false };
    } catch (error) {
      const missing = file !== undefined && !existsSync(file);
      const detail = missing
        ? 'not made yet. The setup-profile skill writes it from your CV and answers.'
        : error instanceof Error
          ? error.message
          : String(error);
      return { name, ok: false, detail, optional: false, missing };
    }
  };
  const app = (name: OptionalApp, path: string | undefined): SetupCheck =>
    path
      ? { name, ok: true, detail: path, optional: true, missing: false }
      : {
          name,
          ok: false,
          detail: `not installed. ${OPTIONAL_APPS[name].why}`,
          optional: true,
          missing: true,
          install: installHint(name, platform),
        };

  const profile = join(options.configDir, 'profile.yaml');
  const rules = join(options.configDir, 'rules.yaml');
  return [
    required(
      'config/profile.yaml',
      () => {
        const p = loadProfile(profile);
        return `${p.name}, ${p.yearsExperience} years, ${p.targetTitles.length} target titles`;
      },
      profile,
    ),
    required(
      'config/rules.yaml',
      () => {
        const r = loadRules(rules);
        return `years bar ${r.experience.maxYearsBar}, ${r.style.maxPages} pages, ${Object.keys(r.salary).length} salary bands`;
      },
      rules,
    ),
    required('data/master.json', () => describeMaster(options.masterPath), options.masterPath),
    required('database', options.database),
    app('LibreOffice', findSoffice(env)),
    app('Google Chrome', findChrome(env, platform)),
    ...(options.daily ? [dailyCheck(options.daily())] : []),
  ];
}

function dailyCheck(state: DailyState | undefined): SetupCheck {
  const base = { name: DAILY_CHECK, optional: true, missing: !state?.at };
  if (!state?.at) {
    const detail = 'off. Finds new jobs every day and prepares CVs for the best ones.';
    return { ...base, ok: false, detail, install: 'pnpm jh daily-search on --at 08:00' };
  }
  return lastRunFailed(state)
    ? { ...base, ok: false, detail: 'the last one did not work. See why: pnpm jh daily-search' }
    : { ...base, ok: true, detail: `on, every day at ${state.at}` };
}

function describeMaster(path: string): string {
  const result = Master.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`${path}: invalid.\n${issues}`);
  }
  const m = result.data;
  return `${m.name}, ${m.experience.length} positions, ${m.projects.length} projects, ${m.skills.length} skill groups`;
}

/** docs/GUIDE.md, found from this file so it works from any folder. */
export function readGuide(): string {
  const path = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../docs/GUIDE.md');
  return readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
}
