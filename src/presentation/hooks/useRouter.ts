import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import {
  resolveRoute,
  type RouteDefinition,
  type RoutePath,
} from '../routing/routes';

function getCurrentRoute(): RouteDefinition {
  if (typeof window === 'undefined') {
    return resolveRoute('/');
  }
  return resolveRoute(window.location.pathname);
}

function scrollToTopInstant(): void {
  if (typeof window === 'undefined' || typeof window.scrollTo !== 'function') {
    return;
  }
  try {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  } catch {
    // Fallback for test environments where scrollTo options are not implemented
  }
}

export function useRouter(): {
  route: RouteDefinition;
  navigate: (path: RoutePath, options?: { replace?: boolean }) => void;
} {
  const { t } = useI18n();
  const [route, setRoute] = useState<RouteDefinition>(getCurrentRoute);

  const navigate = useCallback(
    (path: RoutePath, options?: { replace?: boolean }) => {
      const nextRoute = resolveRoute(path);
      if (typeof window !== 'undefined') {
        if (window.location.pathname !== nextRoute.path) {
          if (options?.replace) {
            window.history.replaceState(null, '', nextRoute.path);
          } else {
            window.history.pushState(null, '', nextRoute.path);
          }
        }
        scrollToTopInstant();
      }
      setRoute(nextRoute);
    },
    []
  );

  const localizedTitle = t.routes[route.path] ?? route.title;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = localizedTitle;
    }
  }, [localizedTitle]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handlePopState = () => {
      setRoute(resolveRoute(window.location.pathname));
      scrollToTopInstant();
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  return { route, navigate };
}
