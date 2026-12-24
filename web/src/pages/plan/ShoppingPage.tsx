import { useEffect, useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, Copy, Send, Share2 } from 'lucide-react';
import { addDays, shoppingKey, startOfWeek, type ShoppingItem, type ShoppingTyped, type SproutResult } from '@wecooked/shared';
import { formError } from '../../lib/api';
import { dayInfo, planApi, rangeLabel, usePlanMutation, useSettings, useShoppingList, useSprout, weekDays, weekFromUrl } from '../../lib/plan';
import { daysFromUrl, daysLabel, shoppingForDays } from '../../lib/shopping';
import { RequireMember } from '../../components/RequireMember';
import { Alert, Button } from '../../components/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/queryKeys';

/** "Tue dinner" */
const slot = (date: string, row: string) => `${dayInfo(date).dow} ${row.toLowerCase()}`;

/** "Wed, Thu, Fri dinner" when one row; "Every day breakfast" for all 7; else "Mon lunch, Tue dinner". */
function slotsLabel(slots: ShoppingTyped['slots']): string {
  const rows = new Set(slots.map((s) => s.row));
  if (rows.size === 1) {
    const days = new Set(slots.map((s) => s.date));
    const row = slots[0]!.row.toLowerCase();
    return days.size === 7 ? `Every day ${row}` : `${[...days].map((d) => dayInfo(d).dow).join(', ')} ${row}`;
  }
  return slots.map((s) => slot(s.date, s.row)).join(', ');
}

const line = (name: string, n: number) => (n > 1 ? `${name} × ${n}` : name);

/** "14 – 20 Dec sent to Home in Sprout: 4 new, 1 updated. Review them in its inbox." Names the days, as the page may show others by now. */
function sentMessage(days: string, { list, added, updated, removed }: SproutResult): string {
  const changes = [added && `${added} new`, updated && `${updated} updated`, removed && `${removed} removed`].filter(Boolean);
  if (!changes.length) return `${list} in Sprout already has everything on the list for ${days}.`;
  return `${days} sent to ${list} in Sprout: ${changes.join(', ')}.${added || updated ? ' Review them in its inbox.' : ''}`;
}

/** Ticks are kept in this browser per week, so leaving and coming back keeps them. Old weeks are tidied away. */
const TICKS = 'wc-shopping:';
function loadTicks(start: string): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(TICKS + start) ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
}
function saveTicks(start: string, ticks: Record<string, boolean>) {
  try {
    localStorage.setItem(TICKS + start, JSON.stringify(ticks));
    const oldest = addDays(start, -56);
    for (const k of Object.keys(localStorage)) if (k.startsWith(TICKS) && k.slice(TICKS.length) < oldest) localStorage.removeItem(k);
  } catch {
    // Private mode or full storage: ticks just are not remembered.
  }
}

/** Copies to the clipboard; false when the browser refused. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers, or a page not served over https.
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    let ok: boolean;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

function Row({
  name,
  count,
  children,
  ticked,
  disabled,
  onTick,
  action,
}: {
  name: string;
  count: number;
  children?: React.ReactNode;
  ticked: boolean;
  disabled: boolean;
  onTick: (v: boolean) => void;
  action?: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 border-t border-line px-4 py-2.5">
      <input
        type="checkbox"
        checked={ticked}
        disabled={disabled}
        onChange={(e) => onTick(e.target.checked)}
        aria-label={line(name, count)}
        className="mt-[3px] size-[19px] shrink-0 cursor-pointer accent-accent"
      />
      <div className="min-w-0 flex-1">
        <span className={`font-semibold ${ticked ? '' : 'text-muted line-through decoration-line-strong'}`}>{name}</span>
        {count > 1 && <span className="ml-1.5 rounded-full bg-accent-soft px-2 py-px text-secondary font-semibold text-accent-ink">× {count}</span>}
        {children}
        {action}
      </div>
    </li>
  );
}

/** One button per day of the week; the list below is for the pressed ones. */
function DayPicker({ start, chosen, onChange }: { start: string; chosen: string[]; onChange: (days: string[]) => void }) {
  const week = weekDays(start);
  const all = chosen.length === week.length;
  const label = useId();
  return (
    <div role="group" aria-labelledby={label} className="flex max-w-[460px] flex-col gap-1">
      <div className="flex items-center justify-between">
        <span id={label} className="text-secondary font-semibold text-ink-2">
          Days to shop for
        </span>
        <button type="button" onClick={() => onChange(all ? [] : week.map((d) => d.iso))} className="min-h-9 cursor-pointer rounded-lg px-2 text-secondary font-semibold text-accent hover:bg-sidebar">
          {all ? 'Clear days' : 'All days'}
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {week.map((d) => {
          const on = chosen.includes(d.iso);
          return (
            <button
              key={d.iso}
              type="button"
              aria-label={`${d.long} ${d.day} ${d.month}`}
              aria-pressed={on}
              // Kept in week order.
              onClick={() => onChange(week.map((w) => w.iso).filter((iso) => (iso === d.iso ? !on : chosen.includes(iso))))}
              className={`flex h-12 cursor-pointer flex-col items-center justify-center rounded-xl border transition ${
                on ? 'border-accent bg-accent text-on-accent' : 'border-line-strong bg-surface text-ink-2 hover:border-muted'
              }`}
            >
              <span className="text-secondary font-semibold">{d.dow}</span>
              <span className="text-secondary">{d.day}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Section({ title, hint, count, children }: { title: string; hint: string; count?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="overflow-hidden rounded-2xl border border-line bg-surface">
      <h2 className="flex justify-between px-4 pt-3.5 pb-1 text-label font-semibold tracking-[0.06em] text-muted uppercase">
        <span>{title}</span>
        {count && <span>{count}</span>}
      </h2>
      <p className="px-4 pb-2.5 text-secondary text-muted">{hint}</p>
      <ul>{children}</ul>
    </section>
  );
}

function Shopping() {
  const [params, setParams] = useSearchParams();
  const settings = useSettings();
  const weekStart = settings.data?.weekStart ?? 'monday';
  const start = settings.data ? startOfWeek(weekFromUrl(params.get('week')), weekStart) : null;
  const list = useShoppingList(start);
  const qc = useQueryClient();
  const staple = usePlanMutation(planApi.setStaple);
  const sproutUrl = useSprout().data?.url ?? null;
  const send = useMutation({ mutationFn: planApi.sendToSprout });
  const [ticks, setTicks] = useState<{ week: string | null; map: Record<string, boolean> }>({ week: null, map: {} });
  if (start && ticks.week !== start) setTicks({ week: start, map: loadTicks(start) });
  useEffect(() => {
    if (ticks.week) saveTicks(ticks.week, ticks.map);
  }, [ticks]);
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator;
  // Notices appear just above the sticky Copy bar, however many rows it wraps onto.
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!bar) return;
    const root = document.documentElement.style;
    const place = () => {
      const offset = `${Math.ceil((parseFloat(getComputedStyle(bar).bottom) || 0) + bar.offsetHeight + 12)}px`;
      root.setProperty('--wc-toast-bottom', offset);
      root.setProperty('--wc-toast-bottom-mobile', offset);
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(bar);
    window.addEventListener('resize', place);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', place);
      root.removeProperty('--wc-toast-bottom');
      root.removeProperty('--wc-toast-bottom-mobile');
    };
  }, [bar]);

  if (!start || !list.data) {
    const error = settings.error ?? list.error;
    return error ? <Alert>{formError(error) ?? 'Could not load the shopping list'}</Alert> : <p className="text-muted">Loading…</p>;
  }
  // While another week loads, the last one is still shown, whole, but cannot be ticked, copied or sent: ticks are saved for the new week.
  const waiting = list.isPlaceholderData;
  const chosen = daysFromUrl(params.get('days'), start);
  const data = waiting ? list.data : shoppingForDays(list.data, chosen);
  // Another week starts with every day chosen again.
  const goWeek = (week: string) => setParams({ week }, { replace: true });
  const chooseDays = (days: string[]) => setParams(days.length === 7 ? { week: start } : { week: start, days: days.join(',') }, { replace: true });

  // Keyed like the server groups names, so "Onion" and "onion" share a tick.
  const itemKey = (i: ShoppingItem) => `i:${shoppingKey(i.name)}`;
  const typedKey = (t: ShoppingTyped) => `t:${shoppingKey(t.name)}`;
  const itemTicked = (i: ShoppingItem) => ticks.map[itemKey(i)] ?? !(i.staple || i.optional);
  const typedTicked = (t: ShoppingTyped) => ticks.map[typedKey(t)] ?? false;
  const tick = (key: string, v: boolean) => setTicks((t) => ({ ...t, map: { ...t.map, [key]: v } }));
  /**
   * Everything on the list as shown; items only needed on days not chosen keep their ticks. Only what
   * changes is saved, so an item that is optional on these days can still start ticked on others.
   */
  const tickAll = (v: boolean) => {
    const keys = [...data.items.filter((i) => itemTicked(i) !== v).map(itemKey), ...data.typed.filter((t) => typedTicked(t) !== v).map(typedKey)];
    setTicks((t) => ({ ...t, map: { ...t.map, ...Object.fromEntries(keys.map((key) => [key, v])) } }));
  };
  const toBuy = data.items.filter((i) => !i.staple);
  const staples = data.items.filter((i) => i.staple);
  const lines = [...data.items.filter(itemTicked).map((i) => line(i.name, i.uses.length)), ...data.typed.filter(typedTicked).map((t) => line(t.name, t.slots.length))];
  const text = lines.join('\n');

  // The notice comes from the promise, not mutate's callbacks, so it still shows after leaving the page.
  const sendList = () => {
    const days = daysLabel(chosen, start);
    send
      .mutateAsync({ days: chosen, items: data.items.filter(itemTicked).map((i) => i.name), typed: data.typed.filter(typedTicked).map((t) => t.name) })
      .then(
        (result) => toast.success(sentMessage(days, result), { duration: 8000, action: { label: 'Open Sprout', onClick: () => window.open(sproutUrl!, '_blank', 'noopener') } }),
        (err) => toast.error(formError(err) ?? 'Could not send the list'),
      )
      .finally(() => {
        // Someone else may have changed the plan: show what is there now.
        qc.invalidateQueries({ queryKey: [...queryKeys.plan.all, 'shopping'] });
      });
  };
  const sendingThisWeek = send.isPending && weekDays(start).some((d) => send.variables?.days.includes(d.iso));

  /** Mark or unmark as usually at home; the notice offers Undo, which puts it back the way it was. */
  const setStaple = (i: ShoppingItem, to: boolean, undoable = true, origin = start) =>
    staple.mutate(
      { name: i.name, staple: to },
      {
        onSuccess: () => {
          // Back to the new default for this item, in the week it was changed from (Undo may come after switching weeks).
          setTicks((t) => {
            if (t.week !== origin) {
              const saved = loadTicks(origin);
              delete saved[itemKey(i)];
              saveTicks(origin, saved);
              return t;
            }
            const map = { ...t.map };
            delete map[itemKey(i)];
            return { ...t, map };
          });
          qc.invalidateQueries({ queryKey: queryKeys.settings });
          if (undoable) {
            toast.success(to ? `${i.name} will start unticked from now on` : `${i.name} is back under “To buy”`, {
              duration: 8000,
              action: { label: 'Undo', onClick: () => setStaple(i, !to, false, origin) },
            });
          }
        },
        onError: (err) => toast.error(formError(err) ?? 'Could not save'),
      },
    );

  const usesLine = (i: ShoppingItem) => i.uses.map((u) => `${slot(u.date, u.row)} ${u.title}${u.amount ? ` (${u.amount})` : ''}`).join(', ');
  const stapleButton = (i: ShoppingItem) => (
    <button
      type="button"
      onClick={() => setStaple(i, !i.staple)}
      disabled={staple.isPending || waiting}
      className="-ml-1.5 block cursor-pointer rounded-lg px-1.5 py-0.5 text-secondary font-medium text-muted underline decoration-line-strong underline-offset-2 hover:bg-sidebar hover:text-ink disabled:opacity-50"
    >
      {i.staple ? 'Not usually at home' : 'Usually at home'}
    </button>
  );
  const emptyWeek = list.data.items.length === 0 && list.data.typed.length === 0;
  const empty = data.items.length === 0 && data.typed.length === 0;

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-[18px]">
      <Link to={`/plan?week=${start}`} className="flex items-center gap-1 self-start font-semibold text-muted no-underline hover:text-ink">
        <ChevronLeft size={16} aria-hidden="true" /> Meal plan
      </Link>
      <header className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-title font-bold tracking-tight">Shopping list</h1>
          <div className="flex items-center gap-1 self-start rounded-xl border border-line-strong bg-surface p-[3px]">
            <button
              type="button"
              aria-label="Previous week"
              onClick={() => goWeek(addDays(start, -7))}
              className="flex size-8 cursor-pointer items-center justify-center rounded-[9px] hover:bg-sidebar"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="min-w-[150px] px-2 text-center font-semibold" aria-live="polite">
              {rangeLabel(start)}
            </span>
            <button type="button" aria-label="Next week" onClick={() => goWeek(addDays(start, 7))} className="flex size-8 cursor-pointer items-center justify-center rounded-[9px] hover:bg-sidebar">
              <ChevronRight size={16} />
            </button>
          </div>
          {!empty && (
            <span className="text-muted">
              From {data.meals} planned {data.meals === 1 ? 'meal' : 'meals'} with a recipe. Eating out and away days are left out.
            </span>
          )}
        </div>
        {!emptyWeek && <DayPicker start={start} chosen={chosen} onChange={chooseDays} />}
        {!empty && (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={waiting} onClick={() => tickAll(true)}>
              Select all
            </Button>
            <Button variant="secondary" size="sm" disabled={waiting} onClick={() => tickAll(false)}>
              Select none
            </Button>
          </div>
        )}
      </header>

      {empty && !emptyWeek && (
        <div className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-muted">
          {chosen.length ? 'Nothing to shop for on the chosen days.' : 'Choose at least one day to see what to buy.'}
        </div>
      )}

      {emptyWeek && (
        <div className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-muted">
          Nothing to shop for this week yet. Plan some meals with recipes, then come back.{' '}
          <Link to={`/plan?week=${start}`} className="font-semibold text-accent">
            Go to the meal plan
          </Link>
        </div>
      )}

      {toBuy.length > 0 && (
        <Section title="To buy" hint={`Untick anything you already have. Ticked items are ${sproutUrl ? 'sent or copied' : 'copied'}.`} count={`${toBuy.filter(itemTicked).length} of ${toBuy.length}`}>
          {toBuy.map((i) => (
            <Row key={i.name} name={i.name} count={i.uses.length} ticked={itemTicked(i)} disabled={waiting} onTick={(v) => tick(itemKey(i), v)} action={stapleButton(i)}>
              {i.optional && <span className="ml-1.5 text-secondary text-muted">optional</span>}
              <div className="mt-0.5 text-secondary text-muted">{usesLine(i)}</div>
            </Row>
          ))}
        </Section>
      )}

      {staples.length > 0 && (
        <Section
          title="Check you still have"
          hint="Things you usually have at home, used in these meals. Tick any that are running low to add them to the list."
          count={`${staples.filter(itemTicked).length} of ${staples.length} added`}
        >
          {staples.map((i) => (
            <Row key={i.name} name={i.name} count={i.uses.length} ticked={itemTicked(i)} disabled={waiting} onTick={(v) => tick(itemKey(i), v)} action={stapleButton(i)}>
              <details className="mt-0.5 text-secondary text-muted">
                <summary className="w-max cursor-pointer">
                  Used in {i.uses.length} {i.uses.length === 1 ? 'meal' : 'meals'}
                </summary>
                {usesLine(i)}
              </details>
            </Row>
          ))}
        </Section>
      )}

      {data.typed.length > 0 && (
        <Section title="Meals without a recipe" hint="Typed meals, grouped when repeated. Tick any you need to buy for, like 菜 or Toast, and they are included too.">
          {data.typed.map((t) => (
            <Row key={t.name} name={t.name} count={t.slots.length} ticked={typedTicked(t)} disabled={waiting} onTick={(v) => tick(typedKey(t), v)}>
              <div className="mt-0.5 text-secondary text-muted">{slotsLabel(t.slots)}</div>
            </Row>
          ))}
        </Section>
      )}

      {!empty && (
        // Stays at the bottom of the screen (above the phone's menu bar) while the list scrolls.
        <div
          ref={setBar}
          role="group"
          aria-label="Copy or share the list"
          className="sticky bottom-[84px] z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface/95 p-2.5 shadow-lg backdrop-blur md:bottom-5"
        >
          <span className="hidden flex-1 pl-1.5 text-secondary text-muted sm:block">
            {lines.length ? `${lines.length} ticked ${lines.length === 1 ? 'item' : 'items'}, one per line` : 'Nothing ticked'}
          </span>
          {canShare && (
            <Button
              variant="secondary"
              className="flex-1 sm:flex-none"
              disabled={!lines.length || waiting}
              onClick={() => navigator.share({ title: `Shopping list · ${daysLabel(chosen, start)}`, text }).catch(() => {})}
            >
              <Share2 size={16} aria-hidden="true" /> Share
            </Button>
          )}
          <Button
            variant={sproutUrl ? 'secondary' : 'primary'}
            className="flex-1 sm:flex-none"
            disabled={!lines.length || waiting}
            onClick={async () => {
              if (await copyText(text)) toast.success(`Copied ${lines.length} ${lines.length === 1 ? 'item' : 'items'}. Paste them into your shopping list app.`);
              else toast.error(canShare ? 'This browser would not copy. Try Share instead.' : 'This browser would not copy the list.');
            }}
          >
            <Copy size={16} aria-hidden="true" /> Copy list ({lines.length})
          </Button>
          {sproutUrl && (
            <Button className="w-full sm:w-auto" disabled={!lines.length || waiting || send.isPending} busy={sendingThisWeek} onClick={sendList}>
              <Send size={16} aria-hidden="true" /> {sendingThisWeek ? 'Sending…' : `Send to Sprout (${lines.length})`}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function ShoppingPage() {
  return (
    <RequireMember what="The shopping list">
      <Shopping />
    </RequireMember>
  );
}
