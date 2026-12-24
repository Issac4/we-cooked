import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { Tag, type TagGroup } from '@wecooked/shared';
import { api, ApiError, formError } from '../../lib/api';

import { Pill } from '../../components/Filters';
import { Button } from '../../components/ui';
import { IconButton } from './formParts';
import { queryKeys } from '../../lib/queryKeys';

function NewTag({ group, onCreated }: { group: TagGroup; onCreated: (id: number) => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: () => api.post('/tags', { groupId: group.id, name }, Tag),
    onSuccess: (tag) => {
      qc.invalidateQueries({ queryKey: queryKeys.tags });
      onCreated(tag.id);
      setName('');
      setOpen(false);
    },
    onError: (err) => {
      // Already exists: just select the existing one.
      if (err instanceof ApiError && err.status === 409) {
        const existing = group.tags.find((t) => t.name.toLowerCase() === name.trim().toLowerCase());
        if (existing) {
          onCreated(existing.id);
          setName('');
          setOpen(false);
          return;
        }
      }
      toast.error(formError(err) ?? 'Could not add the tag');
    },
  });
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="cursor-pointer rounded-full border border-dashed border-muted px-3 py-[7px] text-secondary font-semibold text-ink-2">
        + New
      </button>
    );
  }
  return (
    <span className="flex items-center gap-1">
      <input
        autoFocus
        aria-label={`New tag in ${group.name}`}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (name.trim()) create.mutate();
          }
          if (e.key === 'Escape') setOpen(false);
        }}
        placeholder="Name"
        className="h-[34px] w-32 rounded-full border border-line-strong bg-surface px-3 text-secondary"
      />
      <Button size="sm" busy={create.isPending} disabled={!name.trim()} onClick={() => create.mutate()}>
        Add
      </Button>
      <IconButton label="Cancel" onClick={() => setOpen(false)}>
        <X size={16} />
      </IconButton>
    </span>
  );
}

export function TagPicker({ groups, value, onChange }: { groups: TagGroup[]; value: number[]; onChange: (ids: number[]) => void }) {
  const toggle = (id: number) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => (
        <div key={g.id} className="flex flex-col gap-2">
          <h3 className="text-secondary font-semibold text-ink-2">{g.name}</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {g.tags.map((t) => (
              <Pill key={t.id} active={value.includes(t.id)} onClick={() => toggle(t.id)}>
                {t.name}
              </Pill>
            ))}
            <NewTag group={g} onCreated={(id) => onChange(value.includes(id) ? value : [...value, id])} />
          </div>
        </div>
      ))}
    </div>
  );
}
