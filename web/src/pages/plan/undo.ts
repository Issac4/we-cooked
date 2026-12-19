import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { PlanEntry, PlanRow } from '@wecooked/shared';
import { formError } from '../../lib/api';
import { dayInfo, planApi } from '../../lib/plan';
import { queryKeys } from '../../lib/queryKeys';

/** "Thu 19 Nov · Lunch" */
export function cellName(date: string, rowId: number, rows: PlanRow[]): string {
  const d = dayInfo(date);
  return `${d.dow} ${d.day} ${d.month} · ${rows.find((r) => r.id === rowId)?.name ?? ''}`;
}

/** What an entry holds, in the shape the edit endpoint takes. */
export function entryContent(e: PlanEntry) {
  return { recipeId: e.recipeId, placeId: e.placeId, text: e.recipeId || e.placeId ? '' : e.label };
}

export type OfferUndo = (message: string, undo: () => Promise<unknown>) => void;

/** A notice with an Undo button for a few seconds after a change to the plan. */
export function useOfferUndo(): OfferUndo {
  const qc = useQueryClient();
  return (message, undo) => {
    // Sonner keeps the button clickable while the notice slides away; a second click must not undo twice.
    let done = false;
    toast(message, {
      duration: 8000,
      action: {
        label: 'Undo',
        onClick: () => {
          if (done) return;
          done = true;
          void undo()
            .catch((err) => toast.error(formError(err) ?? 'Could not undo that'))
            .finally(() => {
              qc.invalidateQueries({ queryKey: queryKeys.plan.all });
              qc.invalidateQueries({ queryKey: queryKeys.history.all });
              qc.invalidateQueries({ queryKey: queryKeys.places });
            });
        },
      },
    });
  };
}

/** After a move or copy: undo puts it back exactly, or takes the copy away. */
export function offerMoveUndo(offer: OfferUndo, entry: PlanEntry, to: { date: string; rowId: number; copy?: boolean }, result: { id: number }, rows: PlanRow[]) {
  const where = cellName(to.date, to.rowId, rows);
  if (to.copy) offer(`Copied “${entry.label}” to ${where}`, () => planApi.removeEntry(result.id));
  else offer(`Moved “${entry.label}” to ${where}`, () => planApi.moveEntry({ id: entry.id, date: entry.date, rowId: entry.rowId, position: entry.position }));
}
