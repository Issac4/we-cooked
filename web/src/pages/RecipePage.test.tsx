import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Recipe } from '@wecooked/shared';
import { queryKeys } from '../lib/queryKeys';
import { RecipePage } from './RecipePage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const recipe = (id: number, title: string): Recipe => ({
  id,
  title,
  otherName: '',
  coverPhoto: null,
  servings: 4,
  prepMins: null,
  cookMins: null,
  tags: [],
  needsReview: false,
  aiKeyName: null,
  rating: null,
  createdAt: 0,
  updatedAt: 0,
  collections: [],
  description: '',
  ingredients: [{ name: '', items: [{ quantity: 200, unit: 'g', name: 'Rice', note: '' }] }],
  steps: [],
  links: [],
  createdBy: null,
  updatedBy: null,
});

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  // Only the two recipes are known; anything else the page asks for is "not found".
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ error: 'Not found' }), { status: 404 }));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('recipe page', () => {
  it.each([
    ['the list it was opened from', { listSearch: '?tags=3&q=rice' }, '/?tags=3&q=rice'],
    ['the whole list when opened directly', null, '/'],
    ['the whole list when the state is something else', { listSearch: 5 }, '/'],
    ['the whole list when the state is not even an object', 'x', '/'],
  ])('links back to %s, also when the recipe cannot be shown', async (_, state, href) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(queryKeys.me, { user: null });
    qc.setQueryData(queryKeys.recipe.one(1), recipe(1, 'Congee'));
    const router = createMemoryRouter([{ path: '/recipes/:id', element: <RecipePage /> }], { initialEntries: [{ pathname: '/recipes/1', state }] });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <RouterProvider router={router} />
        </QueryClientProvider>,
      );
    });
    const link = (text: string) => [...container.querySelectorAll('a')].find((a) => a.textContent?.trim() === text)?.getAttribute('href');
    expect(link('All recipes')).toBe(href);

    // Recipe 3 is "not found".
    await act(async () => router.navigate('/recipes/3', { state }));
    await vi.waitFor(() => expect(link('Back to all recipes')).toBe(href));
  });

  it('starts afresh when going straight to another recipe', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(queryKeys.me, { user: null });
    qc.setQueryData(queryKeys.recipe.one(1), recipe(1, 'Congee'));
    qc.setQueryData(queryKeys.recipe.one(2), recipe(2, 'Fried Rice'));
    const router = createMemoryRouter([{ path: '/recipes/:id', element: <RecipePage /> }], { initialEntries: ['/recipes/1'] });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <RouterProvider router={router} />
        </QueryClientProvider>,
      );
    });
    const serves = () => container.querySelector('[aria-live="polite"]')?.textContent;
    const more = () => container.querySelector<HTMLButtonElement>('button[aria-label="More servings"]')!;

    expect(container.querySelector('h1')?.textContent).toContain('Congee');
    expect(serves()).toBe('Serves 4');
    await act(async () => more().click());
    await act(async () => more().click());
    expect(serves()).toBe('Serves 6');
    expect(container.textContent).toContain('300 g');

    await act(async () => router.navigate('/recipes/2'));
    expect(container.querySelector('h1')?.textContent).toContain('Fried Rice');
    expect(serves()).toBe('Serves 4');
    expect(container.textContent).toContain('200 g');
  });
});
