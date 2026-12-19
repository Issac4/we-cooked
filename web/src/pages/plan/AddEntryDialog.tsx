import { useMemo, useState } from 'react';
import { placeKey, type PlanEntry, type PlanRow } from '@wecooked/shared';
import { formError } from '../../lib/api';
import { dayInfo, planApi, usePlanMutation, useRecent, type DayInfo } from '../../lib/plan';
import { useAllRecipes } from '../../lib/recipes';
import { usePlaces } from '../../lib/places';
import { Dialog } from '../../components/Dialog';
import { Alert } from '../../components/ui';
import { useMounted } from '../../lib/useMounted';
import { cellName, entryContent, useOfferUndo } from './undo';

/** Day button used in "Also add to". */
function DayChip({ day, on, home, note, onClick, red }: { day: DayInfo; on: boolean; home?: boolean; note?: string; red?: boolean; onClick: () => void }) {
  const look = home
    ? 'border-accent-soft bg-accent-soft text-accent-ink cursor-default'
    : on
      ? 'border-accent bg-accent text-on-accent'
      : `border-line-strong bg-surface ${red ? 'text-holiday' : 'text-ink-2'}`;
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={home}
      onClick={onClick}
      className={`flex size-[58px] cursor-pointer flex-col items-center justify-center rounded-xl border leading-[15px] ${look}`}
    >
      <span className="text-[11px]">{day.dow}</span>
      <span className="font-bold">{day.day}</span>
      <span className="text-[10px] leading-3">{note ?? ''}</span>
    </button>
  );
}

interface Suggestion {
  label: string;
  recipeId: number | null;
  placeId: number | null;
  kind: 'Recipe' | 'Eating out' | 'Text' | 'No recipe link';
}

export interface AddTarget {
  date: string;
  row: PlanRow;
  /** Set to change this meal instead of adding one. */
  entry?: PlanEntry;
}

interface AddEntryProps {
  onClose: () => void;
  week: DayInfo[];
  awayDates: Set<string>;
  redDates: Set<string>;
  rows: PlanRow[];
}

/**
 * Click a cell → type or pick → done. Tick more days to add the same thing to all of them.
 * With target.entry it edits that meal instead: same box, filled in, no extra days.
 */
export function AddEntryDialog({ target, ...rest }: AddEntryProps & { target: AddTarget | null }) {
  // A fresh form for each cell or meal, so nothing typed for the last one is left behind.
  return target ? <AddEntryForm key={`${target.date}:${target.row.id}:${target.entry?.id ?? 'new'}`} target={target} {...rest} /> : null;
}

function AddEntryForm({ target, onClose, week, awayDates, redDates, rows }: AddEntryProps & { target: AddTarget }) {
  const mounted = useMounted();
  const editing = target.entry;
  const edit = usePlanMutation(planApi.editEntry);
  const offerUndo = useOfferUndo();
  const recipes = useAllRecipes(true);
  const recent = useRecent(true);
  const places = usePlaces(true);
  const add = usePlanMutation(planApi.addEntries);
  const [query, setQuery] = useState(editing?.label ?? '');
  const [also, setAlso] = useState<Set<string>>(() => new Set());
  const [eatingOut, setEatingOut] = useState(editing?.eatingOut ?? false);

  const q = query.trim();
  const suggestions = useMemo((): Suggestion[] => {
    if (!q) return (recent.data ?? []).map((r) => ({ label: r.label, recipeId: r.recipeId, placeId: r.placeId, kind: r.recipeId ? 'Recipe' : r.placeId ? 'Eating out' : 'Text' }));
    const lower = q.toLowerCase();
    const key = placeKey(q);
    // Places first when the name matches, so "pizza hut" picks the Pizza Hut already on the list.
    const placeMatches = (places.data ?? [])
      .filter((p) => key && placeKey(p.name).includes(key))
      .sort((a, b) => Number(placeKey(b.name) === key) - Number(placeKey(a.name) === key))
      .slice(0, 4)
      .map((p) => ({ label: p.name, recipeId: null, placeId: p.id, kind: 'Eating out' as const }));
    const recipeMatches = (recipes.data?.recipes ?? [])
      .filter((r) => `${r.title} ${r.otherName}`.toLowerCase().includes(lower))
      .slice(0, 6)
      .map((r) => ({ label: r.title, recipeId: r.id as number | null, placeId: null, kind: 'Recipe' as const }));
    const samePlace = placeMatches.find((p) => placeKey(p.label) === key);
    const ordered = samePlace ? [samePlace, ...recipeMatches, ...placeMatches.filter((p) => p !== samePlace)] : [...recipeMatches, ...placeMatches];
    const exactRecipe = recipeMatches.some((m) => m.label.toLowerCase() === lower);
    // Ticked "Eating out" with the name of a place on the list: that place is already offered above.
    if (exactRecipe || (eatingOut && samePlace)) return eatingOut && samePlace ? [samePlace, ...ordered.filter((s) => s !== samePlace)] : ordered;
    return [...ordered, { label: q, recipeId: null, placeId: null, kind: 'No recipe link' as const }];
  }, [q, recent.data, recipes.data, places.data, eatingOut]);

  const pick = (s: Suggestion) => {
    if (editing) {
      const content = s.recipeId ? { recipeId: s.recipeId } : s.placeId ? { placeId: s.placeId } : { text: s.label, eatingOut };
      // mutateAsync, not mutate callbacks: the Undo notice must still appear if the box was closed mid-save.
      // Closing only if still open: by then another box may be open. A failure is shown in the box from the mutation's error.
      edit.mutateAsync({ id: editing.id, ...content }).then(
        (now) => {
          if (mounted.current) onClose();
          if (now.label !== editing.label || now.recipeId !== editing.recipeId || now.placeId !== editing.placeId)
            offerUndo(`Changed “${editing.label}” to “${now.label}”`, () => planApi.editEntry({ id: editing.id, ...entryContent(editing) }));
        },
        () => {},
      );
      return;
    }
    const dates = [target.date, ...[...also].filter((d) => d !== target.date)];
    const base = { dates, rowId: target.row.id };
    if (s.recipeId) add.mutate({ ...base, recipeId: s.recipeId }, { onSuccess: onClose });
    else if (s.placeId) add.mutate({ ...base, placeId: s.placeId }, { onSuccess: onClose });
    else add.mutate({ ...base, text: s.label, eatingOut }, { onSuccess: onClose });
  };
  const home = dayInfo(target.date);

  return (
    <Dialog
      open
      onClose={onClose}
      title={editing ? `Edit meal · ${cellName(target.date, target.row.id, rows)}` : `Add to ${target.row.name} · ${home.dow} ${home.day} ${home.month}${also.size ? ` + ${also.size} more` : ''}`}
      wide
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor="plan-dish" className="text-[13px] font-semibold text-ink-2">
          Type a dish, or search your recipes
        </label>
        <input
          id="plan-dish"
          autoFocus
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={(e) => editing && e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && suggestions[0]) {
              e.preventDefault();
              pick(suggestions[0]);
            }
          }}
          placeholder="e.g. soy chicken, or “Leftovers”"
          className="h-[46px] rounded-xl border-2 border-accent bg-surface px-3.5"
        />
        <label className="flex w-fit cursor-pointer items-center gap-2 pt-1 text-[13px]">
          <input type="checkbox" checked={eatingOut} onChange={(e) => setEatingOut(e.target.checked)} className="size-[18px] accent-accent" />
          <span>
            <span className="font-semibold">Eating out or takeaway</span>
            <span className="text-muted"> · nobody cooks this meal</span>
          </span>
        </label>
      </div>
      {!editing && (
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-ink-2">Also add to</span>
          <div role="group" aria-label="Also add to these days" className="flex flex-wrap gap-1.5">
            {week.map((d) => (
              <DayChip
                key={d.iso}
                day={d}
                home={d.iso === target.date}
                on={d.iso === target.date || also.has(d.iso)}
                red={d.weekend || redDates.has(d.iso)}
                note={awayDates.has(d.iso) ? 'away' : redDates.has(d.iso) ? 'holiday' : undefined}
                onClick={() =>
                  setAlso((s) => {
                    const next = new Set(s);
                    if (next.has(d.iso)) next.delete(d.iso);
                    else next.add(d.iso);
                    return next;
                  })
                }
              />
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold tracking-[0.06em] text-muted uppercase">{q ? 'Matches' : 'Recently planned'}</span>
        {suggestions.length === 0 && <p className="text-[13px] text-muted">Nothing planned yet. Type a dish above.</p>}
        {suggestions.map((s, i) => (
          <button
            key={`${s.recipeId ?? (s.placeId ? `p${s.placeId}` : 't')}-${s.label}-${s.kind}`}
            type="button"
            onClick={() => pick(s)}
            disabled={add.isPending || edit.isPending}
            className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 py-2 text-left ${i === 0 ? 'bg-accent-soft' : 'bg-page hover:bg-sidebar'}`}
          >
            <span className="font-medium">{s.kind === 'No recipe link' ? `${editing ? 'Use' : 'Add'} “${s.label}”${eatingOut ? ' as a new place' : ' as text'}` : s.label}</span>
            <span className="shrink-0 text-xs text-muted">{s.kind === 'No recipe link' && eatingOut ? 'Eating out' : s.kind}</span>
          </button>
        ))}
      </div>
      {formError(add.error ?? edit.error) && <Alert>{formError(add.error ?? edit.error)}</Alert>}
      <p className="text-xs text-muted">
        {editing ? 'Enter picks the highlighted line. The meal stays on the same day and row.' : 'Enter picks the highlighted line. For other weeks, use Repeat… in the entry’s menu.'}
      </p>
    </Dialog>
  );
}
