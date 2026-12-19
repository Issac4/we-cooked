import { useDraggable, useDroppable } from '@dnd-kit/core';
import { CalendarClock, Plane } from 'lucide-react';
import { eventTimeLabel, type PlanEvent } from '@wecooked/shared';
import { byTime, EVENT_LOOK } from '../../lib/eventColors';
import type { DayInfo } from '../../lib/plan';
import { AWAY_BG } from './planParts';

/** A between-meals event: "14:15 Massage - Beth". Draggable on the week grid. */
export function BetweenChip({ event, onEdit, draggable = false }: { event: PlanEvent; onEdit: (e: PlanEvent) => void; draggable?: boolean }) {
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

/** A band of gaps across the week, shown when it holds events or one is being dragged. */
export function GapBand({ days, afterRowId, events, onEdit, dragging }: { days: DayInfo[]; afterRowId: number | null; events: PlanEvent[]; onEdit: (e: PlanEvent) => void; dragging: boolean }) {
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

/** Whole-day events as bars across the days they cover. */
export function EventBars({ events, days, onEdit, onAdd }: { events: PlanEvent[]; days: DayInfo[]; onEdit: (e: PlanEvent) => void; onAdd: () => void }) {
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
