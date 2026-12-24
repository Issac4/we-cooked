import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HouseholdSettings } from '@wecooked/shared';
import { api, formError } from '../../lib/api';
import { useSettings } from '../../lib/plan';
import { Alert, Button, Card } from '../../components/ui';
import { queryKeys } from '../../lib/queryKeys';

/** Household rules sent to every AI agent when it connects. */
export function AiRulesCard() {
  const settings = useSettings();
  const qc = useQueryClient();
  const [rules, setRules] = useState('');
  // The saved rules the box last showed. Newer saved rules replace the box only if it holds no unsaved edits.
  const [shown, setShown] = useState<string | null>(null);
  const saved = settings.data?.aiRules;
  useEffect(() => {
    if (saved === undefined || saved === shown) return;
    if (shown === null || rules === shown) setRules(saved);
    setShown(saved);
  }, [saved, shown, rules]);
  const save = useMutation({
    mutationFn: () => api.patch('/settings', { aiRules: rules }, HouseholdSettings),
    onSuccess: (s) => qc.setQueryData(queryKeys.settings, s),
  });
  const unchanged = rules === (settings.data?.aiRules ?? '');
  return (
    <Card className="flex flex-col gap-3">
      <div>
        <h2 className="text-heading font-bold">Rules for AI agents</h2>
        <p className="text-muted">Sent to Claude, Codex or Gemini every time they connect, on top of the built-in format rules.</p>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="sr-only">Rules for AI agents</span>
        <textarea
          rows={5}
          // Until the saved rules arrive, typing would be overwritten by them (a failed load shows its error above, in Meal plan).
          disabled={saved === undefined}
          value={rules}
          onChange={(e) => setRules(e.target.value)}
          placeholder={'e.g.\nUse metric units.\nEnglish name as the title, Chinese name as the other name.\nAdd the YouTube link as the source.'}
          className="rounded-xl border border-line-strong bg-page px-3.5 py-3 text-ink placeholder:text-muted"
        />
      </label>
      {formError(save.error) && <Alert>{formError(save.error)}</Alert>}
      <div className="flex items-center justify-end gap-3">
        {save.isSuccess && unchanged && (
          <span className="text-secondary text-accent-ink" role="status">
            Saved.
          </span>
        )}
        <Button busy={save.isPending} disabled={unchanged} onClick={() => save.mutate()}>
          Save rules
        </Button>
      </div>
    </Card>
  );
}
