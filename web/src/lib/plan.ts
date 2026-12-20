import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  addDays,
  HouseholdSettings,
  IsoDate,
  PlanView,
  RecentItem,
  ShoppingList,
  SproutResult,
  SproutStatus,
  weekday,
  type AddEntries,
  type EditEntry,
  type EventInput,
  type PlanEntry,
  type RestoreEntry,
  type SendToSprout,
} from '@wecooked/shared';
import { api } from './api';
import { queryKeys } from './queryKeys';

/** Today in the browser's own time zone, as YYYY-MM-DD. */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The ?week= date if it is a real date, else today (a typo in the address must not break the page). */
export function weekFromUrl(value: string | null): string {
  return IsoDate.safeParse(value).success ? value! : todayIso();
}

const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface DayInfo {
  iso: string;
  dow: string;
  long: string;
  day: number;
  month: string;
  weekend: boolean;
}

export function dayInfo(iso: string): DayInfo {
  const wd = weekday(iso);
  return {
    iso,
    dow: SHORT[wd]!,
    long: LONG[wd]!,
    day: Number(iso.slice(8, 10)),
    month: MONTHS[Number(iso.slice(5, 7)) - 1]!,
    weekend: wd === 0 || wd === 6,
  };
}

/** "Thu 19 Nov"; leave out the weekday or add the year as needed: "19 Nov 2026". */
export function dateLabel(iso: string, { weekday = true, year = false }: { weekday?: boolean; year?: boolean } = {}): string {
  const d = dayInfo(iso);
  return [weekday ? d.dow : '', d.day, d.month, year ? iso.slice(0, 4) : ''].filter((p) => p !== '').join(' ');
}

export function weekDays(start: string): DayInfo[] {
  return Array.from({ length: 7 }, (_, i) => dayInfo(addDays(start, i)));
}

/** "16 – 22 Nov 2026" or "30 Nov – 6 Dec 2026". */
export function rangeLabel(start: string): string {
  const a = dayInfo(start);
  const end = addDays(start, 6);
  const b = dayInfo(end);
  const year = end.slice(0, 4);
  return a.month === b.month ? `${a.day} – ${b.day} ${b.month} ${year}` : `${a.day} ${a.month} – ${b.day} ${b.month} ${year}`;
}

export function useSettings(enabled = true) {
  return useQuery({ queryKey: queryKeys.settings, queryFn: ({ signal }) => api.get('/settings', HouseholdSettings, { signal }), enabled, staleTime: 5 * 60_000 });
}

/** One week of the plan. Refreshes every 15 s and on focus so two people see each other's changes. */
export function usePlan(start: string | null) {
  return useQuery({
    queryKey: queryKeys.plan.week(start),
    queryFn: ({ signal }) => api.get(`/plan?from=${start}&to=${addDays(start!, 6)}`, PlanView, { signal }),
    enabled: !!start,
    refetchInterval: 15_000,
    placeholderData: (prev) => prev,
  });
}

/** What to buy for one week's meals. Under the plan key so any plan change refreshes it. */
export function useShoppingList(start: string | null) {
  return useQuery({
    queryKey: queryKeys.plan.shopping(start),
    queryFn: ({ signal }) => api.get(`/plan/shopping?from=${start}&to=${addDays(start!, 6)}`, ShoppingList, { signal }),
    enabled: !!start,
    placeholderData: (prev) => prev,
  });
}

/** The connected Sprout site, or null. Set on the server, so it hardly ever changes. */
export function useSprout() {
  return useQuery({ queryKey: queryKeys.sprout, queryFn: ({ signal }) => api.get('/plan/sprout', SproutStatus, { signal }), staleTime: Infinity });
}

export function useRecent(enabled: boolean) {
  return useQuery({ queryKey: queryKeys.plan.recent, queryFn: ({ signal }) => api.get('/plan/recent', z.array(RecentItem), { signal }), enabled });
}

/** Every plan mutation refreshes the plan (and the recipe history it feeds). */
export function usePlanMutation<T, R = unknown>(fn: (vars: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.plan.all });
      qc.invalidateQueries({ queryKey: queryKeys.history.all });
      qc.invalidateQueries({ queryKey: queryKeys.places });
    },
  });
}

export const planApi = {
  addEntries: (input: Partial<AddEntries> & Pick<AddEntries, 'dates' | 'rowId'>) => api.post<PlanEntry[]>('/plan/entries', input),
  /** Returns the id of the moved entry, or of the new copy. */
  moveEntry: ({ id, date, rowId, copy, position }: { id: number; date: string; rowId: number; copy?: boolean; position?: number }) =>
    api.patch<{ id: number }>(`/plan/entries/${id}`, { date, rowId, copy, position }),
  editEntry: ({ id, ...input }: Partial<EditEntry> & { id: number }) => api.put<PlanEntry>(`/plan/entries/${id}`, input),
  restoreEntry: (input: RestoreEntry) => api.post<PlanEntry>('/plan/entries/restore', input),
  removeEntry: (id: number) => api.del(`/plan/entries/${id}`),
  markEatingOut: ({ id, eatingOut }: { id: number; eatingOut: boolean }) => api.put(`/plan/entries/${id}/eating-out`, { eatingOut }),
  copyWeek: ({ from, to }: { from: string; to: string }) => api.post('/plan/copy-week', { from, to }),
  addRow: (name: string) => api.post('/plan/rows', { name }),
  renameRow: ({ id, name }: { id: number; name: string }) => api.patch(`/plan/rows/${id}`, { name }),
  orderRows: (ids: number[]) => api.put('/plan/rows/order', { ids }),
  removeRow: (id: number) => api.del(`/plan/rows/${id}`),
  saveEvent: ({ id, ...e }: EventInput & { id?: number }) => (id ? api.patch(`/plan/events/${id}`, e) : api.post('/plan/events', e)),
  removeEvent: (id: number) => api.del(`/plan/events/${id}`),
  sendToSprout: (body: SendToSprout) => api.post('/plan/sprout', body, SproutResult),
  setStaple: ({ name, staple }: { name: string; staple: boolean }) => api.put<{ staples: string[] }>('/plan/staples', { name, staple }),
  moveEvent: ({ id, date, afterRowId }: { id: number; date: string; afterRowId: number | null }) => api.put(`/plan/events/${id}/position`, { date, afterRowId }),
};
