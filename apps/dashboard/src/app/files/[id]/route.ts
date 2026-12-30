import { readFileSync } from 'node:fs';

import { getJob, listArtifacts } from '@jobhunt-hq/core';

import { getTracker, repoRoot } from '@/lib/db';
import { resolveOutputFile } from '@/lib/files';

export const dynamic = 'force-dynamic';

const PREFIX = { cv_pdf: 'CV', cv_docx: 'CV', cover: 'Cover_letter', pack: 'Pack' };

/** GET /files/<artifact id>?job=<job id>[&download] */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const query = new URL(request.url).searchParams;
  const { db } = getTracker();
  const job = getJob(db, query.get('job') ?? '');
  const artifact = job && listArtifacts(db, job.id).find((a) => String(a.id) === id);
  const file = artifact && resolveOutputFile(repoRoot(), artifact.path);
  if (!job || !file) {
    return new Response('This file is no longer in output/. Ask your AI tool to tailor it again.', {
      status: 404,
    });
  }
  const name = `${PREFIX[artifact.kind]}_${job.id}${file.ext}`;
  const inline = file.ext !== '.docx' && !query.has('download');
  return new Response(new Uint8Array(readFileSync(file.path)), {
    headers: {
      'Content-Type': file.type,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}
