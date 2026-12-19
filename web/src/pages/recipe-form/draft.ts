import { z } from 'zod';
import { StepSection } from '@wecooked/shared';
import type { FormState } from './state';

/** Unsaved recipe-form changes kept on this device, one draft per recipe (and one for a new recipe). */
export interface Draft {
  savedAt: number;
  baseUpdatedAt: number | null;
  form: FormState;
}

const draftKey = (id: number | null) => `wc-draft:${id ?? 'new'}`;

const text = z.string();
/** A saved draft must still fit this form; one from an older version (or damaged) is dropped. */
const DraftSchema: z.ZodType<Draft> = z.object({
  // The range a date can hold, so "saved 3 days ago" can always be written.
  savedAt: z.number().min(-8.64e15).max(8.64e15),
  baseUpdatedAt: z.number().nullable(),
  form: z.object({
    title: text,
    otherName: text,
    description: text,
    coverPhoto: text.nullable(),
    servings: text,
    prepMins: text,
    cookMins: text,
    ingredients: z.array(z.object({ key: text, name: text, items: z.array(z.object({ key: text, quantity: text, unit: text, name: text, note: text })) })),
    steps: z.array(z.object({ key: text, section: StepSection, title: text, text, timer: text })),
    links: z.array(z.object({ key: text, url: text, title: text })),
    tagIds: z.array(z.number()),
  }),
});

export function readDraft(id: number | null): Draft | null {
  try {
    const raw = localStorage.getItem(draftKey(id));
    if (!raw) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    const draft = DraftSchema.safeParse(parsed);
    if (draft.success) return draft.data;
    localStorage.removeItem(draftKey(id));
    return null;
  } catch {
    return null;
  }
}
export function writeDraft(id: number | null, draft: Draft | null) {
  try {
    if (draft) localStorage.setItem(draftKey(id), JSON.stringify(draft));
    else localStorage.removeItem(draftKey(id));
  } catch {
    /* private mode or full storage: drafts are a convenience only */
  }
}
