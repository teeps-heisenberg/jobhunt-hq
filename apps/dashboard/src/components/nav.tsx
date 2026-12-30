'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV = [
  { href: '/', label: 'Jobs' },
  { href: '/outreach', label: 'Outreach' },
  { href: '/board', label: 'Board' },
  { href: '/table', label: 'Table' },
  { href: '/stats', label: 'Stats' },
  { href: '/help', label: 'Help' },
];

export function Nav() {
  const path = usePathname();
  const active = path.startsWith('/jobs/') ? '/' : path;
  return (
    <header className="on-band bg-band text-band-fg">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-8 gap-y-2 px-4 pt-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 text-[17px] font-bold tracking-tight">
          <svg viewBox="0 0 20 19" className="h-[18px] w-5" aria-hidden="true">
            <rect x="0" y="8" width="5" height="11" rx="1.5" fill="#4f8f76" />
            <rect x="7.5" y="4" width="5" height="15" rx="1.5" fill="#a4e3c6" />
            <rect x="15" y="0" width="5" height="19" rx="1.5" fill="#ffe24a" />
          </svg>
          JobHunt HQ
        </Link>
        <nav className="-mx-2.5 flex flex-wrap text-sm">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active === item.href ? 'page' : undefined}
              className={`rounded-lg px-2.5 py-1.5 font-medium transition-colors duration-150 ${
                active === item.href
                  ? 'bg-band-raised text-band-fg'
                  : 'text-band-muted hover:text-band-fg'
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
