import * as vscode from 'vscode';

import {
  COPILOT_FILE_LOGGING_SETTING,
  enableCopilotFileLogging,
  isCopilotFileLoggingEnabled,
  readConfig,
} from './core/config';
import { locateCopilotDataPaths } from './core/locator';
import { aggregateUsage } from './core/aggregator';
import { normalizeRawItems } from './core/normalizer';
import { parseUsageFile } from './core/parser';
import { scanUsageFiles } from './core/scanner';
import type { ExtensionConfig, ScanDiagnostics, UsageSummary } from './core/types';
import {
  createStatusBarItem,
  setStatusBarFailed,
  setStatusBarReady,
  setStatusBarScanning,
  setStatusBarSetupNeeded,
} from './ui/statusBar';
import { CreditTreeProvider } from './ui/treeProvider';
import { FileWatcherManager } from './watchers/fileWatcher';

const SETUP_NEEDED_CONTEXT = 'copilotCreditTracker.setupNeeded';
const TREE_VIEW_ID = 'copilotCreditTracker.views.usage';

export function activate(context: vscode.ExtensionContext): void {
  const statusBar = createStatusBarItem();
  const treeProvider = new CreditTreeProvider();

  let currentConfig: ExtensionConfig = readConfig();
  let latestDiagnostics: ScanDiagnostics | undefined;
  let generation = 0;
  let updateChain = Promise.resolve();

  // File watcher that triggers incremental rescans
  const fileWatcher = new FileWatcherManager(
    () => currentConfig.dataPath,
    (changed, deleted) => {
      // For simplicity in v1, any file event triggers a full rescan
      void runRefresh();
    },
    (newDir) => {
      // New directory appeared — rescan to pick it up
      void runRefresh();
    },
  );

  setStatusBarScanning(statusBar);

  // --- Core scan ---

  async function runRefresh(): Promise<void> {
    const thisGen = ++generation;

    try {
      if (!isCopilotFileLoggingEnabled()) {
        treeProvider.setSetupNeeded();
        void setContext(true);
        setStatusBarSetupNeeded(statusBar);
        fileWatcher.disposeAll();
        return;
      }

      void setContext(false);
      currentConfig = readConfig();
      setStatusBarScanning(statusBar);

      const { summary, diagnostics, watchFolders } = await scan(currentConfig);
      if (thisGen !== generation) return;

      latestDiagnostics = diagnostics;
      treeProvider.setSummary(summary);
      setStatusBarReady(statusBar, summary);
      fileWatcher.sync(watchFolders);
    } catch (err) {
      if (thisGen === generation) {
        setStatusBarFailed(statusBar, err);
      }
    }
  }

  async function resetData(): Promise<void> {
    generation++; // invalidate any in-flight scan
    treeProvider.setSetupNeeded(); // briefly blank while rescanning
    void runRefresh();
  }

  function setContext(setupNeeded: boolean): Thenable<unknown> {
    return vscode.commands.executeCommand('setContext', SETUP_NEEDED_CONTEXT, setupNeeded);
  }

  async function openView(): Promise<void> {
    await vscode.commands.executeCommand('workbench.view.explorer');
    await vscode.commands.executeCommand(`${TREE_VIEW_ID}.focus`);
  }

  // --- Subscriptions ---

  context.subscriptions.push(
    statusBar,
    vscode.window.registerTreeDataProvider(TREE_VIEW_ID, treeProvider),

    vscode.commands.registerCommand('copilotCreditTracker.refresh', () => {
      void runRefresh();
    }),

    vscode.commands.registerCommand('copilotCreditTracker.enableLogging', async () => {
      try {
        await enableCopilotFileLogging();
        void vscode.window.showInformationMessage(
          'Copilot file logging enabled. Reloading usage data...',
        );
        void runRefresh();
      } catch {
        // Fall back to opening the setting manually
        void vscode.commands.executeCommand(
          'workbench.action.openSettings',
          `@id:${COPILOT_FILE_LOGGING_SETTING}`,
        );
      }
    }),

    vscode.commands.registerCommand('copilotCreditTracker.showDiagnostics', () => {
      const msg = latestDiagnostics
        ? formatDiagnostics(latestDiagnostics)
        : 'No scan has completed yet.';
      void vscode.window.showInformationMessage(msg, { modal: true });
    }),

    vscode.commands.registerCommand('copilotCreditTracker.resetData', () => {
      void resetData();
    }),

    vscode.commands.registerCommand('copilotCreditTracker.openView', () => {
      void openView();
    }),

    vscode.workspace.onDidChangeConfiguration((event) => {
      const affects =
        event.affectsConfiguration('copilotCreditTracker') ||
        event.affectsConfiguration(COPILOT_FILE_LOGGING_SETTING);
      if (affects) void runRefresh();
    }),

    new vscode.Disposable(() => {
      fileWatcher.disposeAll();
    }),
  );

  void runRefresh();
}

export function deactivate(): void {}

// ---------------------------------------------------------------------------
// Full scan pipeline
// ---------------------------------------------------------------------------

async function scan(config: ExtensionConfig): Promise<{
  summary: UsageSummary;
  diagnostics: ScanDiagnostics;
  watchFolders: string[];
}> {
  const roots = await locateCopilotDataPaths(config.dataPath);
  const scanResult = await scanUsageFiles(roots, {
    maxFileSizeBytes: config.maxFileSizeMb * 1024 * 1024,
    maxDepth: config.maxScanDepth,
  });

  let parsedRecords = 0;
  let normalizedRecords = 0;
  let skippedMalformedFiles = 0;
  let skippedRecords = 0;

  const allRecords = await Promise.all(
    scanResult.files.map(async (filePath) => {
      try {
        const result = await parseUsageFile(filePath);
        parsedRecords += result.items.length;
        if (result.malformedRecords > 0) skippedMalformedFiles += 1;

        const records = normalizeRawItems(result.items);
        normalizedRecords += records.length;
        skippedRecords += result.items.length - records.length;
        return records;
      } catch {
        skippedMalformedFiles += 1;
        return [];
      }
    }),
  );

  const records = allRecords.flat();
  const summary = aggregateUsage(records);

  const diagnostics: ScanDiagnostics = {
    roots: roots.length,
    files: scanResult.files.length,
    parsedRecords,
    normalizedRecords,
    skippedMalformedFiles,
    skippedRecords,
    scannedFiles: scanResult.scannedFiles,
    skippedFolders: scanResult.skippedFolders,
    unsupportedFiles: scanResult.unsupportedFiles,
    oversizedFiles: scanResult.oversizedFiles,
    unreadableFiles: scanResult.unreadableFiles,
  };

  return { summary, diagnostics, watchFolders: scanResult.watchFolders };
}

// ---------------------------------------------------------------------------
// Diagnostics formatting
// ---------------------------------------------------------------------------

function formatDiagnostics(d: ScanDiagnostics): string {
  return [
    `Copilot Credit Tracker — Scan Diagnostics`,
    ``,
    `Roots scanned:       ${d.roots}`,
    `Files found:         ${d.files}`,
    `Files scanned:       ${d.scannedFiles}`,
    `Records parsed:      ${d.parsedRecords}`,
    `Records normalized:  ${d.normalizedRecords}`,
    `Records skipped:     ${d.skippedRecords}`,
    `Malformed files:     ${d.skippedMalformedFiles}`,
    `Oversized files:     ${d.oversizedFiles}`,
    `Unreadable files:    ${d.unreadableFiles}`,
    `Skipped folders:     ${d.skippedFolders}`,
    `Unsupported files:   ${d.unsupportedFiles}`,
  ].join('\n');
}
