import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays, EVENT_COLORS, eventTimeLabel, formatDuration, placeKey, startOfWeek, type EventColor, type EventColorNames, type EventKind, type PlanEntry, type PlanEvent, type PlanRow, type WeekStart } from '@wecooked/shared';
import { colorLabel, EVENT_LOOK } from '../../lib/eventColors';
import { fieldError, formError } from '../../lib/api';
import { dayInfo, planApi, usePlanMutation, useRecent, type DayInfo } from '../../lib/plan';
import { useAllRecipes } from '../../lib/recipes';
import { usePlaces } from '../../lib/places';
import { Dialog } from '../../components/Dialog';
import { Alert, Button, TextField } from '../../components/ui';
import { cellName, entryContent, offerMoveUndo, useOfferUndo } from './undo';

/** Day button used in "Also add to" and the repeat calendar. */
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

/**
 * Click a cell → type or pick → done. Tick more days to add the same thing to all of them.
 * With target.entry it edits that meal instead: same box, filled in, no extra days.
 */
export function AddEntryDialog({ target, onClose, week, awayDates, redDates, rows }: { target: AddTarget | null; onClose: () => void; week: DayInfo[]; awayDates: Set<string>; redDates: Set<string>; rows: PlanRow[] }) {
  const open = target !== null;
  const editing = target?.entry;
  const edit = usePlanMutation(planApi.editEntry);
  const offerUndo = useOfferUndo();
  const recipes = useAllRecipes(open);
  const recent = useRecent(open);
  const places = usePlaces(open);
  const add = usePlanMutation(planApi.addEntries);
  const [query, setQuery] = useState('');
  const [also, setAlso] = useState<Set<string>>(new Set());
  const [eatingOut, setEatingOut] = useState(false);
  useEffect(() => {
    if (open) {
      setQuery(target?.entry?.label ?? '');
      setAlso(new Set());
      setEatingOut(target?.entry?.eatingOut ?? false);
      add.reset();
      edit.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target?.date, target?.row.id, target?.entry?.id]);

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

  if (!target) return null;
  const pick = (s: Suggestion) => {
    if (editing) {
      const content = s.recipeId ? { recipeId: s.recipeId } : s.placeId ? { placeId: s.placeId } : { text: s.label, eatingOut };
      edit.mutate(
        { id: editing.id, ...content },
        {
          onSuccess: (now) => {
            onClose();
            if (now.label !== editing.label || now.recipeId !== editing.recipeId || now.placeId !== editing.placeId)
              offerUndo(`Changed “${editing.label}” to “${now.label}”`, () => planApi.editEntry({ id: editing.id, ...entryContent(editing) }));
          },
        },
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
      open={open}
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
      <p className="text-xs text-muted">{editing ? 'Enter picks the highlighted line. The meal stays on the same day and row.' : 'Enter picks the highlighted line. For other weeks, use Repeat… in the entry’s menu.'}</p>
    </Dialog>
  );
}

/** Month calendar to tick more dates for an existing entry, across weeks. */
export function RepeatDialog({ entry, onClose, weekStart, rows }: { entry: PlanEntry | null; onClose: () => void; weekStart: WeekStart; rows: PlanRow[] }) {
  const add = usePlanMutation(planApi.addEntries);
  const offerUndo = useOfferUndo();
  const [month, setMonth] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (entry) {
      setMonth(`${entry.date.slice(0, 7)}-01`);
      setPicked(new Set());
      add.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.id]);
  if (!entry || !month) return null;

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
      <p className="-mt-2 text-[13px] text-muted">Tick the days to add it to {rowName}, in any week.</p>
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
          <span key={d.dow} className={`text-[11px] font-semibold ${d.weekend ? 'text-holiday' : 'text-muted'}`}>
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
              className={`h-10 cursor-pointer rounded-lg text-sm ${
                isEntry ? 'bg-accent-soft font-semibold text-accent-ink' : on ? 'bg-accent font-semibold text-on-accent' : inMonth ? `hover:bg-sidebar ${d.weekend ? 'text-holiday' : ''}` : 'text-muted/60 hover:bg-sidebar'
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
            add.mutate(
              { dates: [...picked].sort(), rowId: entry.rowId, ...entryContent(entry) },
              {
                onSuccess: (added) => {
                  onClose();
                  offerUndo(`Added “${entry.label}” to ${added.length} ${added.length === 1 ? 'day' : 'days'}`, () => Promise.all(added.map((e) => planApi.removeEntry(e.id))));
                },
              },
            )
          }
        >
          {picked.size ? `Add to ${picked.size} ${picked.size === 1 ? 'day' : 'days'}` : 'Pick days'}
        </Button>
      </div>
    </Dialog>
  );
}

/** Move or copy one entry to another day and row (the touch-friendly alternative to dragging). */
export function MoveDialog({ entry, onClose, rows }: { entry: PlanEntry | null; onClose: () => void; rows: PlanRow[] }) {
  const move = usePlanMutation(planApi.moveEntry);
  const offerUndo = useOfferUndo();
  const [date, setDate] = useState('');
  const [rowId, setRowId] = useState(0);
  useEffect(() => {
    if (entry) {
      setDate(entry.date);
      setRowId(entry.rowId);
      move.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.id]);
  if (!entry) return null;
  const go = (copy: boolean) =>
    move.mutate(
      { id: entry.id, date, rowId, copy },
      {
        onSuccess: (r) => {
          onClose();
          offerMoveUndo(offerUndo, entry, { date, rowId, copy }, r, rows);
        },
      },
    );
  return (
    <Dialog open onClose={onClose} title={`Move or copy “${entry.label}”`}>
      <TextField label="Day" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-ink-2">Row</span>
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

const DURATIONS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360];

/** Create or edit an event: a whole-days banner (trip, visit) or a one-day event between meals. */
export function EventDialog({ open, onClose, event, defaultFrom, rows, colorNames }: { open: boolean; onClose: () => void; event?: PlanEvent; defaultFrom: string; rows: PlanRow[]; colorNames: EventColorNames }) {
  const save = usePlanMutation(planApi.saveEvent);
  const remove = usePlanMutation(planApi.removeEvent);
  const [name, setName] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [away, setAway] = useState(true);
  const [kind, setKind] = useState<EventKind>('days');
  const [afterRowId, setAfterRowId] = useState<number | null>(null);
  const [time, setTime] = useState('');
  const [durationMin, setDurationMin] = useState<number | null>(null);
  const [color, setColor] = useState<EventColor>('lavender');
  useEffect(() => {
    if (!open) return;
    setName(event?.name ?? '');
    setFrom(event?.from ?? defaultFrom);
    setTo(event?.to ?? defaultFrom);
    setAway(event?.away ?? true);
    setKind(event?.kind ?? 'days');
    setAfterRowId(event?.afterRowId ?? null);
    setTime(event?.time ?? '');
    setDurationMin(event?.durationMin ?? null);
    setColor(event?.color ?? 'lavender');
    save.reset();
    remove.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, event?.id]);
  const between = kind === 'between';

  return (
    <Dialog open={open} onClose={onClose} title={event ? 'Edit event' : 'Add event'}>
      <form
        className="flex flex-col gap-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          remove.reset();
          save.mutate({ id: event?.id, name, from, to: between ? from : to, away: between ? false : away, kind, afterRowId: between ? afterRowId : null, time: between ? time : '', durationMin: between ? durationMin : null, color }, { onSuccess: onClose });
        }}
        noValidate
      >
        <div role="group" aria-label="Kind of event" className="flex rounded-xl bg-sidebar p-[3px]">
          {(
            [
              ['days', 'Whole day(s)'],
              ['between', 'Between meals'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={`h-[38px] flex-1 cursor-pointer rounded-[9px] px-3 text-[13px] font-semibold ${kind === k ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="-mt-1.5 text-[13px] text-muted">
          {between ? 'One day, shown between two meal rows, e.g. an appointment that means an early lunch. Drag it on the week to move it.' : 'A banner above the week, e.g. a trip or someone visiting.'}
        </p>
        <TextField label="What is happening" autoFocus value={name} onChange={(e) => setName(e.target.value)} error={fieldError(save.error, 'name')} placeholder={between ? 'e.g. Massage - Beth, Swimming class' : 'e.g. Vacation, Grandma visiting'} />
        {between ? (
          <>
            <div className="flex flex-wrap gap-3">
              <TextField label="Day" type="date" className="flex-1" value={from} onChange={(e) => setFrom(e.target.value)} error={fieldError(save.error, 'from')} />
            </div>
            <div className="flex flex-wrap gap-3">
              <TextField label="Time (optional)" type="time" className="flex-1" value={time} onChange={(e) => setTime(e.target.value)} error={fieldError(save.error, 'time')} />
              <div className="flex flex-1 flex-col gap-1.5">
                <label htmlFor="event-duration" className="text-[13px] font-semibold text-ink-2">
                  How long (optional)
                </label>
                <select
                  id="event-duration"
                  value={durationMin ?? ''}
                  onChange={(e) => setDurationMin(e.target.value ? Number(e.target.value) : null)}
                  className="h-11 rounded-[10px] border border-line-strong bg-surface px-3"
                >
                  <option value="">—</option>
                  {[...new Set([...DURATIONS, ...(durationMin ? [durationMin] : [])])]
                    .sort((a, b) => a - b)
                    .map((m) => (
                      <option key={m} value={m}>
                        {formatDuration(m)}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="event-after" className="text-[13px] font-semibold text-ink-2">
                Show it
              </label>
              <select
                id="event-after"
                value={afterRowId ?? ''}
                onChange={(e) => setAfterRowId(e.target.value ? Number(e.target.value) : null)}
                className="h-11 rounded-[10px] border border-line-strong bg-surface px-3"
              >
                <option value="">At the top of the day</option>
                {rows.map((r) => (
                  <option key={r.id} value={r.id}>
                    After {r.name}
                  </option>
                ))}
              </select>
              <p className="text-[13px] text-muted">The time and length are only shown on the event; they do not move it.</p>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap gap-3">
              <TextField label="From" type="date" className="flex-1" value={from} onChange={(e) => setFrom(e.target.value)} error={fieldError(save.error, 'from')} />
              <TextField label="To" type="date" className="flex-1" value={to} onChange={(e) => setTo(e.target.value)} error={fieldError(save.error, 'to')} />
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-page p-3">
              <input type="checkbox" checked={away} onChange={(e) => setAway(e.target.checked)} className="mt-0.5 size-[18px] accent-accent" />
              <span className="flex flex-col gap-0.5">
                <span className="font-semibold">We are away, no meals at home</span>
                <span className="text-[13px] text-muted">Those days are greyed out so nobody plans them by accident. Untick for things like guests visiting.</span>
              </span>
            </label>
          </>
        )}
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-ink-2" id="event-color-label">
            Colour
          </span>
          <div role="radiogroup" aria-labelledby="event-color-label" className="flex flex-wrap gap-2">
            {/* Named colours show their meaning, so everyone uses red for the same thing. */}
            {EVENT_COLORS.map((c) =>
              colorNames[c] ? (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  aria-label={colorLabel(c, colorNames)}
                  title={colorLabel(c, colorNames)}
                  onClick={() => setColor(c)}
                  className={`flex h-8 cursor-pointer items-center gap-1.5 rounded-full pr-3 pl-1.5 text-[13px] font-semibold ${EVENT_LOOK[c].chip} ${color === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-surface' : ''}`}
                >
                  <span className={`size-5 rounded-full ${EVENT_LOOK[c].dot}`} aria-hidden="true" />
                  {colorNames[c]}
                </button>
              ) : null,
            )}
            {EVENT_COLORS.map((c) =>
              colorNames[c] ? null : (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  aria-label={EVENT_LOOK[c].label}
                  title={EVENT_LOOK[c].label}
                  onClick={() => setColor(c)}
                  className={`size-8 cursor-pointer rounded-full ${EVENT_LOOK[c].dot} ${color === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-surface' : ''}`}
                />
              ),
            )}
          </div>
          <span className={`self-start rounded-lg px-2.5 py-1 text-[12px] ${EVENT_LOOK[color].chip}`} aria-hidden="true">
            {between && eventTimeLabel({ time: time || null, durationMin }) ? <strong className="mr-1 font-semibold">{eventTimeLabel({ time: time || null, durationMin })}</strong> : null}
            {name.trim() || 'Preview'}
          </span>
        </div>
        {formError(save.error ?? remove.error) && <Alert>{formError(save.error ?? remove.error)}</Alert>}
        <div className="flex flex-wrap justify-end gap-2">
          {event && (
            <Button variant="danger" className="mr-auto" busy={remove.isPending} onClick={() => {
                save.reset();
                remove.mutate(event.id, { onSuccess: onClose });
              }}>
              Delete event
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            {event ? 'Save' : 'Add event'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
