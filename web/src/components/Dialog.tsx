import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

/**
 * Modal built on the native <dialog>: the browser handles focus trapping,
 * Escape to close and hiding the rest of the page from screen readers.
 */
export function Dialog({ open, onClose, title, children, wide = false }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // The browser fires "close" a moment after close(). If `open` is already false by then, we closed
  // it ourselves (onClose already ran); only a close the browser started (Escape) still needs onClose.
  const isOpen = useRef(open);
  isOpen.current = open;
  // Where the last press started: selecting text inside and letting go over the backdrop is not a backdrop click.
  const pressedOnBackdrop = useRef(false);
  // What had focus before the box opened. close() hands focus back by itself; a box removed while open
  // (most forms unmount on close) would leave it nowhere, so the cleanup below hands it back instead.
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      opener.current = document.activeElement;
      el.showModal();
    }
    if (!open && el.open) el.close();
  }, [open]);
  useEffect(() => {
    const el = ref.current;
    return () => {
      // Still in the page means this is not a real removal (e.g. React's development double-run).
      if (!el || el.isConnected) return;
      const o = opener.current;
      if (o instanceof HTMLElement && o.isConnected && (document.activeElement === document.body || document.activeElement === null)) o.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={() => {
        if (isOpen.current) onClose();
      }}
      onMouseDown={(e) => (pressedOnBackdrop.current = e.target === ref.current)}
      onClick={(e) => {
        if (e.target === ref.current && pressedOnBackdrop.current) onClose(); // click on the backdrop
        pressedOnBackdrop.current = false;
      }}
      aria-labelledby={titleId}
      className={`m-auto w-[calc(100%-32px)] rounded-[18px] bg-surface p-0 text-ink shadow-[0_20px_48px_rgba(31,27,22,0.22)] backdrop:bg-[rgba(31,27,22,0.32)] ${wide ? 'max-w-[560px]' : 'max-w-[460px]'}`}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col gap-4 overflow-y-auto p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 id={titleId} className="text-heading font-bold">
              {title}
            </h2>
            <button type="button" onClick={onClose} aria-label="Close" className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px] bg-sidebar">
              <X size={16} />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
