import Link from 'next/link';
import type { ReactNode } from 'react';

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="max-w-[62ch] py-3">
      <h2 className="text-xl">{title}</h2>
      <div className="mt-2">{children}</div>
    </div>
  );
}

const TOOLS = [
  ['Claude Code', '/setup-profile', '/job-search'],
  ['Codex (ChatGPT)', '$setup-profile', '$job-search'],
  ['Cursor', '/setup-profile', '/job-search'],
];

export function NoJobsYet() {
  return (
    <EmptyState title="No jobs tracked yet">
      <p>
        Open this project folder in your AI tool. Run setup once, then a search. New roles appear on
        this page by themselves.
      </p>
      <table className="mt-5 w-full text-left">
        <thead className="border-b border-line text-sm text-muted">
          <tr>
            <th className="py-2 pr-6 font-medium">Tool</th>
            <th className="py-2 pr-6 font-medium">First</th>
            <th className="py-2 font-medium">Then</th>
          </tr>
        </thead>
        <tbody>
          {TOOLS.map(([tool, first, then]) => (
            <tr key={tool} className="border-b border-line">
              <td className="py-2.5 pr-6 font-semibold">{tool}</td>
              <td className="pr-6 font-mono text-sm">{first}</td>
              <td className="font-mono text-sm">{then}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-5">
        First time here?{' '}
        <Link href="/help" className="link">
          Follow the step-by-step guide
        </Link>
        . It also shows what is still missing on this computer.
      </p>
      <p className="mt-2 text-muted">
        Just looking? Run <code className="font-mono text-sm">pnpm demo</code> to see this page
        filled with fictional jobs.
      </p>
    </EmptyState>
  );
}
