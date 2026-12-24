import { toast } from 'sonner';
import { Link, useLocation } from 'react-router';
import { Heart } from 'lucide-react';
import type { Collection, RecipeCard } from '@wecooked/shared';
import { useMembership } from '../lib/collections';
import { formatMinutes, listState } from '../lib/recipes';
import { formError } from '../lib/api';
import { RecipePhoto } from './RecipePhoto';

/** A recipe in the grid; inside a collection it offers to take the recipe out. */
export function RecipeTile({ recipe, removeFrom }: { recipe: RecipeCard; removeFrom?: Collection }) {
  const time = formatMinutes((recipe.prepMins ?? 0) + (recipe.cookMins ?? 0));
  const membership = useMembership();
  const { search } = useLocation();
  return (
    <div className="relative flex">
      <Link
        to={`/recipes/${recipe.id}`}
        state={listState(search)}
        className="flex w-full flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink no-underline transition hover:border-line-strong hover:shadow-sm"
      >
        <div className="relative">
          <RecipePhoto id={recipe.id} photo={recipe.coverPhoto} className="h-[150px] w-full" />
          {recipe.needsReview && <span className="absolute top-2.5 left-2.5 rounded-full bg-warn-soft px-2.5 py-0.5 text-label font-semibold text-warn-ink">Added by AI · needs review</span>}
        </div>
        <div className="flex flex-col gap-1.5 px-4 pt-3.5 pb-4">
          <div>
            <div className="text-body font-semibold">{recipe.title}</div>
            {recipe.otherName && <div className="text-secondary text-muted">{recipe.otherName}</div>}
          </div>
          {(time || recipe.servings || recipe.rating) && (
            <div className="flex flex-wrap gap-x-3 text-secondary text-ink-2">
              {recipe.rating && (
                <span className="inline-flex items-center gap-1" aria-label={`Rated ${recipe.rating.average} out of 5 by ${recipe.rating.count}`}>
                  <Heart size={13} className="text-heart" fill="currentColor" strokeWidth={0} aria-hidden="true" />
                  <span aria-hidden="true">{recipe.rating.average.toFixed(1)}</span>
                </span>
              )}
              {time && <span>{time}</span>}
              {recipe.servings && <span>Serves {recipe.servings}</span>}
            </div>
          )}
          {recipe.tags.length > 0 && <div className="text-secondary text-muted">{recipe.tags.map((t) => t.name).join(' · ')}</div>}
          {removeFrom && <span className="h-7" aria-hidden="true" />}
        </div>
      </Link>
      {removeFrom && (
        <button
          type="button"
          onClick={() =>
            membership.mutate({ collectionId: removeFrom.id, recipeIds: [recipe.id], add: false }, { onError: (err) => toast.error(formError(err) ?? `Could not remove it from ${removeFrom.name}`) })
          }
          disabled={membership.isPending}
          className="absolute bottom-3 left-4 cursor-pointer text-secondary text-muted underline hover:text-danger"
        >
          Remove from {removeFrom.name}
        </button>
      )}
    </div>
  );
}
