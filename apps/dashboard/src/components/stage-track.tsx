'use client';

import type { JobStatus } from '@jobhunt-hq/core';
import { Check } from 'lucide-react';
import { useOptimistic, useTransition } from 'react';

import { moveJob } from '@/app/actions';

const TRACK: JobStatus[] = ['New', 'Shortlisted', 'Applied', 'Responded', 'Interview', 'Offer'];
const ENDS: JobStatus[] = ['Rejected', 'Skipped'];

/** Where this job stands. Clicking a stage moves it there; the user applies elsewhere first. */
export function StageTrack({ id, status }: { id: string; status: JobStatus }) {
  const [, start] = useTransition();
  const [current, setCurrent] = useOptimistic(status);
  const at = TRACK.indexOf(current);
  const move = (next: JobStatus) =>
    start(async () => {
      setCurrent(next);
      await moveJob(id, next);
    });

  return (
    <div role="group" aria-label="Stage" className="grid gap-2">
      <ol className="grid grid-cols-3 gap-1 sm:grid-cols-6">
        {TRACK.map((stage, i) => {
          const done = i < at;
          const here = i === at;
          return (
            <li key={stage}>
              <button
                type="button"
                aria-pressed={here}
                disabled={here}
                onClick={() => move(stage)}
                className={`flex min-h-9 w-full cursor-pointer items-center justify-center gap-1 rounded-md px-1 text-[13px] font-semibold transition-colors duration-200 disabled:cursor-default ${
                  here
                    ? 'bg-accent text-on-accent'
                    : done
                      ? 'bg-accent-soft text-accent hover:bg-accent-soft/60'
                      : 'bg-sunk text-muted hover:text-fg'
                }`}
              >
                {done && <Check size={13} strokeWidth={3} aria-hidden="true" />}
                {stage}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="flex gap-1 text-[13px]">
        {ENDS.map((stage) => (
          <button
            key={stage}
            type="button"
            aria-pressed={current === stage}
            disabled={current === stage}
            onClick={() => move(stage)}
            className={`min-h-8 cursor-pointer rounded-md px-2.5 font-medium transition-colors duration-200 disabled:cursor-default ${
              current === stage
                ? stage === 'Rejected'
                  ? 'bg-bad-soft text-bad'
                  : 'bg-sunk text-fg'
                : 'text-muted hover:bg-sunk hover:text-fg'
            }`}
          >
            {stage === 'Rejected' ? 'Rejected' : 'Skip this one'}
          </button>
        ))}
      </div>
    </div>
  );
}
