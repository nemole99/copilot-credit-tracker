import { basename, dirname } from 'node:path';

import type { RawItem } from './parser';
import type { TokenUsage, UsageBilling, UsageRecord } from './types';

type Obj = Record<string, unknown>;

export function normalizeRawItems(items: RawItem[]): UsageRecord[] {
  const results: UsageRecord[] = [];
  for (const item of items) {
    for (const record of normalizeItem(item)) {
      results.push(record);
    }
  }
  return results;
}

function normalizeItem(item: RawItem): UsageRecord[] {
  if (!isObj(item.value)) return [];
  const v = item.value;

  const titleFromGeneratedTitle = normalizeGeneratedTitleRecord(item, v);
  if (titleFromGeneratedTitle.length > 0) return titleFromGeneratedTitle;

  const titleFromChatSession = normalizeChatSessionRecord(item, v);
  if (titleFromChatSession.length > 0) return titleFromChatSession;

  const titleFromTranscript = normalizeTranscriptUserMessage(item, v);
  if (titleFromTranscript.length > 0) return titleFromTranscript;

  return normalizeDebugLogRecord(item, v);
}

// --- Debug log llm_request records (primary billing data) ---

function normalizeDebugLogRecord(item: RawItem, v: Obj): UsageRecord[] {
  if (v['type'] !== 'llm_request') return [];

  const attrs = readObj(v, 'attrs');
  if (!attrs) return [];

  const billing = readBilling(attrs);
  if (!billing) return [];

  const input = readInt(attrs, ['inputTokens', 'input_tokens']);
  const output = readInt(attrs, ['outputTokens', 'output_tokens']);
  if (input === undefined && output === undefined) return [];

  const cachedInput = readInt(attrs, ['cachedTokens', 'cached_tokens']) ?? 0;
  const cacheWriteInput =
    readInt(attrs, ['cacheWriteInputTokens', 'cache_write_input_tokens', 'cacheCreationInputTokens']) ?? 0;

  const { effectiveInput, effectiveOutput } = subtractCached(input ?? 0, output ?? 0, cachedInput);
  const timestamp = readTimestamp(v);

  const chatId =
    readStr(v, ['sid', 'sessionId']) ??
    readStr(attrs, ['sessionId', 'responseId']) ??
    `${item.filePath}:${timestamp.toISOString()}`;

  const debugName = readStr(attrs, ['debugName']);

  return [
    {
      chatId,
      title: debugName ?? 'Copilot request',
      timestamp,
      model: readStr(attrs, ['model']) ?? 'unknown',
      hiddenFromExplorer: isTitleGenerationName(debugName),
      titlePriority: isGenericDebugName(debugName) ? 0 : 1,
      tokens: buildTokens(effectiveInput, effectiveOutput, cachedInput, cacheWriteInput, 'recorded'),
      billing,
      filePath: item.filePath,
    },
  ];
}

// --- Title metadata records ---

function normalizeGeneratedTitleRecord(item: RawItem, v: Obj): UsageRecord[] {
  if (v['type'] !== 'agent_response') return [];

  const chatId = parentIdFromTitleFile(item.filePath);
  const attrs = readObj(v, 'attrs');
  const response = attrs ? readStr(attrs, ['response']) : undefined;
  const title = response ? parseTitleFromResponse(response) : undefined;
  if (!chatId || !title) return [];

  return [metadataRecord(item, chatId, title, readTimestamp(v), 4)];
}

function normalizeChatSessionRecord(item: RawItem, v: Obj): UsageRecord[] {
  if (v['kind'] === 0) {
    const session = readObj(v, 'v');
    const title = session ? readStr(session, ['customTitle']) : undefined;
    const chatId = session ? readStr(session, ['sessionId']) : undefined;
    if (title && chatId) {
      return [metadataRecord(item, chatId, title, readTimestampFromObjs([session, v]), 5)];
    }
  }

  if (v['kind'] === 1 && Array.isArray(v['k']) && (v['k'] as unknown[]).includes('customTitle')) {
    const chatId = chatIdFromFilePath(item.filePath);
    const title = typeof v['v'] === 'string' ? compact(v['v']) : undefined;
    if (chatId && title) {
      return [metadataRecord(item, chatId, title, readTimestamp(v), 5)];
    }
  }

  return [];
}

function normalizeTranscriptUserMessage(item: RawItem, v: Obj): UsageRecord[] {
  if (v['type'] !== 'user.message') return [];

  const data = readObj(v, 'data');
  const content = data ? readStr(data, ['content']) : undefined;
  const title = content ? compact(content) : undefined;
  const chatId = chatIdFromFilePath(item.filePath);
  if (!chatId || !title) return [];

  return [metadataRecord(item, chatId, title, readTimestamp(v), 2)];
}

// --- Helpers ---

function metadataRecord(
  item: RawItem,
  chatId: string,
  title: string,
  timestamp: Date,
  titlePriority: number,
): UsageRecord {
  return {
    chatId,
    title,
    timestamp,
    model: 'unknown',
    metadataOnly: true,
    titlePriority,
    tokens: buildTokens(0, 0, 0, 0, 'missing'),
    filePath: item.filePath,
  };
}

function readBilling(attrs: Obj): UsageBilling | undefined {
  const nanoAiu = readInt(attrs, ['copilotUsageNanoAiu']);
  if (nanoAiu === undefined || nanoAiu <= 0) return undefined;
  return { aiCredits: nanoAiu / 1_000_000_000, source: 'copilot-debug-log' };
}

function buildTokens(
  input: number,
  output: number,
  cachedInput: number,
  cacheWriteInput: number,
  source: TokenUsage['source'],
): TokenUsage {
  return { input, output, cachedInput, cacheWriteInput, total: input + output, source };
}

function subtractCached(
  input: number,
  output: number,
  cached: number,
): { effectiveInput: number; effectiveOutput: number } {
  const effectiveInput = Math.max(0, input - cached);
  const remainingCached = Math.max(0, cached - input);
  const effectiveOutput = Math.max(0, output - remainingCached);
  return { effectiveInput, effectiveOutput };
}

function readTimestamp(v: Obj): Date {
  for (const key of ['timestamp', 'createdAt', 'creationDate', 'date', 'time', 'ts']) {
    const raw = v[key];
    const d = parseDate(raw);
    if (d) return d;
  }
  return new Date(0);
}

function readTimestampFromObjs(objs: Array<Obj | undefined>): Date {
  for (const obj of objs) {
    if (!obj) continue;
    const d = readTimestamp(obj);
    if (d.getTime() !== 0) return d;
  }
  return new Date(0);
}

function parseDate(raw: unknown): Date | undefined {
  if (typeof raw === 'string') {
    const d = new Date(raw);
    return isNaN(d.getTime()) ? undefined : d;
  }
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) {
    const d = new Date(raw);
    return isNaN(d.getTime()) ? undefined : d;
  }
  return undefined;
}

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function readObj(v: Obj, key: string): Obj | undefined {
  const child = v[key];
  return isObj(child) ? child : undefined;
}

function readStr(v: Obj, keys: string[]): string | undefined {
  for (const key of keys) {
    const val = v[key];
    if (typeof val === 'string' && val.length > 0) return val;
  }
  return undefined;
}

function readInt(v: Obj, keys: string[]): number | undefined {
  for (const key of keys) {
    const val = v[key];
    if (typeof val === 'number' && Number.isInteger(val) && val >= 0) return val;
  }
  return undefined;
}

function compact(s: string, max = 64): string | undefined {
  const trimmed = s.replace(/\s+/g, ' ').trim();
  if (!trimmed) return undefined;
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 3).trimEnd()}...`;
}

function chatIdFromFilePath(filePath: string): string | undefined {
  const name = basename(filePath).replace(/\.[^.]+$/, '');
  return name.length > 0 ? name : undefined;
}

function parentIdFromTitleFile(filePath: string): string | undefined {
  if (!basename(filePath).toLowerCase().startsWith('title-')) return undefined;
  const parent = basename(dirname(filePath));
  return parent.length > 0 ? parent : undefined;
}

function parseTitleFromResponse(response: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(response);
    if (!Array.isArray(parsed)) return undefined;
    for (const msg of parsed) {
      if (!isObj(msg) || msg['role'] !== 'assistant' || !Array.isArray(msg['parts'])) continue;
      for (const part of msg['parts'] as unknown[]) {
        if (!isObj(part) || part['type'] !== 'text' || typeof part['content'] !== 'string') continue;
        const title = compact(part['content']);
        if (title) return title;
      }
    }
  } catch {
    // not a valid title response
  }
  return undefined;
}

function isTitleGenerationName(name: string | undefined): boolean {
  if (!name) return false;
  const n = name.trim().toLowerCase();
  return n === 'title' || n === 'generate title' || n === 'chat title';
}

function isGenericDebugName(name: string | undefined): boolean {
  if (!name) return true;
  const n = name.trim().toLowerCase();
  return n === '' || n === 'panel/editagent' || n === 'copilot debug request';
}
