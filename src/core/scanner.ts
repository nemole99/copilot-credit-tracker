import { readdir, stat } from 'node:fs/promises';
import { basename, extname, join, resolve, sep } from 'node:path';

export interface FileScanOptions {
  maxFileSizeBytes: number;
  maxDepth: number;
}

export interface FileScanResult {
  files: string[];
  watchFolders: string[];
  scannedFiles: number;
  skippedFolders: number;
  unsupportedFiles: number;
  oversizedFiles: number;
  unreadableFiles: number;
}

const SUPPORTED_EXTENSIONS = new Set(['.json', '.jsonl']);

const COPILOT_FOLDER_NAMES = new Set([
  'github.copilot-chat',
  'debug-logs',
  'transcripts',
  'chatsessions',
  'emptywindowchatsessions',
]);

const IGNORED_FILE_NAMES = new Set([
  'settingembeddings.json',
  'commandembeddings.json',
]);

export async function scanUsageFiles(roots: string[], options: FileScanOptions): Promise<FileScanResult> {
  const files: string[] = [];
  const watchFolders = new Set<string>();
  let scannedFiles = 0;
  let skippedFolders = 0;
  let unsupportedFiles = 0;
  let oversizedFiles = 0;
  let unreadableFiles = 0;

  async function scanFolder(folder: string, depth: number, insideCopilotFolder: boolean): Promise<void> {
    if (depth > options.maxDepth) {
      skippedFolders += 1;
      return;
    }

    let entries;
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch {
      unreadableFiles += 1;
      return;
    }

    for (const entry of entries) {
      const path = join(folder, entry.name);

      if (entry.isDirectory()) {
        const isCopilot = COPILOT_FOLDER_NAMES.has(entry.name.toLowerCase());
        if (isCopilot) {
          watchFolders.add(path);
        }
        await scanFolder(path, depth + 1, insideCopilotFolder || isCopilot);
        continue;
      }

      if (!entry.isFile()) continue;
      if (!insideCopilotFolder) continue;
      if (IGNORED_FILE_NAMES.has(entry.name.toLowerCase())) continue;

      if (!SUPPORTED_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
        unsupportedFiles += 1;
        continue;
      }

      let fileStat;
      try {
        fileStat = await stat(path);
      } catch {
        unreadableFiles += 1;
        continue;
      }

      if (fileStat.size > options.maxFileSizeBytes) {
        oversizedFiles += 1;
        continue;
      }

      scannedFiles += 1;
      files.push(path);
    }
  }

  for (const root of uniqueResolved(roots)) {
    await scanFolder(root, 0, pathContainsCopilotFolder(root));
  }

  return {
    files,
    watchFolders: Array.from(watchFolders),
    scannedFiles,
    skippedFolders,
    unsupportedFiles,
    oversizedFiles,
    unreadableFiles,
  };
}

function uniqueResolved(paths: string[]): string[] {
  return [...new Set(paths.map((p) => resolve(p)))];
}

export function isSameOrInsidePath(path: string, root: string): boolean {
  const resolvedPath = resolve(path).toLowerCase();
  const resolvedRoot = resolve(root).toLowerCase();
  const rootPrefix = resolvedRoot.endsWith(sep) ? resolvedRoot : `${resolvedRoot}${sep}`;
  return resolvedPath === resolvedRoot || resolvedPath.startsWith(rootPrefix);
}

export function pathContainsCopilotFolder(path: string): boolean {
  return resolve(path)
    .split(/[\\/]+/)
    .some((segment) => COPILOT_FOLDER_NAMES.has(segment.toLowerCase()));
}

export function isIgnoredFile(filePath: string): boolean {
  return IGNORED_FILE_NAMES.has(basename(filePath).toLowerCase());
}
