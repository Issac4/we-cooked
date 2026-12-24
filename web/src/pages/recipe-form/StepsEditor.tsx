import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { StepSection } from '@wecooked/shared';
import { Button } from '../../components/ui';
import { emptyStep, type FormErrors, type StepRow } from './state';
import { focusLater, IconButton, RowInput, type SetForm } from './formParts';

export function StepsEditor({ steps, setForm, errors }: { steps: StepRow[]; setForm: SetForm; errors: FormErrors }) {
  const update = (key: string, patch: Partial<StepRow>) => setForm((f) => ({ ...f, steps: f.steps.map((s) => (s.key === key ? { ...s, ...patch } : s)) }));
  const move = (key: string, dir: -1 | 1) =>
    setForm((f) => {
      const row = f.steps.find((s) => s.key === key)!;
      const same = f.steps.filter((s) => s.section === row.section);
      const i = same.findIndex((s) => s.key === key);
      const other = same[i + dir];
      if (!other) return f;
      const list = [...f.steps];
      const a = list.findIndex((s) => s.key === key);
      const b = list.findIndex((s) => s.key === other.key);
      [list[a], list[b]] = [list[b]!, list[a]!];
      return { ...f, steps: list };
    });

  let n = 0;
  return (
    <div className="flex flex-col gap-6">
      {(['preparation', 'cooking'] as StepSection[]).map((section) => {
        const rows = steps.filter((s) => s.section === section);
        return (
          <div key={section} className="flex flex-col gap-3">
            <h3 className="font-bold">{section === 'preparation' ? 'Preparation' : 'Cooking'}</h3>
            <p className="-mt-2 text-secondary text-muted">{section === 'preparation' ? 'Before the heat: washing, cutting, marinating.' : 'On the heat, and serving.'}</p>
            {rows.map((row, i) => {
              n += 1;
              return (
                <div key={row.key} className="flex gap-3 rounded-xl border border-line p-3">
                  <span className="mt-2.5 flex size-[26px] shrink-0 items-center justify-center rounded-full bg-ink text-label font-bold text-page">{n}</span>
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <RowInput label="Step title (optional)" placeholder="Step title (optional)" value={row.title} onChange={(e) => update(row.key, { title: e.target.value })} data-focus={row.key} />
                    <label className="flex flex-col gap-1">
                      <span className="sr-only">What to do</span>
                      <textarea
                        rows={3}
                        placeholder="What to do. **Bold** and lists work."
                        value={row.text}
                        onChange={(e) => update(row.key, { text: e.target.value })}
                        aria-invalid={errors[`${row.key}.text`] ? true : undefined}
                        className={`min-h-[80px] rounded-[10px] border bg-surface px-3 py-2.5 text-ink placeholder:text-muted ${errors[`${row.key}.text`] ? 'border-danger' : 'border-line-strong'}`}
                      />
                      {errors[`${row.key}.text`] && <span className="text-secondary text-danger">{errors[`${row.key}.text`]}</span>}
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-2 text-secondary text-ink-2">
                        Timer
                        <input
                          placeholder="e.g. 15 or 0:30"
                          value={row.timer}
                          onChange={(e) => update(row.key, { timer: e.target.value })}
                          aria-invalid={errors[`${row.key}.timerMins`] ? true : undefined}
                          className={`h-9 w-28 rounded-[9px] border bg-surface px-2.5 ${errors[`${row.key}.timerMins`] ? 'border-danger' : 'border-line-strong'}`}
                        />
                        <span className="text-secondary text-muted">min, m:ss or 45s</span>
                      </label>
                      {errors[`${row.key}.timerMins`] && <span className="w-full text-secondary text-danger">{errors[`${row.key}.timerMins`]}</span>}
                      <label className="flex items-center gap-2 text-secondary text-ink-2">
                        Part
                        <select
                          value={row.section}
                          onChange={(e) => update(row.key, { section: e.target.value as StepSection })}
                          className="h-9 rounded-[9px] border border-line-strong bg-surface px-2"
                        >
                          <option value="preparation">Preparation</option>
                          <option value="cooking">Cooking</option>
                        </select>
                      </label>
                    </div>
                  </div>
                  <div className="flex flex-col">
                    <IconButton label="Move step up" disabled={i === 0} onClick={() => move(row.key, -1)}>
                      <ArrowUp size={16} />
                    </IconButton>
                    <IconButton label="Move step down" disabled={i === rows.length - 1} onClick={() => move(row.key, 1)}>
                      <ArrowDown size={16} />
                    </IconButton>
                    <IconButton label="Remove step" onClick={() => setForm((f) => ({ ...f, steps: f.steps.filter((s) => s.key !== row.key) }))}>
                      <Trash2 size={16} />
                    </IconButton>
                  </div>
                </div>
              );
            })}
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => {
                const fresh = emptyStep(section);
                setForm((f) => ({ ...f, steps: [...f.steps, fresh] }));
                focusLater(`[data-focus="${fresh.key}"]`);
              }}
            >
              <Plus size={14} aria-hidden="true" /> Add {section === 'preparation' ? 'preparation' : 'cooking'} step
            </Button>
          </div>
        );
      })}
    </div>
  );
}
