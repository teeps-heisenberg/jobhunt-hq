import { Check, Circle, TriangleAlert } from 'lucide-react';

import { Command } from '@/components/command';
import type { SetupItem } from '@/lib/setup';

const STATE: Record<SetupItem['state'], string> = {
  ready: 'Ready',
  todo: 'To do',
  broken: 'Needs fixing',
  optional: 'Optional',
};

export function SetupStatus({ items }: { items: SetupItem[] }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((item) => (
        <li key={item.label} className="py-3">
          <div className="flex items-center gap-2.5">
            {item.state === 'ready' ? (
              <Check size={17} className="shrink-0 text-accent" aria-hidden="true" />
            ) : item.state === 'broken' ? (
              <TriangleAlert size={17} className="shrink-0 text-bad" aria-hidden="true" />
            ) : (
              <Circle size={17} className="shrink-0 text-muted" aria-hidden="true" />
            )}
            <span className="font-semibold">{item.label}</span>
            <span className="ml-auto text-sm">
              {item.state === 'todo' ? (
                <span className="marked font-medium">{STATE.todo}</span>
              ) : (
                <span className={item.state === 'broken' ? 'text-bad' : 'text-muted'}>
                  {STATE[item.state]}
                </span>
              )}
            </span>
          </div>
          {item.note && <p className="mt-1 pl-[27px] text-sm text-muted">{item.note}</p>}
          {item.install && (
            <div className="mt-2 pl-[27px]">
              {item.install.startsWith('https:') ? (
                <a className="link text-sm" href={item.install} target="_blank" rel="noreferrer">
                  Download {item.label}
                </a>
              ) : (
                <Command text={item.install} />
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
