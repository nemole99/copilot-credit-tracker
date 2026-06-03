import { open, readFile } from 'node:fs/promises';
import { extname } from 'node:path';

export interface RawItem {
  value: unknown;
  filePath: string;
}

export interface ParseResult {
  items: RawItem[];
  malformedRecords: number;
}

const AI_CREDIT_MARKER = '"copilotUsageNanoAiu"';
const SCAN_CHUNK_BYTES = 4096;
const JSON_ARRAY_CONTAINER_KEYS = ['records', 'items', 'requests', 'turns', 'chats'];

export async function parseUsageFile(filePath: string): Promise<ParseResult> {
  if (!(await fileContainsMarker(filePath, AI_CREDIT_MARKER))) {
    return { items: [], malformedRecords: 0 };
  }

  const content = await readFile(filePath, 'utf8');
  const ext = extname(filePath).toLowerCase();

  if (ext === '.jsonl') {
    return parseJsonlContent(content, filePath);
  }

  if (ext === '.json') {
    try {
      const parsed: unknown = JSON.parse(content);

      if (Array.isArray(parsed)) {
        return { items: parsed.map((v) => ({ value: v, filePath })), malformedRecords: 0 };
      }

      if (parsed !== null && typeof parsed === 'object') {
        for (const key of JSON_ARRAY_CONTAINER_KEYS) {
          const value = (parsed as Record<string, unknown>)[key];
          if (Array.isArray(value)) {
            return { items: value.map((v) => ({ value: v, filePath })), malformedRecords: 0 };
          }
        }
      }

      return { items: [{ value: parsed, filePath }], malformedRecords: 0 };
    } catch {
      return { items: [], malformedRecords: 1 };
    }
  }

  return { items: [], malformedRecords: 0 };
}

export function parseJsonlContent(content: string, filePath: string): ParseResult {
  const items: RawItem[] = [];
  let malformedRecords = 0;

  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      items.push({ value: JSON.parse(trimmed) as unknown, filePath });
    } catch {
      malformedRecords += 1;
    }
  }

  return { items, malformedRecords };
}

async function fileContainsMarker(filePath: string, needle: string): Promise<boolean> {
  if (!needle) return true;

  const file = await open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(SCAN_CHUNK_BYTES);
    let carry = '';

    while (true) {
      const { bytesRead } = await file.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) return false;

      const chunk = carry + buffer.subarray(0, bytesRead).toString('utf8');
      if (chunk.includes(needle)) return true;

      carry = chunk.slice(Math.max(0, chunk.length - needle.length + 1));
    }
  } finally {
    await file.close();
  }
}
