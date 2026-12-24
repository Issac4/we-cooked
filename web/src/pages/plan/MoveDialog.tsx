import { useState } from 'react';
import type { PlanEntry, PlanRow } from '@wecooked/shared';
import { formError } from '../../lib/api';
import { planApi, usePlanMutation } from '../../lib/plan';
import { Dialog } from '../../components/Dialog';
import { Alert, Button, TextField } from '../../components/ui';
import { useMounted } from '../../lib/useMounted';
import { offerMoveUndo, useOfferUndo } from './undo';

interface MoveProps {
  onClose: () => void;
  rows: PlanRow[];
}

/** Move or copy one entry to another day and row (the touch-friendly alternative to dragging). */
export function MoveDialog({ entry, ...rest }: MoveProps & { entry: PlanEntry | null }) {
  return entry ? <MoveForm key={entry.id} entry={entry} {...rest} /> : null;
}

function MoveForm({ entry, onClose, rows }: MoveProps & { entry: PlanEntry }) {
  const mounted = useMounted();
  const move = usePlanMutation(planApi.moveEntry);
  const offerUndo = useOfferUndo();
  const [date, setDate] = useState(entry.date);
  const [rowId, setRowId] = useState(entry.rowId);
  const go = (copy: boolean) =>
    // mutateAsync, not mutate callbacks: the Undo notice must still appear if the box was closed mid-save.
    // Closing only if still open: by then another box may be open.
    move.mutateAsync({ id: entry.id, date, rowId, copy }).then(
      (r) => {
        if (mounted.current) onClose();
        offerMoveUndo(offerUndo, entry, { date, rowId, copy }, r, rows);
      },
      () => {}, // shown in the box from the mutation's error
    );
  return (
    <Dialog open onClose={onClose} title={`Move or copy “${entry.label}”`}>
      <TextField label="Day" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <label className="flex flex-col gap-1.5">
        <span className="text-secondary font-semibold text-ink-2">Row</span>
        <select value={rowId} onChange={(e) => setRowId(Number(e.target.value))} className="h-11 rounded-[10px] border border-line-strong bg-surface px-3">
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
      {formError(move.error) && <Alert>{formError(move.error)}</Alert>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" disabled={!date} busy={move.isPending && move.variables?.copy} onClick={() => go(true)}>
          Copy
        </Button>
        <Button disabled={!date} busy={move.isPending && !move.variables?.copy} onClick={() => go(false)}>
          Move
        </Button>
      </div>
    </Dialog>
  );
}
