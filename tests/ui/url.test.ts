import { describe, expect, it } from 'vitest';
import { parseRoute } from '@/lib/router';
import { readViewState, writeViewState } from '@/lib/url';

describe('view state in the URL', () => {
  it('round-trips filters and search', () => {
    const state = { filters: { service: 'search', from: '2026-10-10', to: '2026-10-30' }, q: 'eu' };
    const query = writeViewState(state);
    expect(query).toBe('?service=search&from=2026-10-10&to=2026-10-30&q=eu');
    expect(readViewState(query)).toEqual(state);
  });

  it('writes nothing for the default view', () => {
    expect(writeViewState({ filters: { service: null, from: null, to: null }, q: '  ' })).toBe('');
  });

  it('drops malformed values instead of sending them to the API', () => {
    expect(readViewState('?service=<script>&from=2026-13-40&to=yesterday')).toEqual({
      filters: { service: null, from: null, to: null },
      q: '',
    });
  });
});

describe('page routes', () => {
  it('maps paths to pages, with the explorer taking a service id', () => {
    expect(parseRoute('/')).toEqual({ page: 'overview', id: null });
    expect(parseRoute('/services/search')).toEqual({ page: 'services', id: 'search' });
    expect(parseRoute('/services')).toEqual({ page: 'services', id: null });
    expect(parseRoute('/insights')).toEqual({ page: 'insights', id: null });
    expect(parseRoute('/data-quality')).toEqual({ page: 'quality', id: null });
  });

  it('falls back safely on unknown or malformed paths', () => {
    expect(parseRoute('/nowhere')).toEqual({ page: 'overview', id: null });
    expect(parseRoute('/services/%3Cscript%3E')).toEqual({ page: 'services', id: null });
  });
});
