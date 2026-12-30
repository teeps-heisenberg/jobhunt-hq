import { type Job, type JobStatus, listJobs } from '@jobhunt-hq/core';
import Link from 'next/link';

import { StatusBadge } from '@/components/badges';
import { NoJobsYet } from '@/components/empty';
import { Filters } from '@/components/filters';
import { Band, Body } from '@/components/page';
import { Score } from '@/components/score';
import { getTracker } from '@/lib/db';
import { formatDate, param, relativeDay, truncate } from '@/lib/format';
import { isDue } from '@/lib/tracker-view';

export const dynamic = 'force-dynamic';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function TablePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const values = {
    status: param(params, 'status'),
    minScore: param(params, 'minScore'),
    region: param(params, 'region'),
    remote: param(params, 'remote'),
    batch: param(params, 'batch'),
    q: param(params, 'q'),
    since: param(params, 'since'),
  };

  const { db } = getTracker();
  const all = listJobs(db);
  if (all.length === 0) {
    return (
      <>
        <Band title="All jobs" />
        <Body>
          <NoJobsYet />
        </Body>
      </>
    );
  }
  const today = new Date().toISOString().slice(0, 10);

  const q = values.q?.toLowerCase();
  const minScore = values.minScore ? Number(values.minScore) : undefined;
  const jobs = all.filter(
    (j) =>
      (!values.status || j.status === (values.status as JobStatus)) &&
      (minScore === undefined || j.score >= minScore) &&
      (!values.region || j.region === values.region) &&
      (!values.remote || j.remote === (values.remote === 'yes')) &&
      (!values.batch || j.batch === values.batch) &&
      (!values.since || j.foundAt.slice(0, 10) >= values.since) &&
      (!q || j.company.toLowerCase().includes(q) || j.role.toLowerCase().includes(q)),
  );

  const regions = [
    ...new Set(all.map((j) => j.region).filter((r): r is string => Boolean(r))),
  ].sort();
  const batches = [...new Set(all.map((j) => j.batch).filter((b): b is string => Boolean(b)))]
    .sort()
    .reverse();

  return (
    <>
      <Band
        title="All jobs"
        aside={
          jobs.length === all.length ? `${all.length} jobs` : `${jobs.length} of ${all.length}`
        }
      />
      <Body>
        <Filters values={values} regions={regions} batches={batches} />
        <div className="sheet mt-4 overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-line text-left text-[13px] text-muted">
              <tr>
                {[
                  'Match',
                  'Role',
                  'Location',
                  'Stage',
                  'Found',
                  'Follow up',
                  'Why, and the gap',
                ].map((h) => (
                  <th key={h} className="px-3 py-2.5 font-medium first:pl-4">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {jobs.map((j) => (
                <Row key={j.id} job={j} today={today} />
              ))}
            </tbody>
          </table>
          {jobs.length === 0 && (
            <p className="p-6 text-muted">
              No jobs match these filters.{' '}
              <Link href="/table" className="link">
                Show all jobs
              </Link>
            </p>
          )}
        </div>
      </Body>
    </>
  );
}

function Row({ job, today }: { job: Job; today: string }) {
  return (
    <tr className="align-top hover:bg-bg">
      <td className="px-3 py-3 pl-4">
        <Score value={job.score} />
      </td>
      <td className="px-3 py-3">
        <Link href={`/jobs/${job.id}`} className="font-semibold hover:underline">
          {job.role}
        </Link>
        <span className="block text-muted">{job.company}</span>
      </td>
      <td className="px-3 py-3 text-muted">{job.location}</td>
      <td className="px-3 py-3">
        <StatusBadge status={job.status} />
      </td>
      <td className="px-3 py-3 whitespace-nowrap text-muted">{formatDate(job.foundAt)}</td>
      <td className="px-3 py-3 whitespace-nowrap">
        {job.followUpAt && (
          <span className={isDue(job, today) ? 'marked font-semibold' : 'text-muted'}>
            {relativeDay(job.followUpAt, today)}
          </span>
        )}
      </td>
      <td className="max-w-md px-3 py-3 pr-4">
        {job.why && <span className="block">{truncate(job.why, 110)}</span>}
        {job.gaps && <span className="block text-muted">{truncate(job.gaps, 110)}</span>}
      </td>
    </tr>
  );
}
