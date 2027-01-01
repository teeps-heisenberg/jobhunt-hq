/**
 * The film's soundtrack, synthesised from scratch so nobody owns it but the project. 120 beats a
 * minute: the picture cuts on this grid. Times below match the scenes in stage.html.
 */
import { writeFileSync } from 'node:fs';

const RATE = 44_100;
const LENGTH = 50;
const TAU = Math.PI * 2;
const note = (n) => 440 * 2 ** ((n - 69) / 12);

export function writeScore(path) {
  const left = new Float32Array(RATE * LENGTH);
  const right = new Float32Array(RATE * LENGTH);
  /** Adds `sound(t)` for `length` seconds from `start`; pan is -1 to 1. */
  const add = (start, length, gain, pan, sound) => {
    const from = Math.round(start * RATE);
    const l = gain * Math.sqrt((1 - pan) / 2);
    const r = gain * Math.sqrt((1 + pan) / 2);
    for (let i = 0; i < length * RATE && from + i < left.length; i++) {
      const v = sound(i / RATE);
      left[from + i] += v * l;
      right[from + i] += v * r;
    }
  };
  let seed = 7;
  const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
  const fade = (t, length, attack) => Math.min(1, t / attack) * Math.min(1, (length - t) / 0.15);

  const pluck = (at, n, gain, pan = 0) =>
    add(at, 1.1, gain, pan, (t) => {
      const f = note(n) * TAU * t;
      return (
        Math.min(1, t * 400) *
        Math.exp(-t * 5.5) *
        (Math.sin(f) + 0.35 * Math.sin(2 * f) * Math.exp(-t * 9))
      );
    });
  const pad = (at, length, notes, gain) =>
    notes.forEach((n, i) =>
      [-0.06, 0.06].forEach((detune, side) =>
        add(at, length + 0.3, gain, side ? 0.6 : -0.6, (t) => {
          const f = note(n + detune) * TAU * t;
          const wave = Math.sin(f) + 0.28 * Math.sin(2 * f + i) + 0.1 * Math.sin(3 * f);
          return wave * Math.max(0, fade(t, length + 0.3, 0.35));
        }),
      ),
    );
  const bass = (at, n, gain) =>
    add(at, 0.46, gain, 0, (t) => {
      const f = note(n) * TAU * t;
      return Math.min(1, t * 200) * Math.exp(-t * 4) * (Math.sin(f) + 0.2 * Math.sin(2 * f));
    });
  const kick = (at, gain) =>
    add(
      at,
      0.3,
      gain,
      0,
      (t) => Math.sin(TAU * (46 * t + 9 * (1 - Math.exp(-t * 32)))) * Math.exp(-t * 13),
    );
  const tick = (at, gain, pan = 0) => {
    let last = 0;
    add(at, 0.05, gain, pan, (t) => {
      const n = noise();
      const high = n - last;
      last = n;
      return high * Math.exp(-t * 110);
    });
  };
  /** Paper being put down: a soft thud with a rustle. */
  const paper = (at, gain, pan = 0) => {
    let low = 0;
    add(at, 0.16, gain, pan, (t) => {
      low += (noise() - low) * 0.22;
      return low * Math.exp(-t * 34) * 1.6 + Math.sin(TAU * 150 * t) * Math.exp(-t * 45) * 0.5;
    });
  };
  const sweep = (at, length, gain, rising) => {
    let low = 0;
    add(at, length, gain, 0, (t) => {
      const k = t / length;
      low += (noise() - low) * (0.02 + 0.3 * (rising ? k * k : 1 - k));
      return low * (rising ? k * k : Math.sin(Math.PI * k));
    });
  };
  const hit = (at, gain) => {
    kick(at, gain);
    add(at, 1.4, gain * 0.5, 0, (t) => Math.sin(TAU * 55 * t) * Math.exp(-t * 3));
    paper(at, gain * 0.7);
  };

  // The mess: one hit per question, uneasy fourths, paper everywhere.
  [0, 1, 2].forEach((at, i) => {
    hit(at, 0.5);
    [45, 52, 57].forEach((n) => pluck(at, n + i, 0.12));
  });
  for (let t = 0.1; t < 3; t += 0.085) paper(t + noise() * 0.03, 0.09, noise() * 0.8);
  for (let t = 0; t < 3; t += 0.25) tick(t, 0.05);
  sweep(2.2, 1.1, 0.5, true);

  // Everything lands: warm chords, two seconds each.
  const CHORDS = [
    { root: 33, pad: [57, 60, 64], arp: [69, 72, 76, 81] },
    { root: 29, pad: [53, 57, 60], arp: [65, 69, 72, 77] },
    { root: 36, pad: [55, 60, 64], arp: [67, 72, 76, 79] },
    { root: 31, pad: [55, 59, 62], arp: [67, 71, 74, 79] },
  ];
  hit(3.5, 0.6);
  for (let i = 0; i < 9; i++) paper(3.2 + i * 0.07, 0.16, i / 5 - 0.8);
  pad(3.5, 2.5, CHORDS[2].pad, 0.05);
  for (let bar = 0; bar < 20; bar++) {
    const at = 6 + bar * 2;
    if (at >= 45.5) break;
    const chord = CHORDS[bar % 4];
    const full = at >= 8;
    pad(at, 2, chord.pad, 0.042);
    for (let beat = 0; beat < 4; beat++) {
      if (full) {
        kick(at + beat * 0.5, 0.34);
        bass(at + beat * 0.5 + 0.25, chord.root + 12, 0.2);
        tick(at + beat * 0.5 + 0.25, 0.045, 0.3);
      }
    }
    for (let i = 0; i < 8; i++) {
      if (!full && i % 2) continue;
      const n = chord.arp[[0, 2, 1, 3, 2, 1, 3, 2][i]];
      pluck(at + i * 0.25, n, at >= 27 ? 0.075 : 0.058, i % 2 ? 0.45 : -0.45);
    }
  }

  // What the picture does.
  for (let i = 0; i < 34; i++) tick(6.6 + i * 0.0397, 0.09, 0.1);
  sweep(8.3, 0.7, 0.22, false);
  [9.35, 10.15, 10.95, 11.75].forEach((at, i) => {
    paper(at + 0.12, 0.4, -0.4);
    paper(at + 0.2, 0.3, -0.2);
    pluck(at + 0.12, 84 + [0, 2, 4, 7][i], 0.09, -0.2);
  });
  [15.45, 29.1].forEach((at) => tick(at, 0.35));
  sweep(16, 1.2, 0.14, false);
  [22.1, 46.9].forEach((at) => sweep(at, 0.5, 0.42, false));
  sweep(29.2, 0.6, 0.25, false);
  paper(29.75, 0.5, 0.1);
  pluck(29.75, 88, 0.12);
  for (let t = 33.4; t < 36.6; t += 0.052) tick(t, 0.075, 0.2);
  pluck(37.4, 84, 0.12);
  pluck(37.52, 88, 0.12);
  [33, 39, 40.5, 42, 43.5].forEach((at) => sweep(at - 0.1, 0.35, 0.24, false));
  paper(40, 0.4, 0.3);

  // The logo stacks up, then one chord to end on.
  sweep(44.8, 0.8, 0.3, true);
  for (let i = 0; i < 9; i++) {
    paper(45.95 + i * 0.06, 0.32, i / 6 - 0.8);
    pluck(45.95 + i * 0.06, [60, 64, 67, 72, 76, 79, 84, 88, 91][i], 0.07, i / 6 - 0.8);
  }
  hit(46.5, 0.55);
  pad(46.5, 3.2, [48, 55, 60, 64, 67], 0.045);

  let peak = 0;
  for (let i = 0; i < left.length; i++) {
    left[i] = Math.tanh(left[i] * 1.15);
    right[i] = Math.tanh(right[i] * 1.15);
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const out = Buffer.alloc(44 + left.length * 4);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + left.length * 4, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(2, 22);
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 4, 28);
  out.writeUInt16LE(4, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(left.length * 4, 40);
  for (let i = 0; i < left.length; i++) {
    // A short fade so the end never clicks.
    const end = Math.min(1, (left.length - i) / (RATE * 0.8));
    out.writeInt16LE(Math.round((left[i] / peak) * end * 28_000), 44 + i * 4);
    out.writeInt16LE(Math.round((right[i] / peak) * end * 28_000), 46 + i * 4);
  }
  writeFileSync(path, out);
}
