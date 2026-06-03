import { describe, expect, it } from 'vitest';

import { aggregateUsage } from '../src/core/aggregator';
import type { CreditCost, PeriodTotal, UsageRecord } from '../src/core/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRecord(
  chatId: string,
  title: string,
  timestamp: Date,
  model: string,
  total: number,
): UsageRecord {
  return {
    chatId,
    title,
    timestamp,
    model,
    tokens: { input: total, cachedInput: 0, output: 0, cacheWriteInput: 0, total, source: 'recorded' },
    filePath: `${chatId}.jsonl`,
  };
}

function makeBilledRecord(
  chatId: string,
  title: string,
  timestamp: Date,
  model: string,
  total: number,
  aiCredits = total / 100,
): UsageRecord {
  return { ...makeRecord(chatId, title, timestamp, model, total), billing: { aiCredits, source: 'copilot-debug-log' } };
}

function expectPeriod(actual: PeriodTotal, tokens: number, aiCredits: number): void {
  expect(actual.tokens).toBe(tokens);
  expect(actual.cost.aiCredits).toBeCloseTo(aiCredits, 9);
  expect(actual.cost.usd).toBeCloseTo(aiCredits * 0.01, 9);
  expect(actual.cost.available).toBe(aiCredits > 0);
}

// ---------------------------------------------------------------------------
// Period totals
// ---------------------------------------------------------------------------

describe('aggregateUsage — period totals', () => {
  it('populates today / week / month / allTime buckets', () => {
    const now = new Date('2026-05-28T12:00:00.000Z');
    const records: UsageRecord[] = [
      makeBilledRecord('today', 'Today', new Date('2026-05-28T08:00:00Z'), 'gpt-4o', 100),
      makeBilledRecord('week', 'Week', new Date('2026-05-26T08:00:00Z'), 'gpt-4o', 200),
      makeBilledRecord('month', 'Month', new Date('2026-05-10T08:00:00Z'), 'gpt-4o', 300),
      makeBilledRecord('old', 'Old', new Date('2026-04-01T08:00:00Z'), 'gpt-4o', 400),
    ];

    const s = aggregateUsage(records, now);

    expectPeriod(s.today, 100, 1);
    expectPeriod(s.week, 300, 3);
    expectPeriod(s.month, 600, 6);
    expectPeriod(s.allTime, 1000, 10);
  });

  it('uses Monday-based week boundary', () => {
    // 2026-05-25 is Monday, 2026-05-24 is Sunday
    const now = new Date(2026, 4, 28, 12, 0); // Wednesday
    const s = aggregateUsage(
      [
        makeBilledRecord('monday', 'Monday', new Date(2026, 4, 25, 8, 0), 'model', 100),
        makeBilledRecord('sunday', 'Previous Sunday', new Date(2026, 4, 24, 8, 0), 'model', 200),
      ],
      now,
    );
    expectPeriod(s.week, 100, 1);
    expectPeriod(s.allTime, 300, 3);
  });

  it('ignores records with no billing data', () => {
    const now = new Date('2026-05-28T12:00:00.000Z');
    const s = aggregateUsage(
      [makeRecord('tok', 'Token only', new Date('2026-05-28T08:00:00Z'), 'model', 500)],
      now,
    );
    expectPeriod(s.today, 0, 0);
    expect(s.chats).toHaveLength(0);
  });

  it('ignores records with zero AI Credits', () => {
    const now = new Date('2026-05-28T12:00:00.000Z');
    const s = aggregateUsage(
      [makeBilledRecord('zero', 'Zero credits', new Date('2026-05-28T08:00:00Z'), 'model', 100, 0)],
      now,
    );
    expectPeriod(s.today, 0, 0);
    expect(s.chats).toHaveLength(0);
  });

  it('excludes hiddenFromExplorer records from all totals', () => {
    const now = new Date('2026-05-28T12:00:00.000Z');
    const s = aggregateUsage(
      [
        makeBilledRecord('visible', 'Visible', new Date('2026-05-28T08:00:00Z'), 'model', 100),
        { ...makeBilledRecord('hidden', 'Hidden', new Date('2026-05-28T09:00:00Z'), 'model', 500), hiddenFromExplorer: true },
      ],
      now,
    );
    expectPeriod(s.today, 100, 1);
    expect(s.chats.map((c) => c.chatId)).toEqual(['visible']);
  });
});

// ---------------------------------------------------------------------------
// Chat summaries
// ---------------------------------------------------------------------------

describe('aggregateUsage — chat summaries', () => {
  it('groups records by chatId and sums tokens and cost', () => {
    const now = new Date('2026-05-28T12:00:00.000Z');
    const r1 = makeBilledRecord('chat', 'First', new Date('2026-05-28T08:00:00Z'), 'gpt-4o', 100);
    const r2 = makeBilledRecord('chat', 'Second', new Date('2026-05-28T09:00:00Z'), 'gpt-4o', 200);

    const s = aggregateUsage([r1, r2], now);

    expect(s.chats).toHaveLength(1);
    expect(s.chats[0].tokens).toBe(300);
    expect(s.chats[0].cost.aiCredits).toBeCloseTo(3, 9);
  });

  it('sorts chats newest-first', () => {
    const now = new Date('2026-05-28T12:00:00.000Z');
    const s = aggregateUsage(
      [
        makeBilledRecord('old', 'Old', new Date('2026-05-28T08:00:00Z'), 'model', 100),
        makeBilledRecord('new', 'New', new Date('2026-05-28T10:00:00Z'), 'model', 50),
      ],
      now,
    );
    expect(s.chats.map((c) => c.chatId)).toEqual(['new', 'old']);
  });

  it('updates title and model to latest record in merged chat', () => {
    const now = new Date('2026-05-28T12:00:00.000Z');
    const s = aggregateUsage(
      [
        makeBilledRecord('chat', 'Old title', new Date('2026-05-28T08:00:00Z'), 'gpt-old', 100),
        makeBilledRecord('chat', 'New title', new Date('2026-05-28T10:00:00Z'), 'gpt-new', 50),
      ],
      now,
    );
    expect(s.chats[0].title).toBe('New title');
    expect(s.chats[0].model).toBe('gpt-new');
  });

  it('sorts records within a chat newest-first', () => {
    const now = new Date('2026-05-28T12:00:00.000Z');
    const older = makeBilledRecord('chat', 'Older', new Date('2026-05-28T08:00:00Z'), 'model', 100);
    const newer = makeBilledRecord('chat', 'Newer', new Date('2026-05-28T10:00:00Z'), 'model', 50);
    older.filePath = 'older.jsonl';
    newer.filePath = 'newer.jsonl';

    const s = aggregateUsage([older, newer], now);
    expect(s.chats[0].records.map((r) => r.filePath)).toEqual(['newer.jsonl', 'older.jsonl']);
  });
});

// ---------------------------------------------------------------------------
// Title resolution
// ---------------------------------------------------------------------------

describe('aggregateUsage — title resolution', () => {
  it('falls back to chatId when title is generic', () => {
    const now = new Date('2026-05-28T12:00:00.000Z');
    const s = aggregateUsage(
      [makeBilledRecord('session-1', 'panel/editAgent', new Date('2026-05-28T08:00:00Z'), 'model', 100)],
      now,
    );
    expect(s.chats[0].title).toBe('session-1');
  });

  it('prefers higher-priority metadata title over llm_request title', () => {
    const now = new Date('2026-05-28T12:00:00.000Z');
    const billing = makeBilledRecord('sess', 'Copilot request', new Date('2026-05-28T08:00:00Z'), 'model', 100);
    billing.titlePriority = 1;
    const metadata: UsageRecord = {
      chatId: 'sess',
      title: 'Generated title',
      timestamp: new Date('2026-05-28T08:00:01Z'),
      model: 'unknown',
      metadataOnly: true,
      titlePriority: 4,
      tokens: { input: 0, cachedInput: 0, output: 0, cacheWriteInput: 0, total: 0, source: 'missing' },
      filePath: 'title.jsonl',
    };

    const s = aggregateUsage([billing, metadata], now);
    expect(s.chats[0].title).toBe('Generated title');
  });

  it('does not expose metadata-only records in chat.records', () => {
    const now = new Date('2026-05-28T12:00:00.000Z');
    const billing = makeBilledRecord('sess', 'Request', new Date('2026-05-28T08:00:00Z'), 'model', 100);
    const meta: UsageRecord = {
      chatId: 'sess',
      title: 'User prompt',
      timestamp: new Date('2026-05-28T08:00:01Z'),
      model: 'unknown',
      metadataOnly: true,
      titlePriority: 2,
      tokens: { input: 0, cachedInput: 0, output: 0, cacheWriteInput: 0, total: 0, source: 'missing' },
      filePath: 'transcript.jsonl',
    };

    const s = aggregateUsage([billing, meta], now);
    expect(s.chats[0].records).toHaveLength(1);
    expect(s.chats[0].records[0].filePath).toBe('sess.jsonl');
  });
});

// ---------------------------------------------------------------------------
// Top models
// ---------------------------------------------------------------------------

describe('aggregateUsage — topModels', () => {
  it('ranks models by token count descending', () => {
    const now = new Date(2026, 4, 28, 12, 0);
    const s = aggregateUsage(
      [
        makeBilledRecord('a1', 'A1', new Date(2026, 4, 28, 8, 0), 'model-a', 100),
        makeBilledRecord('a2', 'A2', new Date(2026, 4, 28, 9, 0), 'model-a', 150),
        makeBilledRecord('b1', 'B1', new Date(2026, 4, 28, 10, 0), 'model-b', 300),
      ],
      now,
    );

    expect(s.topModels[0].model).toBe('model-b');
    expect(s.topModels[0].tokens).toBe(300);
    expect(s.topModels[1].model).toBe('model-a');
    expect(s.topModels[1].tokens).toBe(250);
    expect(s.topModels[1].sessions).toBe(2);
  });

  it('caps topModels at 3 entries', () => {
    const now = new Date(2026, 4, 28, 12, 0);
    const records = ['a', 'b', 'c', 'd'].map((m, i) =>
      makeBilledRecord(`${m}-1`, m, new Date(2026, 4, 28, i, 0), `model-${m}`, (4 - i) * 100),
    );

    const s = aggregateUsage(records, now);
    expect(s.topModels).toHaveLength(3);
  });

  it('counts unique chatIds as sessions per model', () => {
    const now = new Date(2026, 4, 28, 12, 0);
    const s = aggregateUsage(
      [
        makeBilledRecord('chat1', 'Chat 1a', new Date(2026, 4, 28, 8, 0), 'model-a', 100),
        makeBilledRecord('chat1', 'Chat 1b', new Date(2026, 4, 28, 9, 0), 'model-a', 50),
        makeBilledRecord('chat2', 'Chat 2', new Date(2026, 4, 28, 10, 0), 'model-a', 200),
      ],
      now,
    );
    expect(s.topModels[0].sessions).toBe(2);
  });

  it('excludes hidden records from topModels', () => {
    const now = new Date(2026, 4, 28, 12, 0);
    const s = aggregateUsage(
      [
        makeBilledRecord('v', 'Visible', new Date(2026, 4, 28, 8, 0), 'visible-model', 100),
        { ...makeBilledRecord('h', 'Hidden', new Date(2026, 4, 28, 9, 0), 'hidden-model', 500), hiddenFromExplorer: true },
      ],
      now,
    );
    expect(s.topModels.map((m) => m.model)).toEqual(['visible-model']);
  });
});
