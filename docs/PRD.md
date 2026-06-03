# PRD: Copilot Credit Tracker — VS Code Extension

## Problem Statement

GitHub Copilot Enterprise users cannot see how many AI Credits they have consumed. The GitHub billing dashboard that normally shows individual usage is not accessible to Enterprise plan members — org admins control billing visibility and individual developers have no self-service view. There is no built-in VS Code UI that shows credit usage, and GitHub's API does not expose per-user consumption data at the granularity needed for day-to-day awareness.

As a result, developers on Copilot Enterprise have no way to know how heavily they are using AI features, which models cost the most, or how their usage tracks across a billing period.

## Solution

A VS Code extension — **Copilot Credit Tracker** — that reads Copilot debug logs written locally to disk by the GitHub Copilot Chat extension and computes AI Credit consumption entirely on-device. No network calls, no GitHub API, no admin access required.

The extension shows:
- A persistent status bar entry with today's AI Credit count and estimated USD cost
- A rich activity bar panel breaking down usage by time period and model
- A one-click setup flow to enable Copilot file logging if it is not already on

## User Stories

1. As a developer on Copilot Enterprise, I want to see how many AI Credits I used today, so that I can understand my daily consumption at a glance without leaving VS Code.
2. As a developer on Copilot Enterprise, I want to see this week's credit usage, so that I can pace myself across the billing cycle.
3. As a developer on Copilot Enterprise, I want to see this month's credit usage, so that I know where I stand relative to my plan's allowance.
4. As a developer on Copilot Enterprise, I want to see all-time credit usage, so that I can understand long-term consumption trends.
5. As a developer, I want to see my usage expressed both in AI Credits and estimated USD, so that I can reason about cost in familiar terms.
6. As a developer, I want to see which AI models I am using and how many credits each one consumes, so that I can make informed decisions about model selection.
7. As a developer, I want to see a per-session breakdown of credit usage, so that I can identify which conversations are the most expensive.
8. As a developer, I want sessions grouped by Today / This Week / This Month / All Time, so that I can navigate my usage history chronologically.
9. As a developer, I want the status bar to update automatically as I use Copilot, so that the displayed figure is always current without manual refreshing.
10. As a developer installing the extension for the first time, I want to be prompted to enable Copilot file logging with a single click, so that I am not blocked by a configuration step I am unaware of.
11. As a developer, I want the extension to work without any configuration, so that I can install it and immediately see data.
12. As a developer, I want to manually refresh usage data on demand, so that I can force a rescan after I know new sessions have completed.
13. As a developer, I want to run a diagnostics command that tells me how many files were scanned and how many records were found, so that I can debug why data might be missing.
14. As a developer, I want to reset and rescan all cached data, so that I can recover from a corrupted or stale cache state.
15. As a developer using VS Code Insiders, I want the extension to find my Copilot logs in the Insiders storage path, so that I do not have to configure anything extra.
16. As a developer on Windows, macOS, or Linux, I want the extension to locate my Copilot logs automatically, so that it works on whichever OS I use.
17. As a developer using a non-standard VS Code storage path, I want to configure an extra scan folder, so that the extension can still find my logs.
18. As an org tech lead distributing the extension to a team, I want to distribute a single `.vsix` file, so that the team can install it without needing Marketplace access.
19. As a developer, I want the extension to not make any network requests, so that it does not introduce security or privacy concerns on corporate machines.
20. As a developer in a restricted workspace, I want the extension to work in limited mode, so that it still shows data even if the custom scan path setting is unavailable.

## Implementation Decisions

### Local log parsing only
No GitHub API calls. All data comes from Copilot debug log files (`.json` / `.jsonl`) written by the GitHub Copilot Chat extension to VS Code's local storage directories. This is the only available data source for Enterprise users.

### Credit calculation
AI Credits are read directly from the `copilotUsageNanoAiu` field in `llm_request` log records:
`aiCredits = copilotUsageNanoAiu / 1_000_000_000`

USD cost is derived at a fixed rate: `1 AI Credit = $0.01 USD`, matching GitHub's published pricing. Only records with `copilotUsageNanoAiu > 0` are counted as billed usage.

### Module architecture
The extension follows a strict layered architecture with no circular dependencies:

- **`core/types`** — shared interfaces only; no runtime logic
- **`core/config`** — reads VS Code settings; thin wrapper around `vscode.workspace.getConfiguration`
- **`core/locator`** — resolves platform-specific VS Code storage root paths (Windows/macOS/Linux, Stable/Insiders)
- **`core/scanner`** — recursively finds `.json` and `.jsonl` files within Copilot-named directories
- **`core/parser`** — reads and parses file content into raw items; detects AI Credit marker before reading full file
- **`core/normalizer`** — converts raw parsed items into `UsageRecord[]`; handles all Copilot log variants (debug log, generated title, chat session title, transcript)
- **`core/aggregator`** — pure function: `UsageRecord[] → UsageSummary`; handles period bucketing and model summary
- **`ui/formatters`** — pure formatting functions for credits, USD, tokens, timestamps
- **`ui/statusBar`** — status bar item lifecycle; renders `⚡ 12.50 credits · $0.13` with rich Markdown tooltip
- **`ui/treeProvider`** — `vscode.TreeDataProvider` implementation; top-level Model Summary node + time-bucketed session tree
- **`watchers/fileWatcher`** — `vscode.FileSystemWatcher` lifecycle manager with 100 ms debounce; triggers full rescan on any change
- **`extension`** — activation entry point; wires all modules together, registers commands and subscriptions

### Tree view structure
```
📊 Model Summary (this month)          ← always top, expanded
├── GPT-4o: 320.10 credits · $3.20
├── Claude Sonnet: 95.40 credits · $0.95
└── GPT-4o Mini: 34.70 credits · $0.35
📅 Today                               ← expanded
├── Refactor auth module · 14:32 · GPT-4o · 8.50 credits · $0.09
└── Fix unit tests · 11:05 · Claude Sonnet · 3.20 credits · $0.03
🕐 This Week                           ← collapsed
📆 This Month                          ← collapsed
🗄 All Time                            ← collapsed
```

### Status bar format
`⚡ 12.50 credits · $0.13` (today only). Rich Markdown tooltip shows all four periods and top 3 models in a table.

### File watching
`vscode.FileSystemWatcher` per discovered Copilot folder. Any create/change/delete event triggers a full rescan (no incremental parsing in v1). Debounced at 100 ms to batch rapid file events.

### Minimum VS Code version
`^1.120.0` — required for `copilotUsageNanoAiu` to appear in debug logs (tied to Copilot usage-based billing rollout).

### Distribution
Private `.vsix` file. Not published to the VS Code Marketplace. Team members install via `Extensions: Install from VSIX`.

### Privacy
No telemetry, no network requests, no data leaves the local machine.

## Testing Decisions

### What makes a good test
Tests should assert on observable outputs of pure functions given controlled inputs. They must not assert on internal implementation details (private methods, internal data structures, file paths). Tests must not require a running VS Code instance — all testable logic must be pure and importable outside the extension host.

### Modules to test and seams

| Module | Seam | What to test |
|--------|------|--------------|
| `core/normalizer` | `normalizeRawItems(items)` | All Copilot log variants produce correct `UsageRecord[]`; records with `copilotUsageNanoAiu = 0` are excluded; title priority resolution; hidden/metadata-only flags |
| `core/aggregator` | `aggregateUsage(records, now)` | Period bucketing (today/week/month/allTime); credit accumulation; model summary (top 3, sessions count); empty records produce zero totals; time boundaries (same-day, week rollover, month rollover) |
| `core/parser` | `parseJsonlContent(content, filePath)` | Valid JSONL; malformed lines counted; empty lines skipped; different JSON container shapes |
| `ui/formatters` | All exported functions | Credits formatting (0, fractional, large); USD formatting (0, sub-dollar, over-dollar); token formatting (k, M suffixes); timestamp formatting |
| `ui/treeProvider` | `getChildren(element)` / `getTreeItem(element)` | Root returns Model Summary node first; buckets only appear when non-empty; Today bucket is expanded; chat leaf nodes render correct description |

### Prior art
The sample extension (`copilot-usage-extension`) provides 11 Vitest test files covering the same seams using the same stack (Vitest + Node environment, no VS Code mocks needed for pure functions). These serve as direct prior art for test patterns and fixture shapes.

## Out of Scope

- **GitHub API integration** — no REST or GraphQL calls; all data is local
- **Multi-user / team aggregation** — tracks only the current developer's local usage
- **Budget / quota tracking** — no comparison against a configured credit limit
- **Export to CSV / JSON** — may be added in a later version based on team feedback
- **Copy summary to clipboard** — deferred to v2
- **Incremental JSONL parsing** (log tailing) — v1 does full rescan on file change events; incremental append optimization is a future enhancement
- **Publishing to VS Code Marketplace** — private VSIX distribution only
- **Remote SSH / WSL support** — extension runs as `ui` kind; remote log files may not be accessible in all configurations
- **Virtual workspaces** — explicitly unsupported; extension reads local disk

## Further Notes

- The Copilot debug log setting (`github.copilot.chat.agentDebugLog.fileLogging.enabled`) must be enabled by each developer. The extension detects when it is off and offers a one-click enable button. Without this setting, no log files are written and the extension shows nothing.
- The cost estimate (`1 credit = $0.01`) is an approximation based on GitHub's published individual plan pricing. Enterprise plan pricing may differ in practice; the figure should be treated as an estimate, not an invoice.
- The extension's `extensionKind: ["ui"]` declaration means it runs on the client side and reads local files. This is correct and intentional — Copilot logs are written to the local machine's VS Code storage, not the remote.
