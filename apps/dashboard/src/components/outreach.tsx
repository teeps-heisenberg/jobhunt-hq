'use client';

import type { Contact, ContactProgress, ContactState, ContactStep } from '@jobhunt-hq/core';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { useActionState, useState, useTransition } from 'react';

import { addContact, removeContact, toggleContactStep } from '@/app/actions';
import { Band, Body } from '@/components/page';
import { formatDate, relativeDay } from '@/lib/format';

type Row = Contact & { progress: ContactProgress };
type Step = { key: Exclude<ContactStep, 'replied'>; label: string };

const DO_NEXT: Record<Step['key'], string> = {
  invited: 'Send the invite',
  accepted: 'Wait for them',
  firstMessage: 'Send a first message',
  followUp1: 'Follow up',
  followUp2: 'Follow up again',
};

const FILTERS: Array<[ContactState | '', string]> = [
  ['', 'All contacts'],
  ['due', 'Due now'],
  ['todo', 'Not yet invited'],
  ['waiting', 'Waiting on them'],
  ['closed', 'Replied or finished'],
];

export function Outreach({
  contacts,
  steps,
  today,
  limit,
}: {
  contacts: Row[];
  steps: Step[];
  today: string;
  limit: number;
}) {
  const [filter, setFilter] = useState<ContactState | ''>('');
  const [message, setMessage] = useState('');
  const visible = contacts.filter((c) => !filter || c.progress.state === filter);
  const due = contacts.filter((c) => c.progress.state === 'due').length;

  const copy = async (contact: Row) => {
    try {
      await navigator.clipboard.writeText(contact.invite);
      setMessage(`Copied the invite for ${contact.name}.`);
    } catch {
      setMessage('Your browser blocked copying. Select the text and copy it yourself.');
    }
  };

  return (
    <>
      <Band
        title={due ? `${due} ${due === 1 ? 'message' : 'messages'} to send today` : 'Outreach'}
        aside="You send every message yourself"
      />
      <Body>
        <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px]">
          <section aria-label="Contacts">
            {contacts.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <select
                  value={filter}
                  onChange={(e) => setFilter(e.target.value as ContactState | '')}
                  aria-label="Filter contacts"
                  className="input"
                >
                  {FILTERS.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
                <span role="status" className="text-sm text-muted">
                  {message}
                </span>
              </div>
            )}
            {visible.length === 0 ? (
              <p className="max-w-[52ch] py-3 text-muted">
                {contacts.length === 0
                  ? 'Nobody here yet. Add someone, or ask your AI tool who to contact about a role.'
                  : 'Nobody in this view.'}
              </p>
            ) : (
              <div className="sheet divide-y divide-line">
                {visible.map((c) => (
                  <ContactRow
                    key={c.id}
                    contact={c}
                    steps={steps}
                    today={today}
                    limit={limit}
                    onCopy={() => void copy(c)}
                  />
                ))}
              </div>
            )}
          </section>
          <AddContact limit={limit} />
        </div>
      </Body>
    </>
  );
}

function ContactRow({
  contact: c,
  steps,
  today,
  limit,
  onCopy,
}: {
  contact: Row;
  steps: Step[];
  today: string;
  limit: number;
  onCopy: () => void;
}) {
  const [pending, start] = useTransition();
  const { next, dueOn, state } = c.progress;
  const replied = c.steps.replied;
  const toggle = (step: ContactStep, done: boolean) =>
    start(() => toggleContactStep(c.id, step, done));
  // Only the newest finished step can be undone, so the order always makes sense.
  const lastDone = steps.findLast((s) => c.steps[s.key])?.key;

  return (
    <article
      data-contact={c.id}
      className={`grid gap-3 p-5 transition-opacity ${pending ? 'opacity-60' : ''}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div>
          <h2 className="text-[17px]">{c.name}</h2>
          <p className="text-sm text-muted">{c.title ? `${c.title}, ${c.company}` : c.company}</p>
        </div>
        {dueOn && state !== 'closed' && (
          <span className="text-sm">
            <span className={state === 'due' ? 'marked font-semibold' : 'text-muted'}>
              {DO_NEXT[next!]}, {relativeDay(dueOn, today).toLowerCase()}
            </span>
          </span>
        )}
      </div>
      {(c.why || c.verify) && (
        <p className="max-w-[68ch] text-sm">
          {c.why} {c.verify && <span className="text-muted">Check first: {c.verify}</span>}
        </p>
      )}
      {c.invite && (
        <blockquote className="max-w-[62ch] rounded-lg bg-sunk px-3.5 py-2.5">
          {c.invite}
          <span
            className={`mt-1 block text-[13px] ${c.invite.length > limit ? 'text-bad' : 'text-muted'}`}
          >
            {c.invite.length > limit
              ? `${c.invite.length - limit} characters too long for an invite`
              : `${c.invite.length} of ${limit} characters`}
          </span>
        </blockquote>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {c.invite && (
          <button type="button" className="btn" onClick={onCopy}>
            <Copy size={15} aria-hidden="true" />
            Copy invite
          </button>
        )}
        {c.linkedin && (
          <a href={c.linkedin} target="_blank" rel="noreferrer" className="btn">
            <ExternalLink size={15} aria-hidden="true" />
            Open profile
          </a>
        )}
        <button
          type="button"
          disabled={pending}
          className="btn btn-quiet"
          onClick={() => {
            if (window.confirm(`Remove ${c.name} from your list?`))
              start(() => removeContact(c.id));
          }}
        >
          Remove
        </button>
      </div>
      <div className="flex flex-wrap gap-1">
        {steps.map(({ key, label }) => {
          const done = c.steps[key];
          const isNext = key === next;
          const tone = done
            ? 'bg-accent-soft text-accent'
            : isNext
              ? 'bg-surface text-accent ring-[1.5px] ring-accent ring-inset hover:bg-accent-soft'
              : 'bg-sunk text-muted';
          return (
            <button
              key={key}
              type="button"
              disabled={pending || !(isNext || (key === lastDone && !replied))}
              title={done ? 'Click to undo' : isNext ? 'Click when done' : undefined}
              onClick={() => toggle(key, !done)}
              className={`inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[13px] font-semibold transition-colors disabled:cursor-default ${tone}`}
            >
              {done && <Check size={13} strokeWidth={3} aria-hidden="true" />}
              {done ? `${label} ${formatDate(done).replace(/ \d{4}$/, '')}` : label}
            </button>
          );
        })}
        <button
          type="button"
          disabled={pending}
          title={replied ? 'Click to undo' : undefined}
          onClick={() => toggle('replied', !replied)}
          className={`inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[13px] font-semibold transition-colors ${
            replied ? 'bg-accent text-on-accent' : 'text-muted hover:bg-sunk hover:text-fg'
          }`}
        >
          {replied && <Check size={13} strokeWidth={3} aria-hidden="true" />}
          {replied ? 'They replied' : 'They replied?'}
        </button>
      </div>
    </article>
  );
}

function AddContact({ limit }: { limit: number }) {
  const [error, action, pending] = useActionState(addContact, '');
  const [length, setLength] = useState(0);
  return (
    <section>
      <h2 className="mb-3 text-[17px] lg:mt-1.5">Add a contact</h2>
      <form action={action} onReset={() => setLength(0)} className="grid gap-3">
        <Labelled label="Name">
          <input name="name" required className="input w-full" />
        </Labelled>
        <Labelled label="Company">
          <input name="company" required className="input w-full" />
        </Labelled>
        <Labelled label="Job title">
          <input name="title" className="input w-full" />
        </Labelled>
        <Labelled label="Profile link">
          <input name="linkedin" type="url" placeholder="https://" className="input w-full" />
        </Labelled>
        <Labelled label="Send the invite on">
          <input name="sendDay" type="date" className="input w-full" />
        </Labelled>
        <Labelled label={length ? `Invite, ${length} of ${limit} characters` : 'Invite'}>
          <textarea
            name="invite"
            rows={4}
            onChange={(e) => setLength(e.target.value.length)}
            className="input w-full"
          />
        </Labelled>
        <button type="submit" disabled={pending} className="btn btn-primary justify-self-start">
          {pending ? 'Adding' : 'Add contact'}
        </button>
        <span role="alert" className="text-sm text-bad">
          {error}
        </span>
      </form>
    </section>
  );
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}
