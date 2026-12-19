import { eq } from 'drizzle-orm';
import Holidays from 'date-holidays';
import { DEFAULT_SETTINGS, HouseholdSettings, type CalendarOption, type Holiday } from '@wecooked/shared';
import { checkDateRange } from '../dates.js';
import type { Db, Tx } from '../db/index.js';
import { settings } from '../db/schema.js';
import { HttpError } from '../errors.js';

const KEY = 'household';
const MAX_HOLIDAY_DAYS = 3 * 366;

/**
 * The stored settings, each one checked on its own: a value that no longer
 * passes (written by an older or newer version) falls back to its default
 * without taking the others with it.
 */
export function getSettings(db: Db | Tx): HouseholdSettings {
  const row = db.select().from(settings).where(eq(settings.key, KEY)).get();
  const stored = row?.value && typeof row.value === 'object' ? (row.value as Record<string, unknown>) : {};
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const [key, schema] of Object.entries(HouseholdSettings.shape)) {
    if (!(key in stored)) continue;
    const parsed = schema.safeParse(stored[key]);
    if (parsed.success) out[key] = parsed.data;
  }
  return out as HouseholdSettings;
}

export function saveSettings(db: Db | Tx, next: HouseholdSettings): void {
  db.insert(settings)
    .values({ key: KEY, value: next })
    .onConflictDoUpdate({ target: settings.key, set: { value: next } })
    .run();
}

function makeCalendar(code: string): Holidays | null {
  const [country, region] = code.split('-');
  const option = calendarOptions().find((o) => o.code === country);
  // Unknown codes are refused rather than silently falling back to the whole country.
  if (!option || (region && !option.regions.some((r) => r.code === code))) return null;
  const opts = { languages: ['en'], types: ['public' as const] };
  return region ? new Holidays(country!, region, opts) : new Holidays(country!, opts);
}

const calendarCache = new Map<string, Holidays | null>();
function calendar(code: string): Holidays | null {
  if (!calendarCache.has(code)) calendarCache.set(code, makeCalendar(code));
  return calendarCache.get(code)!;
}

function isKnownCalendar(code: string): boolean {
  return calendar(code) !== null;
}

/** Public holidays between two dates for the household's calendars, minus hidden ones, plus one-offs. */
export function holidaysBetween(s: HouseholdSettings, from: string, to: string): Holiday[] {
  const out = new Map<string, Holiday>();
  const years: number[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) years.push(y);
  for (const code of s.holidayCalendars) {
    const hd = calendar(code);
    if (!hd) continue;
    for (const year of years) {
      for (const h of hd.getHolidays(year)) {
        const date = h.date.slice(0, 10);
        if (date < from || date > to || s.hiddenHolidays.includes(date)) continue;
        const existing = out.get(date);
        // Two calendars on the same day (e.g. Christmas): show it once.
        if (existing) {
          if (!existing.calendar.split(', ').includes(code)) existing.calendar += `, ${code}`;
        } else out.set(date, { date, name: h.name, calendar: code });
      }
    }
  }
  for (const extra of s.extraHolidays) {
    if (extra.date >= from && extra.date <= to) out.set(extra.date, { date: extra.date, name: extra.name, calendar: 'Household' });
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

let optionsCache: CalendarOption[] | null = null;
export function calendarOptions(): CalendarOption[] {
  if (optionsCache) return optionsCache;
  const hd = new Holidays();
  const countries = hd.getCountries('en') ?? {};
  optionsCache = Object.entries(countries)
    .map(([code, name]) => ({
      code,
      name,
      regions: Object.entries(hd.getStates(code, 'en') ?? {}).map(([r, rn]) => ({ code: `${code}-${r}`, name: rn })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return optionsCache;
}

/**
 * Applies a change to some settings. Calendars must be known; repeats are
 * dropped; a blank colour name means the colour has no meaning.
 */
export function updateSettings(db: Db, patch: Partial<HouseholdSettings>): HouseholdSettings {
  const next = { ...getSettings(db), ...patch };
  const unknown = next.holidayCalendars.filter((code) => !isKnownCalendar(code));
  if (unknown.length) throw new HttpError(400, `Unknown holiday calendar: ${unknown.join(', ')}`);
  next.holidayCalendars = [...new Set(next.holidayCalendars)];
  next.hiddenHolidays = [...new Set(next.hiddenHolidays)];
  next.eventColorNames = Object.fromEntries(Object.entries(next.eventColorNames).filter(([, name]) => name));
  saveSettings(db, next);
  return next;
}

/** The household's holidays between two dates, at most 3 years apart. */
export function householdHolidays(db: Db, from: unknown, to: unknown): Holiday[] {
  const range = checkDateRange(from, to, MAX_HOLIDAY_DAYS, 'Ask for at most 3 years of holidays at a time');
  return holidaysBetween(getSettings(db), range.from, range.to);
}
