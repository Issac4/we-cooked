import { Fragment, useEffect, useRef, useState } from 'react';
import {
  DndContext,
  MeasuringStrategy,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  type CollisionDetection,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { Plus } from 'lucide-react';
import type { PlanEntry, PlanEvent, PlanRow, PlanView } from '@wecooked/shared';
import { formError } from '../../lib/api';
import { planApi, todayIso, usePlanMutation, type DayInfo } from '../../lib/plan';
import { Alert } from '../../components/ui';
import { EntryChip } from './EntryChip';
import { EventBars, GapBand } from './EventBars';
import { AWAY_BG, betweenSlot, pastDays, type Actions } from './planParts';
import { AddRow, RowLabel } from './RowControls';
import { offerMoveUndo, useOfferUndo } from './undo';

/** Meals drop on meal cells; between-meals events only on the gaps, matched to the pointer (gaps are thin). */
const collision: CollisionDetection = (args) => {
  const isEvent = !!args.active.data.current?.event;
  const scoped = { ...args, droppableContainers: args.droppableContainers.filter((c) => !!c.data.current?.gap === isEvent) };
  if (!isEvent) return rectIntersection(scoped);
  const hit = pointerWithin(scoped);
  return hit.length ? hit : rectIntersection(scoped);
};

/** One day in one row: its meals, and an add button while editing. A drop target for meals. */
function Cell({
  day,
  row,
  entries,
  away,
  today,
  past,
  red,
  actions,
}: {
  day: DayInfo;
  row: PlanRow;
  entries: PlanEntry[];
  away: boolean;
  today: boolean;
  past: boolean;
  red: boolean;
  actions: Actions;
}) {
  const drop = useDroppable({ id: `cell:${day.iso}:${row.id}`, data: { date: day.iso, rowId: row.id } });
  const bg = away ? AWAY_BG : drop.isOver ? 'bg-accent-soft/60' : today ? 'bg-accent-soft/25' : red ? 'bg-holiday/[0.03]' : '';
  return (
    <div ref={drop.setNodeRef} className={`flex ${actions.editing ? 'min-h-[104px]' : 'min-h-[64px]'} flex-col gap-1.5 border-r border-line px-1.5 py-2 last:border-r-0 ${bg}`}>
      {entries.map((e) => (
        <EntryChip key={e.id} entry={e} actions={actions} draggable faded={past} />
      ))}
      {away ? (
        <div className="mt-auto flex flex-col items-start">
          <span className="text-label font-semibold text-muted">Away</span>
          {actions.editing && (
            <button type="button" onClick={() => actions.add({ date: day.iso, row })} className="cursor-pointer py-0.5 text-secondary text-muted underline">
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

/** Computer: the week as a grid of rows by days, with drag and drop. */
export function WeekGrid({ view, days, actions, onEditEvent }: { view: PlanView; days: DayInfo[]; actions: Actions; onEditEvent: (e: PlanEvent) => void }) {
  const today = todayIso();
  const past = pastDays(days, today);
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
    <DndContext
      sensors={sensors}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      collisionDetection={collision}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => (setDraggingEvent(false), releaseClick())}
    >
      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <div className="min-w-[1010px]">
          <div className="grid grid-cols-[128px_repeat(7,minmax(126px,1fr))] border-b border-line bg-page">
            <div className="flex items-end px-4 py-2.5 text-secondary text-muted">{view.holidays.length ? 'Holidays in red' : ''}</div>
            {days.map((d) => {
              const isToday = d.iso === today;
              const holiday = holidays.get(d.iso);
              const red = d.weekend || !!holiday;
              return (
                <div
                  key={d.iso}
                  className={`flex flex-col items-center gap-px px-1.5 pt-2 pb-1.5 ${isToday ? 'bg-accent-soft' : ''} ${red ? 'text-holiday' : isToday ? 'text-accent-ink' : 'text-ink-2'} ${past.has(d.iso) ? 'opacity-50' : ''}`}
                >
                  <span className="text-label font-semibold tracking-[0.06em] uppercase">{isToday ? 'Today' : d.dow}</span>
                  <span className="text-subheading font-bold">{d.day}</span>
                  <span className="min-h-4 text-center text-label font-semibold">{holiday ?? ''}</span>
                </div>
              );
            })}
          </div>
          <EventBars events={view.events.filter((e) => e.kind === 'days')} days={days} onEdit={onEditEvent} />
          <GapBand days={days} past={past} afterRowId={null} events={inGap(null)} onEdit={onEditEvent} dragging={draggingEvent} />
          {view.rows.map((row, ri) => (
            <Fragment key={row.id}>
              <div className="grid grid-cols-[128px_repeat(7,minmax(126px,1fr))] border-b border-line">
                <RowLabel row={row} index={ri} rows={view.rows} editing={actions.editing} />
                {days.map((d) => (
                  <Cell
                    key={d.iso}
                    day={d}
                    row={row}
                    entries={view.entries.filter((e) => e.date === d.iso && e.rowId === row.id)}
                    away={away(d.iso)}
                    today={d.iso === today}
                    past={past.has(d.iso)}
                    red={d.weekend || holidays.has(d.iso)}
                    actions={actions}
                  />
                ))}
              </div>
              <GapBand days={days} past={past} afterRowId={row.id} events={inGap(row.id)} onEdit={onEditEvent} dragging={draggingEvent} />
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
