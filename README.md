<p align="center">
  <img src="assets/icon.png" width="88" height="88" alt="Antigravity Swarm Hive icon" />
</p>

<h1 align="center">Antigravity Swarm Hive</h1>

<p align="center">
  <strong>Clean-room, strictly read-only pixel-art honeycomb visualizer for Google Antigravity Swarms and Subagent runs inside Orca.</strong><br/>
  <sub>Zero npm dependencies · Zero build step · Zero network calls · MIT Licensed</sub>
</p>

---

> **Unofficial Community Plugin Notice:** `Antigravity Swarm Hive` is an independent open-source project built for Orca and is not affiliated with, endorsed by, or maintained by Google or Stably AI.

## Features

- **Pixel Honeycomb Stage (`Hive` tab)**
  - Two-tier hexagonal honeycomb layout showing the Command Cell (`coordinator`, `monitor`, `narrator`) and grouped Worker / Thread Bays.
  - Original procedural 16×16 pixel bees with role accessories (golden queen crown, worker goggles, verifier visor, monitor crest) and live state animations (`working`, `waiting`, `done`, `stalled`, `429 quota`, `stopped`, `killed`).
  - Animated pollen particles traveling across active `@mention` channels; hover for live status tooltips or click any bee to inspect its transcript.
- **Swarm + Subagent Dual Detection**
  - Reads local Antigravity `/swarm` state (`members.json`, `board.jsonl`, `plan.json`, `swarm.json`, `view.json`, `frames/`) AND standard `invoke_subagent` runs from local `transcript.jsonl` files across `~/.gemini/*/brain`.
  - Automatically matches the active Orca terminal session (`agents.list`), with a topbar selector to switch across any historical or concurrent run.
- **Overview, Board & File-Edit Hotspots**
  - Thread completion bars, token & step KPI counters, edited-file hotspots with 1-click path copy, and lazy-loaded progress screenshot frames.
  - Filterable, searchable Board feed with clickable `@mention` pills and `#seq` reference jumps.
- **SVG Topology Graph & Time-Travel Replay**
  - Step-by-step replay controls (`Play/Pause`, `Prev/Next`, `1x/2x/4x`, `#seq` scrubber) showing how agent communication evolved over time.
- **Native PNG & Looping GIF89a Export**
  - Built-in zero-dependency GIF89a LZW encoder exports both the animated Hive stage and Graph Replay directly through Orca's native Save As dialog.
- **Live Agent Inspector Drawer**
  - Click any bee, author, or `@mention` to slide open its recent thinking steps, tool calls, model, token breakdown, and edited files.

---

## 中文简介

**Antigravity Swarm Hive** 是一款完全洁净室原创、**纯只读、零外部依赖、零网络请求**的 Orca 侧边栏插件，专为可视化查看本地运行的 Google Antigravity `/swarm` 蜂群与 `invoke_subagent` 多代理会话而设计：

- **像素蜜蜂蜂巢主舞台**：自动按指挥层与 `plan.json` 分工蜂房排布六边形网格，像素蜜蜂根据 `working / waiting / done / stalled / 429 / stopped / killed` 状态呈现振翅、休眠、告警等动画，通信边实时飘动金色花粉粒子；
- **Swarm 与 Subagent 双模式自动识别**：自动匹配 Orca 当前活跃 Antigravity 会话，也支持顶部下拉切换查看任意历史蜂群或子代理会话；
- **消息板 & 概览热点**：支持频道筛选、关键词搜索、`@成员` 点选、`#序号` 跳转、文件修改热点统计与进度截图浏览；
- **拓扑回放与原生导出**：SVG 通信拓扑支持时间轴回放（`1x / 2x / 4x`），内置轻量纯 JS GIF89a 编码器，可直接导出动态 GIF 与高清 PNG；
- **成员实时思考/工具抽屉**：点击任意蜜蜂即可拉出侧滑抽屉，查看最新 `transcript.jsonl` 思考摘要、工具调用记录、Token 与改动文件清单。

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
