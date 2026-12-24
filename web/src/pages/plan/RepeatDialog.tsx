import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays, startOfWeek, type PlanEntry, type PlanRow, type WeekStart } from '@wecooked/shared';
import { formError } from '../../lib/api';
import { dayInfo, planApi, usePlanMutation } from '../../lib/plan';
import { Dialog } from '../../components/Dialog';
import { Alert, Button } from '../../components/ui';
import { useMounted } from '../../lib/useMounted';
import { entryContent, useOfferUndo } from './undo';

interface RepeatProps {
  onClose: () => void;
  weekStart: WeekStart;
  rows: PlanRow[];
}

/** Month calendar to tick more dates for an existing entry, across weeks. */
export function RepeatDialog({ entry, ...rest }: RepeatProps & { entry: PlanEntry | null }) {
  return entry ? <RepeatForm key={entry.id} entry={entry} {...rest} /> : null;
}

function RepeatForm({ entry, onClose, weekStart, rows }: RepeatProps & { entry: PlanEntry }) {
  const mounted = useMounted();
  const add = usePlanMutation(planApi.addEntries);
  const offerUndo = useOfferUndo();
  const [month, setMonth] = useState(`${entry.date.slice(0, 7)}-01`);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());

  const first = startOfWeek(month, weekStart);
  const cells = Array.from({ length: 42 }, (_, i) => dayInfo(addDays(first, i)));
  const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.parse(`${month}T00:00:00Z`));
  const shiftMonth = (n: number) => {
    const d = new Date(Date.parse(`${month}T00:00:00Z`));
    d.setUTCMonth(d.getUTCMonth() + n);
    setMonth(d.toISOString().slice(0, 10));
  };
  const rowName = rows.find((r) => r.id === entry.rowId)?.name ?? '';

  return (
    <Dialog open onClose={onClose} title={`Repeat “${entry.label}”`}>
      <p className="-mt-2 text-secondary text-muted">Tick the days to add it to {rowName}, in any week.</p>
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Previous month" onClick={() => shiftMonth(-1)} className="flex size-9 cursor-pointer items-center justify-center rounded-lg hover:bg-sidebar">
          <ChevronLeft size={16} />
        </button>
        <span className="font-semibold">{monthName}</span>
        <button type="button" aria-label="Next month" onClick={() => shiftMonth(1)} className="flex size-9 cursor-pointer items-center justify-center rounded-lg hover:bg-sidebar">
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {cells.slice(0, 7).map((d) => (
          <span key={d.dow} className={`text-label font-semibold ${d.weekend ? 'text-holiday' : 'text-muted'}`}>
            {d.dow}
          </span>
        ))}
        {cells.map((d) => {
          const inMonth = d.iso.slice(0, 7) === month.slice(0, 7);
          const isEntry = d.iso === entry.date;
          const on = picked.has(d.iso);
          return (
            <button
              key={d.iso}
              type="button"
              aria-label={`${d.long} ${d.day} ${d.month}`}
              aria-pressed={on || isEntry}
              disabled={isEntry}
              onClick={() =>
                setPicked((s) => {
                  const next = new Set(s);
                  if (next.has(d.iso)) next.delete(d.iso);
                  else next.add(d.iso);
                  return next;
                })
              }
              className={`h-10 cursor-pointer rounded-lg text-secondary ${
                isEntry
                  ? 'bg-accent-soft font-semibold text-accent-ink'
                  : on
                    ? 'bg-accent font-semibold text-on-accent'
                    : inMonth
                      ? `hover:bg-sidebar ${d.weekend ? 'text-holiday' : ''}`
                      : 'text-muted/60 hover:bg-sidebar'
              }`}
            >
              {d.day}
            </button>
          );
        })}
      </div>
      {formError(add.error) && <Alert>{formError(add.error)}</Alert>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={!picked.size}
          busy={add.isPending}
          onClick={() =>
            // mutateAsync, not mutate callbacks: the Undo notice must still appear if the box was closed mid-save.
            // Closing only if still open: by then another box may be open.
            add.mutateAsync({ dates: [...picked].sort(), rowId: entry.rowId, ...entryContent(entry) }).then(
              (added) => {
                if (mounted.current) onClose();
                offerUndo(`Added “${entry.label}” to ${added.length} ${added.length === 1 ? 'day' : 'days'}`, () => Promise.all(added.map((e) => planApi.removeEntry(e.id))));
              },
              () => {}, // shown in the box from the mutation's error
            )
          }
        >
          {picked.size ? `Add to ${picked.size} ${picked.size === 1 ? 'day' : 'days'}` : 'Pick days'}
        </Button>
      </div>
    </Dialog>
  );
}
