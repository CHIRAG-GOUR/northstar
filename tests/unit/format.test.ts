import { describe, expect, it } from 'vitest';
import { relativeChange, signed } from '../../src/client/lib/format.js';

describe('signed', () => {
  it('formats percent and percentage-point changes with a sign', () => {
    expect(signed(0.0372, '%', 1)).toEqual({ value: 3.7, text: '+3.7%' });
    expect(signed(0.0185, ' pp', 2)).toEqual({ value: 1.85, text: '+1.85 pp' });
    expect(signed(-0.026, '%', 1)).toEqual({ value: -2.6, text: '-2.6%' });
  });

  it('never shows "-0.00": a change that rounds to zero is zero', () => {
    expect(signed(-0.00004, ' pp', 2)).toEqual({ value: 0, text: '0.00 pp' });
  });

  it('keeps a missing comparison missing', () => {
    expect(signed(null, '%', 1)).toEqual({ value: null, text: '—' });
    expect(relativeChange(5, 0)).toBeNull();
    expect(relativeChange(null, 5)).toBeNull();
  });
});
