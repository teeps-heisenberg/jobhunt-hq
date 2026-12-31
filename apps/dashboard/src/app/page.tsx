import { JOB_STATUSES, listArtifacts, listEvents, listJobs, listSearches } from '@jobhunt-hq/core';

import { NoJobsYet } from '@/components/empty';
import { JobDetail } from '@/components/job-detail';
import { Band, Body } from '@/components/page';
import { Tracker } from '@/components/tracker';
import { getDailyState, getTracker, hasDaily } from '@/lib/db';
import { searchNote } from '@/lib/daily';
import { param } from '@/lib/format';
import { firstToShow, latestFiles, verifyItems } from '@/lib/tracker-view';

export const dynamic = 'force-dynamic';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function JobsPage({ searchParams }: { searchParams: SearchParams }) {
  const wanted = param(await searchParams, 'job');
  const { db } = getTracker();
  const today = new Date().toISOString().slice(0, 10);
  const jobs = listJobs(db).map((job) => ({
    ...job,
    files: latestFiles(listArtifacts(db, job.id)),
  }));
  const selected = jobs.find((j) => j.id === wanted) ?? firstToShow(jobs, today);

  if (!selected) {
    return (
      <>
        <Band title="Your search starts here" />
        <Body>
          <NoJobsYet />
        </Body>
      </>
    );
  }

  const last = listSearches(db, 1)[0];
  return (
    <Tracker
      jobs={jobs}
      statuses={JOB_STATUSES}
      today={today}
      selectedId={selected.id}
      aside={searchNote(last, getDailyState(), hasDaily())}
      detail={
        <JobDetail
          job={selected}
          files={selected.files}
          verify={verifyItems(listArtifacts(db, selected.id))}
          events={listEvents(db, selected.id).reverse()}
          today={today}
        />
      }
    />
  );
}
