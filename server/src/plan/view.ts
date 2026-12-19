import type { PlanView } from '@wecooked/shared';
import type { Db } from '../db/index.js';
import { getSettings, holidaysBetween } from '../settings/service.js';
import { entriesBetween } from './entries.js';
import { eventsBetween } from './events.js';
import { checkPlanRange } from './range.js';
import { rowsInOrder } from './rows.js';

/** Everything the meal plan shows between two dates (at most MAX_RANGE_DAYS apart). */
export function planView(db: Db, fromDate: unknown, toDate: unknown): PlanView {
  const { from, to } = checkPlanRange(fromDate, toDate);
  const s = getSettings(db);
  return {
    from,
    to,
    rows: rowsInOrder(db),
    entries: entriesBetween(db, from, to),
    events: eventsBetween(db, from, to),
    holidays: holidaysBetween(s, from, to),
    weekStart: s.weekStart,
    eventColorNames: s.eventColorNames,
  };
}
