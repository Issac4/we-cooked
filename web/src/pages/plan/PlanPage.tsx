import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { DndContext, MeasuringStrategy, MouseSensor, pointerWithin, rectIntersection, type CollisionDetection, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { toast } from 'sonner';
import { BookOpen, CalendarClock, Check, ChevronLeft, ChevronRight, Pencil, Plane, Plus, ShoppingCart, Store } from 'lucide-react';
import { addDays, EVENT_COLORS, eventTimeLabel, startOfWeek, type PlanEntry, type PlanEvent, type PlanRow, type PlanView } from '@wecooked/shared';
import { formError } from '../../lib/api';
import { dayInfo, planApi, rangeLabel, todayIso, usePlan, usePlanMutation, useSettings, weekDays, weekFromUrl, type DayInfo } from '../../lib/plan';
import { Menu } from '../../components/Menu';
import { byTime, EVENT_LOOK } from '../../lib/eventColors';
import { useIsDesktop } from '../../lib/media';
import { RequireMember } from '../../components/RequireMember';
import { Alert, Button } from '../../components/ui';
import { PlaceDialog } from '../../components/PlaceDialog';
import { AddEntryDialog, EventDialog, MoveDialog, RepeatDialog, type AddTarget } from './dialogs';
import { offerMoveUndo, useOfferUndo } from './undo';

/** "Sat 21 – Sun 22 Nov" */
function eventDates(e: PlanEvent): string {
  const a = dayInfo(e.from);
  const b = dayInfo(e.to);
  if (e.from === e.to) return `${a.dow} ${a.day} ${a.month}`;
  return a.month === b.month ? `${a.dow} ${a.day} – ${b.dow} ${b.day} ${b.month}` : `${a.dow} ${a.day} ${a.month} – ${b.dow} ${b.day} ${b.month}`;
}

/** Meals drop on meal cells; between-meals events only on the gaps, matched to the pointer (gaps are thin). */
const collision: CollisionDetection = (args) => {
  const isEvent = !!args.active.data.current?.event;
  const scoped = { ...args, droppableContainers: args.droppableContainers.filter((c) => !!c.data.current?.gap === isEvent) };
  if (!isEvent) return rectIntersection(scoped);
  const hit = pointerWithin(scoped);
  return hit.length ? hit : rectIntersection(scoped);
};

const AWAY_BG = 'bg-[repeating-linear-gradient(135deg,var(--wc-sidebar)_0_8px,var(--wc-line)_8px_16px)]';

interface Actions {
  /** Edit mode: add buttons, meal menus, meal dragging and row tools. Events can be changed in either mode. */
  editing: boolean;
  add: (t: AddTarget) => void;
  edit: (e: PlanEntry) => void;
  repeat: (e: PlanEntry) => void;
  move: (e: PlanEntry) => void;
  remove: (e: PlanEntry) => void;
  markEatingOut: (e: PlanEntry, eatingOut: boolean) => void;
  editPlace: (e: PlanEntry) => void;
}

function EntryChip({ entry, actions, draggable = false }: { entry: PlanEntry; actions: Actions; draggable?: boolean }) {
  const drag = useDraggable({ id: `entry:${entry.id}`, data: { entry }, disabled: !draggable || !actions.editing });
  const style = drag.transform ? { transform: `translate(${drag.transform.x}px, ${drag.transform.y}px)`, zIndex: 40, position: 'relative' as const } : undefined;
  const look = entry.recipeId ? 'bg-accent-soft text-accent-ink' : entry.eatingOut ? 'bg-warn-soft text-warn-ink' : 'bg-sidebar text-ink-2';
  return (
    <div ref={drag.setNodeRef} style={style} className={`flex items-start gap-0.5 rounded-lg ${drag.isDragging ? 'shadow-lg' : ''}`} {...drag.attributes} {...drag.listeners} role="group" aria-label={entry.label}>
      {entry.recipeId ? (
        <Link to={`/recipes/${entry.recipeId}`} draggable={false} className={`flex min-w-0 flex-1 gap-1.5 rounded-lg px-2 py-1.5 text-[13px] leading-[17px] font-medium no-underline hover:text-accent-ink ${look}`}>
          <BookOpen size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{entry.label}</span>
        </Link>
      ) : entry.eatingOut && entry.mapsUrl ? (
        <a href={entry.mapsUrl} target="_blank" rel="noreferrer" draggable={false} title="Open in Google Maps" className={`flex min-w-0 flex-1 gap-1.5 rounded-lg px-2 py-1.5 text-[13px] leading-[17px] font-medium no-underline hover:underline ${look}`}>
          <Store size={13} className="mt-0.5 shrink-0" aria-label="Eating out" />
          <span className="min-w-0 break-words">{entry.label}</span>
        </a>
      ) : entry.eatingOut ? (
        <span className={`flex min-w-0 flex-1 gap-1.5 rounded-lg px-2 py-1.5 text-[13px] leading-[17px] font-medium ${look}`}>
          <Store size={13} className="mt-0.5 shrink-0" aria-label="Eating out" />
          <span className="min-w-0 break-words">{entry.label}</span>
        </span>
      ) : (
        <span className={`min-w-0 flex-1 rounded-lg px-2 py-1.5 text-[13px] leading-[17px] break-words ${look}`}>{entry.label}</span>
      )}
      {actions.editing && (
        <Menu
          label={`Options for ${entry.label}`}
          align="right"
          items={[
            { label: 'Edit…', onSelect: () => actions.edit(entry) },
            { label: 'Repeat on other days…', onSelect: () => actions.repeat(entry) },
            { label: 'Move or copy…', onSelect: () => actions.move(entry) },
            ...(entry.placeId ? [{ label: 'Edit place…', onSelect: () => actions.editPlace(entry) }] : []),
            ...(entry.recipeId
              ? []
              : [{ label: entry.eatingOut ? 'Mark as cooked at home' : 'Mark as eating out', onSelect: () => actions.markEatingOut(entry, !entry.eatingOut) }]),
            { label: 'Remove', danger: true, onSelect: () => actions.remove(entry) },
          ]}
        />
      )}
    </div>
  );
}

function Cell({ day, row, entries, away, today, red, actions }: { day: DayInfo; row: PlanRow; entries: PlanEntry[]; away: boolean; today: boolean; red: boolean; actions: Actions }) {
  const drop = useDroppable({ id: `cell:${day.iso}:${row.id}`, data: { date: day.iso, rowId: row.id } });
  const bg = away ? AWAY_BG : drop.isOver ? 'bg-accent-soft/60' : today ? 'bg-accent-soft/25' : red ? 'bg-holiday/[0.03]' : '';
  return (
    <div ref={drop.setNodeRef} className={`flex ${actions.editing ? 'min-h-[104px]' : 'min-h-[64px]'} flex-col gap-1.5 border-r border-line p-2 last:border-r-0 ${bg}`}>
      {entries.map((e) => (
        <EntryChip key={e.id} entry={e} actions={actions} draggable />
      ))}
      {away ? (
        <div className="mt-auto flex flex-col items-start">
          <span className="text-xs font-semibold text-muted">Away</span>
          {actions.editing && (
            <button type="button" onClick={() => actions.add({ date: day.iso, row })} className="cursor-pointer py-0.5 text-xs text-muted underline">
              Add anyway
            </button>
          )}
        </div>
      ) : (
        actions.editing && (
          <button
            type="button"
            aria-label={`Add to ${row.name} on ${day.long} ${day.day} ${day.month}`}
            onClick={() => actions.add({ date: day.iso, row })}
            className="mt-auto flex h-7 cursor-pointer items-center justify-center rounded-lg border border-dashed border-line-strong text-muted hover:border-muted hover:text-ink"
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        )
      )}
    </div>
  );
}

function RowLabel({ row, index, rows, editing }: { row: PlanRow; index: number; rows: PlanRow[]; editing: boolean }) {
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
          <input autoFocus aria-label="Row name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => setRenaming(false)} onKeyDown={(e) => e.key === 'Escape' && setRenaming(false)} className="h-8 w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px]" />
        </form>
      ) : (
        <div className="flex items-start justify-between gap-1">
          <span className="pt-1 pl-1 leading-[18px] font-semibold">{row.name}</span>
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
      {(order.error || remove.error || rename.error) && <span className="text-xs text-danger">{formError(order.error ?? remove.error ?? rename.error)}</span>}
    </div>
  );
}

function AddRow() {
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
      <input id="new-row" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dessert, Kids’ snack" className="h-9 w-60 rounded-[10px] border border-line-strong bg-surface px-3" />
      <Button type="submit" size="sm" busy={add.isPending} disabled={!name.trim()}>
        Add
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </form>
  );
}

/** A between-meals event: "14:15 Massage - Beth". Draggable on the week grid. */
function BetweenChip({ event, onEdit, draggable = false }: { event: PlanEvent; onEdit: (e: PlanEvent) => void; draggable?: boolean }) {
  const drag = useDraggable({ id: `event:${event.id}`, data: { event }, disabled: !draggable });
  const style = drag.transform ? { transform: `translate(${drag.transform.x}px, ${drag.transform.y}px)`, zIndex: 40, position: 'relative' as const } : undefined;
  return (
    <button
      ref={drag.setNodeRef}
      type="button"
      style={style}
      onClick={() => onEdit(event)}
      {...drag.attributes}
      {...drag.listeners}
      aria-label={`${eventTimeLabel(event) ? `${eventTimeLabel(event)} ` : ''}${event.name}${draggable ? ', drag to move' : ''}`}
      className={`flex w-full cursor-pointer items-start gap-1.5 rounded-lg px-2 py-1 text-left text-[12px] leading-4 ${EVENT_LOOK[event.color].chip} ${drag.isDragging ? 'shadow-lg' : ''}`}
    >
      <CalendarClock size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col">
        {eventTimeLabel(event) && <strong className="font-semibold tabular-nums">{eventTimeLabel(event)}</strong>}
        <span className="[overflow-wrap:anywhere]">{event.name}</span>
      </span>
    </button>
  );
}

/** The gap after a row (or above the first): holds between-meals events, and is a drop target for them. */
function GapCell({ day, afterRowId, events, onEdit, dragging }: { day: DayInfo; afterRowId: number | null; events: PlanEvent[]; onEdit: (e: PlanEvent) => void; dragging: boolean }) {
  const drop = useDroppable({ id: `gap:${day.iso}:${afterRowId ?? 'top'}`, data: { gap: true, date: day.iso, afterRowId } });
  return (
    <div
      ref={drop.setNodeRef}
      data-testid={`gap-${day.iso}-${afterRowId ?? 'top'}`}
      className={`flex min-h-2 flex-col gap-1 border-r border-line px-2 last:border-r-0 ${events.length ? 'py-1.5' : dragging ? 'py-1' : ''} ${drop.isOver ? 'bg-accent-soft' : dragging ? 'bg-sidebar/70' : ''}`}
    >
      {events.map((e) => (
        <BetweenChip key={e.id} event={e} onEdit={onEdit} draggable />
      ))}
      {dragging && !events.length && <span className="h-3 rounded border border-dashed border-line-strong" aria-hidden="true" />}
    </div>
  );
}

function GapBand({ days, afterRowId, events, onEdit, dragging }: { days: DayInfo[]; afterRowId: number | null; events: PlanEvent[]; onEdit: (e: PlanEvent) => void; dragging: boolean }) {
  if (!dragging && events.length === 0) return null;
  return (
    <div className="grid grid-cols-[116px_repeat(7,minmax(126px,1fr))] border-b border-line bg-page/60">
      <div className="border-r border-line" />
      {days.map((d) => (
        <GapCell key={d.iso} day={d} afterRowId={afterRowId} events={events.filter((e) => e.from === d.iso).sort(byTime)} onEdit={onEdit} dragging={dragging} />
      ))}
    </div>
  );
}

/** Between-meals events, with any whose row has gone treated as top of the day. */
function betweenSlot(e: PlanEvent, rows: PlanRow[]): number | null {
  return e.afterRowId !== null && rows.some((r) => r.id === e.afterRowId) ? e.afterRowId : null;
}

function EventBars({ events, days, onEdit, onAdd }: { events: PlanEvent[]; days: DayInfo[]; onEdit: (e: PlanEvent) => void; onAdd: () => void }) {
  const first = days[0]!.iso;
  const last = days[6]!.iso;
  return (
    <div className="grid grid-cols-[116px_repeat(7,minmax(126px,1fr))] gap-y-1 border-b border-line py-1.5">
      <div className="row-span-full flex items-center px-4 text-xs font-semibold tracking-[0.06em] text-muted uppercase" style={{ gridRow: `1 / span ${Math.max(1, events.length)}` }}>
        Events
      </div>
      {events.length === 0 && (
        <button type="button" onClick={onAdd} className="col-[2/9] mx-1.5 h-[34px] cursor-pointer rounded-lg border border-dashed border-line-strong px-3 text-left text-muted hover:text-ink">
          Nothing this week. Add a trip, a visit or a party so you plan around it.
        </button>
      )}
      {events.map((e, i) => {
        const a = days.findIndex((d) => d.iso >= (e.from < first ? first : e.from));
        const b = days.findIndex((d) => d.iso === (e.to > last ? last : e.to));
        return (
          <button
            key={e.id}
            type="button"
            onClick={() => onEdit(e)}
            style={{ gridColumn: `${a + 2} / ${b + 3}`, gridRow: i + 1 }}
            className={`mx-1.5 flex min-h-[34px] cursor-pointer items-center gap-2 rounded-lg px-3 text-left text-[13px] ${e.away ? `${AWAY_BG} border border-dashed border-muted text-ink-2` : EVENT_LOOK[e.color].chip}`}
          >
            {e.away && <Plane size={14} className="shrink-0" aria-hidden="true" />}
            <span className="truncate">
              <strong className="font-semibold">{e.name}</strong>
              {e.away ? ' · away, no meals at home' : ''}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function WeekGrid({ view, days, actions, onEditEvent, onAddEvent }: { view: PlanView; days: DayInfo[]; actions: Actions; onEditEvent: (e: PlanEvent) => void; onAddEvent: () => void }) {
  const today = todayIso();
  const holidays = new Map(view.holidays.map((h) => [h.date, h.name]));
  const away = (iso: string) => view.events.some((e) => e.away && e.from <= iso && iso <= e.to);
  const altDown = useRef(false);
  const move = usePlanMutation(planApi.moveEntry);
  const moveEvent = usePlanMutation(planApi.moveEvent);
  const offerUndo = useOfferUndo();
  const [draggingEvent, setDraggingEvent] = useState(false);
  const between = view.events.filter((e) => e.kind === 'between');
  const inGap = (afterRowId: number | null) => between.filter((e) => betweenSlot(e, view.rows) === afterRowId);
  useEffect(() => {
    const set = (e: KeyboardEvent) => (altDown.current = e.altKey);
    // Alt released in another window never sends keyup here.
    const reset = () => (altDown.current = false);
    window.addEventListener('keydown', set);
    window.addEventListener('keyup', set);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', set);
      window.removeEventListener('keyup', set);
      window.removeEventListener('blur', reset);
    };
  }, []);
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }));

  // Letting go after a drag also counts as a click on the link under the pointer. dnd-kit stops the
  // click reaching React but not the browser following the link, so block that during the drag.
  const blockClick = useRef<((e: MouseEvent) => void) | null>(null);
  const releaseClick = () => {
    const block = blockClick.current;
    if (block) setTimeout(() => window.removeEventListener('click', block, true), 100);
    blockClick.current = null;
  };
  // Leaving the page mid-drag must not leave the click blocker behind.
  useEffect(
    () => () => {
      if (blockClick.current) window.removeEventListener('click', blockClick.current, true);
    },
    [],
  );
  const onDragStart = (e: DragStartEvent) => {
    setDraggingEvent(!!e.active.data.current?.event);
    releaseClick();
    blockClick.current = (ev) => ev.preventDefault();
    window.addEventListener('click', blockClick.current, true);
  };
  const onDragEnd = (e: DragEndEvent) => {
    setDraggingEvent(false);
    releaseClick();
    const event = e.active.data.current?.event as PlanEvent | undefined;
    if (event) {
      const gap = e.over?.data.current as { gap?: boolean; date: string; afterRowId: number | null } | undefined;
      if (!gap?.gap || (gap.date === event.from && gap.afterRowId === betweenSlot(event, view.rows))) return;
      moveEvent.mutate({ id: event.id, date: gap.date, afterRowId: gap.afterRowId });
      return;
    }
    const entry = e.active.data.current?.entry as PlanEntry | undefined;
    const target = e.over?.data.current as { gap?: boolean; date: string; rowId: number } | undefined;
    if (!entry || !target || target.gap) return;
    const copy = altDown.current || (e.activatorEvent as MouseEvent).altKey;
    if (!copy && target.date === entry.date && target.rowId === entry.rowId) return;
    const to = { date: target.date, rowId: target.rowId, copy };
    move.mutate({ id: entry.id, ...to }, { onSuccess: (r) => offerMoveUndo(offerUndo, entry, to, r, view.rows) });
  };

  return (
    // Drop lines for events appear only once a drag starts, so keep measuring while dragging.
    <DndContext sensors={sensors} measuring={{ droppable: { strategy: MeasuringStrategy.Always } }} collisionDetection={collision} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => (setDraggingEvent(false), releaseClick())}>
      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <div className="min-w-[1010px]">
          <div className="grid grid-cols-[116px_repeat(7,minmax(126px,1fr))] border-b border-line bg-page">
            <div className="flex items-end px-4 py-2.5 text-xs text-muted">{view.holidays.length ? 'Holidays in red' : ''}</div>
            {days.map((d) => {
              const isToday = d.iso === today;
              const holiday = holidays.get(d.iso);
              const red = d.weekend || !!holiday;
              return (
                <div key={d.iso} className={`flex flex-col items-center gap-px px-1.5 pt-2 pb-1.5 ${isToday ? 'bg-accent-soft' : ''} ${red ? 'text-holiday' : isToday ? 'text-accent-ink' : 'text-ink-2'}`}>
                  <span className="text-xs font-semibold tracking-[0.06em] uppercase">{isToday ? 'Today' : d.dow}</span>
                  <span className="text-lg font-bold">{d.day}</span>
                  <span className="min-h-[14px] text-center text-[11px] leading-[14px] font-semibold">{holiday ?? ''}</span>
                </div>
              );
            })}
          </div>
          <EventBars events={view.events.filter((e) => e.kind === 'days')} days={days} onEdit={onEditEvent} onAdd={onAddEvent} />
          <GapBand days={days} afterRowId={null} events={inGap(null)} onEdit={onEditEvent} dragging={draggingEvent} />
          {view.rows.map((row, ri) => (
            <Fragment key={row.id}>
            <div className="grid grid-cols-[116px_repeat(7,minmax(126px,1fr))] border-b border-line">
              <RowLabel row={row} index={ri} rows={view.rows} editing={actions.editing} />
              {days.map((d) => (
                <Cell
                  key={d.iso}
                  day={d}
                  row={row}
                  entries={view.entries.filter((e) => e.date === d.iso && e.rowId === row.id)}
                  away={away(d.iso)}
                  today={d.iso === today}
                  red={d.weekend || holidays.has(d.iso)}
                  actions={actions}
                />
              ))}
            </div>
            <GapBand days={days} afterRowId={row.id} events={inGap(row.id)} onEdit={onEditEvent} dragging={draggingEvent} />
            </Fragment>
          ))}
          {actions.editing && (
            <div className="px-3 py-2.5">
              <AddRow />
            </div>
          )}
        </div>
      </div>
      {(move.isError || moveEvent.isError) && <Alert>{formError(move.error ?? moveEvent.error)}</Alert>}
    </DndContext>
  );
}

/** What the colours of this week's events mean, for the ones the household named. Hidden when there are none. */
function ColourKey({ view }: { view: PlanView }) {
  const used = new Set(view.events.filter((e) => !e.away).map((e) => e.color));
  const named = EVENT_COLORS.filter((c) => used.has(c) && view.eventColorNames[c]);
  if (named.length === 0) return null;
  return (
    <ul aria-label="Event colours" className="-mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
      {named.map((c) => (
        <li key={c} className="flex items-center gap-1.5">
          <span className={`size-3 rounded-full ${EVENT_LOOK[c].dot}`} aria-hidden="true" />
          <span>
            <span className="sr-only">{EVENT_LOOK[c].label}: </span>
            {view.eventColorNames[c]}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Phone: a week strip, then one card per day. */
function DayList({ view, days, actions, onEditEvent }: { view: PlanView; days: DayInfo[]; actions: Actions; onEditEvent: (e: PlanEvent) => void }) {
  const today = todayIso();
  const holidays = new Map(view.holidays.map((h) => [h.date, h.name]));
  const awayEvent = (iso: string) => view.events.find((e) => e.away && e.from <= iso && iso <= e.to);
  return (
    <div className="flex flex-col gap-3.5">
      <div className="grid grid-cols-7 gap-1">
        {days.map((d) => {
          const red = d.weekend || holidays.has(d.iso);
          const look = d.iso === today ? 'bg-accent text-on-accent' : awayEvent(d.iso) ? `${AWAY_BG} border border-dashed border-muted` : 'border border-line bg-surface';
          return (
            <a key={d.iso} href={`#day-${d.iso}`} className={`flex flex-col items-center rounded-[10px] py-1.5 leading-4 no-underline ${look} ${red && d.iso !== today ? 'text-holiday' : d.iso === today ? '' : 'text-ink-2'}`}>
              <span className="text-[11px]">{d.dow}</span>
              <span className="font-bold">{d.day}</span>
            </a>
          );
        })}
      </div>
      {view.events.filter((e) => e.kind === 'days').map((e) => (
        <button key={e.id} type="button" onClick={() => onEditEvent(e)} className={`flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2.5 text-left text-[13px] ${e.away ? `${AWAY_BG} border border-dashed border-muted text-ink-2` : EVENT_LOOK[e.color].chip}`}>
          {e.away && <Plane size={15} aria-hidden="true" />}
          <span>
            <strong className="font-semibold">{e.name}</strong> · {eventDates(e)}
            {e.away ? ' · away' : ''}
          </span>
        </button>
      ))}
      {days.map((d) => {
        const away = awayEvent(d.iso);
        const holiday = holidays.get(d.iso);
        const gap = (afterRowId: number | null) => {
          const list = view.events.filter((e) => e.kind === 'between' && e.from === d.iso && betweenSlot(e, view.rows) === afterRowId).sort(byTime);
          return list.length ? (
            <div className="flex flex-col gap-1 border-t border-line pt-2 pl-[86px]">
              {list.map((e) => (
                <BetweenChip key={e.id} event={e} onEdit={onEditEvent} />
              ))}
            </div>
          ) : null;
        };
        return (
          <section key={d.iso} id={`day-${d.iso}`} className={`flex scroll-mt-4 flex-col gap-2 rounded-2xl border border-line p-3.5 ${away ? AWAY_BG : 'bg-surface'}`}>
            <h2 className={`text-base font-bold ${d.weekend || holiday ? 'text-holiday' : ''}`}>
              {d.iso === today ? 'Today · ' : ''}
              {d.dow} {d.day} {d.month}
              {holiday && <span className="ml-2 text-xs font-semibold">{holiday}</span>}
              {away && <span className="ml-2 text-xs font-semibold text-muted">Away · {away.name}</span>}
            </h2>
            {gap(null)}
            {view.rows.map((row) => (
              <Fragment key={row.id}>
              <div className="flex items-start gap-2.5 border-t border-line pt-2">
                <span className="w-[76px] shrink-0 pt-1.5 text-xs font-semibold text-muted">{row.name}</span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  {view.entries
                    .filter((e) => e.date === d.iso && e.rowId === row.id)
                    .map((e) => (
                      <EntryChip key={e.id} entry={e} actions={actions} />
                    ))}
                  {actions.editing ? (
                    <button
                      type="button"
                      aria-label={`Add to ${row.name}, ${d.long} ${d.day} ${d.month}`}
                      onClick={() => actions.add({ date: d.iso, row })}
                      className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-dashed border-line-strong text-muted"
                    >
                      <Plus size={14} aria-hidden="true" />
                    </button>
                  ) : (
                    !view.entries.some((e) => e.date === d.iso && e.rowId === row.id) && <span className="pt-1.5 text-[13px] text-muted">–</span>
                  )}
                </div>
              </div>
              {gap(row.id)}
              </Fragment>
            ))}
          </section>
        );
      })}
      {actions.editing && <AddRow />}
    </div>
  );
}

function Planner() {
  const settings = useSettings();
  const [params, setParams] = useSearchParams();
  const weekStart = settings.data?.weekStart ?? 'monday';
  const start = settings.data ? startOfWeek(weekFromUrl(params.get('week')), weekStart) : null;
  const plan = usePlan(start);
  const days = useMemo(() => (start ? weekDays(start) : []), [start]);
  const desktop = useIsDesktop();

  const [adding, setAdding] = useState<AddTarget | null>(null);
  const [repeating, setRepeating] = useState<PlanEntry | null>(null);
  const [moving, setMoving] = useState<PlanEntry | null>(null);
  const [placeId, setPlaceId] = useState<number | null>(null);
  const [eventDialog, setEventDialog] = useState<{ open: boolean; event?: PlanEvent }>({ open: false });
  const remove = usePlanMutation(planApi.removeEntry);
  const mark = usePlanMutation(planApi.markEatingOut);
  const copyWeek = usePlanMutation(planApi.copyWeek);
  const offerUndo = useOfferUndo();
  // A planned week opens to read; an empty one opens ready to plan. Decided once per week, so adding
  // the first meal doesn't flip it back to reading.
  const [mode, setMode] = useState<{ week: string; editing: boolean } | null>(null);
  if (start && plan.data && !plan.isPlaceholderData && mode?.week !== start) {
    setMode({ week: start, editing: plan.data.entries.length === 0 });
  }
  const editing = mode?.week === start ? mode.editing : false;

  const actions: Actions = {
    editing,
    add: setAdding,
    edit: (e) => {
      const row = plan.data?.rows.find((r) => r.id === e.rowId);
      if (row) setAdding({ date: e.date, row, entry: e });
    },
    repeat: setRepeating,
    move: setMoving,
    remove: (e) =>
      remove.mutate(e.id, {
        onSuccess: () =>
          offerUndo(`Removed “${e.label}”`, () => planApi.restoreEntry({ date: e.date, rowId: e.rowId, position: e.position, recipeId: e.recipeId, placeId: e.placeId, label: e.label })),
      }),
    editPlace: (e) => setPlaceId(e.placeId),
    markEatingOut: (e, eatingOut) =>
      mark.mutate(
        { id: e.id, eatingOut },
        {
          onSuccess: () => offerUndo(`Marked “${e.label}” as ${eatingOut ? 'eating out' : 'cooked at home'}`, () => planApi.markEatingOut({ id: e.id, eatingOut: !eatingOut })),
          onError: (err) => toast.error(formError(err) ?? 'Could not change it'),
        },
      ),
  };
  const goWeek = (iso: string | null) => {
    const next = new URLSearchParams(params);
    if (iso) next.set('week', iso);
    else next.delete('week');
    setParams(next);
  };

  if (!start || !plan.data) {
    return plan.isError || settings.isError ? <Alert>{formError(plan.error ?? settings.error)}</Alert> : null;
  }
  // While the next week loads, the last one's answer is still shown: keep only events that touch this week.
  const view = { ...plan.data, events: plan.data.events.filter((e) => e.from <= days[6]!.iso && e.to >= days[0]!.iso) };
  const awayDates = new Set(days.filter((d) => view.events.some((e) => e.away && e.from <= d.iso && d.iso <= e.to)).map((d) => d.iso));
  const redDates = new Set(view.holidays.map((h) => h.date));
  const isThisWeek = start === startOfWeek(todayIso(), weekStart);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[28px] leading-9 font-bold tracking-tight">Meal plan</h1>
          <div className="flex items-center gap-1 rounded-xl border border-line-strong bg-surface p-[3px]">
            <button type="button" aria-label="Previous week" onClick={() => goWeek(addDays(start, -7))} className="flex size-9 cursor-pointer items-center justify-center rounded-[9px] hover:bg-sidebar">
              <ChevronLeft size={16} />
            </button>
            <span className="min-w-[150px] px-2 text-center font-semibold" aria-live="polite">
              {rangeLabel(start)}
            </span>
            <button type="button" aria-label="Next week" onClick={() => goWeek(addDays(start, 7))} className="flex size-9 cursor-pointer items-center justify-center rounded-[9px] hover:bg-sidebar">
              <ChevronRight size={16} />
            </button>
          </div>
          {!isThisWeek && (
            <Button variant="secondary" onClick={() => goWeek(null)}>
              This week
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link to={`/plan/shopping?week=${start}`} className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-[18px] font-semibold text-ink no-underline transition hover:bg-sidebar">
            <ShoppingCart size={16} aria-hidden="true" /> Shopping list
          </Link>
          <Button variant="secondary" onClick={() => setEventDialog({ open: true })}>
            Add event
          </Button>
          {editing && view.entries.length === 0 && (
            <Button
              variant="secondary"
              busy={copyWeek.isPending}
              onClick={() =>
                copyWeek.mutate(
                  { from: addDays(start, -7), to: start },
                  { onSuccess: (r) => toast.success(`Copied ${(r as { copied: number }).copied} meals from last week`), onError: (err) => toast.error(formError(err) ?? 'Could not copy') },
                )
              }
            >
              Copy last week
            </Button>
          )}
          {editing ? (
            <Button onClick={() => setMode({ week: start, editing: false })}>
              <Check size={16} aria-hidden="true" /> Done
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => setMode({ week: start, editing: true })}>
              <Pencil size={15} aria-hidden="true" /> Edit week
            </Button>
          )}
        </div>
      </header>

      <ColourKey view={view} />

      {desktop ? (
        <WeekGrid view={view} days={days} actions={actions} onEditEvent={(e) => setEventDialog({ open: true, event: e })} onAddEvent={() => setEventDialog({ open: true })} />
      ) : (
        <DayList view={view} days={days} actions={actions} onEditEvent={(e) => setEventDialog({ open: true, event: e })} />
      )}
      {remove.isError && <Alert>{formError(remove.error)}</Alert>}

      {editing ? (
        <p className="hidden text-[13px] text-muted md:block">
          Green = linked recipe, amber with a shop = eating out or takeaway (manage places in Household settings → Places we eat out), beige = plain text. Drag an entry to move it; hold Alt while dragging to copy. Use an entry’s ⋯ menu to edit it or repeat it on other days. Changes can be undone from the notice that follows. Between-meals events can be dragged to any gap between rows. Press Done when the week is planned.
        </p>
      ) : (
        <p className="hidden text-[13px] text-muted md:block">
          Green = linked recipe, amber = eating out or takeaway, beige = plain text. Press Edit week to add or change meals; events can be added, moved and changed at any time.
        </p>
      )}

      <AddEntryDialog target={adding} onClose={() => setAdding(null)} week={days} awayDates={awayDates} redDates={redDates} rows={view.rows} />
      <RepeatDialog entry={repeating} onClose={() => setRepeating(null)} weekStart={weekStart} rows={view.rows} />
      <MoveDialog entry={moving} onClose={() => setMoving(null)} rows={view.rows} />
      <PlaceDialog open={placeId !== null} placeId={placeId} onClose={() => setPlaceId(null)} />
      <EventDialog open={eventDialog.open} event={eventDialog.event} onClose={() => setEventDialog({ open: false })} defaultFrom={isThisWeek ? todayIso() : start} rows={view.rows} colorNames={view.eventColorNames} />
    </div>
  );
}

export function PlanPage() {
  return (
    <RequireMember what="The meal plan">
      <Planner />
    </RequireMember>
  );
}
