import { getStats, type JobSource, listJobs } from '@jobhunt-hq/core';

import { NoJobsYet } from '@/components/empty';
import { Band, Body } from '@/components/page';
import { getTracker } from '@/lib/db';

export const dynamic = 'force-dynamic';

const SOURCE_LABEL: Record<JobSource, string> = {
  bigTech: 'Big tech careers sites',
  ats: 'Company job boards',
  remote: 'Remote job sites',
  research: 'Research institutes',
  custom: 'Your own boards',
  manual: 'Added by you',
};
const ANSWERED = new Set(['Responded', 'Interview', 'Offer', 'Rejected']);
const INTERVIEWED = new Set(['Interview', 'Offer']);

export default function StatsPage() {
  const { db } = getTracker();
  const jobs = listJobs(db);
  if (jobs.length === 0) {
    return (
      <>
        <Band title="Stats" />
        <Body>
          <NoJobsYet />
        </Body>
      </>
    );
  }
  const { applied, responded, companies } = getStats(db);
  const count = (test: (status: string) => boolean) => jobs.filter((j) => test(j.status)).length;
  const steps = [
    { label: 'Found', n: jobs.length },
    { label: 'Applied', n: applied },
    { label: 'Answered', n: responded },
    { label: 'Interview', n: count((s) => INTERVIEWED.has(s)) },
    { label: 'Offer', n: count((s) => s === 'Offer') },
  ];

  const sources = [...new Set(jobs.map((j) => j.source))]
    .map((source) => {
      const list = jobs.filter((j) => j.source === source);
      return {
        source,
        found: list.length,
        applied: list.filter((j) => j.status === 'Applied' || ANSWERED.has(j.status)).length,
        answered: list.filter((j) => ANSWERED.has(j.status)).length,
      };
    })
    .sort((a, b) => b.answered - a.answered || b.found - a.found);

  return (
    <>
      <Band
        title={
          applied
            ? `${responded} of ${applied} applications got an answer`
            : 'You have not applied anywhere yet'
        }
        aside={`${jobs.length} jobs at ${companies} companies`}
      />
      <Body>
        <div className="grid items-start gap-x-12 gap-y-10 py-3 lg:grid-cols-[1.15fr_1fr]">
          <section>
            <h2 className="text-xl">From found to offer</h2>
            <ol className="mt-5 grid gap-1.5">
              {steps.map((step, i) => {
                const before = steps[i - 1]?.n;
                return (
                  <li
                    key={step.label}
                    className="grid grid-cols-[84px_1fr_120px] items-center gap-4"
                  >
                    <span className="font-medium">{step.label}</span>
                    <span className="flex h-10 items-center">
                      <span
                        className="h-full min-w-1 rounded-md bg-accent"
                        style={{
                          width: `${(100 * step.n) / jobs.length}%`,
                          opacity: 0.45 + (0.55 * i) / (steps.length - 1),
                        }}
                      />
                      <b className="pl-3 text-xl tabular-nums">{step.n}</b>
                    </span>
                    <span className="text-right text-sm text-muted">
                      {before
                        ? `${Math.round((100 * step.n) / before)}% of ${steps[i - 1]!.label.toLowerCase()}`
                        : ''}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>

          <section>
            <h2 className="text-xl">Where answers come from</h2>
            <table className="mt-4 w-full text-[15px]">
              <thead className="text-left text-sm text-muted">
                <tr>
                  <th className="py-2 font-medium">Source</th>
                  <th className="py-2 text-right font-medium">Found</th>
                  <th className="py-2 text-right font-medium">Applied</th>
                  <th className="py-2 text-right font-medium">Answered</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {sources.map((row) => (
                  <tr key={row.source} className="border-t border-line">
                    <td className="py-2.5 pr-3">{SOURCE_LABEL[row.source]}</td>
                    <td className="py-2.5 text-right">{row.found}</td>
                    <td className="py-2.5 text-right">{row.applied}</td>
                    <td className="py-2.5 text-right font-semibold">{row.answered}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      </Body>
    </>
  );
}
