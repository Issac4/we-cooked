/** A recipe's ingredients (scalable by servings) and its steps with timers. */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ExternalLink, Minus, Plus, Timer } from 'lucide-react';
import { formatQuantity, timerLabel, type Recipe, type Step } from '@wecooked/shared';
import { Markdown } from './Markdown';

export function Ingredients({ recipe }: { recipe: Recipe }) {
  const base = recipe.servings;
  const [serves, setServes] = useState(base ?? 0);
  const factor = base ? serves / base : 1;
  const sections = recipe.ingredients;
  if (!sections.length) return null;
  return (
    <section className="flex w-full flex-col gap-3.5 rounded-2xl border border-line bg-surface p-5 lg:max-w-[360px]" aria-labelledby="ingredients-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="ingredients-title" className="text-heading font-bold">
          Ingredients
        </h2>
        {base ? (
          <div className="flex items-center gap-1 rounded-full border border-line-strong p-0.5">
            <button
              type="button"
              aria-label="Fewer servings"
              onClick={() => setServes((s) => Math.max(1, s - 1))}
              className="flex size-8 cursor-pointer items-center justify-center rounded-full bg-sidebar"
            >
              <Minus size={16} aria-hidden="true" />
            </button>
            <span className="min-w-[76px] text-center text-secondary font-semibold" aria-live="polite">
              Serves {serves}
            </span>
            <button type="button" aria-label="More servings" onClick={() => setServes((s) => s + 1)} className="flex size-8 cursor-pointer items-center justify-center rounded-full bg-sidebar">
              <Plus size={16} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
      {sections.map((section, si) => (
        <div key={si} className="flex flex-col">
          {section.name && <h3 className="mt-1 mb-1 text-secondary font-semibold tracking-wide text-muted uppercase">{section.name}</h3>}
          <ul className="m-0 flex list-none flex-col p-0">
            {section.items.map((item, ii) => {
              const amount = [formatQuantity(item.quantity === null ? null : item.quantity * factor), item.unit].filter(Boolean).join(' ');
              return (
                <li key={ii} className="flex gap-3 border-t border-line py-2.5 text-recipe first:border-t-0">
                  <span className="w-[92px] min-w-min shrink-0 font-semibold text-accent-ink">{amount}</span>
                  <span>
                    {item.name}
                    {item.note && <span className="text-muted">, {item.note}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {recipe.links.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-line pt-3">
          <span className="text-label font-semibold tracking-[0.06em] text-muted uppercase">Source</span>
          {recipe.links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="flex items-start gap-1.5 text-secondary break-words">
              <ExternalLink size={13} className="mt-1 shrink-0" aria-hidden="true" />
              {l.title || new URL(l.url).hostname}
            </a>
          ))}
        </div>
      )}
    </section>
  );
}

function StepTimer({ minutes }: { minutes: number }) {
  const [endAt, setEndAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const running = endAt !== null;
  const left = running ? Math.max(0, endAt - now) : minutes * 60_000;
  const mm = Math.floor(left / 60_000);
  const ss = Math.floor((left % 60_000) / 1000);
  const label = `${mm}:${String(ss).padStart(2, '0')}`;

  // Ticks only while running; stopping or leaving the page cancels it.
  useEffect(() => {
    if (endAt === null) return;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      if (t >= endAt) {
        clearInterval(handle);
        toast.success(`Timer done: ${timerLabel(minutes)}`);
        navigator.vibrate?.([200, 100, 200]);
      }
    };
    const handle = setInterval(tick, 500);
    tick();
    return () => clearInterval(handle);
  }, [endAt, minutes]);

  return (
    <button
      type="button"
      onClick={() => setEndAt(running ? null : Date.now() + minutes * 60_000)}
      className={`mt-1 flex cursor-pointer items-center gap-1.5 self-start rounded-full border px-3 py-1.5 text-secondary font-semibold ${
        running ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line-strong bg-page text-ink'
      }`}
    >
      <Timer size={14} aria-hidden="true" />
      {running ? (left > 0 ? `${label} · tap to stop` : 'Done · tap to reset') : `Start ${timerLabel(minutes)} timer`}
    </button>
  );
}

export function Steps({ steps }: { steps: Step[] }) {
  const groups: Array<{ name: string; steps: Array<Step & { n: number }> }> = [
    { name: 'Preparation', steps: [] },
    { name: 'Cooking', steps: [] },
  ];
  let n = 0;
  for (const s of steps.filter((x) => x.section === 'preparation')) groups[0]!.steps.push({ ...s, n: ++n });
  for (const s of steps.filter((x) => x.section === 'cooking')) groups[1]!.steps.push({ ...s, n: ++n });

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-7">
      {groups.map((g) =>
        g.steps.length ? (
          <section key={g.name} className="flex flex-col gap-3.5">
            <h2 className="text-heading font-bold">{g.name}</h2>
            <ol className="m-0 flex list-none flex-col gap-3 p-0">
              {g.steps.map((s) => (
                <li key={s.n} className="flex gap-4 rounded-2xl border border-line bg-surface px-[18px] py-4">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-step-number font-bold text-page">{s.n}</span>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    {s.title && <div className="text-step font-semibold">{s.title}</div>}
                    <div className="text-step text-ink-2">
                      <Markdown>{s.text}</Markdown>
                    </div>
                    {s.timerMins ? <StepTimer minutes={s.timerMins} /> : null}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ) : null,
      )}
    </div>
  );
}
