import { getJob, listArtifacts, listEvents } from '@jobhunt-hq/core';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { JobDetail } from '@/components/job-detail';
import { Body } from '@/components/page';
import { getTracker } from '@/lib/db';
import { latestFiles, verifyItems } from '@/lib/tracker-view';

export const dynamic = 'force-dynamic';

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db } = getTracker();
  const job = getJob(db, id);
  if (!job) notFound();
  const artifacts = listArtifacts(db, id);
  return (
    <>
      <div className="h-4 bg-band" />
      <Body>
        <div className="mx-auto max-w-[840px]">
          <Link href="/" className="btn btn-quiet mb-3 -ml-3">
            <ArrowLeft size={16} aria-hidden="true" />
            All jobs
          </Link>
          <div className="sheet">
            <JobDetail
              job={job}
              files={latestFiles(artifacts)}
              verify={verifyItems(artifacts)}
              events={listEvents(db, id).reverse()}
              today={new Date().toISOString().slice(0, 10)}
              heading="h1"
            />
          </div>
        </div>
      </Body>
    </>
  );
}
