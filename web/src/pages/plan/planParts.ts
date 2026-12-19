import type { PlanEntry, PlanEvent, PlanRow } from '@wecooked/shared';
import { dateLabel, dayInfo } from '../../lib/plan';
import type { AddTarget } from './AddEntryDialog';

/** "Sat 21 – Sun 22 Nov" */
export function eventDates(e: PlanEvent): string {
  if (e.from === e.to) return dateLabel(e.from);
  const a = dayInfo(e.from);
  const b = dayInfo(e.to);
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

/** Between-meals events, with any whose row has gone treated as top of the day. */
export function betweenSlot(e: PlanEvent, rows: PlanRow[]): number | null {
  return e.afterRowId !== null && rows.some((r) => r.id === e.afterRowId) ? e.afterRowId : null;
}
