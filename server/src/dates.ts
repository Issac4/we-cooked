import { IsoDate, toTime } from '@wecooked/shared';
import { HttpError } from './errors.js';

/** Checks a from–to pair of YYYY-MM-DD dates, at most maxDays apart. */
export function checkDateRange(from: unknown, to: unknown, maxDays: number, tooLong: string): { from: string; to: string } {
  const f = IsoDate.safeParse(from);
  const t = IsoDate.safeParse(to);
  if (!f.success || !t.success) throw new HttpError(400, 'Use from and to as YYYY-MM-DD');
  const days = (toTime(t.data) - toTime(f.data)) / 86_400_000;
  if (days < 0) throw new HttpError(400, 'from must be on or before to');
  if (days > maxDays) throw new HttpError(400, tooLong);
  return { from: f.data, to: t.data };
}
