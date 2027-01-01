import { readGuide } from '@jobhunt-hq/core';
import { marked } from 'marked';

import { Command } from '@/components/command';
import { Band, Body } from '@/components/page';
import { SetupStatus } from '@/components/setup-status';
import { getSetup } from '@/lib/setup';

export const dynamic = 'force-dynamic';

const slug = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export default function HelpPage() {
  const items = getSetup();
  const left = items.filter((i) => i.state === 'todo' || i.state === 'broken').length;
  // docs/GUIDE.md is the kit's own file, so its HTML is safe to render as it is.
  const tokens = marked.lexer(readGuide()).filter((t) => !(t.type === 'heading' && t.depth === 1));
  const sections = tokens.flatMap((t) => (t.type === 'heading' && t.depth === 2 ? [t.text] : []));

  return (
    <>
      <Band
        title={left ? 'Finish setting up' : 'You are set up'}
        aside={left ? 'Section 4 shows how' : 'Ask your AI tool to find jobs'}
      />
      <Body>
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:sticky lg:top-6">
            <section className="sheet px-5 py-4">
              <h2 className="text-lg">On this computer</h2>
              <SetupStatus items={items} />
            </section>
            <nav aria-label="Guide sections" className="px-5 text-sm">
              <ul className="grid gap-2">
                {sections.map((s) => (
                  <li key={s}>
                    <a className="text-muted hover:text-fg hover:underline" href={`#${slug(s)}`}>
                      {s}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
          <article className="guide sheet min-w-0 px-5 py-5 sm:px-8 sm:py-7">
            {tokens.map((token, i) =>
              token.type === 'code' ? (
                <Command key={i} text={token.text} />
              ) : token.type === 'heading' && token.depth > 2 ? (
                <h3 key={i}>{token.text}</h3>
              ) : token.type === 'heading' ? (
                <h2 key={i} id={slug(token.text)}>
                  {token.text}
                </h2>
              ) : token.type === 'space' ? null : (
                <div key={i} dangerouslySetInnerHTML={{ __html: marked.parser([token]) }} />
              ),
            )}
          </article>
        </div>
      </Body>
    </>
  );
}
