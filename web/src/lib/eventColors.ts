import type { EventColor, EventColorNames } from '@wecooked/shared';

/**
 * Background + text for each event colour, light and dark. Full class strings
 * so Tailwind finds them. Kept away from the meal colours (green recipes, amber eating out).
 */
export const EVENT_LOOK: Record<EventColor, { chip: string; dot: string; label: string }> = {
  lavender: { chip: 'bg-[#ECE7F6] text-[#46376F] dark:bg-[#2c2640] dark:text-[#d7cdf5]', dot: 'bg-[#B9A9E3] dark:bg-[#7d6bb8]', label: 'Lavender' },
  blue: { chip: 'bg-[#E3EDFB] text-[#1E4A86] dark:bg-[#1c2a40] dark:text-[#b9d3f7]', dot: 'bg-[#8DB4EC] dark:bg-[#4f78b5]', label: 'Blue' },
  teal: { chip: 'bg-[#DDF1EF] text-[#145A55] dark:bg-[#17302e] dark:text-[#a6e0d9]', dot: 'bg-[#7FCFC6] dark:bg-[#3f8f87]', label: 'Teal' },
  yellow: { chip: 'bg-[#FBF3C4] text-[#5E4A00] dark:bg-[#353014] dark:text-[#efe08a]', dot: 'bg-[#EBD55A] dark:bg-[#a8951f]', label: 'Yellow' },
  orange: { chip: 'bg-[#FCE6D8] text-[#8A3B12] dark:bg-[#3a2418] dark:text-[#f5c3a3]', dot: 'bg-[#F2A77A] dark:bg-[#b8683d]', label: 'Orange' },
  red: { chip: 'bg-[#FBE2E0] text-[#922B21] dark:bg-[#3b1d1b] dark:text-[#f4b2ab]', dot: 'bg-[#EC948C] dark:bg-[#b5544c]', label: 'Red' },
  pink: { chip: 'bg-[#F9E1EE] text-[#8A2458] dark:bg-[#3a1c2c] dark:text-[#f2b4d4]', dot: 'bg-[#E99BC3] dark:bg-[#b35a88]', label: 'Pink' },
  grey: { chip: 'bg-[#ECEBE8] text-[#3F3B35] dark:bg-[#2c2a27] dark:text-[#d6d1c8]', dot: 'bg-[#B5B0A7] dark:bg-[#77726a]', label: 'Grey' },
};

/** Between-meals events in a gap: timed ones first, by time. */
export function byTime<T extends { time: string | null; id: number }>(a: T, b: T): number {
  if (a.time && b.time) return a.time.localeCompare(b.time) || a.id - b.id;
  if (a.time || b.time) return a.time ? -1 : 1;
  return a.id - b.id;
}

/** "Red · Important" when the household named the colour, else just "Red". */
export function colorLabel(color: EventColor, names: EventColorNames): string {
  const name = names[color];
  return name ? `${EVENT_LOOK[color].label} · ${name}` : EVENT_LOOK[color].label;
}
