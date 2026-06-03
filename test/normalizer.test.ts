import { describe, expect, it } from 'vitest';

import { normalizeRawItems } from '../src/core/normalizer';
import type { RawItem } from '../src/core/parser';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function item(value: unknown, filePath = 'debug.jsonl'): RawItem {
  return { value, filePath };
}

function llmRequest(overrides: Record<string, unknown> = {}): RawItem {
  return item({
    type: 'llm_request',
    timestamp: '2026-05-28T08:00:00.000Z',
    sid: 'session-abc',
    attrs: {
      copilotUsageNanoAiu: 2_204_445_000,
      inputTokens: 100,
      outputTokens: 50,
      model: 'gpt-4o',
      debugName: 'panel/chat',
      ...overrides,
    },
  });
}

// ---------------------------------------------------------------------------
// llm_request records
// ---------------------------------------------------------------------------

describe('normalizeRawItems — llm_request', () => {
  it('extracts billing, tokens, model, and chatId', () => {
    const records = normalizeRawItems([llmRequest()]);

    expect(records).toHaveLength(1);
    const r = records[0];
    expect(r.chatId).toBe('session-abc');
    expect(r.model).toBe('gpt-4o');
    expect(r.billing?.aiCredits).toBeCloseTo(2.204445, 6);
    expect(r.billing?.source).toBe('copilot-debug-log');
    expect(r.tokens.input).toBe(100);
    expect(r.tokens.output).toBe(50);
    expect(r.tokens.total).toBe(150);
    expect(r.tokens.source).toBe('recorded');
    expect(r.metadataOnly).toBeFalsy();
  });

  it('skips records missing copilotUsageNanoAiu', () => {
    const records = normalizeRawItems([
      item({ type: 'llm_request', timestamp: '2026-05-28T08:00:00Z', attrs: { inputTokens: 100, outputTokens: 50 } }),
    ]);
    expect(records).toHaveLength(0);
  });

  it('skips records with zero copilotUsageNanoAiu', () => {
    const records = normalizeRawItems([llmRequest({ copilotUsageNanoAiu: 0 })]);
    expect(records).toHaveLength(0);
  });

  it('skips records missing both inputTokens and outputTokens', () => {
    const records = normalizeRawItems([llmRequest({ inputTokens: undefined, outputTokens: undefined })]);
    expect(records).toHaveLength(0);
  });

  it('accepts underscore-style token field names', () => {
    const records = normalizeRawItems([
      item({
        type: 'llm_request',
        timestamp: '2026-05-28T08:00:00Z',
        sid: 'sess',
        attrs: {
          copilotUsageNanoAiu: 1_000_000_000,
          input_tokens: 200,
          output_tokens: 80,
          model: 'claude-3',
        },
      }),
    ]);
    expect(records).toHaveLength(1);
    expect(records[0].tokens.input).toBe(200);
    expect(records[0].tokens.output).toBe(80);
  });

  it('subtracts cached tokens from effective input', () => {
    const records = normalizeRawItems([llmRequest({ inputTokens: 100, outputTokens: 50, cachedTokens: 60 })]);
    expect(records).toHaveLength(1);
    expect(records[0].tokens.input).toBe(40);
    expect(records[0].tokens.cachedInput).toBe(60);
  });

  it('marks title-generation debug names as hiddenFromExplorer', () => {
    const records = normalizeRawItems([llmRequest({ debugName: 'title' })]);
    expect(records[0].hiddenFromExplorer).toBe(true);
  });

  it('does not hide regular debug names', () => {
    const records = normalizeRawItems([llmRequest({ debugName: 'My Feature' })]);
    expect(records[0].hiddenFromExplorer).toBeFalsy();
  });
});

// ---------------------------------------------------------------------------
// Metadata records
// ---------------------------------------------------------------------------

describe('normalizeRawItems — user.message metadata', () => {
  it('produces a metadataOnly record from user.message', () => {
    const records = normalizeRawItems([
      item(
        { type: 'user.message', timestamp: '2026-05-28T08:00:01Z', data: { content: 'Explain this function' } },
        'session-xyz.jsonl',
      ),
    ]);
    expect(records).toHaveLength(1);
    const r = records[0];
    expect(r.metadataOnly).toBe(true);
    expect(r.chatId).toBe('session-xyz');
    expect(r.title).toBe('Explain this function');
    expect(r.titlePriority).toBe(2);
  });

  it('truncates long user messages to 64 chars', () => {
    const longContent = 'A'.repeat(100);
    const records = normalizeRawItems([
      item({ type: 'user.message', timestamp: '2026-05-28T08:00:01Z', data: { content: longContent } }, 'sess.jsonl'),
    ]);
    expect(records[0].title.length).toBeLessThanOrEqual(64);
    expect(records[0].title.endsWith('...')).toBe(true);
  });

  it('skips user.message records with empty content', () => {
    const records = normalizeRawItems([
      item({ type: 'user.message', timestamp: '2026-05-28T08:00:01Z', data: { content: '   ' } }, 'sess.jsonl'),
    ]);
    expect(records).toHaveLength(0);
  });
});

describe('normalizeRawItems — agent_response title', () => {
  it('extracts generated title from agent_response record', () => {
    const titleResponse = JSON.stringify([
      { role: 'assistant', parts: [{ type: 'text', content: 'My generated title' }] },
    ]);
    // File basename must start with "title-"; parent dir basename becomes the chatId
    const records = normalizeRawItems([
      item(
        { type: 'agent_response', timestamp: '2026-05-28T08:00:02Z', attrs: { response: titleResponse } },
        '/data/session-abc/title-generated.jsonl',
      ),
    ]);
    expect(records).toHaveLength(1);
    const r = records[0];
    expect(r.metadataOnly).toBe(true);
    expect(r.chatId).toBe('session-abc'); // parent dir of title- file
    expect(r.title).toBe('My generated title');
    expect(r.titlePriority).toBe(4);
  });

  it('skips agent_response records not in a title- directory', () => {
    const titleResponse = JSON.stringify([
      { role: 'assistant', parts: [{ type: 'text', content: 'Some response' }] },
    ]);
    const records = normalizeRawItems([
      item({ type: 'agent_response', timestamp: '2026-05-28T08:00:02Z', attrs: { response: titleResponse } }, '/data/chat/response.jsonl'),
    ]);
    expect(records).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Unknown / non-billable records
// ---------------------------------------------------------------------------

describe('normalizeRawItems — unknown records', () => {
  it('skips records with unknown type and no billing', () => {
    const records = normalizeRawItems([item({ type: 'some_other_event', data: {} })]);
    expect(records).toHaveLength(0);
  });

  it('returns empty array for null value', () => {
    expect(normalizeRawItems([item(null)])).toHaveLength(0);
  });

  it('returns empty array for non-object value', () => {
    expect(normalizeRawItems([item('string')])).toHaveLength(0);
    expect(normalizeRawItems([item(42)])).toHaveLength(0);
  });
});
