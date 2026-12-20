/**
 * Every cache key the app uses, in one place.
 *
 * A key is a list. Its first part names what is cached (`recipes`, `plan`, …) and the rest picks
 * one copy (a week, a recipe id, a search). Refreshing a short key refreshes every longer key that
 * starts with it: `queryKeys.plan.all` covers every week and every shopping list.
 */
export const queryKeys = {
  me: ['me'] as const,
  sessions: ['sessions'] as const,
  apiKeys: ['api-keys'] as const,

  recipes: {
    /** Every recipe list (search results, collections, pickers). */
    all: ['recipes'] as const,
    list: (params: object) => ['recipes', params] as const,
  },
  recipe: {
    /** Every single recipe. */
    all: ['recipe'] as const,
    one: (id: number) => ['recipe', id] as const,
  },
  comments: (recipeId: number) => ['comments', recipeId] as const,
  history: {
    all: ['history'] as const,
    recipe: (recipeId: number, today: string) => ['history', recipeId, today] as const,
  },
  tags: ['tags'] as const,
  collections: ['collections'] as const,
  places: ['places'] as const,
  trash: ['trash'] as const,

  plan: {
    /** Every week, shopping list and the recent list. */
    all: ['plan'] as const,
    week: (start: string | null) => ['plan', start] as const,
    shopping: (start: string | null) => ['plan', 'shopping', start] as const,
    recent: ['plan', 'recent'] as const,
  },
  settings: ['settings'] as const,
  /** The connected Sprout site (set on the server). */
  sprout: ['sprout'] as const,
  calendars: ['calendars'] as const,
  holidays: {
    all: ['holidays'] as const,
    /** Includes the settings that shape the list, so changing them shows the new list at once. */
    upcoming: (today: string, ...settings: unknown[]) => ['holidays', today, ...settings] as const,
  },

  admin: {
    all: ['admin'] as const,
    state: ['admin', 'state'] as const,
    list: (name: string) => ['admin', name] as const,
  },
  join: (token: string) => ['join', token] as const,
  reset: (token: string) => ['reset', token] as const,
};
