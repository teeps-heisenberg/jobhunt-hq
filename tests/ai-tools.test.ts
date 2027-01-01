/**
 * The kit runs in several AI tools. These checks keep the skills readable by all of them and
 * the generated copies in step with their source in .claude/.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse as parseToml } from 'smol-toml';
import { describe, expect, it } from 'vitest';

import { drift, frontmatter } from '../scripts/sync-skills.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const text = (path: string) => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');
const usage = text('packages/core/src/cli/run.ts');
const skills = readdirSync(join(root, '.claude/skills'));

it('generated copies match .claude (run pnpm sync:skills if not)', () => {
  expect(drift(root)).toEqual([]);
});

describe.each(skills)('skill %s', (name) => {
  const { data, body } = frontmatter(text(`.claude/skills/${name}/SKILL.md`));

  it('has valid frontmatter whose name matches its folder', () => {
    expect(data.name).toBe(name);
    expect(name).toMatch(/^[a-z0-9-]{1,64}$/);
    expect(data.description.length).toBeGreaterThan(20);
    expect(data.description.length).toBeLessThanOrEqual(1024);
  });

  it('is listed in AGENTS.md and names no single AI tool', () => {
    expect(text('AGENTS.md')).toContain(`\`${name}\``);
    expect(body).not.toMatch(/claude code|cursor|codex/i);
  });

  it('uses only commands the CLI has', () => {
    const used = [...body.matchAll(/pnpm jh ([a-z][a-z-]+)/g)].map((m) => m[1]!);
    for (const command of used) expect(usage).toMatch(new RegExp(`^  ${command}\\b`, 'm'));
  });
});

it('every tool gets the shared rules and the same browser server', () => {
  expect(text('CLAUDE.md')).toContain('@AGENTS.md');
  expect(Buffer.byteLength(text('AGENTS.md'))).toBeLessThan(32 * 1024); // Codex stops reading there
  const server = 'node_modules/@playwright/mcp/cli.js';
  expect(text('.mcp.json')).toContain(server);
  expect(text('.cursor/mcp.json')).toContain(server);
  const codex = parseToml(text('.codex/config.toml'));
  expect(codex).toMatchObject({ mcp_servers: { playwright: { args: [server] } } });
  expect(existsSync(join(root, server))).toBe(true);
});

describe('docs/GUIDE.md', () => {
  const guide = text('docs/GUIDE.md');

  it('names only skills, commands and scripts that exist', () => {
    const scripts = Object.keys(JSON.parse(text('package.json')).scripts);
    for (const [, name] of guide.matchAll(/`[/$]([a-z-]+)`/g)) expect(skills).toContain(name);
    for (const name of skills) expect(guide).toContain(`/${name}\``);
    for (const [, name] of guide.matchAll(/pnpm jh ([a-z-]+)/g)) {
      expect(usage).toMatch(new RegExp(`^  ${name}\\b`, 'm'));
    }
    for (const [, name] of guide.matchAll(/^pnpm (?!jh\b|install\b|--)([a-z:-]+)/gm)) {
      expect(scripts).toContain(name);
    }
  });

  it('gives the same install commands as pnpm jh doctor', () => {
    const setup = text('packages/core/src/setup.ts');
    const commands = [...setup.matchAll(/'((?:winget|brew) install [^']+)'/g)].map((m) => m[1]!);
    expect(commands).toHaveLength(4);
    for (const command of commands) expect(guide).toContain(`\`${command}\``);
  });
});
