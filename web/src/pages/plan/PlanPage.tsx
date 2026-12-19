import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Check, ChevronLeft, ChevronRight, Pencil, ShoppingCart } from 'lucide-react';
import { addDays, EVENT_COLORS, startOfWeek, type PlanEntry, type PlanEvent, type PlanView } from '@wecooked/shared';
import { formError } from '../../lib/api';
import { planApi, rangeLabel, todayIso, usePlan, usePlanMutation, useSettings, weekDays, weekFromUrl } from '../../lib/plan';
import { EVENT_LOOK } from '../../lib/eventColors';
import { useIsDesktop } from '../../lib/media';
import { RequireMember } from '../../components/RequireMember';
import { Alert, Button } from '../../components/ui';
import { PlaceDialog } from '../../components/PlaceDialog';
import { AddEntryDialog, type AddTarget } from './AddEntryDialog';
import { DayList } from './DayList';
import { EventDialog } from './EventDialog';
import { MoveDialog } from './MoveDialog';
import type { Actions } from './planParts';
import { RepeatDialog } from './RepeatDialog';
import { useOfferUndo } from './undo';
import { WeekGrid } from './WeekGrid';

/** What the colours of this week's events mean, for the ones the household named. Hidden when there are none. */
function ColourKey({ view }: { view: PlanView }) {
  const used = new Set(view.events.filter((e) => !e.away).map((e) => e.color));
  const named = EVENT_COLORS.filter((c) => used.has(c) && view.eventColorNames[c]);
  if (named.length === 0) return null;
  return (
    <ul aria-label="Event colours" className="-mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
      {named.map((c) => (
        <li key={c} className="flex items-center gap-1.5">
          <span className={`size-3 rounded-full ${EVENT_LOOK[c].dot}`} aria-hidden="true" />
          <span>
            <span className="sr-only">{EVENT_LOOK[c].label}: </span>
            {view.eventColorNames[c]}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Planner() {
  const settings = useSettings();
  const [params, setParams] = useSearchParams();
  const weekStart = settings.data?.weekStart ?? 'monday';
  const start = settings.data ? startOfWeek(weekFromUrl(params.get('week')), weekStart) : null;
  const plan = usePlan(start);
  const days = useMemo(() => (start ? weekDays(start) : []), [start]);
  const desktop = useIsDesktop();

  const [adding, setAdding] = useState<AddTarget | null>(null);
  const [repeating, setRepeating] = useState<PlanEntry | null>(null);
  const [moving, setMoving] = useState<PlanEntry | null>(null);
  const [placeId, setPlaceId] = useState<number | null>(null);
  const [eventDialog, setEventDialog] = useState<{ open: boolean; event?: PlanEvent }>({ open: false });
  const remove = usePlanMutation(planApi.removeEntry);
  const mark = usePlanMutation(planApi.markEatingOut);
  const copyWeek = usePlanMutation(planApi.copyWeek);
  const offerUndo = useOfferUndo();
  // A planned week opens to read; an empty one opens ready to plan. Decided once per week, so adding
  // the first meal doesn't flip it back to reading.
  const [mode, setMode] = useState<{ week: string; editing: boolean } | null>(null);
  if (start && plan.data && !plan.isPlaceholderData && mode?.week !== start) {
    setMode({ week: start, editing: plan.data.entries.length === 0 });
  }
  const editing = mode?.week === start ? mode.editing : false;

  const actions: Actions = {
    editing,
    add: setAdding,
    edit: (e) => {
      const row = plan.data?.rows.find((r) => r.id === e.rowId);
      if (row) setAdding({ date: e.date, row, entry: e });
    },
    repeat: setRepeating,
    move: setMoving,
    remove: (e) =>
      remove.mutate(e.id, {
        onSuccess: () =>
          offerUndo(`Removed “${e.label}”`, () => planApi.restoreEntry({ date: e.date, rowId: e.rowId, position: e.position, recipeId: e.recipeId, placeId: e.placeId, label: e.label })),
      }),
    editPlace: (e) => setPlaceId(e.placeId),
    markEatingOut: (e, eatingOut) =>
      mark.mutate(
        { id: e.id, eatingOut },
        {
          onSuccess: () => offerUndo(`Marked “${e.label}” as ${eatingOut ? 'eating out' : 'cooked at home'}`, () => planApi.markEatingOut({ id: e.id, eatingOut: !eatingOut })),
          onError: (err) => toast.error(formError(err) ?? 'Could not change it'),
        },
      ),
  };
  const goWeek = (iso: string | null) => {
    const next = new URLSearchParams(params);
    if (iso) next.set('week', iso);
    else next.delete('week');
    setParams(next);
  };

  if (!start || !plan.data) {
    return plan.isError || settings.isError ? <Alert>{formError(plan.error ?? settings.error)}</Alert> : null;
  }
  // While the next week loads, the last one's answer is still shown: keep only events that touch this week.
  const view = { ...plan.data, events: plan.data.events.filter((e) => e.from <= days[6]!.iso && e.to >= days[0]!.iso) };
  const awayDates = new Set(days.filter((d) => view.events.some((e) => e.away && e.from <= d.iso && d.iso <= e.to)).map((d) => d.iso));
  const redDates = new Set(view.holidays.map((h) => h.date));
  const isThisWeek = start === startOfWeek(todayIso(), weekStart);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[28px] leading-9 font-bold tracking-tight">Meal plan</h1>
          <div className="flex items-center gap-1 rounded-xl border border-line-strong bg-surface p-[3px]">
            <button
              type="button"
              aria-label="Previous week"
              onClick={() => goWeek(addDays(start, -7))}
              className="flex size-9 cursor-pointer items-center justify-center rounded-[9px] hover:bg-sidebar"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="min-w-[150px] px-2 text-center font-semibold" aria-live="polite">
              {rangeLabel(start)}
            </span>
            <button type="button" aria-label="Next week" onClick={() => goWeek(addDays(start, 7))} className="flex size-9 cursor-pointer items-center justify-center rounded-[9px] hover:bg-sidebar">
              <ChevronRight size={16} />
            </button>
          </div>
          {!isThisWeek && (
            <Button variant="secondary" onClick={() => goWeek(null)}>
              This week
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link
            to={`/plan/shopping?week=${start}`}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-[18px] font-semibold text-ink no-underline transition hover:bg-sidebar"
          >
            <ShoppingCart size={16} aria-hidden="true" /> Shopping list
          </Link>
          <Button variant="secondary" onClick={() => setEventDialog({ open: true })}>
            Add event
          </Button>
          {editing && view.entries.length === 0 && (
            <Button
              variant="secondary"
              busy={copyWeek.isPending}
              onClick={() =>
                copyWeek.mutate(
                  { from: addDays(start, -7), to: start },
                  { onSuccess: (r) => toast.success(`Copied ${(r as { copied: number }).copied} meals from last week`), onError: (err) => toast.error(formError(err) ?? 'Could not copy') },
                )
              }
            >
              Copy last week
            </Button>
          )}
          {editing ? (
            <Button onClick={() => setMode({ week: start, editing: false })}>
              <Check size={16} aria-hidden="true" /> Done
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => setMode({ week: start, editing: true })}>
              <Pencil size={15} aria-hidden="true" /> Edit week
            </Button>
          )}
        </div>
      </header>

      <ColourKey view={view} />

      {desktop ? (
        <WeekGrid view={view} days={days} actions={actions} onEditEvent={(e) => setEventDialog({ open: true, event: e })} onAddEvent={() => setEventDialog({ open: true })} />
      ) : (
        <DayList view={view} days={days} actions={actions} onEditEvent={(e) => setEventDialog({ open: true, event: e })} />
      )}
      {remove.isError && <Alert>{formError(remove.error)}</Alert>}

      {editing ? (
        <p className="hidden text-[13px] text-muted md:block">
          Green = linked recipe, amber with a shop = eating out or takeaway (manage places in Household settings → Places we eat out), beige = plain text. Drag an entry to move it; hold Alt while
          dragging to copy. Use an entry’s ⋯ menu to edit it or repeat it on other days. Changes can be undone from the notice that follows. Between-meals events can be dragged to any gap between
          rows. Press Done when the week is planned.
        </p>
      ) : (
        <p className="hidden text-[13px] text-muted md:block">
          Green = linked recipe, amber = eating out or takeaway, beige = plain text. Press Edit week to add or change meals; events can be added, moved and changed at any time.
        </p>
      )}

      <AddEntryDialog target={adding} onClose={() => setAdding(null)} week={days} awayDates={awayDates} redDates={redDates} rows={view.rows} />
      <RepeatDialog entry={repeating} onClose={() => setRepeating(null)} weekStart={weekStart} rows={view.rows} />
      <MoveDialog entry={moving} onClose={() => setMoving(null)} rows={view.rows} />
      <PlaceDialog open={placeId !== null} placeId={placeId} onClose={() => setPlaceId(null)} />
      <EventDialog
        open={eventDialog.open}
        event={eventDialog.event}
        onClose={() => setEventDialog({ open: false })}
        defaultFrom={isThisWeek ? todayIso() : start}
        rows={view.rows}
        colorNames={view.eventColorNames}
      />
    </div>
  );
}

export function PlanPage() {
  return (
    <RequireMember what="The meal plan">
      <Planner />
    </RequireMember>
  );
}
