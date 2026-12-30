import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ContactInput, contactProgress } from '../contacts.js';
import { IN_MEMORY, openDb, type Tracker } from './client.js';
import {
  addContacts,
  deleteContact,
  getContact,
  listContacts,
  setContactStep,
} from './contacts.js';
import { NotFoundError } from './repo.js';

const T0 = '2026-10-22T08:00:00.000Z';
const jo = ContactInput.parse({
  name: 'Jo Park',
  title: 'Engineering Manager',
  company: 'Acme',
  linkedin: 'https://www.linkedin.com/in/jo-park/',
  invite: 'Hi Jo',
});

let tracker: Tracker;
beforeEach(() => {
  tracker = openDb({ path: IN_MEMORY });
});
afterEach(() => tracker.close());

describe('contacts repository', () => {
  it('adds contacts and skips people already listed', () => {
    const first = addContacts(tracker.db, [jo], T0);
    expect(first.added[0]).toMatchObject({ id: 'jo-park-acme', sendDay: '2026-10-22', steps: {} });

    const again = addContacts(
      tracker.db,
      [
        { ...jo, name: 'Joanna Park', linkedin: 'https://linkedin.com/in/Jo-Park' },
        ContactInput.parse({ name: 'JO PARK', company: 'acme' }),
        ContactInput.parse({ name: 'Jo Park', company: 'Globex' }),
      ],
      T0,
    );
    expect(again.duplicates).toHaveLength(2);
    expect(listContacts(tracker.db).map((c) => c.id)).toEqual(['jo-park-acme', 'jo-park-globex']);
  });

  it('gives two different people with the same slug different ids', () => {
    addContacts(tracker.db, [jo, { ...jo, name: 'Jo. Park', linkedin: undefined }], T0);
    expect(
      listContacts(tracker.db)
        .map((c) => c.id)
        .sort(),
    ).toEqual(['jo-park-acme', 'jo-park-acme-2']);
  });

  it('records and undoes steps, and deletes', () => {
    addContacts(tracker.db, [jo], T0);
    expect(setContactStep(tracker.db, 'jo-park-acme', 'invited', '2026-10-22').steps).toEqual({
      invited: '2026-10-22',
    });
    setContactStep(tracker.db, 'jo-park-acme', 'invited', null);
    expect(getContact(tracker.db, 'jo-park-acme')?.steps).toEqual({});
    expect(() => setContactStep(tracker.db, 'nobody', 'invited', '2026-10-22')).toThrow(
      NotFoundError,
    );
    expect(deleteContact(tracker.db, 'jo-park-acme')).toBe(true);
    expect(deleteContact(tracker.db, 'jo-park-acme')).toBe(false);
  });

  it('refuses links that are not web pages', () => {
    expect(ContactInput.safeParse({ ...jo, linkedin: 'javascript:alert(1)' }).success).toBe(false);
  });
});

describe('contactProgress', () => {
  const today = '2026-10-22';
  it.each([
    ['invite due', '2026-10-22', {}, 'invited', '2026-10-22', 'due'],
    ['invite later', '2026-10-25', {}, 'invited', '2026-10-25', 'todo'],
    ['waiting for them', today, { invited: today }, 'accepted', null, 'waiting'],
    [
      'message the day after acceptance',
      today,
      { invited: '2026-10-20', accepted: '2026-10-21' },
      'firstMessage',
      '2026-10-22',
      'due',
    ],
    [
      'follow up four days after the message',
      today,
      { invited: '2026-10-18', accepted: '2026-10-19', firstMessage: '2026-10-20' },
      'followUp1',
      '2026-10-24',
      'waiting',
    ],
    ['a reply closes it', today, { invited: today, replied: today }, null, null, 'closed'],
  ] as const)('%s', (_name, sendDay, steps, next, dueOn, state) => {
    expect(contactProgress({ sendDay, steps }, today)).toEqual({ next, dueOn, state });
  });
});
