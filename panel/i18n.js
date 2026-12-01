/**
 * Bilingual UI dictionary (English / Simplified Chinese) for Antigravity Swarm Hive.
 */
(() => {
  'use strict';

  const GLOBAL = (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!GLOBAL.SwarmHive) GLOBAL.SwarmHive = {};

  const DICT = {
    en: {
      appTitle: 'Swarm Hive',
      autoSession: 'Auto · Follow Orca',
      noSessions: 'No local Antigravity Swarm or Subagent runs yet.',
      noSessionsHint: 'Start a /swarm or subagent conversation in Antigravity (agy) and this honeycomb updates live.',
      kindSwarm: 'Swarm',
      kindSubagent: 'Subagent',
      tabHive: 'Hive',
      tabOverview: 'Overview',
      tabBoard: 'Board',
      tabGraph: 'Graph',
      tabRaw: 'Raw',
      commandTier: 'Command Cell',
      workforceTier: 'Honeycomb Bays',
      alertsBannerPrefix: 'Alerts',
      statWorking: 'Working',
      statWaiting: 'Waiting',
      statDone: 'Done',
      statMessages: 'Posts',
      statTokens: 'Tokens',
      state_working: 'Working',
      state_waiting: 'Waiting',
      state_done: 'Done',
      state_stalled: 'Stalled',
      state_quota: '429 Quota',
      state_stopped: 'Stopped',
      state_killed: 'Retired',
      btnRefresh: 'Refresh',
      btnExportPng: 'PNG',
      btnExportGif: 'GIF',
      exportingGif: 'Encoding GIF...',
      exportedOk: 'Saved!',
      exportCancelled: 'Cancelled',
      exportFailed: 'Export failed',
      hintClickBee: 'Click any bee to highlight links and inspect its live transcript',
      goalCardTitle: 'Mission & Threads',
      narratorNote: 'Summary Note',
      editedFilesTitle: 'Edited Files',
      noEditedFiles: 'No file edits recorded in recent transcripts.',
      framesTitle: 'Progress Frames',
      copiedPath: 'Copied path',
      filterAll: 'All',
      filterPlaceholder: 'Search board messages, @mentions, #seq...',
      followTail: 'Follow',
      jumpLatest: 'Latest',
      noMessages: 'No messages on the board yet.',
      truncatedNote: 'Showing latest messages (earlier {n} omitted for IPC budget).',
      replayPlay: 'Play',
      replayPause: 'Pause',
      replayPrev: 'Prev',
      replayNext: 'Next',
      replayLive: 'Live',
      replayCursor: 'Replay #{seq} / #{max}',
      inspectorTitle: 'Agent Inspector',
      inspectorClose: 'Close',
      inspectorRole: 'Role',
      inspectorModel: 'Model',
      inspectorWorkspace: 'Workspace',
      inspectorTokens: 'Tokens (in / cache / out)',
      inspectorTask: 'Assigned Task',
      inspectorFiles: 'Edited Files',
      inspectorTimeline: 'Recent Thinking & Tools',
      inspectorEmpty: 'No transcript steps recorded yet.',
      inspectorLoading: 'Loading transcript...',
      rawDisabled: 'Raw inspector is disabled in plugin settings.',
      rawEmpty: 'No raw files available for this session.',
      loading: 'Scanning local brain directories...',
      autoMatchedTag: 'Live Match',
    },
    'zh-CN': {
      appTitle: '蜂群蜂巢',
      autoSession: '自动跟随 Orca 会话',
      noSessions: '暂未检测到本机 Antigravity 蜂群或子代理记录。',
      noSessionsHint: '在 Antigravity (agy) 中发起 /swarm 或 subagent 任务后，蜂巢面板会自动实时刷新。',
      kindSwarm: '蜂群',
      kindSubagent: '子代理',
      tabHive: '蜂巢',
      tabOverview: '概览',
      tabBoard: '消息板',
      tabGraph: '拓扑回放',
      tabRaw: '原始数据',
      commandTier: '指挥蜂房',
      workforceTier: '分工蜂房区',
      alertsBannerPrefix: '异常告警',
      statWorking: '工作中',
      statWaiting: '待命',
      statDone: '已完成',
      statMessages: '消息',
      statTokens: 'Tokens',
      state_working: '工作中',
      state_waiting: '待命中',
      state_done: '已完成',
      state_stalled: '疑似卡滞',
      state_quota: '429 限额',
      state_stopped: '已休眠',
      state_killed: '已结束',
      btnRefresh: '刷新',
      btnExportPng: 'PNG',
      btnExportGif: 'GIF',
      exportingGif: '正在编码 GIF...',
      exportedOk: '已导出！',
      exportCancelled: '已取消',
      exportFailed: '导出失败',
      hintClickBee: '点击任意像素蜜蜂可高亮通信连线并展开实时思考/工具抽屉',
      goalCardTitle: '目标与线程分工',
      narratorNote: '摘要附注',
      editedFilesTitle: '修改过的文件热点',
      noEditedFiles: '近期日志中暂未记录文件修改。',
      framesTitle: '进度截图帧',
      copiedPath: '已复制路径',
      filterAll: '全部',
      filterPlaceholder: '搜索消息正文、@成员、#序号...',
      followTail: '跟随末尾',
      jumpLatest: '跳到最新',
      noMessages: '消息板暂无内容。',
      truncatedNote: '为控制通信体积，已省略最早的 {n} 条消息。',
      replayPlay: '播放',
      replayPause: '暂停',
      replayPrev: '上一步',
      replayNext: '下一步',
      replayLive: '实时',
      replayCursor: '回放 #{seq} / #{max}',
      inspectorTitle: '成员实时详情',
      inspectorClose: '关闭',
      inspectorRole: '角色',
      inspectorModel: '模型',
      inspectorWorkspace: '工作区模式',
      inspectorTokens: 'Token (输入 / 缓存 / 输出)',
      inspectorTask: '分派任务',
      inspectorFiles: '改动文件',
      inspectorTimeline: '最近思考与工具调用',
      inspectorEmpty: '暂无思考或工具调用记录。',
      inspectorLoading: '正在读取记录...',
      rawDisabled: '插件设置中已关闭原始数据页签。',
      rawEmpty: '该会话没有可展示的原始文件。',
      loading: '正在扫描本机 Antigravity 会话...',
      autoMatchedTag: '当前关联',
    },
  };

  function resolveLocale(pref) {
    if (pref === 'en' || pref === 'zh-CN') return pref;
    const raw = String(GLOBAL.orca?.locale || GLOBAL.navigator?.language || 'en').toLowerCase();
    return raw.startsWith('zh') ? 'zh-CN' : 'en';
  }

  function t(lang, key, vars) {
    const pack = DICT[lang] || DICT.en;
    let str = pack[key] || DICT.en[key] || key;
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) {
        str = str.replaceAll(`{${k}}`, String(v));
      }
    }
    return str;
  }

  GLOBAL.SwarmHive.i18n = { DICT, resolveLocale, t };
})();
