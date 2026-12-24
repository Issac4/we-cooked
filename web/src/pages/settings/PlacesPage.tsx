import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, MapPin, Plus, Search, Store } from 'lucide-react';
import { placeKey, type Place } from '@wecooked/shared';
import { formError } from '../../lib/api';
import { dateLabel } from '../../lib/plan';
import { usePlaces } from '../../lib/places';
import { PlaceDialog } from '../../components/PlaceDialog';
import { Alert, Button, Card } from '../../components/ui';

const SORTS = {
  name: { label: 'A–Z', fn: (a: Place, b: Place) => a.name.localeCompare(b.name) },
  most: { label: 'Most visited', fn: (a: Place, b: Place) => b.timesEaten - a.timesEaten || a.name.localeCompare(b.name) },
  recent: { label: 'Recent', fn: (a: Place, b: Place) => (b.lastDate ?? '').localeCompare(a.lastDate ?? '') || a.name.localeCompare(b.name) },
} as const;
type SortKey = keyof typeof SORTS;

/** Restaurants and takeaways, like a payee list: search, rename, add a map link, merge duplicates. */
export function PlacesPage() {
  const places = usePlaces();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('name');
  const [dialog, setDialog] = useState<{ open: boolean; id?: number }>({ open: false });

  const shown = useMemo(() => {
    const key = placeKey(query);
    return (places.data ?? []).filter((p) => !key || placeKey(p.name).includes(key)).sort(SORTS[sort].fn);
  }, [places.data, query, sort]);
  const total = places.data?.length ?? 0;

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <div className="flex flex-col gap-1">
        <Link to="/settings" className="inline-flex w-fit items-center gap-1 text-secondary font-semibold text-muted no-underline hover:text-ink">
          <ChevronLeft size={14} aria-hidden="true" /> Household settings
        </Link>
        <h1 className="text-title font-bold tracking-tight">Places we eat out</h1>
        <p className="text-muted">Restaurants and takeaways on the meal plan. Rename one and every meal there updates. Two names for the same place? Edit one and merge it into the other.</p>
      </div>

      <Card className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="relative min-w-[200px] flex-1">
            <span className="sr-only">Search places</span>
            <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${total === 1 ? '1 place' : `${total} places`}`}
              className="h-10 w-full rounded-[10px] border border-line-strong bg-surface pr-3 pl-9 text-ink placeholder:text-muted"
            />
          </label>
          <div role="group" aria-label="Sort by" className="flex rounded-xl bg-sidebar p-[3px]">
            {(Object.keys(SORTS) as SortKey[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={sort === k}
                onClick={() => setSort(k)}
                className={`h-[34px] cursor-pointer rounded-[9px] px-3 text-secondary font-semibold ${sort === k ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}
              >
                {SORTS[k].label}
              </button>
            ))}
          </div>
          <Button size="sm" onClick={() => setDialog({ open: true })}>
            <Plus size={14} aria-hidden="true" /> Add a place
          </Button>
        </div>

        {places.isError && <Alert>{formError(places.error)}</Alert>}
        {places.data && total === 0 && <p className="text-secondary text-muted">None yet. Tick “Eating out or takeaway” when adding a meal, or add one here.</p>}
        {total > 0 && shown.length === 0 && <p className="text-secondary text-muted">No place matches “{query.trim()}”.</p>}
        {shown.length > 0 && (
          <ul className="flex flex-col" aria-label="Places">
            {shown.map((p) => (
              <li key={p.id} className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0">
                <Store size={16} className="shrink-0 text-warn-ink" aria-hidden="true" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold break-words">{p.name}</span>
                  <span className="text-secondary text-muted">
                    {p.timesEaten === 0 ? 'Not on the plan yet' : `${p.timesEaten === 1 ? 'Once' : `${p.timesEaten} times`} · last ${dateLabel(p.lastDate!, { weekday: false, year: true })}`}
                  </span>
                </div>
                {p.mapsUrl && (
                  <a
                    href={p.mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${p.name} on Google Maps`}
                    className="flex size-9 items-center justify-center rounded-[9px] text-muted hover:bg-sidebar hover:text-ink"
                  >
                    <MapPin size={16} />
                  </a>
                )}
                <Button size="sm" variant="secondary" aria-label={`Edit ${p.name}`} onClick={() => setDialog({ open: true, id: p.id })}>
                  Edit
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <PlaceDialog open={dialog.open} placeId={dialog.id} onClose={() => setDialog({ open: false })} />
    </div>
  );
}
