'use client';

import type { JobStatus } from '@jobhunt-hq/core';
import { Download, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useOptimistic, useState, useTransition } from 'react';

import { StatusBadge } from '@/components/badges';
import { Band, Body } from '@/components/page';
import { Pipeline } from '@/components/pipeline';
import { Score } from '@/components/score';
import { relativeDay } from '@/lib/format';
import {
  cvOf,
  fileHref,
  filterJobs,
  headline,
  isDue,
  readyToSend,
  type SortKey,
  type TrackerFilter,
  type TrackerJob,
} from '@/lib/tracker-view';

export function Tracker({
  jobs,
  statuses,
  today,
  selectedId,
  aside,
  detail,
}: {
  jobs: TrackerJob[];
  statuses: readonly JobStatus[];
  today: string;
  selectedId: string;
  aside: string;
  /** The selected job, rendered on the server. */
  detail: ReactNode;
}) {
  const router = useRouter();
  const [loading, start] = useTransition();
  const [selected, setSelected] = useOptimistic(selectedId);
  const [filter, setFilter] = useState<TrackerFilter>({
    status: '',
    region: '',
    query: '',
    sort: 'needsYou',
  });
  const [message, setMessage] = useState('');
  const patch = (next: Partial<TrackerFilter>) => setFilter((f) => ({ ...f, ...next }));

  const regions = [...new Set(jobs.flatMap((j) => (j.region ? [j.region] : [])))].sort();
  const visible = filterJobs(jobs, filter, today);
  const ready = readyToSend(jobs);

  /** Beside the list on a wide screen; its own page on a phone or in a new tab. */
  const open = (event: React.MouseEvent, id: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    if (!window.matchMedia('(min-width: 1024px)').matches) return;
    event.preventDefault();
    start(() => {
      setSelected(id);
      router.replace(`/?job=${encodeURIComponent(id)}`, { scroll: false });
    });
  };

  const downloadAll = async () => {
    for (const job of ready) {
      const link = document.createElement('a');
      link.href = fileHref(job.id, cvOf(job)!.id, true);
      link.download = '';
      link.click();
      await new Promise((r) => setTimeout(r, 400));
    }
    setMessage(`Downloading ${ready.length} CV${ready.length === 1 ? '' : 's'}`);
  };

  return (
    <>
      <Band title={headline(jobs, today)} aside={aside}>
        <Pipeline
          jobs={jobs}
          statuses={statuses}
          today={today}
          active={filter.status}
          onSelect={(status) => patch({ status })}
        />
      </Band>
      <Body>
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(340px,420px)_1fr]">
          <section aria-label="Jobs" className="sheet overflow-hidden">
            <div className="grid gap-2 border-b border-line p-3">
              <label className="relative block">
                <Search
                  size={16}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted"
                />
                <input
                  type="search"
                  value={filter.query}
                  onChange={(e) => patch({ query: e.target.value })}
                  placeholder="Search company, role, place"
                  aria-label="Search jobs"
                  className="input w-full pl-8"
                />
              </label>
              <div className="flex gap-2">
                <select
                  value={filter.region}
                  onChange={(e) => patch({ region: e.target.value })}
                  aria-label="Region"
                  className="input min-w-0 grow"
                >
                  <option value="">All regions</option>
                  {regions.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
                <select
                  value={filter.sort}
                  onChange={(e) => patch({ sort: e.target.value as SortKey })}
                  aria-label="Sort"
                  className="input min-w-0 grow"
                >
                  <option value="needsYou">Needs you first</option>
                  <option value="score">Best match first</option>
                  <option value="new">Newest first</option>
                </select>
              </div>
              {ready.length > 1 && (
                <button type="button" className="btn" onClick={() => void downloadAll()}>
                  <Download size={16} aria-hidden="true" />
                  Download all {ready.length} CVs to send
                </button>
              )}
            </div>

            <p role="status" className="px-4 text-sm text-muted not-empty:py-2">
              {message}
            </p>

            {visible.length === 0 ? (
              <div className="grid justify-items-start gap-3 p-6 text-muted">
                No jobs match these filters.
                <button
                  type="button"
                  className="btn"
                  onClick={() => patch({ status: '', region: '', query: '' })}
                >
                  Show all jobs
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {visible.map((job) => (
                  <li key={job.id} data-job={job.id}>
                    <Link
                      href={`/jobs/${job.id}`}
                      onClick={(e) => open(e, job.id)}
                      aria-current={job.id === selected ? 'true' : undefined}
                      className={`grid grid-cols-[36px_1fr_auto] items-center gap-3 px-4 py-3 transition-colors duration-100 -outline-offset-2 ${
                        job.id === selected ? 'lg:bg-accent-soft' : 'hover:bg-bg'
                      }`}
                    >
                      <Score value={job.score} />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{job.role}</span>
                        <span className="block truncate text-sm text-muted">
                          {job.company}, {job.location}
                        </span>
                      </span>
                      <span className="grid justify-items-end gap-1 text-xs">
                        <StatusBadge status={job.status} />
                        {isDue(job, today) && (
                          <span className="marked font-semibold">
                            {relativeDay(job.followUpAt!, today)}
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div
            className={`sheet sticky top-4 hidden max-h-[calc(100dvh-2rem)] overflow-y-auto transition-opacity duration-150 lg:block ${loading ? 'opacity-60' : ''}`}
          >
            {detail}
          </div>
        </div>
      </Body>
    </>
  );
}
