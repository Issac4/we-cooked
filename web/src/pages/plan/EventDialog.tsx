import { useState } from 'react';
import { EVENT_COLORS, eventTimeLabel, formatDuration, type EventColor, type EventColorNames, type EventKind, type PlanEvent, type PlanRow } from '@wecooked/shared';
import { colorLabel, EVENT_LOOK } from '../../lib/eventColors';
import { fieldError, formError } from '../../lib/api';
import { planApi, usePlanMutation } from '../../lib/plan';
import { Dialog } from '../../components/Dialog';
import { Alert, Button, TextField } from '../../components/ui';

interface EventProps {
  onClose: () => void;
  event?: PlanEvent;
  defaultFrom: string;
  rows: PlanRow[];
  colorNames: EventColorNames;
}

const DURATIONS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360];

/** Create or edit an event: a whole-days banner (trip, visit) or a one-day event between meals. */
export function EventDialog({ open, ...rest }: EventProps & { open: boolean }) {
  return open ? <EventForm key={rest.event?.id ?? 'new'} {...rest} /> : null;
}

function EventForm({ onClose, event, defaultFrom, rows, colorNames }: EventProps) {
  const save = usePlanMutation(planApi.saveEvent);
  const remove = usePlanMutation(planApi.removeEvent);
  const [name, setName] = useState(event?.name ?? '');
  const [from, setFrom] = useState(event?.from ?? defaultFrom);
  const [to, setTo] = useState(event?.to ?? defaultFrom);
  const [away, setAway] = useState(event?.away ?? true);
  const [kind, setKind] = useState<EventKind>(event?.kind ?? 'days');
  const [afterRowId, setAfterRowId] = useState<number | null>(event?.afterRowId ?? null);
  const [time, setTime] = useState(event?.time ?? '');
  const [durationMin, setDurationMin] = useState<number | null>(event?.durationMin ?? null);
  const [color, setColor] = useState<EventColor>(event?.color ?? 'lavender');
  const between = kind === 'between';

  return (
    <Dialog open onClose={onClose} title={event ? 'Edit event' : 'Add event'}>
      <form
        className="flex flex-col gap-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          remove.reset();
          save.mutate(
            {
              id: event?.id,
              name,
              from,
              to: between ? from : to,
              away: between ? false : away,
              kind,
              afterRowId: between ? afterRowId : null,
              time: between ? time : '',
              durationMin: between ? durationMin : null,
              color,
            },
            { onSuccess: onClose },
          );
        }}
        noValidate
      >
        <div role="group" aria-label="Kind of event" className="flex rounded-xl bg-sidebar p-[3px]">
          {(
            [
              ['days', 'Whole day(s)'],
              ['between', 'Between meals'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={`h-[38px] flex-1 cursor-pointer rounded-[9px] px-3 text-secondary font-semibold ${kind === k ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="-mt-1.5 text-secondary text-muted">
          {between
            ? 'One day, shown between two meal rows, e.g. an appointment that means an early lunch. Drag it on the week to move it.'
            : 'A banner above the week, e.g. a trip or someone visiting.'}
        </p>
        <TextField
          label="What is happening"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fieldError(save.error, 'name')}
          placeholder={between ? 'e.g. Massage - Beth, Swimming class' : 'e.g. Vacation, Grandma visiting'}
        />
        {between ? (
          <>
            <div className="flex flex-wrap gap-3">
              <TextField label="Day" type="date" className="flex-1" value={from} onChange={(e) => setFrom(e.target.value)} error={fieldError(save.error, 'from')} />
            </div>
            <div className="flex flex-wrap gap-3">
              <TextField label="Time (optional)" type="time" className="flex-1" value={time} onChange={(e) => setTime(e.target.value)} error={fieldError(save.error, 'time')} />
              <div className="flex flex-1 flex-col gap-1.5">
                <label htmlFor="event-duration" className="text-secondary font-semibold text-ink-2">
                  How long (optional)
                </label>
                <select
                  id="event-duration"
                  value={durationMin ?? ''}
                  onChange={(e) => setDurationMin(e.target.value ? Number(e.target.value) : null)}
                  className="h-11 rounded-[10px] border border-line-strong bg-surface px-3"
                >
                  <option value="">—</option>
                  {[...new Set([...DURATIONS, ...(durationMin ? [durationMin] : [])])]
                    .sort((a, b) => a - b)
                    .map((m) => (
                      <option key={m} value={m}>
                        {formatDuration(m)}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="event-after" className="text-secondary font-semibold text-ink-2">
                Show it
              </label>
              <select
                id="event-after"
                value={afterRowId ?? ''}
                onChange={(e) => setAfterRowId(e.target.value ? Number(e.target.value) : null)}
                className="h-11 rounded-[10px] border border-line-strong bg-surface px-3"
              >
                <option value="">At the top of the day</option>
                {rows.map((r) => (
                  <option key={r.id} value={r.id}>
                    After {r.name}
                  </option>
                ))}
              </select>
              <p className="text-secondary text-muted">The time and length are only shown on the event; they do not move it.</p>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap gap-3">
              <TextField label="From" type="date" className="flex-1" value={from} onChange={(e) => setFrom(e.target.value)} error={fieldError(save.error, 'from')} />
              <TextField label="To" type="date" className="flex-1" value={to} onChange={(e) => setTo(e.target.value)} error={fieldError(save.error, 'to')} />
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-page p-3">
              <input type="checkbox" checked={away} onChange={(e) => setAway(e.target.checked)} className="mt-0.5 size-[18px] accent-accent" />
              <span className="flex flex-col gap-0.5">
                <span className="font-semibold">We are away, no meals at home</span>
                <span className="text-secondary text-muted">Those days are greyed out so nobody plans them by accident. Untick for things like guests visiting.</span>
              </span>
            </label>
          </>
        )}
        <div className="flex flex-col gap-2">
          <span className="text-secondary font-semibold text-ink-2" id="event-color-label">
            Colour
          </span>
          <div role="radiogroup" aria-labelledby="event-color-label" className="flex flex-wrap gap-2">
            {/* Named colours show their meaning, so everyone uses red for the same thing. */}
            {EVENT_COLORS.map((c) =>
              colorNames[c] ? (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  aria-label={colorLabel(c, colorNames)}
                  title={colorLabel(c, colorNames)}
                  onClick={() => setColor(c)}
                  className={`flex h-8 cursor-pointer items-center gap-1.5 rounded-full pr-3 pl-1.5 text-secondary font-semibold ${EVENT_LOOK[c].chip} ${color === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-surface' : ''}`}
                >
                  <span className={`size-5 rounded-full ${EVENT_LOOK[c].dot}`} aria-hidden="true" />
                  {colorNames[c]}
                </button>
              ) : null,
            )}
            {EVENT_COLORS.map((c) =>
              colorNames[c] ? null : (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  aria-label={EVENT_LOOK[c].label}
                  title={EVENT_LOOK[c].label}
                  onClick={() => setColor(c)}
                  className={`size-8 cursor-pointer rounded-full ${EVENT_LOOK[c].dot} ${color === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-surface' : ''}`}
                />
              ),
            )}
          </div>
          <span className={`self-start rounded-lg px-2.5 py-1 text-secondary ${EVENT_LOOK[color].chip}`} aria-hidden="true">
            {between && eventTimeLabel({ time: time || null, durationMin }) ? <strong className="mr-1 font-semibold">{eventTimeLabel({ time: time || null, durationMin })}</strong> : null}
            {name.trim() || 'Preview'}
          </span>
        </div>
        {formError(save.error ?? remove.error) && <Alert>{formError(save.error ?? remove.error)}</Alert>}
        <div className="flex flex-wrap justify-end gap-2">
          {event && (
            <Button
              variant="danger"
              className="mr-auto"
              busy={remove.isPending}
              onClick={() => {
                save.reset();
                remove.mutate(event.id, { onSuccess: onClose });
              }}
            >
              Delete event
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            {event ? 'Save' : 'Add event'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
