import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronLeft } from 'lucide-react';
import { photoUrl } from '@wecooked/shared';
import { api, formError } from '../lib/api';
import { formatMinutes, recipeIdFrom, useBackToList, useRecipe } from '../lib/recipes';
import { useMe } from '../lib/session';
import { Markdown } from '../components/Markdown';
import { RatingLine } from '../components/Hearts';
import { RecipePhoto } from '../components/RecipePhoto';
import { RecipeCollections } from '../components/RecipeCollections';
import { RecipeNotes } from '../components/RecipeNotes';
import { AddToPlanButton, CookingHistory } from '../components/RecipePlanning';
import { Alert, Button, formatDate, NotFound } from '../components/ui';
import { queryKeys } from '../lib/queryKeys';
import { Ingredients, Steps } from '../components/RecipeMethod';

export function RecipePage() {
  const id = recipeIdFrom(useParams().id);
  if (id === null) return <NotFound />;
  // Keyed by id: going straight to another recipe starts afresh (servings, timers).
  return <RecipeView key={id} id={id} />;
}

function RecipeView({ id }: { id: number }) {
  const { me } = useMe();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const recipe = useRecipe(id);
  const { state } = useLocation();
  const backToList = useBackToList();

  const trash = useMutation({
    mutationFn: () => api.del(`/recipes/${id}`),
    onSuccess: () => {
      // Collection counts leave out recipes in the Trash.
      qc.invalidateQueries({ queryKey: queryKeys.recipes.all });
      qc.invalidateQueries({ queryKey: queryKeys.collections });
      qc.removeQueries({ queryKey: queryKeys.recipe.one(id) });
      navigate('/');
      // The Undo button stays clickable while the notice slides away: restore only once.
      let undone = false;
      toast(`Moved “${recipe.data?.title}” to the Trash`, {
        action: {
          label: 'Undo',
          onClick: () => {
            if (undone) return;
            undone = true;
            api
              .post(`/trash/${id}/restore`)
              .then(() => {
                qc.invalidateQueries({ queryKey: queryKeys.recipes.all });
                qc.invalidateQueries({ queryKey: queryKeys.collections });
                navigate(`/recipes/${id}`, { state });
              })
              .catch((err) => toast.error(formError(err) ?? 'Could not bring it back. Try from the Trash.'));
          },
        },
      });
    },
  });
  const reviewed = useMutation({
    mutationFn: () => api.post(`/recipes/${id}/reviewed`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.recipe.one(id) });
      qc.invalidateQueries({ queryKey: queryKeys.recipes.all });
    },
  });

  if (recipe.isPending) return null;
  if (recipe.isError) {
    return (
      <div className="flex max-w-lg flex-col gap-3">
        <Alert>{formError(recipe.error)}</Alert>
        <Link to={backToList}>Back to all recipes</Link>
      </div>
    );
  }
  const r = recipe.data;

  return (
    <article className="flex max-w-[1060px] flex-col gap-7">
      <Link to={backToList} className="flex items-center gap-1.5 self-start py-1.5 font-semibold no-underline">
        <ChevronLeft size={16} aria-hidden="true" /> All recipes
      </Link>

      <section className="flex flex-wrap items-stretch gap-8">
        <div className="min-h-[240px] flex-[1_1_380px] overflow-hidden rounded-[20px]">
          {r.coverPhoto ? (
            <a href={photoUrl(r.coverPhoto)} target="_blank" rel="noopener noreferrer">
              <RecipePhoto id={r.id} photo={r.coverPhoto} size="full" className="h-full max-h-[420px] w-full" />
            </a>
          ) : (
            <RecipePhoto id={r.id} photo={null} className="h-full min-h-[240px] w-full" iconSize={56} />
          )}
        </div>
        <div className="flex flex-[1_1_420px] flex-col gap-4">
          {r.needsReview && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-warn-soft px-3.5 py-2.5 text-warn-ink">
              <span>Added by AI{r.aiKeyName ? ` (key “${r.aiKeyName}”)` : ''} · needs review. Check it, then confirm.</span>
              {me && (
                <Button size="sm" variant="secondary" busy={reviewed.isPending} onClick={() => reviewed.mutate()}>
                  Looks good
                </Button>
              )}
            </div>
          )}
          <div>
            <h1 className="text-[34px] leading-[42px] font-bold tracking-tight">{r.title}</h1>
            {r.otherName && <p className="mt-0.5 text-xl text-muted">{r.otherName}</p>}
          </div>
          {r.rating && <RatingLine rating={r.rating} />}
          {(r.prepMins || r.cookMins) && (
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-ink-2">
              {r.prepMins ? (
                <span>
                  <strong className="font-semibold">Prep</strong> {formatMinutes(r.prepMins)}
                </span>
              ) : null}
              {r.cookMins ? (
                <span>
                  <strong className="font-semibold">Cook</strong> {formatMinutes(r.cookMins)}
                </span>
              ) : null}
            </div>
          )}
          {r.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {r.tags.map((t) => (
                <Link key={t.id} to={`/?tags=${t.id}`} className="rounded-full border border-line-strong bg-surface px-3 py-[5px] text-[13px] text-ink-2 no-underline">
                  {t.name}
                </Link>
              ))}
            </div>
          )}
          <RecipeCollections recipe={r} />
          {r.description && (
            <div className="text-ink-2">
              <Markdown>{r.description}</Markdown>
            </div>
          )}
          {me && (
            <div className="mt-1 flex flex-wrap gap-2.5">
              <AddToPlanButton recipeId={r.id} title={r.title} />
              <Link
                to={`/recipes/${r.id}/edit`}
                state={state}
                className="flex h-11 items-center rounded-xl border border-line-strong bg-surface px-[18px] font-semibold text-ink no-underline hover:bg-sidebar hover:text-ink"
              >
                Edit
              </Link>
              <Button
                variant="danger"
                busy={trash.isPending}
                onClick={() => {
                  if (window.confirm(`Move “${r.title}” to the Trash? It can be restored for 30 days.`)) trash.mutate();
                }}
              >
                Move to Trash
              </Button>
            </div>
          )}
          {trash.isError && <Alert>{formError(trash.error)}</Alert>}
          {reviewed.isError && <Alert>{formError(reviewed.error)}</Alert>}
          <p className="text-[13px] text-muted">
            Added by {r.createdBy ?? 'a former member'} on {formatDate(r.createdAt)}
            {r.updatedAt !== r.createdAt && ` · last edited by ${r.updatedBy ?? 'a former member'} on ${formatDate(r.updatedAt)}`}
          </p>
        </div>
      </section>

      {me && <CookingHistory recipeId={r.id} />}

      <section className="flex flex-col items-start gap-8 lg:flex-row">
        <Ingredients recipe={r} />
        <Steps steps={r.steps} />
      </section>

      <RecipeNotes recipeId={r.id} />
    </article>
  );
}
