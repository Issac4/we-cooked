import { useCallback, useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Recipe, RecipeList, RECIPE_SORTS, TagGroup, type RecipeSort } from '@wecooked/shared';
import { api } from './api';
import { queryKeys } from './queryKeys';

export function useTagGroups() {
  return useQuery({ queryKey: queryKeys.tags, queryFn: ({ signal }) => api.get('/tags', z.array(TagGroup), { signal }), staleTime: 5 * 60_000 });
}

/** The recipe id in an address like /recipes/12, or null when it is not one (/recipes/abc). */
export function recipeIdFrom(param: string | undefined): number | null {
  return param && /^[1-9][0-9]*$/.test(param) && Number.isSafeInteger(Number(param)) ? Number(param) : null;
}

export function useRecipe(id: number, { fresh = false } = {}) {
  return useQuery({
    queryKey: queryKeys.recipe.one(id),
    queryFn: ({ signal }) => api.get(`/recipes/${id}`, Recipe, { signal }),
    enabled: id > 0,
    // The editor needs the latest version, not a cached one.
    ...(fresh ? { refetchOnMount: 'always' as const } : {}),
  });
}

/**
 * The recipe list's filters live in the address (?tags=1,2&q=soy&sort=title),
 * so a filtered view can be bookmarked or shared and survives a refresh.
 * Change them only from the list itself: other pages do not show the filters.
 */
export function useRecipeFilters() {
  const [params, setParams] = useSearchParams();

  const tags = useMemo(
    () =>
      (params.get('tags') ?? '')
        .split(',')
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0),
    [params],
  );
  const q = params.get('q') ?? '';
  const collection = Number(params.get('collection') ?? 0) || null;
  const review = params.get('review') === '1';
  const sortParam = params.get('sort') ?? 'new';
  const sort: RecipeSort = (RECIPE_SORTS as readonly string[]).includes(sortParam) ? (sortParam as RecipeSort) : 'new';

  const update = useCallback(
    (change: (p: URLSearchParams) => void, push = false) => {
      const next = new URLSearchParams(params);
      change(next);
      for (const [k, v] of [...next.entries()]) if (!v) next.delete(k);
      setParams(next, { replace: !push });
    },
    [params, setParams],
  );

  /** Opens a collection (or All recipes with null), keeping pills and search. */
  const setCollection = useCallback((id: number | null) => update((p) => p.set('collection', id ? String(id) : ''), true), [update]);

  const toggleTag = (id: number) =>
    update((p) => {
      const set = new Set(tags);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      p.set('tags', [...set].join(','));
    });

  return {
    tags,
    q,
    sort,
    collection,
    review,
    hasFilters: tags.length > 0 || q.trim().length > 0 || review,
    setReview: (on: boolean) => update((p) => p.set('review', on ? '1' : '')),
    toggleTag,
    setQuery: (value: string) => update((p) => p.set('q', value)),
    setSort: (value: RecipeSort) => update((p) => p.set('sort', value === 'new' ? '' : value)),
    /** Clears pills and search; stays inside the current collection. */
    clear: () =>
      update((p) => {
        p.delete('tags');
        p.delete('q');
        p.delete('review');
      }),
    setCollection,
  };
}

/**
 * Links to a recipe from the list carry the list's filters (`?tags=…&q=…`) in the router's state,
 * so "All recipes" on the recipe can go back to that same list. Opened any other way, there are none.
 */
export function listState(search: string) {
  return { listSearch: search };
}

/** Where "All recipes" on a recipe goes: the list it was opened from, or the whole list. */
export function useBackToList() {
  const state: unknown = useLocation().state;
  const search = state && typeof state === 'object' && 'listSearch' in state && typeof state.listSearch === 'string' ? state.listSearch : '';
  return { pathname: '/', search };
}

/** Every recipe, for pickers. */
export function useAllRecipes(enabled = true) {
  return useQuery({ queryKey: queryKeys.recipes.list({ all: true }), queryFn: ({ signal }) => api.get('/recipes?sort=title', RecipeList, { signal }), enabled });
}

export function useRecipeList() {
  const { tags, q, sort, collection, review } = useRecipeFilters();
  const params = { tags: tags.join(','), q: q.trim(), sort, collection: collection ? String(collection) : '', review: review ? '1' : '' };
  return useQuery({
    queryKey: queryKeys.recipes.list(params),
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]);
      return api.get(`/recipes?${qs.toString()}`, RecipeList, { signal });
    },
    // Keep showing the old list while typing or toggling pills, but never carry a list
    // into a different collection (its cards would offer "Remove from" wrongly).
    placeholderData: (prev, prevQuery) => ((prevQuery?.queryKey[1] as { collection?: string } | undefined)?.collection === params.collection ? prev : undefined),
  });
}

/** "45 min", "1 h 15 min". */
export function formatMinutes(mins: number | null | undefined): string {
  if (!mins) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

const TINTS = ['#F2E2CF', '#F6EBC8', '#EFD9D2', '#E9E1D2', '#EDE7DA', '#DCE7E4', '#F4E4C9', '#F3EDC9'];
/** Stable warm placeholder colour for a recipe without a photo. */
export function tintFor(id: number): string {
  return TINTS[id % TINTS.length]!;
}
