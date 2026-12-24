import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useQuery } from '@tanstack/react-query';
import { RecipeList } from '@wecooked/shared';
import { Link } from 'react-router';
import { ChevronDown, ChevronLeft, Plus, Search, X } from 'lucide-react';
import type { Collection, RecipeSort } from '@wecooked/shared';
import { colorHex, useCollections } from '../lib/collections';
import { AddRecipesDialog, CollectionFormDialog, DeleteCollectionButton } from '../components/CollectionDialogs';
import { useCollectionHref } from '../components/SidebarCollections';
import { useRecipeFilters, useRecipeList } from '../lib/recipes';
import { useMe } from '../lib/session';
import { api, formError } from '../lib/api';
import { ActiveFilterChips, FilterSheet, FiltersButton } from '../components/Filters';
import { Alert, Button } from '../components/ui';
import { queryKeys } from '../lib/queryKeys';
import { RecipeTile } from '../components/RecipeTile';

const SORT_LABELS: Record<RecipeSort, string> = {
  new: 'Newest first',
  updated: 'Recently edited',
  title: 'A → Z',
  time: 'Quickest first',
  rating: 'Highest rated',
};

function SearchBox() {
  const { q, setQuery } = useRecipeFilters();
  const [value, setValue] = useState(q);
  // setQuery is a new function on every render; keep the latest without restarting the wait.
  const setQueryRef = useRef(setQuery);
  setQueryRef.current = setQuery;
  // Follow outside changes (Clear all, back button).
  useEffect(() => setValue(q), [q]);
  useEffect(() => {
    if (value === q) return;
    const t = setTimeout(() => setQueryRef.current(value), 250);
    return () => clearTimeout(t);
  }, [value, q]);
  return (
    <div className="relative flex flex-1 items-center sm:flex-none">
      <label htmlFor="recipe-search" className="sr-only">
        Search recipes
      </label>
      <Search size={16} className="pointer-events-none absolute left-3 text-muted sm:left-3.5" aria-hidden="true" />
      <input
        id="recipe-search"
        type="search"
        placeholder="Search recipes, ingredients…"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="h-11 w-full rounded-xl border border-line-strong bg-surface pr-2 pl-9 text-ink placeholder:text-muted sm:w-[280px] sm:pr-3.5 sm:pl-10"
      />
    </div>
  );
}

function SortMenu() {
  const { sort, setSort } = useRecipeFilters();
  return (
    <div className="relative">
      <label htmlFor="recipe-sort" className="sr-only">
        Sort recipes
      </label>
      <select
        id="recipe-sort"
        value={sort}
        onChange={(e) => setSort(e.target.value as RecipeSort)}
        className="h-11 cursor-pointer appearance-none rounded-xl border border-line-strong bg-surface pr-9 pl-3.5 text-ink-2"
      >
        {Object.entries(SORT_LABELS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-ink-2" aria-hidden="true" />
    </div>
  );
}

/** "3 recipes added by AI need a look" with a toggle to show only those. */
function ReviewBanner() {
  const filters = useRecipeFilters();
  const pending = useQuery({ queryKey: queryKeys.recipes.list({ review: '1', count: true }), queryFn: ({ signal }) => api.get('/recipes?review=1', RecipeList, { signal }) });
  const n = pending.data?.total ?? 0;
  if (!n && !filters.review) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-warn-soft px-4 py-3 text-warn-ink">
      <span>{n ? `${n} ${n === 1 ? 'recipe' : 'recipes'} added or changed by an AI agent ${n === 1 ? 'needs' : 'need'} a quick check.` : 'Nothing left to review.'}</span>
      <Button size="sm" variant="secondary" onClick={() => filters.setReview(!filters.review)}>
        {filters.review ? 'Show all recipes' : 'Show them'}
      </Button>
    </div>
  );
}

function CollectionHeader({ collection, onAdd }: { collection: Collection; onAdd: () => void }) {
  const { me } = useMe();
  const [editing, setEditing] = useState(false);
  const href = useCollectionHref();
  return (
    <div className="flex flex-col gap-2">
      <Link to={href(null)} className="flex items-center gap-1 self-start text-secondary font-semibold no-underline">
        <ChevronLeft size={14} aria-hidden="true" /> All recipes
      </Link>
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="size-3.5 rounded-[4px]" style={{ background: colorHex(collection.color) }} aria-hidden="true" />
        <h1 className="text-title font-bold tracking-tight">{collection.name}</h1>
      </div>
      {collection.description && <p className="text-ink-2">{collection.description}</p>}
      {me && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={onAdd}>
            <Plus size={14} aria-hidden="true" /> Add recipes
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <DeleteCollectionButton collection={collection} />
        </div>
      )}
      <CollectionFormDialog open={editing} onClose={() => setEditing(false)} collection={collection} />
    </div>
  );
}

export function RecipesPage() {
  const { me } = useMe();
  const filters = useRecipeFilters();
  const list = useRecipeList();
  const collections = useCollections();
  const [sheet, setSheet] = useState(false);
  const [adding, setAdding] = useState(false);
  const total = list.data?.total ?? 0;
  const countLabel = `${total} ${total === 1 ? 'recipe' : 'recipes'}`;
  const collection = filters.collection ? collections.data?.find((c) => c.id === filters.collection) : undefined;

  // A deleted or mistyped collection: say so and show everything instead.
  const missing = filters.collection !== null && collections.isSuccess && !collections.isFetching && !collection;
  const { setCollection } = filters;
  // Once per missing collection, even if the page draws again before the address changes.
  const toldMissing = useRef<number | null>(null);
  useEffect(() => {
    if (!missing) {
      toldMissing.current = null;
      return;
    }
    if (toldMissing.current === filters.collection) return;
    toldMissing.current = filters.collection;
    toast('That collection no longer exists. Showing all recipes.');
    setCollection(null);
  }, [missing, filters.collection, setCollection]);

  return (
    <div className="flex flex-col gap-5">
      {!me && (
        <p className="rounded-xl border border-line bg-surface px-4 py-3 text-ink-2">
          You are viewing as a guest. Recipes and notes are read-only.{' '}
          <Link to="/login" className="font-semibold">
            Sign in
          </Link>{' '}
          to add recipes, comment and plan meals.
        </p>
      )}

      <header className="flex flex-wrap items-end justify-between gap-4">
        {collection ? (
          <div className="flex flex-col gap-1">
            <CollectionHeader collection={collection} onAdd={() => setAdding(true)} />
            <p className="text-muted">{list.isPending ? 'Loading…' : filters.hasFilters ? `${countLabel} of ${collection.recipeCount} match` : countLabel}</p>
          </div>
        ) : (
          <div>
            <h1 className="text-title font-bold tracking-tight">All recipes</h1>
            <p className="text-muted">{list.isPending ? 'Loading…' : countLabel}</p>
          </div>
        )}
        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
          <SearchBox />
          <SortMenu />
          {me && !collection && (
            <Link to="/recipes/new" className="hidden h-11 items-center gap-2 rounded-xl bg-accent px-[18px] font-semibold text-on-accent no-underline hover:text-on-accent md:flex">
              <Plus size={16} aria-hidden="true" /> New recipe
            </Link>
          )}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <FiltersButton count={filters.tags.length} onClick={() => setSheet(true)} />
        {collection && (
          <button
            type="button"
            onClick={() => filters.setCollection(null)}
            aria-label={`Leave collection ${collection.name}`}
            className="flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-surface pr-2.5 pl-3.5 text-secondary md:hidden"
          >
            <span className="size-2 rounded-[2px]" style={{ background: colorHex(collection.color) }} />
            {collection.name}
            <X size={14} aria-hidden="true" />
          </button>
        )}
        {filters.tags.length > 0 && <span className="hidden text-secondary text-muted md:inline">Filtered by</span>}
        <ActiveFilterChips />
      </div>

      {me && <ReviewBanner />}

      {list.isError && !missing && <Alert>{formError(list.error)}</Alert>}

      {list.isSuccess && total === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-14 text-center">
          {filters.hasFilters ? (
            <>
              <p className="text-body font-semibold">{collection ? `No matches in ${collection.name}` : 'No recipes match'}</p>
              <p className="text-muted">Try removing a filter or a word from the search.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="secondary" onClick={filters.clear}>
                  Clear filters
                </Button>
                {collection && (
                  <Button variant="secondary" onClick={() => filters.setCollection(null)}>
                    Search all recipes
                  </Button>
                )}
              </div>
            </>
          ) : collection ? (
            <>
              <p className="text-body font-semibold">Nothing in {collection.name} yet</p>
              <p className="text-muted">{me ? 'Pick recipes to add, or use “+ Collection” on any recipe.' : 'Nothing has been added yet.'}</p>
              {me && <Button onClick={() => setAdding(true)}>Add recipes</Button>}
            </>
          ) : (
            <>
              <p className="text-body font-semibold">No recipes yet</p>
              <p className="text-muted">{me ? 'Add the first one, or ask an AI agent to add some for you.' : 'Nothing has been added yet.'}</p>
              {me && (
                <Link to="/recipes/new" className="flex h-11 items-center rounded-xl bg-accent px-[18px] font-semibold text-on-accent no-underline hover:text-on-accent">
                  Add a recipe
                </Link>
              )}
            </>
          )}
        </div>
      )}

      <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-5">
        {list.data?.recipes.map((r) => (
          <RecipeTile key={r.id} recipe={r} removeFrom={me ? collection : undefined} />
        ))}
      </div>

      <FilterSheet open={sheet} onClose={() => setSheet(false)} resultLabel={countLabel} />
      {collection && <AddRecipesDialog open={adding} onClose={() => setAdding(false)} collection={collection} />}
    </div>
  );
}
