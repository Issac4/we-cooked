import type { PlanEntry, PlanEvent, PlanRow } from '@wecooked/shared';
import { dateLabel, dayInfo, type DayInfo } from '../../lib/plan';
import type { AddTarget } from './AddEntryDialog';

/** "Sat 21 – Sun 22 Nov" */
export function eventDates(e: PlanEvent): string {
  const a = dayInfo(e.from);
  const b = dayInfo(e.to);
  if (e.from === e.to) return dateLabel(e.from);
  return a.month === b.month ? `${a.dow} ${a.day} – ${b.dow} ${b.day} ${b.month}` : `${a.dow} ${a.day} ${a.month} – ${b.dow} ${b.day} ${b.month}`;
}

/** The striped look of a day the household is away. */
export const AWAY_BG = 'bg-[repeating-linear-gradient(135deg,var(--wc-sidebar)_0_8px,var(--wc-line)_8px_16px)]';

/** What a meal chip or cell can do; passed down from the planner. */
export interface Actions {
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

/**
 * Grid columns ("start / end") for a whole-days event bar on the week grid. Column 1 holds the row
 * names, so the week's first day is column 2. A trip that started last week or ends next week is cut
 * at the edge of this week.
 */
export function barColumns(e: Pick<PlanEvent, 'from' | 'to'>, days: Pick<DayInfo, 'iso'>[]): string {
  const first = days[0]!.iso;
  const last = days[days.length - 1]!.iso;
  const a = days.findIndex((d) => d.iso >= (e.from < first ? first : e.from));
  const b = days.findIndex((d) => d.iso === (e.to > last ? last : e.to));
  return `${a + 2} / ${b + 3}`;
}

/** Between-meals events, with any whose row has gone treated as top of the day. */
export function betweenSlot(e: PlanEvent, rows: PlanRow[]): number | null {
  return e.afterRowId !== null && rows.some((r) => r.id === e.afterRowId) ? e.afterRowId : null;
}
