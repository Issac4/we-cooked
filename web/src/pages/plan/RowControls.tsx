import { useState } from 'react';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import type { PlanRow } from '@wecooked/shared';
import { formError } from '../../lib/api';
import { planApi, usePlanMutation } from '../../lib/plan';
import { Menu } from '../../components/Menu';
import { Button } from '../../components/ui';

/** A row's name, with rename, reorder and delete while editing. */
export function RowLabel({ row, index, rows, editing }: { row: PlanRow; index: number; rows: PlanRow[]; editing: boolean }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(row.name);
  const rename = usePlanMutation(planApi.renameRow);
  const order = usePlanMutation(planApi.orderRows);
  const remove = usePlanMutation(planApi.removeRow);
  const swap = (dir: -1 | 1) => {
    const ids = rows.map((r) => r.id);
    [ids[index], ids[index + dir]] = [ids[index + dir]!, ids[index]!];
    order.mutate(ids);
  };
  return (
    <div className="flex flex-col gap-1 border-r border-line bg-page px-2 py-2.5">
      {renaming ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) rename.mutate({ id: row.id, name: name.trim() }, { onSuccess: () => setRenaming(false) });
          }}
        >
          <input
            autoFocus
            aria-label="Row name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setRenaming(false)}
            onKeyDown={(e) => e.key === 'Escape' && setRenaming(false)}
            className="h-8 w-full rounded-lg border border-line-strong bg-surface px-2 text-secondary"
          />
        </form>
      ) : (
        <div className="flex items-start justify-between gap-1">
          <span className="min-w-0 pt-1 pl-1 font-semibold break-words">{row.name}</span>
          {editing && (
            <Menu
              label={`Options for row ${row.name}`}
              items={[
                { label: 'Rename', onSelect: () => (setName(row.name), setRenaming(true)) },
                { label: 'Move up', disabled: index === 0, onSelect: () => swap(-1) },
                { label: 'Move down', disabled: index === rows.length - 1, onSelect: () => swap(1) },
                {
                  label: 'Delete row',
                  danger: true,
                  disabled: rows.length <= 1,
                  onSelect: () => window.confirm(`Delete the “${row.name}” row and everything planned in it?`) && remove.mutate(row.id),
                },
              ]}
            />
          )}
        </div>
      )}
      {(order.error || remove.error || rename.error) && <span className="text-secondary text-danger">{formError(order.error ?? remove.error ?? rename.error)}</span>}
    </div>
  );
}

/** "+ Add row", opening a small form. */
export function AddRow() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const add = usePlanMutation(planApi.addRow);
  if (!open) {
    return (
      <Button variant="ghost" size="sm" className="text-accent" onClick={() => setOpen(true)}>
        <Plus size={14} aria-hidden="true" /> Add row
      </Button>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim())
          add.mutate(name.trim(), {
            onSuccess: () => (setName(''), setOpen(false)),
            onError: (err) => toast.error(formError(err) ?? 'Could not add the row'),
          });
      }}
    >
      <label htmlFor="new-row" className="font-semibold">
        Row name
      </label>
      <input
        id="new-row"
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="e.g. Dessert, Kids’ snack"
        className="h-9 w-60 rounded-[10px] border border-line-strong bg-surface px-3"
      />
      <Button type="submit" size="sm" busy={add.isPending} disabled={!name.trim()}>
        Add
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </form>
  );
}
