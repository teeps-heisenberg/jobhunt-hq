'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/** One command to paste into a terminal, with a copy button. */
export function Command({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'blocked'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('blocked');
    }
    setTimeout(() => setState('idle'), 2500);
  };
  return (
    <div className="flex items-center gap-2 rounded-lg bg-sunk py-1.5 pr-1.5 pl-3.5">
      <code className="min-w-0 flex-1 py-1 font-mono text-sm wrap-anywhere whitespace-pre-wrap">
        {text}
      </code>
      <button type="button" className="btn" onClick={() => void copy()} aria-label={`Copy ${text}`}>
        {state === 'copied' ? (
          <Check size={15} aria-hidden="true" />
        ) : (
          <Copy size={15} aria-hidden="true" />
        )}
        <span role="status">
          {state === 'copied' ? 'Copied' : state === 'blocked' ? 'Select it instead' : 'Copy'}
        </span>
      </button>
    </div>
  );
}
