export interface UsageRecord {
  chatId: string;
  title: string;
  timestamp: Date;
  model: string;
  tokens: TokenUsage;
  billing?: UsageBilling;
  filePath: string;
  hiddenFromExplorer?: boolean;
  metadataOnly?: boolean;
  titlePriority?: number;
}

export interface TokenUsage {
  input: number;
  cachedInput: number;
  output: number;
  cacheWriteInput: number;
  total: number;
  source: 'recorded' | 'missing';
}

export interface UsageBilling {
  aiCredits: number;
  source: 'copilot-debug-log';
}

export interface CreditCost {
  available: boolean;
  aiCredits: number;
  usd: number;
}

export interface PeriodTotal {
  tokens: number;
  cost: CreditCost;
}

export interface ChatSummary {
  chatId: string;
  title: string;
  model: string;
  timestamp: Date;
  tokens: number;
  cost: CreditCost;
  records: UsageRecord[];
}

export interface ModelSummary {
  model: string;
  sessions: number;
  tokens: number;
  cost: CreditCost;
}

export interface UsageSummary {
  today: PeriodTotal;
  week: PeriodTotal;
  month: PeriodTotal;
  allTime: PeriodTotal;
  chats: ChatSummary[];
  topModels: ModelSummary[];
}

export interface ScanDiagnostics {
  roots: number;
  files: number;
  parsedRecords: number;
  normalizedRecords: number;
  skippedMalformedFiles: number;
  skippedRecords: number;
  scannedFiles: number;
  skippedFolders: number;
  unsupportedFiles: number;
  oversizedFiles: number;
  unreadableFiles: number;
}

export interface ExtensionConfig {
  dataPath: string;
  maxFileSizeMb: number;
  maxScanDepth: number;
}
