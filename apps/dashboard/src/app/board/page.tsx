import { JOB_STATUSES, listJobs } from '@jobhunt-hq/core';

import { NoJobsYet } from '@/components/empty';
import { Kanban } from '@/components/kanban';
import { Band, Body } from '@/components/page';
import { getTracker } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default function BoardPage() {
  const jobs = listJobs(getTracker().db);
  return (
    <>
      <Band title="Board" aside="Drag a job to its next stage" />
      <Body wide>
        {jobs.length === 0 ? (
          <NoJobsYet />
        ) : (
          <Kanban
            jobs={jobs}
            statuses={JOB_STATUSES}
            today={new Date().toISOString().slice(0, 10)}
          />
        )}
      </Body>
    </>
  );
}
