import type { JobStatus } from '@jobhunt-hq/core';

import { STATUS_TONE } from '@/lib/format';

export function StatusBadge({ status }: { status: JobStatus }) {
  return (
    <span
      className={`inline-block rounded-md px-1.5 text-xs leading-5 font-semibold whitespace-nowrap ${STATUS_TONE[status]}`}
    >
      {status}
    </span>
  );
}
