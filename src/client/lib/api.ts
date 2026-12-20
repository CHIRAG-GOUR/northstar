import { useEffect, useState } from 'react';
import type { ApiError } from '@shared/types';

export interface Filters {
  service: string | null;
  from: string | null;
  to: string | null;
}

export function toQuery(filters: Partial<Filters>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  const query = params.toString();
  return query ? `?${query}` : '';
}

interface ApiState<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  retry: () => void;
}

/**
 * Fetches `path` whenever it changes and aborts stale requests. Keeps the previous data while a new
 * request is in flight, so changing a filter doesn't flash the page empty. `null` skips fetching.
 */
export function useApi<T>(path: string | null): ApiState<T> {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data: T | undefined; error: string | null }>();
  const key = `${attempt}:${path}`;

  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    fetch(path, { signal: controller.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as ({ data: T } & Partial<ApiError>) | null;
        if (!res.ok || !body) throw new Error(body?.error?.message ?? `Request failed (${res.status}).`);
        setResult({ key, data: body.data, error: null });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const error = err instanceof Error ? err.message : 'Request failed.';
        setResult((prev) => ({ key, data: prev?.data, error }));
      });
    return () => controller.abort();
  }, [path, key]);

  const settled = result?.key === key;
  return {
    data: result?.data,
    error: settled ? result.error : null,
    loading: path !== null && !settled,
    retry: () => setAttempt((n) => n + 1),
  };
}
