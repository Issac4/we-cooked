import { useCallback, useSyncExternalStore } from 'react';

/** True while the media query matches; follows window resizes. */
export function useMediaQuery(query: string): boolean {
  // The same function on every render, so the listener isn't removed and added again each time.
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Same breakpoint as Tailwind's md: (sidebar layout). */
export const useIsDesktop = () => useMediaQuery('(min-width: 768px)');
