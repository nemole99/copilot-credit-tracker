import { describe, expect, it } from 'vitest';

import { formatCredits, formatCost, formatDate, formatDateTime, formatTime, formatTokens, formatUsd } from '../src/ui/formatters';
import type { CreditCost } from '../src/core/types';

describe('formatCredits', () => {
  it('formats to 2 decimal places', () => {
    expect(formatCredits(12.5)).toBe('12.50 credits');
    expect(formatCredits(0)).toBe('0.00 credits');
    expect(formatCredits(2.204445)).toBe('2.20 credits');
  });
});

describe('formatUsd', () => {
  it('returns $0.00 for zero or negative', () => {
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(-1)).toBe('$0.00');
  });

  it('formats sub-dollar amounts with 2 decimal places', () => {
    expect(formatUsd(0.13)).toBe('$0.13');
    expect(formatUsd(0.01)).toBe('$0.01');
    expect(formatUsd(0.999)).toBe('$1.00');
  });

  it('rounds to 1 significant digit before the last cent for dollar amounts', () => {
    expect(formatUsd(1.0)).toBe('$1.00');
    expect(formatUsd(12.55)).toBe('$12.60');
    expect(formatUsd(12.56)).toBe('$12.60');
  });
});

describe('formatCost', () => {
  it('returns "0 credits" when not available', () => {
    const cost: CreditCost = { available: false, aiCredits: 0, usd: 0 };
    expect(formatCost(cost)).toBe('0 credits');
  });

  it('returns "0 credits" when aiCredits is zero even if available flag is true', () => {
    const cost: CreditCost = { available: true, aiCredits: 0, usd: 0 };
    expect(formatCost(cost)).toBe('0 credits');
  });

  it('formats credits and usd separated by ·', () => {
    const cost: CreditCost = { available: true, aiCredits: 12.5, usd: 0.125 };
    expect(formatCost(cost)).toBe('12.50 credits · $0.13');
  });
});

describe('formatTokens', () => {
  it('formats small token counts as integers', () => {
    expect(formatTokens(0)).toBe('0');
    expect(formatTokens(850)).toBe('850');
    expect(formatTokens(999)).toBe('999');
  });

  it('formats thousands with k suffix', () => {
    expect(formatTokens(1_000)).toBe('1k');
    expect(formatTokens(45_000)).toBe('45k');
    expect(formatTokens(45_499)).toBe('45k');
    expect(formatTokens(45_500)).toBe('46k');
    expect(formatTokens(999_500)).toBe('1M');
  });

  it('formats millions with M suffix', () => {
    expect(formatTokens(1_000_000)).toBe('1M');
    expect(formatTokens(1_400_000)).toBe('1.4M');
    expect(formatTokens(1_450_000)).toBe('1.5M');
  });
});

describe('formatTime', () => {
  it('formats hours and minutes with zero padding', () => {
    expect(formatTime(new Date(2026, 4, 28, 9, 5))).toBe('09:05');
    expect(formatTime(new Date(2026, 4, 28, 23, 59))).toBe('23:59');
  });
});

describe('formatDate', () => {
  it('formats as YYYY-MM-DD', () => {
    expect(formatDate(new Date(2026, 0, 1))).toBe('2026-01-01');
    expect(formatDate(new Date(2026, 11, 31))).toBe('2026-12-31');
  });
});

describe('formatDateTime', () => {
  it('combines date and time', () => {
    expect(formatDateTime(new Date(2026, 4, 28, 9, 5))).toBe('2026-05-28 09:05');
  });
});
