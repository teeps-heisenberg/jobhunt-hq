'use server';

import { join } from 'node:path';

import {
  addContacts,
  addDays,
  addNote,
  ContactInput,
  ContactStep,
  deleteContact,
  getJob,
  JobStatus,
  loadRules,
  setContactStep,
  setStatus,
  updateJob,
} from '@jobhunt-hq/core';
import { revalidatePath } from 'next/cache';

import { getTracker, repoRoot } from '@/lib/db';

const revalidate = () => revalidatePath('/', 'layout');
const today = () => new Date().toISOString().slice(0, 10);

function followUpDays(): number {
  try {
    return loadRules(join(repoRoot(), 'config', 'rules.yaml')).followUpDays;
  } catch {
    return 10; // no rules.yaml yet, as in the demo
  }
}

export async function moveJob(id: string, status: string, note?: string): Promise<void> {
  const parsed = JobStatus.parse(status);
  const { db } = getTracker();
  const current = getJob(db, id);
  // Same rule as `jh set-status`: applying schedules the follow-up.
  const schedule = parsed === 'Applied' && current && !current.followUpAt;
  setStatus(db, id, parsed, {
    ...(note ? { note } : {}),
    ...(schedule ? { followUpAt: addDays(today(), followUpDays()) } : {}),
  });
  revalidate();
}

export async function moveJobForm(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '');
  const note = String(formData.get('note') ?? '').trim();
  await moveJob(id, status, note || undefined);
}

export async function addNoteForm(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const text = String(formData.get('text') ?? '').trim();
  if (!id || !text) return;
  addNote(getTracker().db, id, text);
  revalidate();
}

export async function setFollowUpForm(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const date = String(formData.get('followUpAt') ?? '').trim();
  if (!id) return;
  updateJob(getTracker().db, id, { followUpAt: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null });
  revalidate();
}

export async function toggleContactStep(id: string, step: string, done: boolean): Promise<void> {
  setContactStep(getTracker().db, id, ContactStep.parse(step), done ? today() : null);
  revalidate();
}

/** Returns a message for the user when the contact was not added. */
export async function addContact(_previous: string, formData: FormData): Promise<string> {
  const field = (name: string) => String(formData.get(name) ?? '').trim();
  const parsed = ContactInput.safeParse({
    name: field('name'),
    title: field('title'),
    company: field('company'),
    linkedin: field('linkedin') || undefined,
    invite: field('invite'),
    sendDay: field('sendDay') || undefined,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return issue?.path[0] === 'linkedin'
      ? 'The profile link must be a full address starting with https://'
      : 'Enter at least a name and a company.';
  }
  const { duplicates } = addContacts(getTracker().db, [parsed.data]);
  if (duplicates.length) return `${parsed.data.name} is already on your list.`;
  revalidate();
  return '';
}

export async function removeContact(id: string): Promise<void> {
  deleteContact(getTracker().db, id);
  revalidate();
}
