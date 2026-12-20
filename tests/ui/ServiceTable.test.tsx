// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServiceTable } from '@/features/ServiceTable';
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

afterEach(cleanup);

function Harness({ onOpen }: { onOpen: (id: string) => void }) {
  const [search, setSearch] = useState('');
  return <ServiceTable summary={summary()} search={search} onSearch={setSearch} onOpenService={onOpen} />;
}

const serviceOrder = () =>
  within(screen.getAllByRole('rowgroup')[1]!)
    .getAllByRole('row')
    .map((r) => within(r).getAllByRole('button')[0]!.textContent);

describe('ServiceTable', () => {
  it('lists services by status first, with when the problem started', () => {
    render(<Harness onOpen={() => {}} />);
    expect(serviceOrder()).toEqual(['search', 'ledger', 'auth-api']);
    expect(screen.getAllByText('since Oct 21')).toHaveLength(2);
  });

  it('re-sorts when a column header is clicked, and flips on a second click', () => {
    render(<Harness onOpen={() => {}} />);
    const requests = screen.getByRole('button', { name: /^Requests/ });
    fireEvent.click(requests);
    expect(serviceOrder()).toEqual(['auth-api', 'ledger', 'search']);
    expect(requests.closest('th')).toHaveProperty('ariaSort', 'descending');
    fireEvent.click(requests);
    expect(serviceOrder()).toEqual(['search', 'ledger', 'auth-api']);
  });

  it('filters by service or region and offers a way out of an empty result', () => {
    render(<Harness onOpen={() => {}} />);
    const box = screen.getByRole('searchbox', { name: 'Search services or regions' });
    fireEvent.change(box, { target: { value: 'EU-WEST' } });
    expect(serviceOrder()).toEqual(['ledger']);
    fireEvent.change(box, { target: { value: 'nothing' } });
    fireEvent.click(screen.getByRole('button', { name: /Clear search/ }));
    expect(serviceOrder()).toHaveLength(3);
  });

  it('opens a service from its name', () => {
    const onOpen = vi.fn();
    render(<Harness onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'ledger' }));
    expect(onOpen).toHaveBeenCalledWith('ledger');
  });
});
