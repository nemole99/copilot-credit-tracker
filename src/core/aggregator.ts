import type {
  ChatSummary,
  CreditCost,
  ModelSummary,
  PeriodTotal,
  UsageRecord,
  UsageSummary,
} from './types';

interface TitleCandidate {
  title: string;
  priority: number;
  timestamp: Date;
}

export function aggregateUsage(records: UsageRecord[], now = new Date()): UsageSummary {
  const today = emptyPeriod();
  const week = emptyPeriod();
  const month = emptyPeriod();
  const allTime = emptyPeriod();

  const chats = new Map<string, ChatSummary>();
  const titleCandidates = new Map<string, TitleCandidate>();
  const billedRecords: UsageRecord[] = [];

  for (const record of records) {
    if (record.hiddenFromExplorer) continue;

    if (record.metadataOnly) {
      collectTitle(titleCandidates, record);
      continue;
    }

    const credits = record.billing?.aiCredits ?? 0;
    if (credits <= 0) continue;

    const cost = recordCost(record);
    const tokens = record.tokens.total;

    addToPeriod(allTime, tokens, cost);
    if (isSameDay(record.timestamp, now)) addToPeriod(today, tokens, cost);
    if (isSameWeek(record.timestamp, now)) addToPeriod(week, tokens, cost);
    if (isSameMonth(record.timestamp, now)) addToPeriod(month, tokens, cost);

    collectTitle(titleCandidates, record);
    billedRecords.push(record);
  }

  for (const record of billedRecords) {
    const title = resolveTitle(record, titleCandidates.get(record.chatId));
    const cost = recordCost(record);
    const tokens = record.tokens.total;
    const existing = chats.get(record.chatId);

    if (existing) {
      existing.tokens += tokens;
      addCost(existing.cost, cost);
      existing.records.push(record);
      if (record.timestamp > existing.timestamp) {
        existing.title = title;
        existing.model = record.model;
        existing.timestamp = record.timestamp;
      }
    } else {
      chats.set(record.chatId, {
        chatId: record.chatId,
        title,
        model: record.model,
        timestamp: record.timestamp,
        tokens,
        cost: { ...cost },
        records: [record],
      });
    }
  }

  const sortedChats = Array.from(chats.values())
    .map((c) => ({ ...c, records: c.records.sort(byTimeDesc) }))
    .sort(byTimeDesc);

  return {
    today,
    week,
    month,
    allTime,
    chats: sortedChats,
    topModels: buildTopModels(records),
  };
}

function buildTopModels(records: UsageRecord[]): ModelSummary[] {
  const models = new Map<string, { chatIds: Set<string>; tokens: number; cost: CreditCost }>();

  for (const record of records) {
    if (record.hiddenFromExplorer || record.metadataOnly) continue;
    if ((record.billing?.aiCredits ?? 0) <= 0) continue;
    if (record.tokens.total <= 0 || record.tokens.source === 'missing') continue;

    let m = models.get(record.model);
    if (!m) {
      m = { chatIds: new Set(), tokens: 0, cost: emptyCost() };
      models.set(record.model, m);
    }
    m.tokens += record.tokens.total;
    m.chatIds.add(record.chatId);
    addCost(m.cost, recordCost(record));
  }

  return Array.from(models.entries())
    .map(([model, m]) => ({ model, sessions: m.chatIds.size, tokens: m.tokens, cost: m.cost }))
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 3);
}

// --- cost helpers ---

function recordCost(record: UsageRecord): CreditCost {
  const aiCredits = record.billing?.aiCredits ?? 0;
  return {
    available: aiCredits > 0,
    aiCredits,
    usd: roundUsd(aiCredits * 0.01),
  };
}

function emptyCost(): CreditCost {
  return { available: false, aiCredits: 0, usd: 0 };
}

function emptyPeriod(): PeriodTotal {
  return { tokens: 0, cost: emptyCost() };
}

function addToPeriod(period: PeriodTotal, tokens: number, cost: CreditCost): void {
  period.tokens += tokens;
  addCost(period.cost, cost);
}

function addCost(target: CreditCost, addition: CreditCost): void {
  target.aiCredits += addition.aiCredits;
  target.usd = roundUsd(target.usd + addition.usd);
  target.available ||= addition.available;
}

function roundUsd(value: number): number {
  return Number(value.toFixed(10));
}

// --- title helpers ---

function collectTitle(candidates: Map<string, TitleCandidate>, record: UsageRecord): void {
  const candidate: TitleCandidate = {
    title: record.title,
    priority: record.titlePriority ?? 1,
    timestamp: record.timestamp,
  };
  const existing = candidates.get(record.chatId);
  if (!existing || isBetterTitle(candidate, existing)) {
    candidates.set(record.chatId, candidate);
  }
}

function isBetterTitle(next: TitleCandidate, existing: TitleCandidate): boolean {
  if (next.priority !== existing.priority) return next.priority > existing.priority;
  if (next.priority === 2) return next.timestamp < existing.timestamp;
  return next.timestamp > existing.timestamp;
}

function resolveTitle(record: UsageRecord, candidate: TitleCandidate | undefined): string {
  const title = candidate?.title ?? record.title;
  if (isGenericTitle(title)) return record.chatId || title;
  return title;
}

function isGenericTitle(t: string): boolean {
  const n = t.trim().toLowerCase();
  return n === '' || n === 'panel/editagent' || n === 'copilot request';
}

// --- date helpers ---

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

function weekStart(d: Date): Date {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); // Monday-based week
  return s;
}

function isSameWeek(a: Date, b: Date): boolean {
  return weekStart(a).getTime() === weekStart(b).getTime();
}

function byTimeDesc(a: { timestamp: Date }, b: { timestamp: Date }): number {
  return b.timestamp.getTime() - a.timestamp.getTime();
}
