# Copilot Credit Tracker

VS Code extension that shows **GitHub Copilot AI Credit** usage on your machine. It reads Copilot debug logs written locally by the Copilot Chat extension — no GitHub API, no admin dashboard, no network calls.

Useful for **Copilot Enterprise** users who cannot see per-user credit usage in GitHub billing.

---

## What you get

| UI | What it shows |
|---|---|
| **Status bar** (bottom-right) | Today: `⚡ 12.50 credits · $0.13`. Hover for today / week / month / all-time and top models. |
| **Activity bar** (circuit-board icon) | **Credit Usage** tree: model summary, then sessions in **Today**, **This Week**, **This Month**, **All Time**. |

Credits come from Copilot log field `copilotUsageNanoAiu`. USD is estimated at **$0.01 per AI Credit** (same rate GitHub publishes).

---

## Requirements

- **VS Code** `1.120.0` or newer (Stable or Insiders)
- **GitHub Copilot Chat** extension installed and used at least once
- **Copilot file logging** enabled (see [First-time setup](#first-time-setup) below)
- **Windows, macOS, or Linux** — logs are found automatically under your VS Code user data folder

The extension does **not** work in virtual workspaces (remote-only, no local disk).

---

## Install for the team (VSIX)

We distribute a private `.vsix`, not the Marketplace.

### Option A — From a built package

1. Get `copilot-credit-tracker-0.1.0.vsix` (or latest build from whoever maintains the extension).
2. In VS Code: **Extensions** view → **⋯** menu → **Install from VSIX…**
3. Select the `.vsix` file.
4. Reload VS Code if prompted.

### Option B — Command line

```powershell
code --install-extension path\to\copilot-credit-tracker-0.1.0.vsix --force
```

Use `code-insiders` instead of `code` if you run Insiders.

### Option C — Build and install locally (developers)

From this folder:

```powershell
cd copilot-credit-tracker
npm install
npm run install:local
```

That compiles, packages `copilot-credit-tracker.vsix`, and installs it into your current `code` CLI.

---

## First-time setup

After install, the extension activates on startup and scans local Copilot logs.

### 1. Enable Copilot file logging

Without this, there is nothing to read. You will see a welcome message in the Credit Usage view.

**Easiest:** open the **Copilot Credit Tracker** activity bar → **Credit Usage** → click **Enable Copilot File Logging**.

**Or:** Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) → **Copilot Credit Tracker: Enable Copilot File Logging**.

**Or:** Settings → search `agentDebugLog.fileLogging` → enable **GitHub Copilot Chat: Agent Debug Log: File Logging: Enabled**  
(setting id: `github.copilot.chat.agentDebugLog.fileLogging.enabled`)

### 2. Use Copilot once

Send at least one chat message so Copilot writes debug logs. The status bar should move from “scanning” to today’s credits within a few seconds (file watcher rescans on log changes).

### 3. Open the views

- **Status bar:** look at the bottom-right for `⚡ … credits · $…`
- **Tree view:** click the **circuit-board** icon in the **Activity Bar** (left) → panel **Credit Usage**

---

## Using the UI

### Status bar

- **Label:** today’s AI Credits and estimated USD.
- **Tooltip:** markdown table with today / this week / this month / all time, plus top models.
- **States:** scanning, ready, setup needed (logging off), or failed (hover for error).

### Credit Usage tree

```
Model Summary (this month)     ← expanded, top 3 models by tokens
├── model-a · credits · $ · N sessions
Today                          ← expanded when there are sessions today
├── Session title · time · model · credits · $
This Week                      ← collapsed
This Month
All Time
```

- Expand a time bucket to see individual chat sessions.
- Hover any row for tokens, credits, cost, and timestamps.
- **Today** shows time only (`14:32`); **This Week** adds date; **This Month** / **All Time** show full date-time.

---

## Commands

Open Command Palette and search **Copilot Credit Tracker**:

| Command | Purpose |
|---|---|
| **Refresh** | Force a full rescan of log folders |
| **Enable Copilot File Logging** | Turn on file logging (global setting) |
| **Show Scan Diagnostics** | Modal with roots scanned, files found, records parsed/skipped |
| **Reset Cached Data** | Invalidate in-flight scan and rescan from disk |

---

## Settings

**File → Preferences → Settings** → search `copilot credit`:

| Setting | Default | Description |
|---|---|---|
| `copilotCreditTracker.dataPath` | *(empty)* | Extra folder to scan (e.g. custom VS Code data path). Ignored in **Restricted Mode** until the workspace is trusted. |

Built-in limits (not exposed in settings UI): max file size 200 MB, scan depth 12.

---

## Develop and debug

### Prerequisites

- Node.js 18+
- VS Code with Extension Development Host support

### Setup

```powershell
cd copilot-credit-tracker
npm install
npm run compile
```

### Run in Extension Development Host

1. Open the `copilot-credit-tracker` folder in VS Code.
2. **Run and Debug** → **Run Extension** (or **F5**).
3. A new **Extension Development Host** window opens with the extension loaded.
4. Enable Copilot file logging and use Copilot in that window to generate logs.

`npm run watch` rebuilds on save while debugging.

### Tests

```powershell
npm test
```

Vitest covers normalizer, aggregator, parser, and formatters (no VS Code host required).

### Package only

```powershell
npm run package
```

Output: `copilot-credit-tracker-0.1.0.vsix` in this directory.

---

## Troubleshooting

| Symptom | What to try |
|---|---|
| Empty tree / “setup needed” | Enable file logging (see above), reload window, use Copilot once, then **Refresh**. |
| Status bar stuck on scanning | Wait a few seconds; run **Show Scan Diagnostics**; check disk access to VS Code user data. |
| Credits always zero | Confirm VS Code ≥ 1.120 and recent Copilot Chat; logs must include `copilotUsageNanoAiu` on `llm_request` lines. |
| Wrong or missing old sessions | **Reset Cached Data**, then **Refresh**. |
| Insiders vs Stable | Extension scans both paths automatically; no extra config unless you use a non-standard data dir → set `dataPath`. |

**Diagnostics** (Command Palette → **Show Scan Diagnostics**) reports roots, file counts, parsed vs skipped records — share that output when reporting issues.

---

## Privacy and security

- All processing is **local**; no telemetry and no outbound requests.
- Only reads Copilot/VS Code log files on disk.
- Intended for **private team distribution** via VSIX.

---

## More detail

- Product spec: [`docs/PRD.md`](docs/PRD.md)
- Domain terms: [`CONTEXT.md`](CONTEXT.md)
