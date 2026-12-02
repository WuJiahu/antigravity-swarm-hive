<p align="center">
  <img src="assets/icon.png" width="88" height="88" alt="Antigravity Swarm Hive 图标" />
</p>

<h1 align="center">Antigravity Swarm Hive</h1>

<p align="center">
  <strong>简体中文</strong> &nbsp;|&nbsp; <a href="./README.en.md">English</a>
</p>

<p align="center">
  <strong>面向 Orca 的洁净室原创、纯只读 Google Antigravity Swarm 与 Subagent 像素蜂巢可视化插件。</strong><br/>
  <sub>零 npm 依赖 · 零构建步骤 · 零网络请求 · MIT 开源协议</sub>
</p>

<p align="center">
  <img src="assets/cover.png" width="800" alt="Antigravity Swarm Hive 像素蜂巢封面" />
</p>

---

> **非官方社区插件声明：** `Antigravity Swarm Hive` 是面向 Orca 生态打造的独立开源社区插件，与 Google 或 Stably AI 无隶属、资助或官方背书关系。

## 界面预览

### 概览（Overview）与成员名册（Members）
顶部实时紧凑蜂巢条直观呈现所有成员协作状态；下方展示任务线程完成进度、步数/发文/Token 核心指标与文件热点；切换至 `Members` 标签页可查看按指挥与执行分区的 `20×16` 原创像素蜜蜂名册卡片。

<p align="center">
  <img src="assets/shot-hive.png" width="900" alt="Antigravity Swarm Hive 概览与成员名册双栏界面截图" />
</p>

### 协作消息板（Board）与拓扑回放（Graph）
支持按频道（`plan / progress / review / done / handoff`）、成员与关键词搜索的消息板，支持点击 `@成员` 与 `#序号` 跳转；右侧交互式 SVG 通信拓扑支持时间轴单步与倍速回放，并可直接导出 PNG 与循环 GIF89a 动图。

<p align="center">
  <img src="assets/shot-graph.png" width="900" alt="Antigravity Swarm Hive 协作消息板与拓扑时间回放截图" />
</p>

---

## 快速安装

适合在 **Orca** 中搭配 **Google AI 订阅（Antigravity CLI）** 运行 `/swarm` 蜂群协作或 `invoke_subagent` 多代理任务的开发者。

### 方式一：Orca 插件商店安装（推荐）
已正式收录于 [stablyai/orca-community-plugins](https://github.com/stablyai/orca-community-plugins)，在 Orca 插件商店中搜索 **`Antigravity Swarm Hive`**（插件 ID：`wujiahu.antigravity-swarm-hive`）即可一键安装。

### 方式二：Orca CLI 命令行安装

```bash
orca plugin install wujiahu.antigravity-swarm-hive
```

或直接从本 GitHub 仓库安装：

```bash
orca plugin install https://github.com/WuJiahu/antigravity-swarm-hive
```

---

## 核心特性

- **4+1 多视图导航与实时语言切换**
  - 内置 `Overview`（概览 + 紧凑实时蜂巢）、`Board`（协作消息板）、`Members`（像素蜜蜂成员名册）、`Graph`（SVG 拓扑与时间轴回放）与 `Hive`（完整六边形像素蜂巢主舞台）。
  - 可在插件设置中按需开启只读 `Raw` 视图，也支持顶栏 `EN / 中` 按钮一键切换中英文界面。
- **原创 20×16 像素蜜蜂与状态动画**
  - 按角色区分蜂王皇冠（`coordinator`）、巡检冠饰（`monitor`）、工蜂护目镜（`worker`）与质检面罩（`verifier`）配饰。
  - 根据 `working`、`waiting`、`done`、`stalled`、`429 quota`、`stopped`、`killed` 状态呈现振翅、休眠与告警效果，并在活跃 `@mention` 通信通道上实时飘动金色花粉粒子。
- **Swarm + Subagent 双模式自动识别**
  - 只读解析本地 Antigravity `/swarm` 数据（`members.json`、`board.jsonl`、`plan.json`、`swarm.json`、`view.json`、`frames/`）以及 `invoke_subagent` 生成的 `transcript.jsonl`。
  - 自动匹配 Orca 当前活跃 Antigravity 终端会话，同时自动过滤后台 shell 噪音，支持通过顶部下拉菜单切换历史或并发会话。
- **实时思考与工具调用抽屉（Inspector）**
  - 点击任意蜜蜂头像、消息作者或 `@mention` 标签，即可滑出侧边详情抽屉，查看最新思考摘要、工具调用记录、使用模型、Token 消耗及改动文件热点。
- **零依赖原生 PNG 与 GIF89a 导出**
  - 内置纯 JS 零依赖 GIF89a LZW 编码器，可直接通过 Orca 原生保存对话框导出动态蜂巢动画或拓扑回放动图与高清 PNG。

---

## 隐私、安全与声明权限

本插件**严格只读**，不发起**任何外部网络请求**、不派生**任何子进程**、不执行**任何动态代码求值**。

| 声明权限 | 用途说明 |
| --- | --- |
| `agent:read` | 自动匹配当前活跃的 Orca Antigravity `sessionId`，并监听 `agent.status.changed` 事件。 |
| `workspace:read` | 在切换工作区（`workspace.changed`）时自动刷新面板上下文。 |
| `storage:own` | 保存当前选中的会话与面板语言偏好。 |
| `settings:own` | 读取插件配置（`includeSubagents`、`showRawTab`、`language`、`extraBrainDirs`）。 |

所有本地数据均以只读方式扫描自 `~/.gemini/*/brain/`（以及你在 `extraBrainDirs` 中可选添加的目录）。

---

## 本地开发与验证

```bash
orca plugin validate .
orca plugin test .
orca plugin check .
orca plugin dev load .
```

## 开源协议

[MIT](./LICENSE) © 2026 WuJiahu
