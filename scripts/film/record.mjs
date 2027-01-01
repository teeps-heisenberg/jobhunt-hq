#!/usr/bin/env node
/**
 * `pnpm record:demo`: renders the demo film from the real dashboard, on fictional data.
 *
 * Time is stepped by hand, so every frame is exact however slow the machine is: the page clock
 * advances one frame, the set in stage.html draws itself for that moment, CSS animations are moved
 * to match, and one screenshot goes to ffmpeg. Actions (adding jobs through the CLI, clicks, a
 * drag) really happen in the app, between frames. The form is the local fixture from tests/apply,
 * and the film is thrown away if that form reports a click on Submit or on consent.
 *
 * Writes output/video/jobhunt-hq-demo.mp4. Needs ffmpeg on PATH or FFMPEG=<path>.
 *   --docs        also refresh the GIF, the small video and the screenshots in docs/images
 *   --draft       10 frames a second, to check a change quickly
 *   --skip-build  reuse the last dashboard build
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildApplyPlan, loadProfile, loadRules, matchField } from '@jobhunt-hq/core';
import { chromium } from '@playwright/test';

import { seeder } from '../lib/seed.mjs';
import { writeScore } from './score.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = new Set(process.argv.slice(2));
const FPS = args.has('--draft') ? 10 : 60;
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
const outDir = join(root, 'output/video');
const mp4 = join(outDir, args.has('--draft') ? 'draft.mp4' : 'jobhunt-hq-demo.mp4');
const music = join(outDir, 'music.wav');
const born = Date.now();
const log = (line) =>
  process.stdout.write(`${((Date.now() - born) / 1000).toFixed(1).padStart(6)}  ${line}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Jobs that arrive while the camera watches, in four drops. */
const ARRIVALS = [
  ['Kestrel Maps', 'Quillhouse', 'Umbrella Analytics'],
  ['Juniper Learning', 'Northwind Studio'],
  ['Lumen Legal', 'Orchard Robotics', 'Pinecrest Clinics'],
  ['Initech', 'Marigold Bank'],
];
const SCREENSHOTS = { jobs: '/', outreach: '/outreach', board: '/board', help: '/help' };
const STAR = 'juniper-learning-solutions-engineer-eu';

/** Arrivals that come with a CV, as after a daily run. */
const WITH_CV = {
  'Juniper Learning': STAR,
  'Umbrella Analytics': 'umbrella-analytics-solutions-engineer-worldwide',
  Initech: 'initech-forward-deployed-engineer-london',
};

/** Fails loudly instead of waiting for ever, and says what it was waiting for. */
const within = (ms, what, promise) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took over ${ms / 1000}s`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};

async function startServer(db) {
  const next = join(root, 'apps/dashboard/node_modules/next/dist/bin/next');
  const child = spawn(
    process.execPath,
    [next, 'start', '--hostname', 'localhost', '--port', String(PORT)],
    {
      cwd: join(root, 'apps/dashboard'),
      env: { ...process.env, JH_DB: db, NODE_ENV: 'production' },
      stdio: 'ignore',
    },
  );
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(BASE)).ok) return child;
    } catch {
      // not up yet
    }
    await sleep(250);
  }
  child.kill();
  throw new Error(`the dashboard did not start on ${BASE}`);
}

const FORM_CSS = `
  body{margin:0;background:#f2f5f3;font:16px SG,sans-serif;color:#10201a}
  @font-face{font-family:SG;src:url(/__film/font.woff2);font-weight:400 900}
  h1{max-width:700px;margin:50px auto 18px;font-size:34px;letter-spacing:-.02em}
  form{max-width:700px;margin:0 auto;box-sizing:border-box}
  label{display:block;font-weight:600;margin:16px 0 6px}
  input:not([type=checkbox]):not([type=file]),textarea{width:100%;box-sizing:border-box;font:16px SG;padding:11px 13px;border:1.5px solid #d3dcd7;border-radius:9px;background:#fff;color:#10201a}
  textarea{min-height:92px;resize:none}
  .now{border-color:#0a6a4a!important;box-shadow:0 0 0 4px #d9efe5}
  button{margin-top:22px;font:700 19px SG;padding:14px 28px;border:0;border-radius:10px;background:#0a6a4a;color:#fff}
  .yours{display:inline-block;margin-left:18px;font-weight:750;font-size:22px;color:#2f2700;background:linear-gradient(transparent 8%,#ffe24a 8% 92%,transparent 92%) no-repeat;padding:2px 9px;border-radius:5px;background-size:0% 100%}
`;

/** Which fixture fields the kit would fill, by the same rules as apply-assist. */
function formPlan(configDir) {
  return buildApplyPlan({
    job: {
      id: STAR,
      company: 'Juniper Learning',
      role: 'Solutions Engineer',
      location: 'Remote - EU',
      region: 'EU',
      remote: true,
      url: `${BASE}/`,
      applyUrl: null,
    },
    profile: loadProfile(join(configDir, 'profile.yaml')),
    rules: loadRules(join(configDir, 'rules.yaml')),
    coverNote: [
      'I build TypeScript products end to end, most recently scheduling for 200 clinics.',
    ],
  });
}

/** What the README shows: a GIF, the same film with sound, and one screenshot per page. */
async function refreshDocs(browser) {
  const images = join(root, 'docs/images');
  const page = await browser.newPage({
    viewport: { width: 1360, height: 860 },
    deviceScaleFactor: 1.5,
    colorScheme: 'light',
  });
  for (const [name, path] of Object.entries(SCREENSHOTS)) {
    await page.goto(`${BASE}${path}`);
    await sleep(1500);
    await page.screenshot({ path: join(images, `dashboard-${name}.png`) });
  }
  const palette =
    'fps=7,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=48:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';
  const gif = join(images, 'demo.gif');
  // prettier-ignore
  const made = [
    [gif, ['-an', '-vf', palette, '-loop', '0']],
    [join(images, 'demo.mp4'), ['-vf', 'fps=30,scale=1280:-2', '-c:v', 'libx264', '-preset', 'slow', '-crf', '25', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart']],
  ];
  for (const [file, options] of made) {
    const input = ['-y', '-hide_banner', '-loglevel', 'error', '-i', mp4];
    const { status } = spawnSync(ffmpeg, [...input, ...options, file], { stdio: 'inherit' });
    if (status !== 0) throw new Error(`${file} could not be made`);
    log(`Wrote ${file} (${(statSync(file).size / 1e6).toFixed(1)} MB)`);
  }
}

async function main() {
  if (!args.has('--skip-build')) {
    log('Building the dashboard...');
    const built = spawnSync('pnpm', ['build'], {
      cwd: root,
      stdio: 'ignore',
      shell: process.platform === 'win32',
    });
    if (built.status !== 0) throw new Error('pnpm build failed');
  }
  log('Seeding fictional data...');
  const dir = join(root, 'data/film');
  rmSync(dir, { recursive: true, force: true });
  const { db, configDir, batch, seed, exampleJobs, writeScout } = seeder(root, dir);
  const later = new Set(ARRIVALS.flat());
  seed({ only: (job) => !later.has(job.company) });
  const all = exampleJobs().jobs;
  const variant = writeScout('variant.json', {
    title: 'Solutions Engineer | TypeScript, REST, SQL',
    summary: 'Engineer who turns customer problems into shipped products, from demo to production.',
  });

  log('Starting the dashboard...');
  const server = await startServer(db);
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb'] });
  let encoder;
  try {
    const page = await (
      await browser.newContext({ viewport: { width: 1920, height: 1080 }, colorScheme: 'light' })
    ).newPage();
    // Without this browser feature the app's animation library runs on the page clock instead.
    await page.addInitScript(() => delete Element.prototype.animate);
    const file = (path) => readFileSync(join(root, path));
    const font = 'apps/dashboard/node_modules/@fontsource-variable/schibsted-grotesk/files';
    const fixture = file('tests/apply/fixtures/greenhouse.html').toString();
    await page.route('**/__film/**', (route) => {
      const name = route.request().url().split('/__film/')[1];
      if (name === 'font.woff2') {
        const body = file(`${font}/schibsted-grotesk-latin-wght-normal.woff2`);
        return route.fulfill({ contentType: 'font/woff2', body });
      }
      const html =
        name === 'form'
          ? fixture.replace('</head>', `<style>${FORM_CSS}</style></head>`)
          : file('scripts/film/stage.html').toString();
      return route.fulfill({ contentType: 'text/html', body: html });
    });
    log('Setting the stage...');
    await page.clock.install();
    await page.goto(`${BASE}/__film/stage`);
    await page.evaluate(() => {
      document.getElementById('app').src = '/';
      document.getElementById('form').src = '/__film/form';
    });
    const frame = (match) => page.frames().find((f) => match(new URL(f.url()).pathname));
    const isForm = (path) => path === '/__film/form';
    const isApp = (path) => !path.startsWith('/__film') && path !== 'blank';
    await page.waitForFunction(
      () =>
        document.getElementById('app').contentDocument?.querySelector('[data-sheet]') &&
        document.getElementById('form').contentDocument?.querySelector('button'),
    );
    await page.evaluate(async () => {
      await document.fonts.ready;
      for (const id of ['app', 'form']) {
        await document.getElementById(id).contentDocument.fonts.ready;
      }
    });
    await sleep(800); // let React attach its handlers
    await page.clock.pauseAt(Date.now() + 5000);
    log('Rendering...');

    // ---- helpers that act on the real app ------------------------------------------------------
    const el = (which, selector, t) =>
      page.evaluate(
        ([which, selector, t]) =>
          window.film.locate(
            which,
            document.getElementById(which).contentDocument.querySelector(selector),
            t,
          ),
        [which, selector, t],
      );
    let at = [1500, 1000];
    const point = async (t, d, to, stay = 0.8) => {
      await page.evaluate((leg) => window.film.pointer.path.push(leg), {
        t,
        d,
        from: at,
        to,
        stay,
      });
      at = to;
    };
    const press = async (t, which, selector) => {
      await page.evaluate(([t, x, y]) => window.film.pointer.clicks.push({ t, x, y }), [t, ...at]);
      await frame(which === 'app' ? isApp : isForm)
        .locator(selector)
        .first()
        .evaluate((node) => node.click());
    };
    /** Lets the app finish talking to the server while film time stands still. */
    const until = async (check, arg) => {
      for (let i = 0; i < 200; i++) {
        if (await page.evaluate(check, arg)) return;
        await sleep(25);
      }
      throw new Error(`the app never reached: ${check}`);
    };
    const show = async (path, ready) => {
      await page.evaluate((path) => {
        document.getElementById('app').contentWindow.location.replace(path);
      }, path);
      await until(
        ([path, ready]) => {
          const w = document.getElementById('app').contentWindow;
          return w.location.pathname === path && !!w.document.querySelector(ready);
        },
        [path, ready],
      );
      await sleep(500);
    };

    // ---- the form, typed as a function of time -------------------------------------------------
    const plan = formPlan(configDir);
    const typed = await frame(isForm).evaluate(() =>
      [...document.querySelectorAll('input, textarea')]
        .filter((n) => !['file', 'checkbox'].includes(n.type) && n.id !== 'dob')
        .map((n) => ({
          id: n.id,
          label: document.querySelector(`label[for="${n.id}"]`)?.textContent ?? '',
        })),
    );
    let start = 33.35;
    for (const field of typed) {
      field.value = matchField(`${field.label} | ${field.id}`, plan.fields)?.value ?? '';
      field.from = start;
      field.to = start + 0.12 + Math.min(0.45, field.value.length * 0.016);
      start = field.to + 0.06;
    }
    await frame(isForm).evaluate(() => {
      const tag = document.createElement('span');
      tag.className = 'yours';
      tag.textContent = 'This one is yours';
      document.querySelector('button').after(tag);
    });
    const drawForm = (t) =>
      page.evaluate(
        ([typed, t]) => {
          const doc = document.getElementById('form').contentDocument;
          for (const f of typed) {
            const node = doc.getElementById(f.id);
            const k = Math.min(1, Math.max(0, (t - f.from) / (f.to - f.from)));
            node.value = f.value.slice(0, Math.round(k * f.value.length));
            node.classList.toggle('now', t >= f.from && t < f.to + 0.06);
          }
          const k = Math.min(1, Math.max(0, (t - 37.3) / 0.4));
          const tag = doc.querySelector('.yours');
          tag.style.opacity = k > 0 ? 1 : 0;
          tag.style.backgroundSize = `${k * 100}% 100%`;
        },
        [typed, t],
      );

    // ---- what happens when ---------------------------------------------------------------------
    const drop = (companies) => async () => {
      const jobs = all.filter((j) => companies.includes(j.company));
      const name = `arrivals-${companies[0].split(' ')[0].toLowerCase()}.json`;
      const commands = [
        ['add-jobs', writeScout(name, { jobs }), '--no-link-check', '--focus', 'full stack'],
      ];
      for (const [company, id] of Object.entries(WITH_CV)) {
        if (companies.includes(company)) {
          commands.push(['tailor', id, '--variant', variant, '--no-pdf']);
        }
      }
      const before = await page.evaluate(
        () =>
          document.getElementById('app').contentDocument.querySelectorAll('[data-sheet]').length,
      );
      batch(commands);
      await page.evaluate(() => {
        document.getElementById('app').contentDocument.dispatchEvent(new Event('visibilitychange'));
      });
      await until(
        (n) =>
          document.getElementById('app').contentDocument.querySelectorAll('[data-sheet]').length ===
          n,
        before + jobs.length,
      );
    };
    const row = `[data-job="${STAR}"] a`;
    const appliedButton = `[data-detail="${STAR}"] li:nth-child(3) button`;
    const card = '[data-stage="Shortlisted"] article';
    const events = [
      [9.3, drop(ARRIVALS[0])],
      [10.1, drop(ARRIVALS[1])],
      [10.9, drop(ARRIVALS[2])],
      [11.7, drop(ARRIVALS[3])],
      [14.5, async (t) => point(t, 0.8, await el('app', row, 15.5), 0.8)],
      [
        15.45,
        async (t) => {
          await press(t, 'app', row);
          await until(
            (id) =>
              !!document
                .getElementById('app')
                .contentDocument.querySelector(`[data-detail="${id}"] .marked`),
            STAR,
          );
          // The stroke is drawn when the camera gets there, not while it is off screen.
          await page.evaluate(() => {
            const d = document.getElementById('app').contentDocument;
            d.head.insertAdjacentHTML(
              'beforeend',
              '<style id="hold">.marked-stroke{animation-play-state:paused!important;animation-name:none!important;background-size:0% 100%!important}</style>',
            );
          });
        },
      ],
      [
        22,
        () =>
          page.evaluate(() => {
            document.getElementById('app').contentDocument.getElementById('hold').remove();
          }),
      ],
      [28, async (t) => point(t, 0.9, await el('app', appliedButton, 29), 0.45)],
      [
        29.1,
        async (t) => {
          await press(t, 'app', appliedButton);
          await until((id) => {
            const d = document.getElementById('app').contentDocument;
            return !!d.querySelector(`[data-job="${id}"]`)?.textContent.includes('Applied');
          }, STAR);
        },
      ],
      [
        36.9,
        async (t) => {
          const [x, y] = await el('form', 'button', 38);
          await point(t, 0.9, [x + 40, y + 78], 1.2);
        },
      ],
      [39, () => show('/board', '[data-stage] article')],
      [
        39.02,
        async (t) => {
          at = await el('app', card, t);
          await point(t, 0.05, at, 0.4);
          await point(
            t + 0.35,
            0.55,
            await el('app', '[data-stage="Interview"] article', t + 0.9),
            0.5,
          );
        },
      ],
      [
        39.8,
        async () => {
          await page.evaluate((card) => {
            const w = document.getElementById('app').contentWindow;
            const d = w.document;
            const data = new w.DataTransfer();
            const fire = (node, type) =>
              node.dispatchEvent(
                new w.DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }),
              );
            const to = d.querySelector('[data-stage="Interview"]');
            fire(d.querySelector(card), 'dragstart');
            window.finishDrag = () => {
              fire(to, 'dragover');
              fire(to, 'drop');
            };
          }, card);
          await sleep(60);
          await page.evaluate(() => window.finishDrag());
          await sleep(250);
        },
      ],
      [40.5, () => show('/outreach', '[data-contact]')],
      [42, () => show('/stats', 'table')],
      [43.5, () => show('/help', '.guide h2')],
    ];

    // ---- roll ----------------------------------------------------------------------------------
    mkdirSync(outDir, { recursive: true });
    writeScore(music);
    const sound = ['-i', music, '-c:a', 'aac', '-b:a', '192k', '-shortest'];
    encoder = spawn(
      ffmpeg,
      // prettier-ignore
      ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', ...sound,
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-movflags', '+faststart', mp4],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    );
    const closed = new Promise((done) => encoder.on('close', done));
    const cdp = await page.context().newCDPSession(page);
    const length = await page.evaluate(() => window.film.length);
    const step = 1000 / FPS;
    const from = Date.now();
    let next = 0;
    for (let n = 0; n < length * FPS; n++) {
      const t = n / FPS;
      while (next < events.length && events[next][0] <= t) {
        const [start, act] = events[next++];
        await within(30_000, `the scene at ${start}s`, act(t));
      }
      await page.clock.runFor(step);
      if (t >= 33 && t < 39) await drawForm(t);
      await page.evaluate(
        ([t, step]) => {
          window.film.render(t);
          for (const id of ['app', 'form']) {
            for (const a of document.getElementById(id).contentDocument.getAnimations()) {
              if (!a.filmed) {
                a.pause();
                a.filmed = true;
                continue;
              }
              const end = a.effect?.getComputedTiming().endTime ?? 0;
              const now = Number(a.currentTime ?? 0) + step;
              if (now >= end) a.finish();
              else a.currentTime = now;
            }
          }
        },
        [t, step],
      );
      const shot = cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 96 });
      const { data } = await within(15_000, `the frame at ${t}s`, shot);
      if (!encoder.stdin.write(Buffer.from(data, 'base64'))) {
        await new Promise((r) => encoder.stdin.once('drain', r));
      }
      if (n % (FPS * 4) === 0 && n) log(`  ${t}s of ${length}s`);
    }
    const clicked = await frame(isForm).evaluate(() =>
      Boolean(window.__submitClicked || window.__submitted || window.__consentClicked),
    );
    if (clicked) throw new Error('the form reports a click on Submit or consent: not keeping this');
    encoder.stdin.end();
    if ((await closed) !== 0) throw new Error('ffmpeg failed (is it on PATH, or FFMPEG set?)');
    log(
      `Rendered in ${Math.round((Date.now() - from) / 1000)}s: ${mp4} (${(statSync(mp4).size / 1e6).toFixed(1)} MB)`,
    );
    if (args.has('--docs')) await refreshDocs(browser);
  } finally {
    encoder?.stdin.destroy();
    await browser.close();
    server.kill();
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exit(1);
});
