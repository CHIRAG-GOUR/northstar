import { useCallback, useEffect, useState } from 'react';

export type Page = 'overview' | 'services' | 'insights' | 'quality';
export interface Route {
  page: Page;
  /** Service open in the explorer (`/services/:id`). */
  id: string | null;
}

const SERVICE_ID = /^[a-z0-9-]{1,64}$/;

export function parseRoute(pathname: string): Route {
  const [, first, second] = pathname.split('/');
  if (first === 'services') {
    const id = second ? decodeURIComponent(second) : '';
    return { page: 'services', id: SERVICE_ID.test(id) ? id : null };
  }
  if (first === 'insights') return { page: 'insights', id: null };
  if (first === 'data-quality') return { page: 'quality', id: null };
  return { page: 'overview', id: null };
}

export const PATHS: Record<Page, string> = {
  overview: '/',
  services: '/services',
  insights: '/insights',
  quality: '/data-quality',
};

/** Path-based pages without a router library. The query string (shared filters) carries over between pages. */
export function useRoute(): [Route, (path: string) => void] {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((path: string) => {
    if (path === window.location.pathname) return;
    window.history.pushState(null, '', `${path}${window.location.search}`);
    setRoute(parseRoute(path));
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  return [route, navigate];
}
