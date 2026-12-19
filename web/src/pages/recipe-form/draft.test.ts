import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readDraft, writeDraft, type Draft } from './draft';
import { emptyForm } from './state';

const form = { ...emptyForm(), title: 'Congee' };
const draft = (): Draft => ({ savedAt: 1_700_000_000_000, baseUpdatedAt: null, form });

beforeEach(() => localStorage.clear());

describe('recipe drafts on this device', () => {
  it('come back as they were saved', () => {
    writeDraft(12, draft());
    expect(readDraft(12)).toEqual(draft());
    expect(readDraft(null)).toBeNull(); // the new-recipe draft is separate
  });

  it('are removed when cleared', () => {
    writeDraft(null, draft());
    writeDraft(null, null);
    expect(localStorage.getItem('wc-draft:new')).toBeNull();
  });

  it('that are damaged are dropped instead of breaking the form', () => {
    localStorage.setItem('wc-draft:12', '{not json');
    expect(readDraft(12)).toBeNull();
    expect(localStorage.getItem('wc-draft:12')).toBeNull();
  });

  it('from an older version of the form are dropped', () => {
    localStorage.setItem('wc-draft:12', JSON.stringify({ savedAt: 1, baseUpdatedAt: null, form: { title: 'Old shape' } }));
    expect(readDraft(12)).toBeNull();
    expect(localStorage.getItem('wc-draft:12')).toBeNull();
  });

  it('with an impossible save time are dropped', () => {
    localStorage.setItem('wc-draft:12', JSON.stringify({ ...draft(), savedAt: 1e300 }));
    expect(readDraft(12)).toBeNull();
  });

  it('are skipped quietly when storage is blocked (private mode, full)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(readDraft(12)).toBeNull();
    expect(() => writeDraft(12, draft())).not.toThrow();
  });
});
