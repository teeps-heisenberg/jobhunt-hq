import Link from 'next/link';

import { Band, Body } from '@/components/page';

export default function NotFound() {
  return (
    <>
      <Band title="That page is not here" />
      <Body>
        <p className="mb-4 text-muted">The job may have been removed, or the link has a typo.</p>
        <Link href="/" className="btn btn-primary">
          Show all jobs
        </Link>
      </Body>
    </>
  );
}
