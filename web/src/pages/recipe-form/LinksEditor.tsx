import { useRef } from 'react';
import { Plus, X } from 'lucide-react';
import { LinkPreview } from '@wecooked/shared';
import { api } from '../../lib/api';
import { Button } from '../../components/ui';
import { emptyLink, type FormErrors, type FormState } from './state';
import { IconButton, RowInput, type SetForm } from './formParts';

export function LinksEditor({ links, setForm, errors }: { links: FormState['links']; setForm: SetForm; errors: FormErrors }) {
  const update = (key: string, patch: Partial<FormState['links'][number]>) => setForm((f) => ({ ...f, links: f.links.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  // The links as last shown, so a late answer can tell whether it still fits.
  const latest = useRef(links);
  latest.current = links;
  const untitled = (key: string, url: string) => latest.current.some((l) => l.key === key && l.url === url && !l.title);
  const fetchTitle = async (key: string, url: string) => {
    if (!/youtu\.?be/.test(url) || !untitled(key, url)) return;
    try {
      const { title } = await api.get(`/link-preview?url=${encodeURIComponent(url)}`, LinkPreview);
      // Only if the link is still the one we looked up and still has no title (a no-op must not mark the form changed).
      if (!untitled(key, url)) return;
      setForm((f) => ({ ...f, links: f.links.map((l) => (l.key === key && l.url === url && !l.title ? { ...l, title } : l)) }));
    } catch {
      /* no title is fine */
    }
  };
  return (
    <div className="flex flex-col gap-2">
      {links.map((l) => (
        <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_44px] gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_44px]">
          <RowInput
            label="Link"
            placeholder="https://…"
            inputMode="url"
            value={l.url}
            onChange={(e) => update(l.key, { url: e.target.value })}
            onBlur={(e) => fetchTitle(l.key, e.target.value)}
            error={errors[`${l.key}.url`]}
          />
          <IconButton label="Remove link" onClick={() => setForm((f) => ({ ...f, links: f.links.filter((x) => x.key !== l.key) }))}>
            <X size={18} />
          </IconButton>
          <RowInput
            label="Link title"
            placeholder="Title (YouTube fills this in)"
            value={l.title}
            onChange={(e) => update(l.key, { title: e.target.value })}
            className="col-span-2 md:col-span-1 md:col-start-2 md:row-start-1"
          />
        </div>
      ))}
      <Button variant="ghost" size="sm" className="self-start" onClick={() => setForm((f) => ({ ...f, links: [...f.links, emptyLink()] }))}>
        <Plus size={14} aria-hidden="true" /> Add link
      </Button>
    </div>
  );
}
