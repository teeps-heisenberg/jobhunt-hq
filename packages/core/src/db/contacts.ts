/** Repository functions for outreach contacts. */
import { asc, eq } from 'drizzle-orm';

import { Contact, ContactInput, ContactStep } from '../contacts.js';
import { slugify } from '../dedupe.js';
import type { Db } from './client.js';
import { NotFoundError, nowIso } from './repo.js';
import { contacts } from './tables.js';

/** Same profile, or same person at the same company. */
function contactKeys(c: { name: string; company: string; linkedin?: string | null | undefined }) {
  const keys = [`${c.name}|${c.company}`.toLowerCase()];
  if (c.linkedin) {
    const url = new URL(c.linkedin);
    const path = decodeURIComponent(url.pathname).replace(/\/+$/, '');
    keys.push(`${url.hostname.replace(/^www\./, '')}${path}`.toLowerCase());
  }
  return keys;
}

export interface AddContactsResult {
  added: Contact[];
  duplicates: ContactInput[];
}

export function addContacts(db: Db, inputs: ContactInput[], at = nowIso()): AddContactsResult {
  return db.transaction((tx) => {
    const existing = listContacts(tx);
    const ids = new Set(existing.map((c) => c.id));
    const keys = new Set(existing.flatMap(contactKeys));
    const result: AddContactsResult = { added: [], duplicates: [] };
    for (const raw of inputs) {
      const input = ContactInput.parse(raw);
      const own = contactKeys(input);
      if (own.some((key) => keys.has(key))) {
        result.duplicates.push(input);
        continue;
      }
      const base = slugify(`${input.name} ${input.company}`) || 'contact';
      let id = base;
      for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
      const row = Contact.parse({
        ...input,
        id,
        linkedin: input.linkedin ?? null,
        sendDay: input.sendDay ?? at.slice(0, 10),
        steps: {},
        createdAt: at,
        updatedAt: at,
      });
      tx.insert(contacts).values(row).run();
      ids.add(id);
      own.forEach((key) => keys.add(key));
      result.added.push(row);
    }
    return result;
  });
}

export function listContacts(db: Db): Contact[] {
  return db
    .select()
    .from(contacts)
    .orderBy(asc(contacts.sendDay), asc(contacts.company), asc(contacts.name))
    .all()
    .map((row) => Contact.parse(row));
}

export function getContact(db: Db, id: string): Contact | undefined {
  const row = db.select().from(contacts).where(eq(contacts.id, id)).get();
  return row ? Contact.parse(row) : undefined;
}

/** Marks a step done on `day`, or undoes it with null. */
export function setContactStep(
  db: Db,
  id: string,
  step: ContactStep,
  day: string | null,
  at = nowIso(),
): Contact {
  const current = getContact(db, id);
  if (!current) throw new NotFoundError('contact', id);
  const steps = { ...current.steps };
  if (day) steps[ContactStep.parse(step)] = day;
  else delete steps[step];
  const next = Contact.parse({ ...current, steps, updatedAt: at });
  db.update(contacts).set({ steps: next.steps, updatedAt: at }).where(eq(contacts.id, id)).run();
  return next;
}

export function deleteContact(db: Db, id: string): boolean {
  return db.delete(contacts).where(eq(contacts.id, id)).run().changes > 0;
}
