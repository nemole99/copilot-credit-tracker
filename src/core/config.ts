import * as vscode from 'vscode';

import type { ExtensionConfig } from './types';

export const COPILOT_FILE_LOGGING_SETTING = 'github.copilot.chat.agentDebugLog.fileLogging.enabled';
export const EXTENSION_CONFIG_SECTION = 'copilotCreditTracker';

export function isCopilotFileLoggingEnabled(): boolean {
  return vscode.workspace.getConfiguration().get<boolean>(COPILOT_FILE_LOGGING_SETTING, false);
}

export async function enableCopilotFileLogging(): Promise<void> {
  await vscode.workspace
    .getConfiguration()
    .update(COPILOT_FILE_LOGGING_SETTING, true, vscode.ConfigurationTarget.Global);
}

export function readConfig(): ExtensionConfig {
  const config = vscode.workspace.getConfiguration(EXTENSION_CONFIG_SECTION);
  return {
    dataPath: config.get('dataPath', ''),
    maxFileSizeMb: 200,
    maxScanDepth: 12,
  };
}
