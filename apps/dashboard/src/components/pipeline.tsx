'use client';

import type { JobStatus } from '@jobhunt-hq/core';
import { LayoutGroup, motion, MotionConfig } from 'motion/react';

import { isDue, type TrackerFilter, type TrackerJob } from '@/lib/tracker-view';

/** Sheets drawn per stage; the count below is always exact. */
const LIMIT = 30;

/** A sheet gets lighter as the match gets stronger, and yellow when it needs the user. */
function sheetColour(job: TrackerJob, today: string): string {
  if (isDue(job, today)) return 'var(--mark)';
  if (job.status === 'Rejected') return '#8c5a4e';
  if (job.status === 'Skipped') return '#2c5f4d';
  const strength = Math.round((Math.max(0, job.score - 2.5) / 2.5) * 100);
  return `color-mix(in oklab, #d3f7e5 ${strength}%, #437f69)`;
}

/**
 * The whole search at a glance: one small sheet per job, standing in its stage. The sheets keep
 * their identity, so a status change is seen as a sheet moving to its next stage.
 */
export function Pipeline({
  jobs,
  statuses,
  today,
  active,
  onSelect,
}: {
  jobs: TrackerJob[];
  statuses: readonly JobStatus[];
  today: string;
  active: TrackerFilter['status'];
  onSelect: (status: TrackerFilter['status']) => void;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup>
        <div
          role="group"
          aria-label="Filter by stage"
          className="mt-5 -mx-2.5 -mb-1 grid grid-cols-4 gap-x-1 gap-y-3 sm:grid-cols-[repeat(6,1fr)_1.15fr_1fr]"
        >
          {statuses.map((status) => {
            const inStage = jobs
              .filter((j) => j.status === status)
              .sort(
                (a, b) => Number(isDue(b, today)) - Number(isDue(a, today)) || b.score - a.score,
              );
            const pressed = active === status;
            return (
              <button
                key={status}
                type="button"
                aria-pressed={pressed}
                aria-label={`${status}, ${inStage.length} job${inStage.length === 1 ? '' : 's'}`}
                onClick={() => onSelect(pressed ? '' : status)}
                className={`grid cursor-pointer content-end ${status === 'Rejected' ? 'sm:ml-5' : ''} gap-2.5 rounded-lg px-2.5 pt-3 pb-2.5 text-left transition-colors duration-150 ${
                  pressed ? 'bg-band-raised' : 'hover:bg-band-raised/60'
                }`}
              >
                <span className="flex min-h-[58px] flex-wrap-reverse content-start gap-1">
                  {inStage.slice(0, LIMIT).map((job) => (
                    <motion.span
                      key={job.id}
                      layoutId={`sheet-${job.id}`}
                      data-sheet={job.id}
                      initial={{ opacity: 0, y: -14 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ type: 'spring', stiffness: 210, damping: 26 }}
                      className="cv"
                      style={{ backgroundColor: sheetColour(job, today) }}
                    />
                  ))}
                </span>
                <span
                  className={`border-t pt-2 ${pressed ? 'border-band-fg' : 'border-band-muted/35'}`}
                >
                  <b className="block text-2xl leading-none font-bold">{inStage.length}</b>
                  <span className="mt-1 block text-[13px] text-band-muted">{status}</span>
                </span>
              </button>
            );
          })}
        </div>
      </LayoutGroup>
    </MotionConfig>
  );
}
