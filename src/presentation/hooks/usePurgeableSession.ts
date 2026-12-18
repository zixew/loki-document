import { useCallback, useEffect, useRef } from 'react';
import { registerPurgeHandler } from '../privacy/purge';

export interface PurgeableSessionHandle {
  purgeNow: () => void;
}

export function usePurgeableSession(
  onPurge: () => void
): PurgeableSessionHandle {
  const onPurgeRef = useRef(onPurge);
  onPurgeRef.current = onPurge;

  const purgeNow = useCallback(() => {
    try {
      onPurgeRef.current();
    } catch {
      // Prevent purge errors from interrupting navigation or teardown
    }
  }, []);

  useEffect(() => {
    const unregister = registerPurgeHandler(purgeNow);
    const hasWindow = typeof window !== 'undefined';

    if (hasWindow) {
      window.addEventListener('pagehide', purgeNow);
    }

    return () => {
      unregister();
      if (hasWindow) {
        window.removeEventListener('pagehide', purgeNow);
      }
    };
  }, [purgeNow]);

  return { purgeNow };
}
