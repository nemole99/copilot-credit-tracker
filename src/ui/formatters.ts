import type { CreditCost } from '../core/types';

/** Format AI Credits with 2 decimal places, e.g. "12.50 credits" */
export function formatCredits(aiCredits: number): string {
  return `${aiCredits.toFixed(2)} credits`;
}

/** Format USD cost, e.g. "$0.13" */
export function formatUsd(usd: number): string {
  const cents = Math.round(usd * 100);
  if (cents <= 0) return '$0.00';
  if (cents < 100) return `$${(cents / 100).toFixed(2)}`;
  return `$${(Math.round(usd * 10) / 10).toFixed(2)}`;
}

/** Format a CreditCost as "12.50 credits · $0.13", or empty string when unavailable */
export function formatCost(cost: CreditCost): string {
  if (!cost.available || cost.aiCredits <= 0) return '0 credits';
  return `${formatCredits(cost.aiCredits)} · ${formatUsd(cost.usd)}`;
}

/** Compact token count: 1.4M, 45k, 850 */
export function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${Math.round(tokens / 100_000) / 10}M`;
  if (tokens >= 1_000) {
    const k = Math.round(tokens / 1_000);
    return k >= 1_000 ? `${Math.round(k / 100) / 10}M` : `${k}k`;
  }
  return `${Math.round(tokens)}`;
}

/** Format time as HH:MM */
export function formatTime(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Format date as YYYY-MM-DD */
export function formatDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Format datetime as YYYY-MM-DD HH:MM */
export function formatDateTime(date: Date): string {
  return `${formatDate(date)} ${formatTime(date)}`;
}

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}
