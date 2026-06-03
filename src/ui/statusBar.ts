import * as vscode from 'vscode';

import type { UsageSummary } from '../core/types';
import { formatCredits, formatUsd, formatTokens } from './formatters';

const OPEN_VIEW_COMMAND = 'copilotCreditTracker.openView';
const ENABLE_LOGGING_COMMAND = 'copilotCreditTracker.enableLogging';

export function createStatusBarItem(): vscode.StatusBarItem {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.command = OPEN_VIEW_COMMAND;
  return item;
}

export function setStatusBarScanning(item: vscode.StatusBarItem): void {
  item.text = '⚡ Scanning...';
  item.tooltip = 'Copilot Credit Tracker — scanning logs';
  item.command = OPEN_VIEW_COMMAND;
  item.show();
}

export function setStatusBarReady(item: vscode.StatusBarItem, summary: UsageSummary): void {
  item.text = formatStatusBarText(summary);
  item.tooltip = buildTooltip(summary);
  item.command = OPEN_VIEW_COMMAND;
  item.show();
}

export function setStatusBarSetupNeeded(item: vscode.StatusBarItem): void {
  item.text = '⚡ Enable Copilot logging';
  item.tooltip = 'Copilot Credit Tracker — click to enable file logging';
  item.command = ENABLE_LOGGING_COMMAND;
  item.show();
}

export function setStatusBarFailed(item: vscode.StatusBarItem, error: unknown): void {
  item.text = '⚡ Scan failed';
  item.tooltip = error instanceof Error ? error.message : String(error);
  item.command = OPEN_VIEW_COMMAND;
  item.show();
}

function formatStatusBarText(summary: UsageSummary): string {
  const { cost } = summary.today;
  if (!cost.available || cost.aiCredits <= 0) {
    return '⚡ 0 credits today';
  }
  return `⚡ ${formatCredits(cost.aiCredits)} · ${formatUsd(cost.usd)}`;
}

function buildTooltip(summary: UsageSummary): vscode.MarkdownString {
  const rows = [
    summaryRow('Today', summary.today.cost),
    summaryRow('This Week', summary.week.cost),
    summaryRow('This Month', summary.month.cost),
    summaryRow('All Time', summary.allTime.cost),
  ].join('\n');

  const modelRows =
    summary.topModels.length > 0
      ? summary.topModels
          .map((m) => `| ${escHtml(m.model)} | ${formatCredits(m.cost.aiCredits)} | ${formatUsd(m.cost.usd)} |`)
          .join('\n')
      : '| — | — | — |';

  const md = new vscode.MarkdownString(
    [
      '**Copilot Credit Tracker**',
      '',
      '| Period | Credits | Cost |',
      '|--------|---------|------|',
      rows,
      '',
      '**Top Models (this month)**',
      '',
      '| Model | Credits | Cost |',
      '|-------|---------|------|',
      modelRows,
      '',
      '---',
      '',
      '_Click to open Credit Usage panel_',
    ].join('\n'),
    true,
  );
  md.supportHtml = true;
  return md;
}

function summaryRow(label: string, cost: UsageSummary['today']['cost']): string {
  if (!cost.available || cost.aiCredits <= 0) {
    return `| ${label} | 0.00 credits | $0.00 |`;
  }
  return `| ${label} | ${formatCredits(cost.aiCredits)} | ${formatUsd(cost.usd)} |`;
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
