import { z } from 'zod';

/** A calendar day as "YYYY-MM-DD" (no time zone: the household's local day). */
export const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), 'Not a real date');

export const PlanRow = z.object({ id: z.number(), name: z.string(), position: z.number() });
export type PlanRow = z.infer<typeof PlanRow>;

export const PlanEntry = z.object({
  id: z.number(),
  date: z.string(),
  rowId: z.number(),
  position: z.number(),
  /** Linked recipe, or null for plain text like "Leftovers". */
  recipeId: z.number().nullable(),
  /** Text shown: the recipe's current title, or the typed text. */
  label: z.string(),
  /** Restaurant or takeaway this meal comes from, or null. */
  placeId: z.number().nullable(),
  /** The place's Google Maps link, if it has one. */
  mapsUrl: z.string().nullable(),
  /** True when the meal is from a place: nobody cooks it at home. */
  eatingOut: z.boolean(),
});
export type PlanEntry = z.infer<typeof PlanEntry>;

/** Event colours: a fixed set, each tuned for light and dark mode. */
export const EVENT_COLORS = ['lavender', 'blue', 'teal', 'yellow', 'orange', 'red', 'pink', 'grey'] as const;
export const EventColor = z.enum(EVENT_COLORS);
export type EventColor = z.infer<typeof EventColor>;
/** What each event colour means to the household ("Important", "Kids"); unnamed colours are left out. */
export const EventColorNames = z.partialRecord(EventColor, z.string().trim().max(24));
export type EventColorNames = z.infer<typeof EventColorNames>;

/** "days": a banner above the week (trips, visits). "between": one day, in the gap after a meal row. */
export const EVENT_KINDS = ['days', 'between'] as const;
export const EventKind = z.enum(EVENT_KINDS);
export type EventKind = z.infer<typeof EventKind>;

export const PlanEvent = z.object({
  id: z.number(),
  name: z.string(),
  from: z.string(),
  to: z.string(),
  /** Away = no meals at home; those days are greyed out. */
  away: z.boolean(),
  kind: EventKind,
  /** For "between": the row it sits right after, or null for the top of the day. */
  afterRowId: z.number().nullable(),
  /** "14:15", shown in front of the name; it does not move the event. */
  time: z.string().nullable(),
  /** Minutes; shown with the time ("14:15–15:15") or alone ("1 h"). Display only. */
  durationMin: z.number().nullable(),
  color: EventColor,
});
export type PlanEvent = z.infer<typeof PlanEvent>;

export const Holiday = z.object({ date: z.string(), name: z.string(), calendar: z.string() });
export type Holiday = z.infer<typeof Holiday>;

export const WEEK_STARTS = ['monday', 'sunday'] as const;
export const WeekStart = z.enum(WEEK_STARTS);
export type WeekStart = z.infer<typeof WeekStart>;

export const PlanView = z.object({
  from: z.string(),
  to: z.string(),
  rows: z.array(PlanRow),
  entries: z.array(PlanEntry),
  events: z.array(PlanEvent),
  holidays: z.array(Holiday),
  weekStart: WeekStart,
  eventColorNames: EventColorNames,
});
export type PlanView = z.infer<typeof PlanView>;

/** What a meal is: a recipe, a place on the list, or typed text (optionally eaten out). */
const entryContent = {
  recipeId: z.number().int().positive().nullable().default(null),
  text: z.string().trim().max(120).default(''),
  /** An existing place (eating out). */
  placeId: z.number().int().positive().nullable().default(null),
  /** Eating out at the place named in text: the existing place with that name, or a new one. */
  eatingOut: z.boolean().default(false),
};
type Content = { recipeId: number | null; text: string; placeId: number | null; eatingOut: boolean };
function withContentRules<T extends z.ZodType<Content>>(schema: T) {
  return schema
    .refine((v) => v.recipeId !== null || v.placeId !== null || v.text.length > 0, { message: 'Type something or pick a recipe', path: ['text'] })
    .refine((v) => v.recipeId === null || (v.placeId === null && !v.eatingOut), { message: 'A recipe is cooked at home, so it cannot be eating out', path: ['eatingOut'] });
}

/** The most days one meal is added to at once (about two months), on the website and by AI agents. */
export const MAX_ENTRY_DATES = 62;

export const AddEntries = withContentRules(
  z.object({
    dates: z.array(IsoDate).min(1, 'Pick at least one day').max(MAX_ENTRY_DATES),
    rowId: z.number().int().positive(),
    ...entryContent,
  }),
);
export type AddEntries = z.infer<typeof AddEntries>;

/** Change what a planned meal is, keeping its day, row and place in the cell. */
export const EditEntry = withContentRules(z.object(entryContent));
export type EditEntry = z.infer<typeof EditEntry>;

export const MoveEntry = z.object({
  date: IsoDate,
  rowId: z.number().int().positive(),
  /** Copy instead of move (Alt-drag / long-press). */
  copy: z.boolean().default(false),
  /** Where in the cell; omitted puts it last. Undo uses it to put a meal back exactly. */
  position: z.number().int().min(0).optional(),
});

/** Put back a removed meal (Undo), as it was. A recipe or place that has gone since falls back to the text. */
export const RestoreEntry = z
  .object({
    date: IsoDate,
    rowId: z.number().int().positive(),
    position: z.number().int().min(0),
    recipeId: z.number().int().positive().nullable(),
    placeId: z.number().int().positive().nullable(),
    label: z.string().trim().min(1).max(120),
  })
  .refine((e) => e.recipeId === null || e.placeId === null, { message: 'A meal is either a recipe or a place, not both', path: ['placeId'] });
export type RestoreEntry = z.infer<typeof RestoreEntry>;

/** Mark a typed meal as eaten out (or takeaway), or back to cooked at home. */
export const MarkEatingOut = z.object({ eatingOut: z.boolean() });

/** 60 → "1 h", 90 → "1 h 30 min", 45 → "45 min". */
export function formatDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

/** "14:15–15:15", or "1 h" without a time, or just the time, or null. */
export function eventTimeLabel(e: { time: string | null; durationMin: number | null }): string | null {
  if (e.time && e.durationMin) {
    const [h, m] = e.time.split(':').map(Number) as [number, number];
    const end = (h * 60 + m + e.durationMin) % (24 * 60);
    return `${e.time}–${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
  }
  if (e.durationMin) return formatDuration(e.durationMin);
  return e.time;
}

// ---------- Places (restaurants and takeaways) ----------

/** "PizzaHut", "Pizza Hut" and "pizza-hut" are the same place. */
export const placeKey = (name: string) =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s'’.,\-·&]/g, '');

export const Place = z.object({
  id: z.number(),
  name: z.string(),
  mapsUrl: z.string().nullable(),
  /** Meals planned there, past and future. */
  timesEaten: z.number(),
  lastDate: z.string().nullable(),
});
export type Place = z.infer<typeof Place>;

export const PlaceInput = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Name the place')
    .max(80)
    .refine((n) => placeKey(n).length > 0, 'Use at least one letter or number'),
  mapsUrl: z
    .string()
    .trim()
    .max(500)
    .refine((u) => u === '' || /^https?:\/\/\S+$/i.test(u), 'Paste a link starting with https://')
    .transform((u) => u || null)
    .default(''),
});
export type PlaceInput = z.input<typeof PlaceInput>;

export const MergePlace = z.object({ into: z.number().int().positive() });

export const RowInput = z.object({ name: z.string().trim().min(1, 'Name the row').max(40) });
export const RowOrder = z.object({ ids: z.array(z.number().int().positive()).min(1) });

// Optional, then transformed (a zod default would skip the transform).
const TimeOfDay = z
  .string()
  .trim()
  .optional()
  .refine((t) => !t || /^([01]\d|2[0-3]):[0-5]\d$/.test(t), 'Use a time like 14:15')
  .transform((t) => t || null);

export const EventInput = z
  .object({
    name: z.string().trim().min(1, 'Say what is happening').max(80),
    from: IsoDate,
    to: IsoDate,
    away: z.boolean().default(true),
    kind: EventKind.default('days'),
    afterRowId: z.number().int().positive().nullable().default(null),
    time: TimeOfDay,
    durationMin: z
      .number()
      .int()
      .min(5)
      .max(24 * 60)
      .nullable()
      .default(null),
    color: EventColor.default('lavender'),
  })
  .refine((v) => v.from <= v.to, { message: 'The end is before the start', path: ['to'] })
  // A between-meals event is one day and never "away".
  .transform((v) => (v.kind === 'between' ? { ...v, to: v.from, away: false } : { ...v, afterRowId: null, time: null, durationMin: null }));
export type EventInput = z.input<typeof EventInput>;

/** Drag a between-meals event to another gap or day. */
export const MoveEvent = z.object({ date: IsoDate, afterRowId: z.number().int().positive().nullable() });

export const CopyWeek = z.object({ from: IsoDate, to: IsoDate });

export const RecentItem = z.object({ label: z.string(), recipeId: z.number().nullable(), placeId: z.number().nullable() });
export type RecentItem = z.infer<typeof RecentItem>;

/** Planned and past days for one recipe (the dot calendar). */
export const RecipeHistory = z.object({
  days: z.array(z.object({ date: z.string(), row: z.string() })),
});
export type RecipeHistory = z.infer<typeof RecipeHistory>;

// ---------- Shopping list ----------

/** One planned meal that uses an ingredient. amount is "200 g", or "" when not measured; optional when that recipe can do without it. */
export const ShoppingUse = z.object({ date: z.string(), row: z.string(), title: z.string(), amount: z.string(), optional: z.boolean() });
export type ShoppingUse = z.infer<typeof ShoppingUse>;

/** An ingredient needed this week, counted once per meal that uses it. */
export const ShoppingItem = z.object({
  name: z.string(),
  /** Marked "usually at home": listed under "Check you still have", unticked. */
  staple: z.boolean(),
  /** Every recipe marks it optional ("可選", "optional"): starts unticked. */
  optional: z.boolean(),
  uses: z.array(ShoppingUse),
});
export type ShoppingItem = z.infer<typeof ShoppingItem>;

/** A typed meal with no recipe ("菜", "Toast"), grouped by its text. */
export const ShoppingTyped = z.object({ name: z.string(), slots: z.array(z.object({ date: z.string(), row: z.string() })) });
export type ShoppingTyped = z.infer<typeof ShoppingTyped>;

export const ShoppingList = z.object({
  from: z.string(),
  to: z.string(),
  /** Planned meals with a recipe that were counted. */
  meals: z.number(),
  /** The same meals counted per day, so the page can show only some days. Days with none are left out. */
  mealsByDay: z.record(z.string(), z.number()),
  items: z.array(ShoppingItem),
  typed: z.array(ShoppingTyped),
});
export type ShoppingList = z.infer<typeof ShoppingList>;

/** The Sprout site when this household has connected it, else null. */
export const SproutStatus = z.object({ url: z.string().nullable() });
export type SproutStatus = z.infer<typeof SproutStatus>;

/** The days shopped for (each once, at most the week the page shows) and the names of the ticked items. */
export const SendToSprout = z
  .object({
    // Missing from a page opened before days could be chosen: refused later, with a message that page can show.
    days: z
      .array(IsoDate)
      .max(7)
      .default([])
      .transform((days) => [...new Set(days)].sort()),
    items: z.array(z.string().max(200)).max(1000),
    typed: z.array(z.string().max(1000)).max(1000),
  })
  .refine((b) => b.items.length + b.typed.length > 0, { message: 'Tick at least one item to send' });
export type SendToSprout = z.infer<typeof SendToSprout>;

/** Sprout's answer: the list it went to and what changed in its inbox. */
export const SproutResult = z.object({ list: z.string(), added: z.number(), updated: z.number(), unchanged: z.number(), removed: z.number() });
export type SproutResult = z.infer<typeof SproutResult>;

/** Most ingredients that can be marked "usually at home". */
export const MAX_STAPLES = 1000;

export const StapleInput = z.object({ name: z.string().trim().min(1).max(120), staple: z.boolean() });

/** Never on a shopping list: nobody buys water. */
export const NEVER_SHOPPED = ['水', '熱水', '冷水', '清水', '開水', '凍開水', '冰水', '滾水', 'water', 'hot water', 'cold water', 'warm water', 'ice water', 'boiling water'];

/** Same ingredient whatever the spacing or letter case ("Onion" = "onion "). */
export const shoppingKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

// ---------- Household settings ----------

/** A holiday calendar: "CA-ON", "US", "HK". */
export const CalendarCode = z.string().regex(/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/);

export const HouseholdSettings = z.object({
  weekStart: WeekStart,
  holidayCalendars: z.array(CalendarCode).max(5),
  hiddenHolidays: z.array(IsoDate).max(200),
  extraHolidays: z.array(z.object({ date: IsoDate, name: z.string().trim().min(1).max(60) })).max(200),
  aiRules: z.string().max(4000),
  eventColorNames: EventColorNames,
  /** Ingredients usually at home (生抽, 鹽): they start unticked on the shopping list. */
  staples: z.array(z.string().trim().min(1).max(120)).max(MAX_STAPLES),
});
export type HouseholdSettings = z.infer<typeof HouseholdSettings>;

export const DEFAULT_SETTINGS: HouseholdSettings = {
  weekStart: 'monday',
  holidayCalendars: [],
  hiddenHolidays: [],
  extraHolidays: [],
  aiRules: '',
  eventColorNames: {},
  staples: [],
};

export const CalendarOption = z.object({ code: z.string(), name: z.string(), regions: z.array(z.object({ code: z.string(), name: z.string() })) });
export type CalendarOption = z.infer<typeof CalendarOption>;

// ---------- Date helpers (shared so server and browser agree) ----------

const DAY = 86_400_000;
export const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
export const toIso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => toIso(toTime(iso) + n * DAY);
/** 0 = Sunday … 6 = Saturday */
export const weekday = (iso: string) => new Date(toTime(iso)).getUTCDay();
export function startOfWeek(iso: string, start: WeekStart): string {
  const wd = weekday(iso);
  return addDays(iso, -(start === 'sunday' ? wd : (wd + 6) % 7));
}
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = toTime(from); t <= toTime(to); t += DAY) out.push(toIso(t));
  return out;
}
