import { access } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export async function locateCopilotDataPaths(extraPath: string): Promise<string[]> {
  const home = homedir();
  const appData = process.env.APPDATA ?? join(home, 'AppData', 'Roaming');

  const candidates = [
    // Windows — VS Code Stable
    join(appData, 'Code', 'User', 'globalStorage'),
    join(appData, 'Code', 'User', 'workspaceStorage'),
    // Windows — VS Code Insiders
    join(appData, 'Code - Insiders', 'User', 'globalStorage'),
    join(appData, 'Code - Insiders', 'User', 'workspaceStorage'),
    // Linux — VS Code Stable
    join(home, '.config', 'Code', 'User', 'globalStorage'),
    join(home, '.config', 'Code', 'User', 'workspaceStorage'),
    // Linux — VS Code Insiders
    join(home, '.config', 'Code - Insiders', 'User', 'globalStorage'),
    join(home, '.config', 'Code - Insiders', 'User', 'workspaceStorage'),
    // macOS — VS Code Stable
    join(home, 'Library', 'Application Support', 'Code', 'User', 'globalStorage'),
    join(home, 'Library', 'Application Support', 'Code', 'User', 'workspaceStorage'),
    // macOS — VS Code Insiders
    join(home, 'Library', 'Application Support', 'Code - Insiders', 'User', 'globalStorage'),
    join(home, 'Library', 'Application Support', 'Code - Insiders', 'User', 'workspaceStorage'),
  ];

  const trimmedExtra = extraPath.trim();
  if (trimmedExtra) {
    candidates.unshift(trimmedExtra);
  }

  const existing: string[] = [];
  for (const candidate of [...new Set(candidates)]) {
    try {
      await access(candidate);
      existing.push(candidate);
    } catch {
      // path doesn't exist — skip
    }
  }

  return existing;
}
