'use client';

import type { Job, JobStatus } from '@jobhunt-hq/core';
import { LayoutGroup, motion, MotionConfig } from 'motion/react';
import Link from 'next/link';
import { useOptimistic, useState, useTransition } from 'react';

import { moveJob } from '@/app/actions';
import { Score } from '@/components/score';
import { relativeDay } from '@/lib/format';
import { isDue } from '@/lib/tracker-view';

export function Kanban({
  jobs: saved,
  statuses,
  today,
}: {
  jobs: Job[];
  statuses: readonly JobStatus[];
  today: string;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<JobStatus | null>(null);
  const [, start] = useTransition();
  const [jobs, place] = useOptimistic(saved, (list, move: { id: string; status: JobStatus }) =>
    list.map((j) => (j.id === move.id ? { ...j, status: move.status } : j)),
  );

  const drop = (status: JobStatus) => {
    const id = dragging;
    setDragging(null);
    setOver(null);
    if (!id || jobs.find((j) => j.id === id)?.status === status) return;
    start(async () => {
      place({ id, status });
      await moveJob(id, status);
    });
  };

  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup>
        <div className="flex gap-2 overflow-x-auto pb-4">
          {statuses.map((status) => {
            const column = jobs.filter((j) => j.status === status);
            return (
              <section
                key={status}
                aria-label={status}
                data-stage={status}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (over !== status) setOver(status);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  drop(status);
                }}
                className={`flex w-[212px] shrink-0 grow flex-col rounded-xl p-2 transition-colors duration-150 ${
                  over === status ? 'bg-accent-soft' : 'bg-sunk'
                }`}
              >
                <h2 className="flex items-baseline justify-between px-1.5 pt-1 pb-2.5 text-[15px]">
                  {status}
                  <span className="text-sm font-medium text-muted tabular-nums">
                    {column.length}
                  </span>
                </h2>
                <div className="flex min-h-28 grow flex-col gap-1.5">
                  {column.map((job) => (
                    <motion.div
                      key={job.id}
                      layoutId={`card-${job.id}`}
                      transition={{ type: 'spring', stiffness: 320, damping: 32 }}
                    >
                      <article
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = 'move';
                          setDragging(job.id);
                        }}
                        onDragEnd={() => setDragging(null)}
                        className={`cursor-grab rounded-lg bg-surface p-3 text-sm shadow-[0_1px_2px_rgb(16_32_26/0.12)] transition-opacity active:cursor-grabbing ${
                          dragging === job.id ? 'opacity-35' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            href={`/jobs/${job.id}`}
                            draggable={false}
                            className="leading-snug font-semibold hover:underline"
                          >
                            {job.role}
                          </Link>
                          <Score value={job.score} />
                        </div>
                        <p className="mt-1 text-[13px] text-muted">
                          {job.company}, {job.location}
                        </p>
                        {isDue(job, today) && (
                          <p className="mt-1.5 text-xs">
                            <span className="marked font-semibold">
                              {relativeDay(job.followUpAt!, today)}
                            </span>
                          </p>
                        )}
                      </article>
                    </motion.div>
                  ))}
                  {column.length === 0 && (
                    <p className="grid grow place-content-center text-[13px] text-muted">
                      Drop a job here
                    </p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </LayoutGroup>
    </MotionConfig>
  );
}
