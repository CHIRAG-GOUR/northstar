import { describe, expect, it } from 'vitest';
import { readViewState, writeViewState } from '@/lib/url';

describe('view state in the URL', () => {
  it('round-trips filters, search and the open panel', () => {
    const state = {
      filters: { service: 'search', from: '2026-10-10', to: '2026-10-30' },
      q: 'eu',
      open: 'ledger',
    };
    const query = writeViewState(state);
    expect(query).toBe('?service=search&from=2026-10-10&to=2026-10-30&q=eu&open=ledger');
    expect(readViewState(query)).toEqual(state);
  });

  it('writes nothing for the default view', () => {
    expect(writeViewState({ filters: { service: null, from: null, to: null }, q: '  ', open: null })).toBe('');
  });

  it('drops malformed values instead of sending them to the API', () => {
    expect(readViewState('?service=<script>&from=2026-13-40&to=yesterday&open=../etc')).toEqual({
      filters: { service: null, from: null, to: null },
      q: '',
      open: null,
    });
  });
});
