import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/**
 * A "⋯" button with a small list of actions. Closes on outside click, Escape, scroll or resize.
 * The list floats above the page (fixed), so a scrolling box such as the week grid can't cut it
 * off, and it opens upwards when there's no room below.
 */
export function Menu({ label, items, align = 'left', trigger }: { label: string; items: MenuItem[]; align?: 'left' | 'right'; trigger?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    if (!open || !button.current || !list.current) return;
    const b = button.current.getBoundingClientRect();
    const h = list.current.offsetHeight;
    const gap = 4;
    const below = window.innerHeight - b.bottom - gap;
    const up = below < h && b.top - gap > below;
    setPlace({
      position: 'fixed',
      ...(up ? { bottom: window.innerHeight - b.top + gap } : { top: b.bottom + gap }),
      ...(align === 'right' ? { right: window.innerWidth - b.right } : { left: b.left }),
    });
  }, [open, align]);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);
  return (
    <div ref={box} className="relative shrink-0">
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) setPlace({ visibility: 'hidden' });
          setOpen((o) => !o);
        }}
        onPointerDown={(e) => e.stopPropagation()}
        className={`flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-line hover:text-ink ${open ? 'bg-line text-ink' : ''}`}
      >
        {trigger ?? <MoreHorizontal size={16} aria-hidden="true" />}
      </button>
      {open && (
        <div ref={list} role="menu" style={place} className="fixed z-50 flex w-48 flex-col rounded-xl border border-line-strong bg-surface p-1 shadow-lg">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={`cursor-pointer rounded-lg px-2.5 py-2 text-left text-secondary hover:bg-sidebar disabled:cursor-default disabled:opacity-40 ${item.danger ? 'text-danger' : 'text-ink'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
