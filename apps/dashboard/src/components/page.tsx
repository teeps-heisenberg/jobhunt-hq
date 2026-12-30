import type { ReactNode } from 'react';

/** The green band every page opens with: what is going on, then what you can do about it. */
export function Band({
  title,
  aside,
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="on-band bg-band text-band-fg">
      <div className="mx-auto max-w-[1240px] px-4 pt-8 pb-7 sm:px-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
          <h1 className="text-[28px] leading-tight sm:text-[34px]">{title}</h1>
          {aside && <p className="text-sm text-band-muted">{aside}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}

export function Body({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className={`mx-auto px-4 py-6 sm:px-6 ${wide ? 'max-w-[1980px]' : 'max-w-[1240px]'}`}>
      {children}
    </div>
  );
}
