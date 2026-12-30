/**
 * Outreach contacts: people the user messages by hand. The kit stores the drafts and the dates;
 * it never sends anything. The sequence is invite, accepted, first message, two follow-ups, and a
 * reply closes it at any point.
 */
import { z } from 'zod';

import { IsoDate, Slug } from './schema.js';

export const CONTACT_STEPS = [
  'invited',
  'accepted',
  'firstMessage',
  'followUp1',
  'followUp2',
] as const;
export const ContactStep = z.enum([...CONTACT_STEPS, 'replied']);
export type ContactStep = z.infer<typeof ContactStep>;

export const CONTACT_STEP_LABEL: Record<ContactStep, string> = {
  invited: 'Invited',
  accepted: 'Accepted',
  firstMessage: 'First message',
  followUp1: 'Follow-up 1',
  followUp2: 'Follow-up 2',
  replied: 'Replied',
};

/** LinkedIn's limit for an invitation note on a free account. */
export const INVITE_LIMIT = 200;

const NonEmpty = z.string().trim().min(1);
const Day = z.iso.date();
const HttpUrl = z.url({ protocol: /^https?$/ });

/** One row of the JSON file `jh add-contacts` reads, and of the dashboard's form. */
export const ContactInput = z.object({
  name: NonEmpty,
  title: z.string().trim().default(''),
  company: NonEmpty,
  linkedin: HttpUrl.optional(),
  why: z.string().trim().default(''),
  /** What the user should check before writing, e.g. "still at the company?". */
  verify: z.string().trim().default(''),
  invite: z.string().trim().default(''),
  /** Day to send the invite; defaults to today. */
  sendDay: Day.optional(),
});
export type ContactInput = z.infer<typeof ContactInput>;

export const Contact = z.object({
  id: Slug,
  name: NonEmpty,
  title: z.string(),
  company: NonEmpty,
  linkedin: HttpUrl.nullable(),
  why: z.string(),
  verify: z.string(),
  invite: z.string(),
  sendDay: Day,
  /** Step -> the day the user did it. */
  steps: z.partialRecord(ContactStep, Day),
  createdAt: IsoDate,
  updatedAt: IsoDate,
});
export type Contact = z.infer<typeof Contact>;

export type ContactState = 'due' | 'todo' | 'waiting' | 'closed';

export interface ContactProgress {
  /** The step to do next, or null when the sequence is over. */
  next: (typeof CONTACT_STEPS)[number] | null;
  /** When it is due; null while waiting for the other person. */
  dueOn: string | null;
  state: ContactState;
}

export function addDays(day: string, days: number): string {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Days after the invite is accepted, or after the first message, that the next step is due. */
const DELAY = { firstMessage: 1, followUp1: 4, followUp2: 10 } as const;

export function contactProgress(
  contact: Pick<Contact, 'sendDay' | 'steps'>,
  today: string,
): ContactProgress {
  const { steps } = contact;
  const next = steps.replied ? undefined : CONTACT_STEPS.find((step) => !steps[step]);
  if (!next) return { next: null, dueOn: null, state: 'closed' };
  if (next === 'accepted') return { next, dueOn: null, state: 'waiting' };
  if (next === 'invited') {
    return { next, dueOn: contact.sendDay, state: contact.sendDay <= today ? 'due' : 'todo' };
  }
  const from = next === 'firstMessage' ? steps.accepted : steps.firstMessage;
  const dueOn = from ? addDays(from, DELAY[next]) : null;
  return { next, dueOn, state: dueOn && dueOn <= today ? 'due' : 'waiting' };
}
