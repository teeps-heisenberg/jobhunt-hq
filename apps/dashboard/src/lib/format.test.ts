import { describe, expect, it } from 'vitest';

import { daysUntil, formatDate, param, relativeDay, truncate } from './format.js';

describe('format helpers', () => {
  it('formats dates and tolerates junk', () => {
    expect(formatDate('2026-10-22T08:00:00.000Z')).toBe('22 Oct 2026');
    expect(formatDate('2026-11-01')).toBe('1 Nov 2026');
    expect(formatDate(null)).toBe('');
    expect(formatDate('yesterday')).toBe('yesterday');
  });

  it('counts days until a follow-up', () => {
    const today = new Date('2026-10-22T15:00:00Z');
    expect(daysUntil('2026-10-25', today)).toBe(3);
    expect(daysUntil('2026-10-20', today)).toBe(-2);
    expect(daysUntil(null, today)).toBeNull();
  });

  it('says how far away a day is', () => {
    const today = '2026-10-22';
    expect(relativeDay('2026-10-22', today)).toBe('Today');
    expect(relativeDay('2026-10-23', today)).toBe('Tomorrow');
    expect(relativeDay('2026-10-26', today)).toBe('In 4 days');
    expect(relativeDay('2026-10-21', today)).toBe('1 day late');
    expect(relativeDay('2026-10-12', today)).toBe('10 days late');
  });

  it('truncates', () => {
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('abc', 4)).toBe('abc');
  });

  it('reads string params only', () => {
    expect(param({ a: 'x', b: ['y'], c: '' }, 'a')).toBe('x');
    expect(param({ a: 'x', b: ['y'], c: '' }, 'b')).toBeUndefined();
    expect(param({ a: 'x', b: ['y'], c: '' }, 'c')).toBeUndefined();
  });
});
