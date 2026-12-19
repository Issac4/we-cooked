/**
 * The form of a name used to tell names apart: case, width and outer spaces
 * ignored ("Beef", " beef", "ＢＥＥＦ" are the same). Used for usernames,
 * tags, filter groups and collections.
 */
export function normalizeKey(name: string): string {
  return name.trim().normalize('NFKC').toLowerCase();
}
