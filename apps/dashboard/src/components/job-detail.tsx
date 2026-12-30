import type { Event, Job } from '@jobhunt-hq/core';
import { Download, ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';

import { addNoteForm, setFollowUpForm } from '@/app/actions';
import { Score } from '@/components/score';
import { StageTrack } from '@/components/stage-track';
import { formatDate, relativeDay } from '@/lib/format';
import { fileHref, isDue, type JobFile } from '@/lib/tracker-view';

export interface JobDetailProps {
  job: Job;
  files: JobFile[];
  verify: string[];
  events: Event[];
  today: string;
  heading?: 'h1' | 'h2';
}

/** Everything about one job. Used beside the list, and as its own page. */
export function JobDetail({ job, files, verify, events, today, heading = 'h2' }: JobDetailProps) {
  const Heading = heading;
  const cv = files.find((f) => f.kind === 'cv_pdf' || f.kind === 'cv_docx');
  const rest = files.filter((f) => f !== cv);
  const due = isDue(job, today);

  return (
    <article className="grid gap-7 p-5 sm:p-7" data-detail={job.id}>
      <header className="grid gap-5">
        <div className="flex items-start gap-5">
          <div className="min-w-0 grow">
            <Heading className="text-[26px] leading-[1.15]">{job.role}</Heading>
            <p className="mt-1.5 text-muted">
              <strong className="font-semibold text-fg">{job.company}</strong>, {job.location}
              {job.salaryText && <>, {job.salaryText}</>}
            </p>
          </div>
          <Score value={job.score} large />
        </div>
        <div className="flex flex-wrap gap-2">
          {cv && (
            <a href={fileHref(job.id, cv.id, true)} download className="btn btn-primary">
              <Download size={16} aria-hidden="true" />
              Download tailored CV
            </a>
          )}
          <a href={job.applyUrl ?? job.url} target="_blank" rel="noreferrer" className="btn">
            <ExternalLink size={16} aria-hidden="true" />
            Open the posting
          </a>
          {rest.map((f) => (
            <a
              key={f.id}
              href={fileHref(job.id, f.id)}
              target="_blank"
              rel="noreferrer"
              className="btn"
            >
              {f.label}
            </a>
          ))}
        </div>
        <StageTrack id={job.id} status={job.status} />
      </header>

      {verify.length > 0 && (
        <Block title="Check these before you send it">
          <p className="mb-2.5 text-sm text-muted">
            This wording is new. It is not in your master CV.
          </p>
          <ul className="grid gap-2">
            {verify.map((item) => {
              const [where, ...text] = item.split(': ');
              return (
                <li key={`${job.id} ${item}`} className="max-w-[68ch] leading-relaxed">
                  <span className="marked marked-stroke">{text.join(': ') || item}</span>
                  {text.length > 0 && <span className="ml-2 text-sm text-muted">{where}</span>}
                </li>
              );
            })}
          </ul>
        </Block>
      )}

      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        <Block title="Why it fits">
          {job.why || <Muted>Not written yet. Ask your AI tool to score it.</Muted>}
        </Block>
        <Block title="The gap">{job.gaps || <Muted>None noted.</Muted>}</Block>
        <Block title="Visa">{job.visaNote || <Muted>The posting does not say.</Muted>}</Block>
        <Block title="Dates">
          <ul>
            {job.postedAt && <li>Posted {formatDate(job.postedAt)}</li>}
            <li>Found {formatDate(job.foundAt)}</li>
            {job.appliedAt && <li>Applied {formatDate(job.appliedAt)}</li>}
          </ul>
        </Block>
      </div>

      <div className="grid gap-x-8 gap-y-6 border-t border-line pt-6 sm:grid-cols-2">
        <Block title="Follow up">
          <p className="mb-2.5">
            {job.followUpAt ? (
              <span className={due ? 'marked font-semibold' : ''}>
                {relativeDay(job.followUpAt, today)}, {formatDate(job.followUpAt)}
              </span>
            ) : (
              <Muted>No date set.</Muted>
            )}
          </p>
          <form action={setFollowUpForm} className="flex flex-wrap gap-2">
            <input type="hidden" name="id" value={job.id} />
            <input
              key={`${job.id}-${job.followUpAt}`}
              name="followUpAt"
              type="date"
              aria-label="Follow-up date"
              defaultValue={job.followUpAt?.slice(0, 10) ?? ''}
              className="input"
            />
            <button type="submit" className="btn">
              Save date
            </button>
          </form>
        </Block>
        <Block title="Notes">
          <form action={addNoteForm} key={job.id} className="flex items-start gap-2">
            <input type="hidden" name="id" value={job.id} />
            <textarea
              name="text"
              rows={1}
              required
              aria-label="New note"
              placeholder="What did they say?"
              className="input field-sizing-content min-w-0 grow"
            />
            <button type="submit" className="btn">
              Add note
            </button>
          </form>
        </Block>
      </div>

      {events.length > 0 && (
        <Block title="History">
          <ol className="grid gap-1.5 text-sm">
            {events.map((e) => (
              <li key={e.id} className="grid grid-cols-[92px_1fr] gap-3">
                <span className="text-muted">{formatDate(e.at)}</span>
                <span>
                  <EventText event={e} />
                </span>
              </li>
            ))}
          </ol>
        </Block>
      )}
    </article>
  );
}

function EventText({ event }: { event: Event }) {
  const note = event.payload['note'] ? String(event.payload['note']) : '';
  if (event.type === 'note') return note;
  if (event.type === 'follow_up_sent') {
    return `Follow-up sent by ${String(event.payload['channel'] ?? 'you')}${note ? `. ${note}` : ''}`;
  }
  return (
    <>
      Moved to <strong className="font-semibold">{String(event.payload['to'])}</strong>
      {note && `. ${note}`}
    </>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[15px]">{title}</h3>
      <div className="max-w-[68ch]">{children}</div>
    </section>
  );
}

function Muted({ children }: { children: ReactNode }) {
  return <span className="text-muted">{children}</span>;
}
