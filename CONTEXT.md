# Copilot Credit Tracker — Domain Glossary

This file is the authoritative domain vocabulary for the extension. All code, tests, and documentation should use these terms consistently.

---

## Core Concepts

### AI Credit
The unit of consumption charged by GitHub Copilot Enterprise for LLM requests. One AI Credit ≈ $0.01 USD. Credits are a floating-point quantity (e.g. `2.204445 credits`). Exposed in debug logs as the `copilotUsageNanoAiu` integer field, where 1 credit = 1,000,000,000 nano-AIU.

### Nano-AIU (`copilotUsageNanoAiu`)
The raw integer unit recorded in Copilot debug log files. Divide by `1_000_000_000` to obtain AI Credits.

### Debug Log File
A `.jsonl` or `.json` file written locally by the GitHub Copilot Chat VS Code extension when `github.copilot.advanced.debug.useNodeFetcher` (or equivalent file-logging settings) is enabled. Contains one JSON object per line, each representing a Copilot internal event.

### `llm_request` Record
A debug log entry with `"type": "llm_request"`. This is the primary billing record: it carries `attrs.copilotUsageNanoAiu` (credits consumed), token counts, model name, and session ID.

### Metadata Record
A debug log entry that carries only a title or session label — no billing data. Types include `agent_response` (generated title), `user.message` (first user prompt), and chat-session records (custom title set by user). Used to enrich session labels in the tree view.

### Usage Record (`UsageRecord`)
The normalised in-memory representation of a single LLM request or metadata event. Produced by `normalizeRawItems` from a `RawItem`.

### Raw Item (`RawItem`)
A parsed JSON object plus its source `filePath`. Produced by `parseUsageFile`.

### Chat / Session (`ChatSummary`)
An aggregated view of all `UsageRecord`s sharing the same `chatId`. Title is resolved by priority from the best available metadata record. Produced by `aggregateUsage`.

### Chat ID (`chatId`)
A string that groups records belonging to the same Copilot chat session. Sourced from `sid`, `sessionId`, `responseId` fields in debug log entries, or derived from the file name.

### Period Total (`PeriodTotal`)
Aggregated token and credit cost over a time window (today / this week / this month / all time).

### Credit Cost (`CreditCost`)
A trio of `{ available: boolean; aiCredits: number; usd: number }` representing the cost of a single record or period. `available: false` means billing data was absent for that period.

### Model Summary (`ModelSummary`)
Per-model rollup showing total tokens, credit cost, and distinct session count. Used for the "Top Models" tree node. Capped at the top 3 models by token volume.

### Usage Summary (`UsageSummary`)
The full in-memory picture: four `PeriodTotal`s, a sorted `ChatSummary[]`, and `topModels: ModelSummary[]`. Produced by `aggregateUsage` and consumed by the status bar and tree view.

---

## Infrastructure Concepts

### Locator (`locator.ts`)
Resolves the set of root directories to scan for debug log files. Uses platform-specific VS Code data paths (`%APPDATA%`, `~/.config`, `~/Library`) plus any user-configured override path.

### Scanner (`scanner.ts`)
Walks the root directories recursively (up to `maxDepth`) and returns the list of `.jsonl`/`.json` files eligible for parsing. Enforces `maxFileSizeBytes` and skips non-data directories.

### Parser (`parser.ts`)
Reads a single file and produces `RawItem[]`. For `.jsonl` files, each non-empty line is parsed as JSON. For `.json` files, the top-level array (or known container key) is unwrapped. Uses a fast chunk-scan to skip files that do not contain the `"copilotUsageNanoAiu"` marker before reading the whole file.

### Normalizer (`normalizer.ts`)
Converts `RawItem[]` to `UsageRecord[]`. Dispatches on record `type`/`kind` to extract billing data, tokens, timestamps, and titles. Skips records that carry no useful data.

### Aggregator (`aggregator.ts`)
Groups `UsageRecord[]` by `chatId` and time window. Produces `UsageSummary`. Resolves the best available title for each chat session. Builds `topModels`.

### File Watcher (`fileWatcher.ts`)
Watches the scan root directories for file changes and fires a callback to trigger incremental rescans. Manages a set of `vscode.FileSystemWatcher` instances and cleans them up on disposal.

### Status Bar (`statusBar.ts`)
A single VS Code status bar item showing `⚡ {credits} credits · {usd}` for today's usage. States: scanning, ready, setup-needed, failed. Uses a rich Markdown tooltip.

### Tree Provider (`treeProvider.ts`)
Implements `vscode.TreeDataProvider<TreeNode>`. Root nodes: Model Summary group (expanded) + time-bucket nodes (Today expanded, others collapsed). Leaf nodes: model rows and chat rows.

---

## Key Settings

| Setting | Type | Default | Description |
|---|---|---|---|
| `copilotCreditTracker.dataPath` | `string` | `""` | Extra local folder to scan for Copilot usage log files |
| `github.copilot.advanced.debug.useNodeFetcher` | `boolean` | `false` | Enables Copilot debug log file writing (external setting) |

---

## Title Priority

Higher number wins when multiple records compete for the session title.

| Priority | Source |
|---|---|
| 5 | Stored custom title (`chatSession` file, `customTitle` key) |
| 4 | Generated title (`agent_response` record) |
| 2 | First user message (`user.message` record) |
| 1 | Specific `debugName` from `llm_request` |
| 0 | Generic debug name (`panel/editAgent`, empty) |
