import * as vscode from 'vscode';

import { isSameOrInsidePath, pathContainsCopilotFolder } from '../core/scanner';

const COPILOT_WATCH_GLOB =
  '**/{github.copilot-chat,GitHub.copilot-chat,debug-logs,transcripts,chatSessions,chatsessions,emptyWindowChatSessions,emptywindowchatsessions}/**';
const CUSTOM_PATH_WATCH_GLOB = '**/*.{json,jsonl}';
const DEBOUNCE_MS = 100;

export type FileEvent =
  | { type: 'change'; path: string }
  | { type: 'create'; path: string }
  | { type: 'delete'; path: string };

export class FileWatcherManager {
  private readonly watchersByFolder = new Map<string, vscode.Disposable[]>();
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly pendingChanges = new Set<string>();
  private readonly pendingDeletes = new Set<string>();

  constructor(
    private readonly getCustomDataPath: () => string,
    private readonly onFlush: (changed: string[], deleted: string[]) => void,
    private readonly onNewDirectory: (path: string) => void,
  ) {}

  /** Sync watched folders: add missing ones, remove stale ones. */
  sync(folders: string[]): void {
    const desired = new Set(folders);

    for (const folder of this.watchersByFolder.keys()) {
      if (!desired.has(folder)) this.disposeFolder(folder);
    }

    for (const folder of folders) {
      if (!this.watchersByFolder.has(folder)) {
        this.watchersByFolder.set(folder, this.registerFolder(folder));
      }
    }
  }

  disposeAll(): void {
    for (const folder of this.watchersByFolder.keys()) {
      this.disposeFolder(folder);
    }
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
  }

  private disposeFolder(folder: string): void {
    const disposables = this.watchersByFolder.get(folder);
    if (disposables) {
      for (const d of disposables) d.dispose();
    }
    this.watchersByFolder.delete(folder);
  }

  private registerFolder(folder: string): vscode.Disposable[] {
    const glob = this.isCustomDataFolder(folder) ? CUSTOM_PATH_WATCH_GLOB : COPILOT_WATCH_GLOB;
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(folder), glob),
    );

    return [
      watcher,
      watcher.onDidChange((uri) => this.scheduleChange(uri.fsPath)),
      watcher.onDidCreate((uri) => this.scheduleCreate(uri.fsPath)),
      watcher.onDidDelete((uri) => this.scheduleDelete(uri.fsPath)),
    ];
  }

  private scheduleChange(path: string): void {
    if (!this.isRelevantFile(path)) return;
    this.pendingChanges.add(path);
    this.pendingDeletes.delete(path);
    this.scheduleFlush();
  }

  private scheduleCreate(path: string): void {
    // Check async whether it's a new directory (triggers re-sync)
    void this.handleCreated(path);
  }

  private async handleCreated(path: string): Promise<void> {
    try {
      const { stat } = await import('node:fs/promises');
      const s = await stat(path);
      if (s.isDirectory()) {
        this.onNewDirectory(path);
      } else {
        this.scheduleChange(path);
      }
    } catch {
      // path gone already
    }
  }

  private scheduleDelete(path: string): void {
    this.pendingDeletes.add(path);
    this.pendingChanges.delete(path);
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      const changed = Array.from(this.pendingChanges);
      const deleted = Array.from(this.pendingDeletes);
      this.pendingChanges.clear();
      this.pendingDeletes.clear();
      if (changed.length > 0 || deleted.length > 0) {
        this.onFlush(changed, deleted);
      }
    }, DEBOUNCE_MS);
  }

  private isRelevantFile(path: string): boolean {
    const customPath = this.getCustomDataPath().trim();
    return (
      pathContainsCopilotFolder(path) ||
      (customPath.length > 0 && isSameOrInsidePath(path, customPath))
    );
  }

  private isCustomDataFolder(folder: string): boolean {
    const customPath = this.getCustomDataPath().trim();
    return customPath.length > 0 && isSameOrInsidePath(folder, customPath);
  }
}
