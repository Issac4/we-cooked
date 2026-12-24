import { Link } from 'react-router';
import { useDraggable } from '@dnd-kit/core';
import { BookOpen, Store } from 'lucide-react';
import type { PlanEntry } from '@wecooked/shared';
import { Menu } from '../../components/Menu';
import { FADED_CHIP, type Actions } from './planParts';

/** One planned meal: a recipe link, a place (eating out) or plain text, with its menu while editing. */
export function EntryChip({ entry, actions, draggable = false, faded = false }: { entry: PlanEntry; actions: Actions; draggable?: boolean; faded?: boolean }) {
  const drag = useDraggable({ id: `entry:${entry.id}`, data: { entry }, disabled: !draggable || !actions.editing });
  const style = drag.transform ? { transform: `translate(${drag.transform.x}px, ${drag.transform.y}px)`, zIndex: 40, position: 'relative' as const } : undefined;
  const look = entry.recipeId ? 'bg-accent-soft text-accent-ink' : entry.eatingOut ? 'bg-warn-soft text-warn-ink' : 'bg-sidebar text-ink-2';
  return (
    <div
      ref={drag.setNodeRef}
      style={style}
      className={`flex items-start gap-0.5 rounded-lg ${drag.isDragging ? 'shadow-lg' : faded ? FADED_CHIP : ''}`}
      {...drag.attributes}
      {...drag.listeners}
      role="group"
      aria-label={entry.label}
    >
      {entry.recipeId ? (
        <Link
          to={`/recipes/${entry.recipeId}`}
          draggable={false}
          className={`flex min-w-0 flex-1 gap-1.5 rounded-lg px-2 py-1.5 text-[13px] leading-[17px] font-medium no-underline hover:text-accent-ink ${look}`}
        >
          <BookOpen size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{entry.label}</span>
        </Link>
      ) : entry.eatingOut && entry.mapsUrl ? (
        <a
          href={entry.mapsUrl}
          target="_blank"
          rel="noreferrer"
          draggable={false}
          title="Open in Google Maps"
          className={`flex min-w-0 flex-1 gap-1.5 rounded-lg px-2 py-1.5 text-[13px] leading-[17px] font-medium no-underline hover:underline ${look}`}
        >
          <Store size={13} className="mt-0.5 shrink-0" aria-label="Eating out" />
          <span className="min-w-0 break-words">{entry.label}</span>
        </a>
      ) : entry.eatingOut ? (
        <span className={`flex min-w-0 flex-1 gap-1.5 rounded-lg px-2 py-1.5 text-[13px] leading-[17px] font-medium ${look}`}>
          <Store size={13} className="mt-0.5 shrink-0" aria-label="Eating out" />
          <span className="min-w-0 break-words">{entry.label}</span>
        </span>
      ) : (
        <span className={`min-w-0 flex-1 rounded-lg px-2 py-1.5 text-[13px] leading-[17px] break-words ${look}`}>{entry.label}</span>
      )}
      {actions.editing && (
        <Menu
          label={`Options for ${entry.label}`}
          align="right"
          items={[
            { label: 'Edit…', onSelect: () => actions.edit(entry) },
            { label: 'Repeat on other days…', onSelect: () => actions.repeat(entry) },
            { label: 'Move or copy…', onSelect: () => actions.move(entry) },
            ...(entry.placeId ? [{ label: 'Edit place…', onSelect: () => actions.editPlace(entry) }] : []),
            ...(entry.recipeId ? [] : [{ label: entry.eatingOut ? 'Mark as cooked at home' : 'Mark as eating out', onSelect: () => actions.markEatingOut(entry, !entry.eatingOut) }]),
            { label: 'Remove', danger: true, onSelect: () => actions.remove(entry) },
          ]}
        />
      )}
    </div>
  );
}
