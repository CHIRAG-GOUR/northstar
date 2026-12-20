// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataQualityReport, ServiceInfo } from '@shared/types';
import App from '@/App';
import { summary } from './fixtures';

// jsdom has no matchMedia; GSAP's ScrollTrigger needs one at import. Report reduced motion so nothing animates.
vi.hoisted(() => {
  window.matchMedia = (media: string) =>
    ({
      matches: media.includes('reduce') && !media.includes('no-preference'),
      media,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }) as unknown as MediaQueryList;
});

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
});
