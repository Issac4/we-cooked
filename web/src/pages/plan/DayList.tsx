import { Fragment } from 'react';
import { Plane, Plus } from 'lucide-react';
import type { PlanEvent, PlanView } from '@wecooked/shared';
import { byTime, EVENT_LOOK } from '../../lib/eventColors';
import { todayIso, type DayInfo } from '../../lib/plan';
import { EntryChip } from './EntryChip';
import { BetweenChip } from './EventBars';
import { AWAY_BG, betweenSlot, eventDates, pastDays, type Actions } from './planParts';
import { AddRow } from './RowControls';

/** Phone: a week strip, then one card per day. */
export function DayList({ view, days, actions, onEditEvent }: { view: PlanView; days: DayInfo[]; actions: Actions; onEditEvent: (e: PlanEvent) => void }) {
  const today = todayIso();
  const past = pastDays(days, today);
  const holidays = new Map(view.holidays.map((h) => [h.date, h.name]));
  const awayEvent = (iso: string) => view.events.find((e) => e.away && e.from <= iso && iso <= e.to);
  return (
    <div className="flex flex-col gap-3.5">
      <div className="grid grid-cols-7 gap-1">
        {days.map((d) => {
          const red = d.weekend || holidays.has(d.iso);
          const look = d.iso === today ? 'bg-accent text-on-accent' : awayEvent(d.iso) ? `${AWAY_BG} border border-dashed border-muted` : 'border border-line bg-surface';
          return (
            <a
              key={d.iso}
              href={`#day-${d.iso}`}
              className={`flex flex-col items-center rounded-[10px] py-1.5 no-underline ${look} ${red && d.iso !== today ? 'text-holiday' : d.iso === today ? '' : 'text-ink-2'}`}
            >
              <span className="text-label">{d.dow}</span>
              <span className="font-bold">{d.day}</span>
            </a>
          );
        })}
      </div>
      {view.events
        .filter((e) => e.kind === 'days')
        .map((e) => (
          <button
            key={e.id}
            type="button"
            onClick={() => onEditEvent(e)}
            className={`flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2.5 text-left text-secondary ${e.away ? `${AWAY_BG} border border-dashed border-muted text-ink-2` : EVENT_LOOK[e.color].chip}`}
          >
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
                <BetweenChip key={e.id} event={e} onEdit={onEditEvent} faded={past.has(d.iso)} />
              ))}
            </div>
          ) : null;
        };
        return (
          <section key={d.iso} id={`day-${d.iso}`} className={`flex scroll-mt-4 flex-col gap-2 rounded-2xl border border-line p-3.5 ${away ? AWAY_BG : 'bg-surface'}`}>
            <h2 className={`text-subheading font-bold ${d.weekend || holiday ? 'text-holiday' : ''} ${past.has(d.iso) ? 'opacity-50' : ''}`}>
              {d.iso === today ? 'Today · ' : ''}
              {d.dow} {d.day} {d.month}
              {holiday && <span className="ml-2 text-label font-semibold">{holiday}</span>}
              {away && <span className="ml-2 text-label font-semibold text-muted">Away · {away.name}</span>}
            </h2>
            {gap(null)}
            {view.rows.map((row) => (
              <Fragment key={row.id}>
                <div className="flex items-start gap-2.5 border-t border-line pt-2">
                  <span className="w-[76px] shrink-0 pt-1.5 text-secondary font-semibold break-words text-muted">{row.name}</span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    {view.entries
                      .filter((e) => e.date === d.iso && e.rowId === row.id)
                      .map((e) => (
                        <EntryChip key={e.id} entry={e} actions={actions} faded={past.has(d.iso)} />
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
                      !view.entries.some((e) => e.date === d.iso && e.rowId === row.id) && <span className="pt-1.5 text-secondary text-muted">–</span>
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
