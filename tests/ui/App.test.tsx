// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataQualityReport, ServiceInfo } from '@shared/types';
import App from '@/App';
import { summary } from './fixtures';

const services: ServiceInfo[] = summary().rows.map((r) => ({ id: r.service, region: r.region, observedDays: 30 }));
const quality: DataQualityReport = {
  sourceRecords: 90,
  validRecords: 90,
  excludedRecords: 0,
  valuesRemoved: 0,
  missingObservations: 0,
  coverage: { from: '2026-10-01', to: '2026-10-30', days: 30 },
  issues: [],
};

const fetchMock = vi.fn(async (path: string) => {
  const data = path.startsWith('/api/usage/summary')
    ? summary()
    : path === '/api/services'
      ? services
      : path === '/api/data-quality'
        ? quality
        : null;
  return new Response(JSON.stringify({ data }), { status: data ? 200 : 404 });
});
const summaryCalls = () => fetchMock.mock.calls.map(([p]) => p).filter((p) => p.startsWith('/api/usage/summary'));

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('scrollTo', vi.fn()); // jsdom has no layout to scroll
  // Node 25's built-in localStorage shadows jsdom's and is unusable without a file; use an in-memory one.
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    clear: () => store.clear(),
  });
  localStorage.setItem('northstar.tour.v1', 'done');
  // Recharts measures its container; jsdom has no layout.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  fetchMock.mockClear();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('opens a shared link on the same view, and Reset clears it from the address bar', async () => {
    window.history.replaceState(null, '', '/?service=search&q=sea');
    render(<App />);

    await waitFor(() => expect(summaryCalls()).toContain('/api/usage/summary?service=search'));
    expect(screen.getByRole('searchbox', { name: 'Search services or regions' })).toHaveProperty('value', 'sea');

    fireEvent.click(await screen.findByRole('button', { name: /Reset filters/ }));
    await waitFor(() => expect(summaryCalls().at(-1)).toBe('/api/usage/summary'));
    expect(window.location.search).toBe('');
  });

  it('ignores malformed link parameters instead of requesting them', async () => {
    window.history.replaceState(null, '', '/?service=%3Cb%3E&from=not-a-date');
    render(<App />);
    await waitFor(() => expect(summaryCalls()).toEqual(['/api/usage/summary']));
    expect(window.location.search).toBe('');
  });

  it('moves between pages from the navigation and keeps the filters in the link', async () => {
    window.history.replaceState(null, '', '/?service=search');
    render(<App />);
    const [nav] = await screen.findAllByRole('navigation', { name: 'Pages' });
    fireEvent.click(within(nav!).getByRole('link', { name: 'Insights' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Insights' })).toBeTruthy();
    expect(window.location.pathname + window.location.search).toBe('/insights?service=search');
    expect(within(nav!).getByRole('link', { name: 'Insights' }).getAttribute('aria-current')).toBe('page');
  });

  it('shows the tour once to a first-time visitor, and Skip remembers it', async () => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    const first = render(<App />);
    expect(await screen.findByRole('dialog', { name: 'Welcome to NorthStar' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('dialog', { name: 'Four pages' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Skip tour' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem('northstar.tour.v1')).toBe('done');

    first.unmount();
    render(<App />);
    await waitFor(() => expect(summaryCalls().length).toBeGreaterThan(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    // It can still be replayed on demand.
    fireEvent.click(screen.getByRole('button', { name: /Tour/ }));
    expect(screen.getByRole('dialog', { name: 'Welcome to NorthStar' })).toBeTruthy();
  });
});
