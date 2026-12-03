import { useEffect, useState } from 'react';
import { placeKey, type Place } from '@wecooked/shared';
import { fieldError, formError } from '../lib/api';
import { placesApi, usePlaceMutation, usePlaces } from '../lib/places';
import { Dialog } from './Dialog';
import { Alert, Button, TextField } from './ui';

/**
 * Add or edit a restaurant/takeaway. Renaming it to a name already on the list
 * offers to merge the two, like a payee list in a budgeting app.
 */
export function PlaceDialog({ open, placeId, onClose }: { open: boolean; placeId?: number | null; onClose: () => void }) {
  const places = usePlaces(open);
  const place = placeId ? places.data?.find((p) => p.id === placeId) : undefined;
  const save = usePlaceMutation(placesApi.update);
  const create = usePlaceMutation(placesApi.create);
  const merge = usePlaceMutation(placesApi.merge);
  const remove = usePlaceMutation(placesApi.remove);
  const [name, setName] = useState('');
  const [mapsUrl, setMapsUrl] = useState('');
  const [mergeInto, setMergeInto] = useState('');
  const editing = !!placeId;

  // Fill the form during render, not in an effect, so the box never shows empty for a moment and a
  // quick typist's first letters are never overwritten by the place's current name.
  const formFor = open && (!editing || place) ? `${placeId ?? 'new'}` : null;
  const [filledFor, setFilledFor] = useState<string | null>(null);
  if (formFor !== filledFor) {
    setFilledFor(formFor);
    if (formFor !== null) {
      setName(place?.name ?? '');
      setMapsUrl(place?.mapsUrl ?? '');
      setMergeInto('');
    }
  }
  useEffect(() => {
    if (formFor !== null) [save, create, merge, remove].forEach((m) => m.reset());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formFor]);

  if (!open || (editing && !place)) return null;
  const others = (places.data ?? []).filter((p) => p.id !== placeId);
  const key = placeKey(name);
  const twin: Place | undefined = key ? others.find((p) => placeKey(p.name) === key) : undefined;
  const busy = save.isPending || create.isPending || merge.isPending || remove.isPending;
  const err = save.error ?? create.error ?? merge.error ?? remove.error;
  const doMerge = (into: number) => merge.mutate({ id: placeId!, into }, { onSuccess: onClose });

  return (
    <Dialog open onClose={onClose} title={editing ? 'Edit place' : 'Add a place'}>
      <form
        className="flex flex-col gap-3.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (twin) return;
          if (editing) save.mutate({ id: placeId!, name, mapsUrl }, { onSuccess: onClose });
          else create.mutate({ name, mapsUrl }, { onSuccess: onClose });
        }}
      >
        <TextField label="Name" autoFocus value={name} onChange={(e) => setName(e.target.value)} error={fieldError(err, 'name')} placeholder="e.g. Pizza Hut, 美心皇宮" />
        {twin && (
          <div className="flex flex-col gap-2 rounded-xl bg-warn-soft p-3 text-[13px] text-warn-ink" role="status">
            <span>
              “{twin.name}” is already on the list.
              {editing ? ` Merge “${place!.name}” into it? Its ${place!.timesEaten === 1 ? 'meal moves' : `${place!.timesEaten} meals move`} to “${twin.name}”.` : ''}
            </span>
            {editing && (
              <Button size="sm" className="self-start" busy={merge.isPending} onClick={() => doMerge(twin.id)}>
                Merge into “{twin.name}”
              </Button>
            )}
          </div>
        )}
        <TextField
          label="Google Maps link (optional)"
          type="url"
          inputMode="url"
          value={mapsUrl}
          onChange={(e) => setMapsUrl(e.target.value)}
          error={fieldError(err, 'mapsUrl')}
          placeholder="https://maps.app.goo.gl/…"
          hint="In Google Maps, open the place, tap Share, then Copy link."
        />
        {editing && (
          <p className="text-[13px] text-muted">A new name shows on every meal at this place, past and future.</p>
        )}
        {formError(err) && !fieldError(err, 'name') && <Alert>{formError(err)}</Alert>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending || create.isPending} disabled={!!twin || !name.trim()}>
            {editing ? 'Save' : 'Add place'}
          </Button>
        </div>
      </form>

      {editing && others.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-line pt-3.5">
          <label htmlFor="merge-into" className="text-[13px] font-semibold text-ink-2">
            Same place under another name? Merge it
          </label>
          <div className="flex flex-wrap gap-2">
            <select id="merge-into" value={mergeInto} onChange={(e) => setMergeInto(e.target.value)} className="h-9 min-w-0 flex-1 rounded-[9px] border border-line-strong bg-surface px-2.5 text-[13px]">
              <option value="">Pick the name to keep…</option>
              {others.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <Button size="sm" variant="secondary" disabled={!mergeInto || busy} busy={merge.isPending} onClick={() => doMerge(Number(mergeInto))}>
              Merge
            </Button>
          </div>
        </div>
      )}
      {editing && place!.timesEaten === 0 && (
        <Button variant="danger" size="sm" className="self-start" busy={remove.isPending} onClick={() => remove.mutate(placeId!, { onSuccess: onClose })}>
          Delete place
        </Button>
      )}
    </Dialog>
  );
}
