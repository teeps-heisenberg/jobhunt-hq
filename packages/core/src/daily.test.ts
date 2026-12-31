import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  askTool,
  cronLine,
  DAILY_TOOLS,
  findCommand,
  macAgent,
  parseReply,
  parseTool,
  type RunSystem,
  schedule,
  TASK_NAME,
  toolArgs,
  unschedule,
  windowsTask,
} from './daily.js';
import { fakeTool } from './daily.fixture.js';

const row = {
  company: 'Acme',
  role: 'Backend Engineer',
  location: 'Remote - EU',
  url: 'https://boards.greenhouse.io/acme/jobs/1',
};

const temp = () => mkdtempSync(join(tmpdir(), 'jh-daily-'));

describe('what the AI tool may do', () => {
  it('gets web tools only and never skips permissions', () => {
    for (const tool of DAILY_TOOLS) {
      const args = [...toolArgs(tool, true), ...toolArgs(tool, false)].join(' ');
      expect(args).not.toMatch(/dangerous|bypass|yolo|always-approve|full-access|workspace-write/i);
      expect(args).not.toMatch(/bash|write|edit|read_file/i);
    }
    expect(toolArgs('claude', true)).toContain('--tools=WebSearch,WebFetch');
    expect(toolArgs('codex', true)).toEqual(
      expect.arrayContaining(['--sandbox=read-only', '--disable=shell_tool', '--disable=apps']),
    );
    expect(toolArgs('grok', true)).toContain('--tools=web_search,web_fetch');
  });

  it('gets no web access when the prompt holds the CV', () => {
    expect(toolArgs('claude', false)).toContain('--tools=');
    expect(toolArgs('claude', false).join(' ')).not.toMatch(/WebSearch|WebFetch/);
    expect(toolArgs('codex', false)).toContain('--web-search=disabled');
    expect(toolArgs('codex', false)).not.toContain('--web-search=live');
    expect(toolArgs('grok', false)).toContain('--disable-web-search');
    expect(toolArgs('grok', false).join(' ')).not.toContain('--allow');
  });

  it('knows Cursor by its new command', () => {
    expect(parseTool('Cursor')).toBe('grok');
    expect(parseTool('codex')).toBe('codex');
    expect(parseTool('gemini')).toBeUndefined();
  });
});

describe('askTool', () => {
  const ask = (command: string, timeoutMs = 20_000) =>
    askTool({
      tool: 'claude',
      command,
      prompt: 'Find jobs, é',
      web: true,
      env: process.env,
      path: process.env['PATH'] ?? '',
      timeoutMs,
    });

  it('sends the prompt on stdin, from an empty folder that is removed afterwards', async () => {
    const command = fakeTool(
      temp(),
      'claude',
      `let p = ''; process.stdin.on('data', (d) => (p += d)).on('end', () =>
        console.log(JSON.stringify({ p, cwd: process.cwd(), files: fs.readdirSync('.') })));`,
    );
    const reply = JSON.parse(await ask(command));
    expect(reply).toMatchObject({ p: 'Find jobs, é', files: ['prompt.md'] });
    expect(existsSync(reply.cwd)).toBe(false);
  });

  it("passes on the tool's own message when it fails", async () => {
    const command = fakeTool(
      temp(),
      'claude',
      `console.error('Not logged in. Run codex login'); process.exitCode = 1;`,
    );
    await expect(ask(command)).rejects.toThrow('Not logged in. Run codex login');
  });

  it('stops a tool that never answers', async () => {
    const command = fakeTool(temp(), 'claude', 'setInterval(() => {}, 1000);');
    await expect(ask(command, 1500)).rejects.toThrow('no answer');
  });
});

describe('parseReply', () => {
  it('reads JSON inside other text, keeps good rows and reports bad ones', () => {
    const reply = {
      jobs: [
        { ...row, source: 'manual' },
        { ...row, url: 'javascript:alert(1)' },
        { role: 'No company' },
        'nonsense',
      ],
      rejected: [{ title: 'Globex', reason: 'asks for 9 years' }, 7],
    };
    const result = parseReply(`Here it is:\n\`\`\`json\n${JSON.stringify(reply)}\n\`\`\``, 'ats');
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0]).toMatchObject({ company: 'Acme', source: 'ats' });
    expect(result.rejected.map((r) => r.title)).toEqual([
      'Backend Engineer',
      'No company',
      'Unnamed job',
      'Globex',
    ]);
  });

  it('refuses a reply that is not a job list', () => {
    for (const text of ['', 'I could not search today.', '{"answer": 1}', '} {']) {
      expect(() => parseReply(text, 'ats')).toThrow('not a job list');
    }
  });
});

it('finds a command on PATH', () => {
  const dir = temp();
  writeFileSync(join(dir, 'codex.cmd'), '');
  writeFileSync(join(dir, 'grok'), '');
  expect(findCommand('codex', dir, 'win32')).toBe(join(dir, 'codex.cmd'));
  expect(findCommand('grok', dir, 'win32')).toBeUndefined(); // the shell script beside a .cmd
  expect(findCommand('grok', dir, 'linux')).toBe(join(dir, 'grok'));
  expect(findCommand('claude', dir, 'linux')).toBeUndefined();
});

describe('scheduler', () => {
  const root = join('C:', 'My "jobs" & more', '100%');

  /** Records every call; `replies` answers by the first argument. */
  const recorder = (replies: Record<string, Partial<ReturnType<RunSystem>>> = {}) => {
    const calls: Array<{ command: string; args: string[]; input?: string | undefined }> = [];
    const system: RunSystem = (command, args, input) => {
      calls.push({ command, args, input });
      return { status: 0, stdout: '', stderr: '', ...replies[args[0]!] };
    };
    return { calls, system };
  };

  it('writes a Windows task that catches up, stays hidden and escapes the path', () => {
    const task = windowsTask(root, '18:30', 'C:\\node.exe');
    expect(task).toContain('T18:30:00</StartBoundary>');
    expect(task).toContain('<StartWhenAvailable>true');
    expect(task).toContain('--headless &quot;C:\\node.exe&quot;');
    expect(task).toContain('My &quot;jobs&quot; &amp; more');
    expect(task).toContain('LeastPrivilege');
  });

  it('adds and removes the Windows task', () => {
    const on = recorder();
    schedule('08:00', { root, platform: 'win32', system: on.system });
    expect(on.calls[0]).toMatchObject({ command: 'schtasks' });
    expect(on.calls[0]!.args.slice(0, 3)).toEqual(['/Create', '/TN', TASK_NAME]);
    const off = recorder();
    unschedule({ root, platform: 'win32', system: off.system });
    expect(off.calls.map((c) => c.args[0])).toEqual(['/Query', '/Delete']);
    const never = recorder({ '/Query': { status: 1 } });
    unschedule({ root, platform: 'win32', system: never.system });
    expect(never.calls).toHaveLength(1);
  });

  it('adds and removes the Mac agent', () => {
    const home = temp();
    const { calls, system } = recorder({ bootout: { status: 3 } });
    const options = { root, platform: 'darwin' as const, home, system };
    schedule('08:05', options);
    const file = join(home, 'Library/LaunchAgents/com.jobhunt-hq.daily-search.plist');
    expect(readFileSync(file, 'utf8')).toBe(macAgent(root, '08:05'));
    expect(macAgent(root, '08:05')).toContain(
      '<key>Hour</key><integer>8</integer><key>Minute</key><integer>5</integer>',
    );
    expect(calls.map((c) => c.args[0])).toEqual(['bootout', 'bootstrap']);
    unschedule(options);
    expect(existsSync(file)).toBe(false);
  });

  it("keeps the user's other cron jobs", () => {
    const old = cronLine('/old', '07:00');
    const { calls, system } = recorder({
      '-l': { stdout: `0 1 * * * backup\n\n# note\n${old}\n` },
    });
    schedule('08:00', { root: '/kit', platform: 'linux', system });
    expect(calls[1]!.input).toBe(`0 1 * * * backup\n\n# note\n${cronLine('/kit', '08:00')}\n`);
    unschedule({ root: '/kit', platform: 'linux', system });
    expect(calls[3]!.input).toBe('0 1 * * * backup\n\n# note\n');
  });

  it('starts a first crontab, but never replaces one it cannot read', () => {
    const none = recorder({ '-l': { status: 1, stderr: 'no crontab for sam' } });
    schedule('08:00', { root: '/kit', platform: 'linux', system: none.system });
    expect(none.calls[1]!.input).toBe(`${cronLine('/kit', '08:00')}\n`);
    const denied = recorder({ '-l': { status: 1, stderr: 'permission denied' } });
    expect(() =>
      schedule('08:00', { root: '/kit', platform: 'linux', system: denied.system }),
    ).toThrow('permission denied');
    expect(denied.calls).toHaveLength(1);
  });

  it('quotes the folder for cron', () => {
    expect(cronLine("/a'b 100%", '08:00', '/node')).toMatch(
      /^0 8 \* \* \* cd '[\\/]a'\\''b 100\\%.*' && '\/node' /,
    );
  });
});
