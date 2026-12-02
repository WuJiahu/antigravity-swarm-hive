<p align="center">
  <img src="assets/icon.png" width="88" height="88" alt="Antigravity Swarm Hive icon" />
</p>

<h1 align="center">Antigravity Swarm Hive</h1>

<p align="center">
  <a href="./README.md">简体中文</a> &nbsp;|&nbsp; <strong>English</strong>
</p>

<p align="center">
  <strong>Clean-room, strictly read-only pixel-art honeycomb visualizer for Google Antigravity Swarms and Subagent runs inside Orca.</strong><br/>
  <sub>Zero npm dependencies · Zero build step · Zero network calls · MIT Licensed</sub>
</p>

<p align="center">
  <img src="assets/cover.png" width="800" alt="Antigravity Swarm Hive pixel honeycomb cover" />
</p>

---

> **Unofficial Community Plugin Notice:** `Antigravity Swarm Hive` is an independent open-source project built for Orca and is not affiliated with, endorsed by, or maintained by Google or Stably AI.

## Screenshots

### Overview & Members Roster
Live compact honeycomb strip on top alongside thread progress bars, step/post/token counters, and edited-file hotspots; switch to the `Members` tab for a role-grouped roster featuring `20×16` procedural pixel-bee portraits.

<p align="center">
  <img src="assets/shot-hive.png" width="900" alt="Antigravity Swarm Hive Overview and Members dual-pane screenshot" />
</p>

### Searchable Board & Graph Time-Travel Replay
Filterable message feed by channel (`plan / progress / review / done / handoff`), member, or keyword with clickable `@mention` and `#seq` jumps, paired with an interactive SVG topology graph, replay scrubber, and native PNG / GIF89a export.

<p align="center">
  <img src="assets/shot-graph.png" width="900" alt="Antigravity Swarm Hive Board and Graph Time-Travel Replay screenshot" />
</p>

---

## Installation

Built for developers using **Orca** with a **Google AI subscription (Antigravity CLI)** to run `/swarm` multi-agent runs or `invoke_subagent` workflows.

### Option 1: Orca Community Store (Recommended)
Listed in [stablyai/orca-community-plugins](https://github.com/stablyai/orca-community-plugins) — search for **`Antigravity Swarm Hive`** (`wujiahu.antigravity-swarm-hive`) directly in Orca's Plugin Store.

### Option 2: Orca CLI

```bash
orca plugin install wujiahu.antigravity-swarm-hive
```

Or install directly from this GitHub repository:

```bash
orca plugin install https://github.com/WuJiahu/antigravity-swarm-hive
```

---

## Features

- **4+1 Multi-View Workspace & Instant Locale Toggle**
  - Navigate across `Overview` (KPIs + compact live Hive strip), `Board` (searchable message feed), `Members` (pixel-bee roster), `Graph` (SVG topology + replay), and `Hive` (full hexagonal honeycomb stage), plus an optional read-only `Raw` tab and a topbar `EN / 中` toggle.
- **Original 20×16 Pixel Bees & Live Animations**
  - Procedural pixel-art bees with distinct role accessories (golden queen crown for `coordinator`, crest for `monitor`, goggles for `worker`, visor for `verifier`) and live state animations (`working`, `waiting`, `done`, `stalled`, `429 quota`, `stopped`, `killed`).
  - Animated golden pollen particles travel along active `@mention` edges.
- **Swarm + Subagent Dual Detection**
  - Reads local Antigravity `/swarm` state (`members.json`, `board.jsonl`, `plan.json`, `swarm.json`, `view.json`, `frames/`) AND standard `invoke_subagent` runs from local `transcript.jsonl` files while filtering background shell noise.
  - Automatically matches the active Orca Antigravity terminal session (`agents.list`), with a topbar selector for historical or concurrent runs.
- **Live Agent Inspector Drawer**
  - Click any bee, author, or `@mention` to slide open its recent thinking steps, tool calls, model, token breakdown, and edited-file hotspots.
- **Zero-Dependency Native PNG & GIF89a Export**
  - Built-in pure-JS GIF89a LZW encoder exports both the animated Hive stage and Graph Replay directly through Orca's native Save As dialog.

---

## Privacy, Security & Declared Capabilities

This plugin is **strictly read-only** and executes **no external network requests**, **no child processes**, and **no dynamic code evaluation**.

| Capability | Purpose |
| --- | --- |
| `agent:read` | Match active Orca Antigravity `sessionId` and listen for `agent.status.changed`. |
| `workspace:read` | Refresh context on `workspace.changed`. |
| `storage:own` | Remember your selected session and panel language toggle. |
| `settings:own` | Read plugin settings (`includeSubagents`, `showRawTab`, `language`, `extraBrainDirs`). |

Local files are read read-only from `~/.gemini/*/brain/` (and optional paths you add in `extraBrainDirs`).

---

## Development & Verification

```bash
orca plugin validate .
orca plugin test .
orca plugin check .
orca plugin dev load .
```

## License

[MIT](./LICENSE) © 2026 WuJiahu
