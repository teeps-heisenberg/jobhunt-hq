import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildVariant, Master } from '@jobhunt-hq/resume';
import { describe, expect, it } from 'vitest';

import {
  applyCheck,
  claims,
  type Draft,
  fitPages,
  isGone,
  parseDraft,
  parsePosting,
  variants,
} from './prepare.js';
import { Rules } from './schema.js';

const root = join(import.meta.dirname, '../../..');
const master = Master.parse(
  JSON.parse(readFileSync(join(root, 'data/examples/master.json'), 'utf8')),
);
const rules = Rules.parse({ locations: {}, experience: { maxYearsBar: 4 }, style: {} });
const draftOf = (reply: object): Draft =>
  parseDraft(JSON.stringify({ coverNote: ['Hello.'], ...reply }), master, rules);

describe('parsePosting', () => {
  it('needs a clear state and drops odd values', () => {
    expect(() => parsePosting('I could not open it')).toThrow('summary of the posting');
    expect(() => parsePosting('{"summary": "x"}')).toThrow();
    expect(parsePosting('{"state": "open", "minYears": "3+"}').minYears).toBeUndefined();
  });
});

describe('parseDraft', () => {
  it("keeps the user's own words unless a bullet names its source", () => {
    const [first] = draftOf({
      bullets: [
        { from: '9.9', text: 'Invented.' },
        { from: '0.0', text: 'Built a scheduling product for 200 clinics.' },
        { from: '0.0', text: 'Twice.' },
      ],
    }).bullets;
    expect(first!.map((b) => b.from)).toEqual(['0.0', '0.1']);
    expect(first![0]!.text).toBe('Built a scheduling product for 200 clinics.');
    expect(first![1]!.text).toBe(master.experience[0]!.bullets[1]);
  });

  it('refuses new numbers, unknown skills and banned phrases', () => {
    const strict = { ...rules, style: { ...rules.style, bannedPhrases: ['passionate'] } };
    const draft = parseDraft(
      JSON.stringify({
        title: 'Passionate engineer',
        skills: { Backend: 'Rust, FastAPI', Nonsense: 'React' },
        bullets: [{ from: '0.0', text: 'Built it for 2000 clinics.' }],
        coverNote: ['Hello.'],
      }),
      master,
      strict,
    );
    expect(draft.title).toBeUndefined();
    expect(draft.skills).toEqual({ Backend: 'FastAPI' });
    expect(draft.bullets[0]![0]!.text).toContain('200 clinics');
  });
});

describe('applyCheck', () => {
  const draft = draftOf({
    title: 'Backend Engineer',
    bullets: [{ from: '0.1', text: 'Shipped an LLM feature.' }],
    whyThisRole: ['Example SaaS'],
  });

  it('treats everything the check left out as not cleared', () => {
    expect(Object.keys(claims(draft, master))).toEqual(['title', 'bullet 0.1', 'cover 1', 'why 1']);
    const reply = { results: [{ id: 'cover 1', unsupported: [] }] };
    const checked = applyCheck(draft, JSON.stringify(reply), master);
    expect(checked.draft.title).toBeUndefined();
    expect(checked.draft.bullets[0]![0]!.text).toBe(master.experience[0]!.bullets[1]);
    expect(checked.draft.whyThisRole).toEqual([]);
    expect(checked.verify).toEqual([]);
  });

  it('is not satisfied by an empty or unrelated answer', () => {
    for (const reply of ['', 'All fine!', '{"results": []}', '{"results": [{"id": "x"}]}']) {
      expect(() => applyCheck(draft, reply, master)).toThrow('claim check');
    }
  });
});

describe('page limit', () => {
  const long = Master.parse({
    ...master,
    experience: master.experience.map((e) => ({ ...e, bullets: [1, 2, 3, 4, 5].map(String) })),
    projects: ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, desc: name })),
  });
  const specs = variants(parseDraft('{"coverNote": ["x"]}', long, rules), long);
  const size = (spec: (typeof specs)[number]) => {
    const { resume } = buildVariant(long, spec);
    return resume.projects.length + resume.experience.flatMap((e) => e.bullets).length;
  };

  it('cuts a little at a time and never empties a section', () => {
    const sizes = specs.map(size);
    expect(sizes[0]).toBe(15);
    expect(sizes).toEqual(sizes.map((_, i) => 15 - i));
    expect(sizes.at(-1)).toBe(5);
  });

  it('keeps as much as fits', async () => {
    const pages = async (spec: (typeof specs)[number]) => (size(spec) > 11 ? 3 : 2);
    expect(size(await fitPages(specs, 2, pages))).toBe(11);
    expect(size(await fitPages(specs, 3, pages))).toBe(15);
    expect(size(await fitPages(specs, 1, pages))).toBe(5);
    expect(await fitPages([specs[0]!], 1, pages)).toBe(specs[0]);
  });
});

describe('isGone', () => {
  const site = (status: number, url = 'https://jobs.example.com/1') =>
    (async () => ({ status, url, body: null })) as unknown as typeof fetch;
  const url = 'https://jobs.example.com/1';

  it('believes only a clear answer', async () => {
    expect(await isGone(url, site(404))).toBe(true);
    expect(await isGone(url, site(410))).toBe(true);
    for (const status of [200, 403, 429, 500]) expect(await isGone(url, site(status))).toBe(false);
    const offline = (async () => Promise.reject(new Error('offline'))) as unknown as typeof fetch;
    expect(await isGone(url, offline)).toBe(false);
    const board = 'https://boards.greenhouse.io/acme?error=true';
    const closed = 'https://boards.greenhouse.io/acme/jobs/111';
    expect(await isGone(closed, site(200, board))).toBe(true);
    expect(await isGone(closed, site(200, 'https://acme.com/careers'))).toBe(true);
    expect(await isGone(closed, site(200, 'https://acme.com/careers?gh_jid=111'))).toBe(false);
    const workable = 'https://apply.workable.com/acme/j/AB12CD34EF/';
    expect(await isGone(workable, site(200, 'https://apply.workable.com/oops'))).toBe(true);
    expect(await isGone(workable, site(200, workable))).toBe(false);
  });

  it('never calls an address on the user own network', async () => {
    for (const host of ['localhost:3000', '192.168.1.1', '[::1]', 'printer.local']) {
      expect(await isGone(`http://${host}/x`, site(404))).toBe(false);
    }
  });
});
