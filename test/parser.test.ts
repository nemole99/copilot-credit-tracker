import { writeFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it, beforeAll, afterAll } from 'vitest';

import { parseJsonlContent, parseUsageFile } from '../src/core/parser';

// ---------------------------------------------------------------------------
// parseJsonlContent — pure function, no I/O
// ---------------------------------------------------------------------------

describe('parseJsonlContent', () => {
  it('parses each non-empty line as JSON', () => {
    const content = [
      JSON.stringify({ type: 'llm_request', attrs: { copilotUsageNanoAiu: 1 } }),
      JSON.stringify({ type: 'user.message' }),
      '',
    ].join('\n');

    const result = parseJsonlContent(content, 'test.jsonl');

    expect(result.items).toHaveLength(2);
    expect(result.malformedRecords).toBe(0);
  });

  it('counts malformed lines without throwing', () => {
    const content = ['{ valid: json }... oops', JSON.stringify({ ok: true })].join('\n');

    const result = parseJsonlContent(content, 'test.jsonl');

    expect(result.malformedRecords).toBe(1);
    expect(result.items).toHaveLength(1);
  });

  it('handles CRLF line endings', () => {
    const content = [JSON.stringify({ a: 1 }), JSON.stringify({ b: 2 })].join('\r\n');
    const result = parseJsonlContent(content, 'test.jsonl');
    expect(result.items).toHaveLength(2);
  });

  it('attaches filePath to every item', () => {
    const content = JSON.stringify({ x: 1 });
    const result = parseJsonlContent(content, '/path/to/file.jsonl');
    expect(result.items[0].filePath).toBe('/path/to/file.jsonl');
  });
});

// ---------------------------------------------------------------------------
// parseUsageFile — requires real disk I/O
// ---------------------------------------------------------------------------

describe('parseUsageFile', () => {
  let dir: string;

  beforeAll(async () => {
    dir = join(tmpdir(), `cct-parser-test-${Date.now()}`);
    await mkdir(dir, { recursive: true });
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function write(name: string, content: string): Promise<string> {
    const p = join(dir, name);
    await writeFile(p, content, 'utf8');
    return p;
  }

  it('returns empty items for a jsonl file without the marker', async () => {
    const filePath = await write(
      'no-marker.jsonl',
      JSON.stringify({ type: 'some_event', data: {} }) + '\n',
    );
    const result = await parseUsageFile(filePath);
    expect(result.items).toHaveLength(0);
    expect(result.malformedRecords).toBe(0);
  });

  it('parses a jsonl file containing the AI credit marker', async () => {
    const line1 = JSON.stringify({ type: 'llm_request', attrs: { copilotUsageNanoAiu: 1_000_000_000, inputTokens: 100 } });
    const line2 = JSON.stringify({ type: 'user.message', data: {} });
    const filePath = await write('with-marker.jsonl', [line1, line2].join('\n'));

    const result = await parseUsageFile(filePath);
    expect(result.items).toHaveLength(2);
    expect(result.malformedRecords).toBe(0);
  });

  it('parses a JSON array file containing the marker', async () => {
    const data = [
      { type: 'llm_request', attrs: { copilotUsageNanoAiu: 500_000_000 } },
      { type: 'user.message' },
    ];
    const filePath = await write('array.json', JSON.stringify(data));

    const result = await parseUsageFile(filePath);
    expect(result.items).toHaveLength(2);
  });

  it('parses a JSON object file with a known container key', async () => {
    const data = {
      records: [
        { type: 'llm_request', attrs: { copilotUsageNanoAiu: 100_000_000 } },
      ],
    };
    const filePath = await write('container.json', JSON.stringify(data));

    const result = await parseUsageFile(filePath);
    expect(result.items).toHaveLength(1);
  });

  it('returns malformedRecords count for invalid JSON file', async () => {
    // Must contain the marker string (with quotes) to pass the fast-scan check,
    // but still be invalid JSON so the parse throws.
    const filePath = await write('bad.json', '{ "copilotUsageNanoAiu": not-valid-json }');
    const result = await parseUsageFile(filePath);
    expect(result.malformedRecords).toBe(1);
    expect(result.items).toHaveLength(0);
  });

  it('returns empty result for unsupported file extension', async () => {
    const filePath = await write('data.txt', '"copilotUsageNanoAiu" something');
    const result = await parseUsageFile(filePath);
    expect(result.items).toHaveLength(0);
  });
});
