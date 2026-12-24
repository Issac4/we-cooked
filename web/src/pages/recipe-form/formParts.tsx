/** Small pieces shared by the recipe form's editors. */
import type { InputHTMLAttributes } from 'react';
import type { FormState } from './state';

export type SetForm = (update: (f: FormState) => FormState) => void;

export const inputCls = (error?: string) => `h-11 w-full min-w-0 rounded-[10px] border bg-surface px-3 text-ink placeholder:text-muted ${error ? 'border-danger' : 'border-line-strong'}`;

/** Input with a visually hidden label (for dense rows) and an error line. */
export function RowInput({ label, error, className = '', ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <span className="sr-only">{label}</span>
      <input {...props} aria-invalid={error ? true : undefined} className={inputCls(error)} />
      {error && <span className="text-secondary text-danger">{error}</span>}
    </label>
  );
}

export function IconButton({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-muted hover:bg-sidebar hover:text-ink disabled:cursor-default disabled:opacity-30"
    >
      {children}
    </button>
  );
}

export function SectionCard({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5">
      <div>
        <h2 className="text-heading font-bold">{title}</h2>
        {hint && <p className="text-secondary text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** Focus a field once React has drawn it. */
export function focusLater(selector: string) {
  requestAnimationFrame(() => document.querySelector<HTMLInputElement>(selector)?.focus());
}
