import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { usePlaces } from '../../lib/places';
import { Card } from '../../components/ui';

/** Short summary on Household settings; the list itself lives on its own page so this page stays short. */
export function PlacesCard() {
  const places = usePlaces();
  const n = places.data?.length;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-heading font-bold">Places we eat out</h2>
        <p className="text-muted">
          Restaurants and takeaways on the meal plan{n === undefined ? '' : n === 0 ? ' · none yet' : ` · ${n === 1 ? '1 place' : `${n} places`}`}. Rename, add map links, merge duplicates.
        </p>
      </div>
      <Link to="/settings/places" className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-[18px] font-semibold text-on-accent no-underline transition hover:brightness-110">
        Manage places <ChevronRight size={14} aria-hidden="true" />
      </Link>
    </Card>
  );
}
