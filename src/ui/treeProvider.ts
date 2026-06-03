import * as vscode from 'vscode';

import type { ChatSummary, CreditCost, ModelSummary, UsageSummary } from '../core/types';
import { formatCost, formatCredits, formatDate, formatDateTime, formatTime, formatTokens, formatUsd } from './formatters';

// ---------------------------------------------------------------------------
// Node types
// ---------------------------------------------------------------------------

type TreeNode =
  | { kind: 'modelSummaryGroup'; models: ModelSummary[] }
  | { kind: 'modelRow'; model: ModelSummary }
  | { kind: 'bucket'; id: BucketId; label: string; chats: ChatSummary[]; cost: CreditCost; tokens: number }
  | { kind: 'chat'; chat: ChatSummary; bucketId: BucketId }
  | { kind: 'empty' };

type BucketId = 'today' | 'week' | 'month' | 'allTime';

interface Bucket {
  id: BucketId;
  label: string;
  chats: ChatSummary[];
  tokens: number;
  cost: CreditCost;
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export class CreditTreeProvider implements vscode.TreeDataProvider<TreeNode> {
  private summary: UsageSummary | undefined;
  private setupNeeded = false;
  private readonly emitter = new vscode.EventEmitter<TreeNode | undefined | null | void>();

  readonly onDidChangeTreeData = this.emitter.event;

  constructor(private readonly now = (): Date => new Date()) {}

  setSummary(summary: UsageSummary): void {
    this.summary = summary;
    this.setupNeeded = false;
    this.emitter.fire();
  }

  setSetupNeeded(): void {
    this.summary = undefined;
    this.setupNeeded = true;
    this.emitter.fire();
  }

  getChildren(element?: TreeNode): vscode.ProviderResult<TreeNode[]> {
    if (this.setupNeeded || !this.summary) return [];

    // Root level
    if (!element) {
      const nodes: TreeNode[] = [];

      // Model Summary group always first
      if (this.summary.topModels.length > 0) {
        nodes.push({ kind: 'modelSummaryGroup', models: this.summary.topModels });
      }

      // Time buckets
      const buckets = buildBuckets(this.summary, this.now());
      for (const bucket of buckets) {
        if (bucket.chats.length > 0) {
          nodes.push({ kind: 'bucket', ...bucket });
        }
      }

      return nodes.length > 0 ? nodes : [{ kind: 'empty' }];
    }

    if (element.kind === 'modelSummaryGroup') {
      return element.models.map((model): TreeNode => ({ kind: 'modelRow', model }));
    }

    if (element.kind === 'bucket') {
      return element.chats.map((chat): TreeNode => ({ kind: 'chat', chat, bucketId: element.id }));
    }

    return [];
  }

  getTreeItem(element: TreeNode): vscode.TreeItem {
    switch (element.kind) {
      case 'empty': {
        return new vscode.TreeItem('No Copilot usage found', vscode.TreeItemCollapsibleState.None);
      }

      case 'modelSummaryGroup': {
        const item = new vscode.TreeItem('Model Summary', vscode.TreeItemCollapsibleState.Expanded);
        item.description = `this month`;
        item.tooltip = buildModelGroupTooltip(element.models);
        item.iconPath = new vscode.ThemeIcon('graph');
        return item;
      }

      case 'modelRow': {
        const { model } = element;
        const item = new vscode.TreeItem(model.model, vscode.TreeItemCollapsibleState.None);
        item.description = `${formatCredits(model.cost.aiCredits)} · ${formatUsd(model.cost.usd)} · ${model.sessions} session${model.sessions !== 1 ? 's' : ''}`;
        item.tooltip = [
          model.model,
          `Credits: ${formatCredits(model.cost.aiCredits)}`,
          `Cost:    ${formatUsd(model.cost.usd)}`,
          `Tokens:  ${formatTokens(model.tokens)}`,
          `Sessions: ${model.sessions}`,
        ].join('\n');
        item.iconPath = new vscode.ThemeIcon('symbol-class');
        return item;
      }

      case 'bucket': {
        const { id, label, chats, cost, tokens } = element;
        const item = new vscode.TreeItem(
          label,
          id === 'today' ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed,
        );
        item.description = `${chats.length} session${chats.length !== 1 ? 's' : ''} · ${formatCost(cost)}`;
        item.tooltip = [
          label,
          `Sessions: ${chats.length}`,
          `Tokens:   ${formatTokens(tokens)}`,
          `Credits:  ${formatCredits(cost.aiCredits)}`,
          `Cost:     ${formatUsd(cost.usd)}`,
        ].join('\n');
        item.iconPath = new vscode.ThemeIcon(bucketIcon(id));
        return item;
      }

      case 'chat': {
        const { chat, bucketId } = element;
        const item = new vscode.TreeItem(chat.title, vscode.TreeItemCollapsibleState.None);
        const ts = bucketId === 'allTime' || bucketId === 'month'
          ? formatDateTime(chat.timestamp)
          : bucketId === 'week'
          ? `${formatDate(chat.timestamp)} ${formatTime(chat.timestamp)}`
          : formatTime(chat.timestamp);
        item.description = `${ts} · ${chat.model} · ${formatCost(chat.cost)}`;
        item.tooltip = [
          chat.title,
          `Model:   ${chat.model}`,
          `Date:    ${chat.timestamp.toLocaleString()}`,
          `Tokens:  ${formatTokens(chat.tokens)}`,
          `Credits: ${formatCredits(chat.cost.aiCredits)}`,
          `Cost:    ${formatUsd(chat.cost.usd)}`,
        ].join('\n');
        item.iconPath = new vscode.ThemeIcon('comment-discussion');
        return item;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildBuckets(summary: UsageSummary, now: Date): Bucket[] {
  const buckets: Bucket[] = [
    { id: 'today', label: 'Today', chats: [], tokens: 0, cost: emptyCost() },
    { id: 'week', label: 'This Week', chats: [], tokens: 0, cost: emptyCost() },
    { id: 'month', label: 'This Month', chats: [], tokens: 0, cost: emptyCost() },
    { id: 'allTime', label: 'All Time', chats: [], tokens: 0, cost: emptyCost() },
  ];

  const [todayBucket, weekBucket, monthBucket, allTimeBucket] = buckets;

  for (const chat of summary.chats) {
    const dayDiff = calendarDayDiff(chat.timestamp, now);
    const sameWeek = isSameWeek(chat.timestamp, now);
    const sameMonth = isSameMonth(chat.timestamp, now);

    if (dayDiff === 0) {
      addChatToBucket(todayBucket, chat);
    } else if (sameWeek) {
      addChatToBucket(weekBucket, chat);
    } else if (sameMonth) {
      addChatToBucket(monthBucket, chat);
    } else {
      addChatToBucket(allTimeBucket, chat);
    }
  }

  return buckets;
}

function addChatToBucket(bucket: Bucket, chat: ChatSummary): void {
  bucket.chats.push(chat);
  bucket.tokens += chat.tokens;
  addCost(bucket.cost, chat.cost);
}

function buildModelGroupTooltip(models: ModelSummary[]): string {
  const lines = ['Top Models (this month)', ''];
  for (const m of models) {
    lines.push(`${m.model}`);
    lines.push(`  ${formatCredits(m.cost.aiCredits)} · ${formatUsd(m.cost.usd)} · ${m.sessions} sessions`);
  }
  return lines.join('\n');
}

function emptyCost(): CreditCost {
  return { available: false, aiCredits: 0, usd: 0 };
}

function addCost(target: CreditCost, src: CreditCost): void {
  target.aiCredits += src.aiCredits;
  target.usd += src.usd;
  target.available ||= src.available;
}

function bucketIcon(id: BucketId): string {
  switch (id) {
    case 'today': return 'calendar';
    case 'week': return 'history';
    case 'month': return 'clock';
    case 'allTime': return 'archive';
  }
}

function calendarDayDiff(date: Date, base: Date): number {
  const d = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const b = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate());
  return Math.floor((b - d) / 86_400_000);
}

function isSameWeek(a: Date, b: Date): boolean {
  const ws = (d: Date): number => {
    const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
    return s.getTime();
  };
  return ws(a) === ws(b);
}

function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}
