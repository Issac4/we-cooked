import { useEffect, useRef } from 'react';

/**
 * True while the component is on screen. A save that finishes after its box was closed uses it
 * to skip closing or navigating: by then the user may have opened another box or moved on.
 */
export function useMounted() {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
