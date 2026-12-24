import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { z } from 'zod';
import { addDays, CalendarOption, EVENT_COLORS, Holiday, HouseholdSettings, type EventColorNames, type WeekStart } from '@wecooked/shared';
import { EVENT_LOOK } from '../../lib/eventColors';
import { api, formError } from '../../lib/api';
import { dateLabel, todayIso, useSettings } from '../../lib/plan';
import { Alert, Button, Card, TextField } from '../../components/ui';
import { queryKeys } from '../../lib/queryKeys';

function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<HouseholdSettings>) => api.patch('/settings', patch, HouseholdSettings),
    onSuccess: (s) => {
      qc.setQueryData(queryKeys.settings, s);
      qc.invalidateQueries({ queryKey: queryKeys.plan.all });
      qc.invalidateQueries({ queryKey: queryKeys.holidays.all });
    },
  });
}

/**
 * Give event colours a meaning ("Important", "Kids") so nobody has to guess. Blank = no meaning.
 * Mounted with the saved names as its key, so it refills when they change (saved here or by someone else).
 */
function EventColourNames({ saved }: { saved: EventColorNames }) {
  const save = useSaveSettings();
  const [names, setNames] = useState<EventColorNames>(saved);
  const clean = (n: EventColorNames) => JSON.stringify(Object.fromEntries(EVENT_COLORS.flatMap((c) => (n[c]?.trim() ? [[c, n[c]!.trim()]] : []))));
  const changed = clean(names) !== clean(saved);
  return (
    <form
      className="flex flex-col gap-3 border-t border-line pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        // mutateAsync, not mutate callbacks: saving changes the key, so this form is replaced before they would run.
        save.mutateAsync({ eventColorNames: JSON.parse(clean(names)) as EventColorNames }).then(
          () => toast.success('Colour names saved'),
          () => {}, // shown below from the mutation's error
        );
      }}
    >
      <div>
        <span className="font-semibold">Event colours</span>
        <p className="text-secondary text-muted">
          Name the colours you use for events, like red for “Important”. The names show in a key above the week and when picking a colour. Leave a colour blank if it means nothing in particular.
        </p>
      </div>
      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        {EVENT_COLORS.map((c) => (
          <label key={c} className="flex min-w-0 items-center gap-2.5">
            <span className={`size-6 shrink-0 rounded-full ${EVENT_LOOK[c].dot}`} aria-hidden="true" />
            <span className="w-[72px] shrink-0 text-secondary font-semibold text-ink-2">{EVENT_LOOK[c].label}</span>
            <input
              value={names[c] ?? ''}
              onChange={(e) => setNames({ ...names, [c]: e.target.value })}
              maxLength={24}
              placeholder="No meaning"
              aria-label={`${EVENT_LOOK[c].label} means`}
              className="h-10 min-w-0 flex-1 rounded-[10px] border border-line-strong bg-surface px-3 text-ink placeholder:text-muted"
            />
          </label>
        ))}
      </div>
      {formError(save.error) && <Alert>{formError(save.error)}</Alert>}
      <div className="flex justify-end gap-2">
        {changed && (
          <Button type="button" variant="secondary" onClick={() => setNames(saved)}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={!changed} busy={save.isPending}>
          Save colour names
        </Button>
      </div>
    </form>
  );
}

const fmt = (iso: string) => dateLabel(iso, { year: true });

export function PlanSettings() {
  const settings = useSettings();
  const save = useSaveSettings();
  const options = useQuery({ queryKey: queryKeys.calendars, queryFn: ({ signal }) => api.get('/settings/calendars', z.array(CalendarOption), { signal }), staleTime: Infinity });
  const today = todayIso();
  const upcoming = useQuery({
    queryKey: queryKeys.holidays.upcoming(today, settings.data?.holidayCalendars, settings.data?.hiddenHolidays, settings.data?.extraHolidays),
    queryFn: ({ signal }) => api.get(`/settings/holidays?from=${today}&to=${addDays(today, 120)}`, z.array(Holiday), { signal }),
    enabled: !!settings.data,
  });
  const [country, setCountry] = useState('');
  const [region, setRegion] = useState('');
  const [extraDate, setExtraDate] = useState('');
  const [extraName, setExtraName] = useState('');

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of options.data ?? []) {
      map.set(o.code, o.name);
      for (const r of o.regions) map.set(r.code, `${o.name} · ${r.name}`);
    }
    return map;
  }, [options.data]);

  if (!settings.data) return settings.isError ? <Alert>{formError(settings.error)}</Alert> : null;
  const s = settings.data;
  const regions = options.data?.find((o) => o.code === country)?.regions ?? [];
  // Each change sends a whole list built from what is on screen: wait for one to save before the next,
  // or a quick second click would overwrite the first.
  const busy = save.isPending;

  return (
    <>
      <Card className="flex flex-col gap-3">
        <h2 className="text-heading font-bold">Meal plan</h2>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-semibold">Week starts on</span>
          <div role="group" aria-label="Week starts on" className="flex rounded-xl bg-sidebar p-[3px]">
            {(['monday', 'sunday'] as WeekStart[]).map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={s.weekStart === w}
                onClick={() => save.mutate({ weekStart: w })}
                className={`h-[38px] cursor-pointer rounded-[9px] px-4 font-semibold capitalize ${s.weekStart === w ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}
              >
                {w}
              </button>
            ))}
          </div>
        </div>
        <EventColourNames key={JSON.stringify(s.eventColorNames)} saved={s.eventColorNames} />
      </Card>

      <Card className="flex flex-col gap-3.5">
        <div>
          <h2 className="text-heading font-bold">Public holidays</h2>
          <p className="text-muted">
            Shown in red on the meal plan, like weekends. Dates come from a built-in holiday calendar covering 200+ countries and their provinces or states, updated with each app update.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {s.holidayCalendars.map((code) => (
            <span key={code} className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-1 pr-1.5 pl-3 font-medium text-accent-ink">
              {names.get(code) ?? code}
              <button
                type="button"
                aria-label={`Remove ${names.get(code) ?? code}`}
                disabled={busy}
                onClick={() => save.mutate({ holidayCalendars: s.holidayCalendars.filter((c) => c !== code) })}
                className="flex size-7 cursor-pointer items-center justify-center rounded-full disabled:cursor-wait disabled:opacity-50"
              >
                <X size={12} />
              </button>
            </span>
          ))}
          {s.holidayCalendars.length === 0 && <span className="text-muted">No holiday calendar. Only weekends are red.</span>}
        </div>
        <form
          className="flex flex-wrap items-end gap-2.5 rounded-xl bg-page p-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            const code = region || country;
            if (!busy && code && !s.holidayCalendars.includes(code)) save.mutate({ holidayCalendars: [...s.holidayCalendars, code] });
          }}
        >
          <label className="flex min-w-[200px] flex-1 flex-col gap-1.5">
            <span className="text-secondary font-semibold text-ink-2">Country</span>
            <select
              value={country}
              onChange={(e) => {
                setCountry(e.target.value);
                setRegion('');
              }}
              className="h-11 rounded-[10px] border border-line-strong bg-surface px-2.5"
            >
              <option value="">Choose…</option>
              {options.data?.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-[200px] flex-1 flex-col gap-1.5">
            <span className="text-secondary font-semibold text-ink-2">Province / state (optional)</span>
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              disabled={!regions.length}
              className="h-11 rounded-[10px] border border-line-strong bg-surface px-2.5 disabled:opacity-50"
            >
              <option value="">{regions.length ? 'Whole country' : '—'}</option>
              {regions.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" disabled={!country} busy={save.isPending}>
            Add calendar
          </Button>
        </form>

        <div className="flex flex-col gap-1.5">
          <span className="text-label font-semibold tracking-[0.06em] text-muted uppercase">Coming up (next 4 months)</span>
          {upcoming.data?.length === 0 && <span className="text-secondary text-muted">No holidays coming up.</span>}
          {upcoming.data?.map((h) => (
            <div key={h.date} className="flex items-center justify-between gap-3 border-t border-line py-2">
              <span>
                <strong className="font-semibold text-holiday">{fmt(h.date)}</strong> · {h.name}{' '}
                <span className="text-muted">
                  (
                  {h.calendar === 'Household'
                    ? 'added by you'
                    : h.calendar
                        .split(', ')
                        .map((c) => names.get(c) ?? c)
                        .join(', ')}
                  )
                </span>
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() =>
                  h.calendar === 'Household'
                    ? save.mutate({ extraHolidays: s.extraHolidays.filter((x) => x.date !== h.date) })
                    : save.mutate({ hiddenHolidays: [...new Set([...s.hiddenHolidays, h.date])] })
                }
              >
                {h.calendar === 'Household' ? 'Remove' : 'Hide'}
              </Button>
            </div>
          ))}
          {s.hiddenHolidays.length > 0 && (
            <p className="text-secondary text-muted">
              Hidden: {s.hiddenHolidays.map(fmt).join(', ')}.{' '}
              <button type="button" disabled={busy} onClick={() => save.mutate({ hiddenHolidays: [] })} className="cursor-pointer font-semibold text-accent disabled:cursor-wait disabled:opacity-50">
                Show them again
              </button>
            </p>
          )}
        </div>

        <form
          className="flex flex-wrap items-end gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (busy || !extraDate || !extraName.trim()) return;
            save.mutate(
              { extraHolidays: [...s.extraHolidays.filter((x) => x.date !== extraDate), { date: extraDate, name: extraName.trim() }] },
              { onSuccess: () => (setExtraDate(''), setExtraName('')) },
            );
          }}
        >
          <TextField label="One-off holiday" type="date" value={extraDate} onChange={(e) => setExtraDate(e.target.value)} className="w-44" />
          <TextField label="Name" value={extraName} onChange={(e) => setExtraName(e.target.value)} placeholder="e.g. Typhoon day off" className="min-w-[200px] flex-1" />
          <Button type="submit" variant="secondary" disabled={busy || !extraDate || !extraName.trim()}>
            Add
          </Button>
        </form>
        {formError(save.error) && <Alert>{formError(save.error)}</Alert>}
      </Card>
    </>
  );
}
