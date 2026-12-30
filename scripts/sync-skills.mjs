#!/usr/bin/env node
/**
 * `pnpm sync:skills`: one source, every tool.
 *
 * Skills and subagents are written once in .claude/. This copies the skills to .agents/skills
 * (read by Codex, Cursor and other tools that follow the Agent Skills layout) and converts the
 * subagents to Codex's TOML format in .codex/agents. Cursor reads .claude/agents directly.
 * `--check` changes nothing and exits 1 when a copy is out of date; a unit test does the same.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { stringify } from 'smol-toml';
import { parse } from 'yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const slash = (path) => path.replaceAll('\\', '/');

/** Splits a Markdown file into its parsed YAML frontmatter and its body. */
export function frontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!match) throw new Error('missing YAML frontmatter');
  return { data: parse(match[1]), body: match[2].trim() };
}

/** Repo-relative path -> content of every generated file. */
export function expectedFiles(base = root) {
  const files = new Map();
  const skills = join(base, '.claude/skills');
  for (const path of walk(skills)) {
    files.set(slash(join('.agents/skills', relative(skills, path))), read(path));
  }
  const agents = join(base, '.claude/agents');
  for (const path of walk(agents)) {
    const { data, body } = frontmatter(read(path));
    const toml = stringify({
      name: data.name,
      description: data.description,
      developer_instructions: body,
    });
    files.set(
      `.codex/agents/${data.name}.toml`,
      `# Generated from .claude/agents/${data.name}.md by pnpm sync:skills. Do not edit.\n${toml.trim()}\n`,
    );
  }
  return files;
}

/** What differs between the generated folders on disk and the source. */
export function drift(base = root) {
  const expected = expectedFiles(base);
  const problems = [];
  for (const [path, content] of expected) {
    const target = join(base, path);
    if (!existsSync(target)) problems.push(`missing: ${path}`);
    else if (read(target) !== content) problems.push(`out of date: ${path}`);
  }
  for (const dir of ['.agents/skills', '.codex/agents']) {
    for (const path of walk(join(base, dir))) {
      const rel = slash(relative(base, path));
      if (!expected.has(rel)) problems.push(`no source: ${rel}`);
    }
  }
  return problems;
}

function sync() {
  for (const dir of ['.agents/skills', '.codex/agents']) {
    rmSync(join(root, dir), { recursive: true, force: true });
  }
  const files = expectedFiles();
  for (const [path, content] of files) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  process.stdout.write(`Wrote ${files.size} files to .agents/skills and .codex/agents\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const problems = drift();
    for (const problem of problems) process.stderr.write(`${problem}\n`);
    if (problems.length) process.stderr.write('Run pnpm sync:skills\n');
    process.exit(problems.length ? 1 : 0);
  }
  sync();
}
