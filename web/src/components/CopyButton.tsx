import { useEffect, useRef, useState } from 'react';
import { useMounted } from '../lib/useMounted';
import { Button } from './ui';

/**
 * Copies `text` and says "Copied" for 2 seconds. Where the browser blocks the clipboard
 * (e.g. the app opened over plain http), shows the text in a box to copy by hand.
 */
export function CopyButton({ text, label = 'Copy', look = 'button' }: { text: string; label?: string; look?: 'button' | 'link' }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useMounted();
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt('Copy this:', text);
      return;
    }
    if (!mounted.current) return; // the copy finished after the button went away
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  };
  const shown = copied ? 'Copied' : label;
  return look === 'link' ? (
    <button type="button" onClick={copy} className="cursor-pointer text-secondary font-semibold text-accent">
      {shown}
    </button>
  ) : (
    <Button variant="secondary" size="sm" onClick={copy}>
      {shown}
    </Button>
  );
}
