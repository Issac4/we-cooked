import { checkDateRange } from '../dates.js';

/**
 * The longest stretch the plan and its shopping list are read for at once:
 * from and to may be 62 days apart. (Adding a meal to many days at once has
 * its own limit, MAX_ENTRY_DATES.)
 */
export const MAX_RANGE_DAYS = 62;

export function checkPlanRange(from: unknown, to: unknown): { from: string; to: string } {
  return checkDateRange(from, to, MAX_RANGE_DAYS, `Ask for at most ${MAX_RANGE_DAYS} days at a time`);
}
