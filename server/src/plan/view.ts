import type { PlanView } from '@wecooked/shared';
import { checkDateRange } from '../dates.js';
import type { Db } from '../db/index.js';
import { getSettings, holidaysBetween } from '../settings/service.js';
import { entriesBetween } from './entries.js';
import { eventsBetween } from './events.js';
import { rowsInOrder } from './rows.js';

/** The longest stretch the plan (or its shopping list) is read for, and filled in, at once. */
export const MAX_RANGE_DAYS = 62;

export function checkPlanRange(from: unknown, to: unknown): { from: string; to: string } {
  return checkDateRange(from, to, MAX_RANGE_DAYS, `Ask for at most ${MAX_RANGE_DAYS} days at a time`);
}

/** Everything the meal plan shows between two dates. */
export function planView(db: Db, from: string, to: string): PlanView {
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
