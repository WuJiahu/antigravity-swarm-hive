/**
 * Orca trusted-worker entry for Antigravity Swarm Hive.
 *
 * Strictly read-only: discovers local Antigravity Swarm & Subagent sessions,
 * serves bounded JSON snapshots, transcripts, raw views, and validated image
 * frames to the panel via `orca.panels.handle`, matches live Orca Antigravity
 * panes via `agents.list`, and maintains the Orca status bar indicator.
 */
import { readFileSync } from 'node:fs';
import {
  DEFAULT_SCAN_TTL_MS,
  discoverBrainRoots,
  resolveSafeFramePath,
  scanSessions,
} from './scanner.mjs';
import {
  buildSessionSnapshot,
  readMemberTranscript,
  readRawSessionFiles,
} from './parser.mjs';

const STATUS_ITEM_ID = 'hive-status';
const STATUS_POLL_MS = 5000;

let activePollTimer = null;

function hasCap(orca, kind) {
  return Array.isArray(orca?.grantedCapabilities) && orca.grantedCapabilities.includes(kind);
}

/**
 * Orca worker activation entry (must be default export).
 */
export default function activate(orca) {
  const settings = {
    includeSubagents: true,
    showRawTab: false,
    language: 'auto',
    extraBrainDirs: '',
  };

  let settingsLoadPromise = null;
  let disposed = false;
  let lastStatusSig = '';
  let lastContextSig = '';
  let stickyAutoSessionId = null;
  const scanCache = new Map();
  const disposables = [];

  if (activePollTimer) {
    clearInterval(activePollTimer);
    activePollTimer = null;
  }

  function applySettingsPatch(obj) {
    if (!obj || typeof obj !== 'object') return;
    if (typeof obj.includeSubagents === 'boolean') settings.includeSubagents = obj.includeSubagents;
    if (typeof obj.showRawTab === 'boolean') settings.showRawTab = obj.showRawTab;
    if (typeof obj.language === 'string' && ['auto', 'en', 'zh-CN'].includes(obj.language)) {
      settings.language = obj.language;
    }
    if (typeof obj.extraBrainDirs === 'string') settings.extraBrainDirs = obj.extraBrainDirs;
  }

  function ensureSettingsLoaded() {
    if (!settingsLoadPromise) {
      settingsLoadPromise = (async () => {
        if (!hasCap(orca, 'settings:own') || !orca?.settings?.get) return;
        try {
          const loaded = await orca.settings.get();
          applySettingsPatch(loaded);
        } catch {
          // Keep manifest defaults when settings store is unavailable.
        }
      })();
    }
    return settingsLoadPromise;
  }

  async function readSessions(bypassTtl = false) {
    await ensureSettingsLoaded();
    const roots = discoverBrainRoots(settings.extraBrainDirs);
    return scanSessions({
      roots,
      includeSubagents: settings.includeSubagents,
      cache: scanCache,
      ttlMs: bypassTtl ? 0 : DEFAULT_SCAN_TTL_MS,
    });
  }

  async function resolveActiveContext(sessions) {
    const empty = {
      matchedSessionId: null,
      matchedMember: null,
      matchedConversationId: null,
    };
    if (!hasCap(orca, 'agent:read') || !orca?.host?.has?.('agents.list')) {
      return empty;
    }
    let listRes;
    try {
      listRes = await orca.host.call('agents.list');
    } catch {
      return empty;
    }
    const agents = Array.isArray(listRes?.agents) ? listRes.agents : [];
    const candidates = agents.filter((a) => typeof a?.sessionId === 'string' && a.sessionId);
    if (candidates.length === 0) return empty;

    // Prefer Antigravity agents, then working agents, with deterministic tie-breaking.
    candidates.sort((a, b) => {
      const aAgy = a.agent === 'antigravity' ? 2 : 0;
      const bAgy = b.agent === 'antigravity' ? 2 : 0;
      const aWork = a.state === 'working' ? 1 : 0;
      const bWork = b.state === 'working' ? 1 : 0;
      const scoreDiff = bAgy + bWork - (aAgy + aWork);
      if (scoreDiff !== 0) return scoreDiff;
      const aStarted = typeof a.stateStartedAt === 'number' ? a.stateStartedAt : 0;
      const bStarted = typeof b.stateStartedAt === 'number' ? b.stateStartedAt : 0;
      if (bStarted !== aStarted) return bStarted - aStarted;
      return String(a.sessionId).localeCompare(String(b.sessionId));
    });

    const prioritized = [
      ...sessions.filter((s) => s.kind === 'swarm'),
      ...sessions.filter((s) => s.kind !== 'swarm'),
    ];

    for (const agent of candidates) {
      const sid = agent.sessionId;
      for (const s of prioritized) {
        if (s.id === sid) {
          return {
            matchedSessionId: s.id,
            matchedMember: 'coordinator',
            matchedConversationId: sid,
          };
        }
        if (Array.isArray(s.childConversationIds) && s.childConversationIds.includes(sid)) {
          return {
            matchedSessionId: s.id,
            matchedMember: null,
            matchedConversationId: sid,
          };
        }
      }
    }
    return empty;
  }

  function isOrcaSource(session) {
    return typeof session?.sourceLabel === 'string' && session.sourceLabel.startsWith('orca');
  }

  function pickDefaultSession(sessions, matchedId, preferredStickyId = '') {
    if (matchedId) {
      const matched = sessions.find((s) => s.id === matchedId);
      if (matched) {
        stickyAutoSessionId = matched.id;
        return matched;
      }
    }

    // Keep auto mode sticky to the currently viewed session when no focused workspace
    // session matched, avoiding constant jumps between concurrent background swarms.
    const stickCandidateId = preferredStickyId || stickyAutoSessionId;
    if (stickCandidateId) {
      const sticky = sessions.find((s) => s.id === stickCandidateId);
      if (sticky) {
        stickyAutoSessionId = sticky.id;
        return sticky;
      }
    }

    const picked =
      sessions.find((s) => s.kind === 'swarm' && s.active && isOrcaSource(s)) ||
      sessions.find((s) => s.kind === 'swarm' && s.active) ||
      sessions.find((s) => s.kind === 'swarm' && isOrcaSource(s)) ||
      sessions.find((s) => s.kind === 'swarm') ||
      sessions.find((s) => s.active) ||
      sessions[0] ||
      null;
    stickyAutoSessionId = picked?.id || null;
    return picked;
  }

  function findSession(sessions, input) {
    const targetId = String(input?.sessionId || input?.conversationId || '').trim();
    if (!targetId) return sessions[0] || null;
    const sourceLabel = typeof input?.sourceLabel === 'string' ? input.sourceLabel : '';
    if (sourceLabel) {
      const exact = sessions.find((s) => s.id === targetId && s.sourceLabel === sourceLabel);
      if (exact) return exact;
    }
    return sessions.find((s) => s.id === targetId) || null;
  }

  function safePanelSettings() {
    return {
      includeSubagents: settings.includeSubagents,
      showRawTab: settings.showRawTab,
      language: settings.language,
    };
  }

  async function refreshStatusBar(pushContext = false) {
    if (disposed) return;
    const sessions = await readSessions(false);
    const ctx = await resolveActiveContext(sessions);

    if (pushContext && orca?.panels?.post) {
      const sig = `${ctx.matchedSessionId || ''}|${ctx.matchedConversationId || ''}|${sessions.length}`;
      if (sig !== lastContextSig) {
        lastContextSig = sig;
        try {
          orca.panels.post('hive.context', {
            ...ctx,
            sessionCount: sessions.length,
          });
        } catch {
          // Ignore when no panel is open.
        }
      }
    }

    if (!orca?.host?.has?.('statusBar.update')) return;

    const target = pickDefaultSession(sessions, ctx.matchedSessionId);

    let text = 'Hive';
    let tone = 'neutral';
    let tooltip = 'Antigravity Swarm Hive: no local sessions detected';

    if (target) {
      const snap = buildSessionSnapshot(target);
      const st = snap?.stats || {};
      const alerts = snap?.alerts || [];
      const hasDanger = alerts.some((a) => a.level === 'danger');
      if (hasDanger) {
        tone = 'danger';
        text = `Hive · ${alerts.length}!`;
      } else if (alerts.length > 0) {
        tone = 'warning';
        text = `Hive · ${alerts.length}!`;
      } else if ((st.working || 0) > 0) {
        tone = 'accent';
        text = `Hive · ${st.working}/${st.total}`;
      } else {
        tone = 'neutral';
        text = `Hive (${sessions.length})`;
      }
      tooltip = `${snap?.meta?.title || target.title} (${target.kind}) — ${st.working || 0} working, ${st.waiting || 0} waiting, ${st.done || 0} done`;
    }

    const sig = `${text}|${tone}|${tooltip}`;
    if (sig === lastStatusSig) return;
    lastStatusSig = sig;

    try {
      await orca.host.call('statusBar.update', {
        id: STATUS_ITEM_ID,
        text,
        tone,
        tooltip,
      });
    } catch {
      // Ignore host status-bar rejection in headless/minimal environments.
    }
  }

  // ---------- Panel RPC Handlers ----------

  if (orca?.panels?.handle) {
    disposables.push(
      orca.panels.handle('hive.list', async () => {
        const sessions = await readSessions(true);
        const ctx = await resolveActiveContext(sessions);
        return {
          sessions: sessions.map((s) => ({
            id: s.id,
            kind: s.kind,
            title: s.title,
            sourceLabel: s.sourceLabel,
            createdAt: s.createdAt,
            updatedAt: s.updatedAt,
            memberCount: s.memberCount,
            active: s.active,
            childConversationIds: s.childConversationIds,
          })),
          ...ctx,
          settings: safePanelSettings(),
        };
      }),

      orca.panels.handle('hive.snapshot', async (input) => {
        const sessions = await readSessions(false);
        const ctx = await resolveActiveContext(sessions);
        const requested = input && typeof input === 'object' ? input : {};
        const preferredStickyId =
          typeof requested.currentSessionId === 'string' ? requested.currentSessionId.trim() : '';
        const target =
          requested.sessionId || requested.conversationId
            ? findSession(sessions, requested)
            : pickDefaultSession(sessions, ctx.matchedSessionId, preferredStickyId);

        if (!target) {
          return {
            ok: false,
            error: 'no_sessions',
            ...ctx,
            settings: safePanelSettings(),
          };
        }

        const snapshot = buildSessionSnapshot(target);
        return {
          ok: true,
          session: {
            id: target.id,
            kind: target.kind,
            title: target.title,
            sourceLabel: target.sourceLabel,
            updatedAt: target.updatedAt,
            memberCount: target.memberCount,
            active: target.active,
          },
          snapshot,
          ...ctx,
          settings: safePanelSettings(),
        };
      }),

      orca.panels.handle('hive.transcript', async (input) => {
        const sessions = await readSessions(false);
        const params = input && typeof input === 'object' ? input : {};
        const target = findSession(sessions, params);
        if (!target) {
          return { ok: false, error: 'session_not_found', entries: [] };
        }
        const cid = String(params.conversationId || target.id).trim();
        const limit =
          typeof params.limit === 'number' && params.limit > 0
            ? Math.min(50, Math.floor(params.limit))
            : 25;
        return readMemberTranscript(target.brainRoot, cid, limit);
      }),

      orca.panels.handle('hive.frame', async (input) => {
        const sessions = await readSessions(false);
        const params = input && typeof input === 'object' ? input : {};
        const target = findSession(sessions, params);
        if (!target) {
          return { ok: false, error: 'session_not_found' };
        }
        const resolved = resolveSafeFramePath(target, String(params.path || ''));
        if (!resolved.ok) {
          return { ok: false, error: resolved.error };
        }
        try {
          const bytes = readFileSync(resolved.filePath);
          return {
            ok: true,
            mimeType: resolved.mimeType,
            dataUrl: `data:${resolved.mimeType};base64,${bytes.toString('base64')}`,
          };
        } catch {
          return { ok: false, error: 'read_failed' };
        }
      }),

      orca.panels.handle('hive.raw', async (input) => {
        await ensureSettingsLoaded();
        if (!settings.showRawTab) {
          return { ok: false, error: 'raw_tab_disabled', files: {} };
        }
        const sessions = await readSessions(false);
        const target = findSession(sessions, input && typeof input === 'object' ? input : {});
        if (!target) {
          return { ok: false, error: 'session_not_found', files: {} };
        }
        return readRawSessionFiles(target);
      })
    );
  }

  // ---------- Host Commands & Events ----------

  if (orca?.commands?.register) {
    disposables.push(
      orca.commands.register('hive.status', async () => {
        const sessions = await readSessions(true);
        const ctx = await resolveActiveContext(sessions);
        if (sessions.length === 0) {
          return 'Antigravity Swarm Hive: no local swarm or subagent sessions found.';
        }
        const focus = pickDefaultSession(sessions, ctx.matchedSessionId);
        const snap = buildSessionSnapshot(focus);
        const st = snap.stats;
        const lines = [
          `Antigravity Swarm Hive — ${sessions.length} session(s) detected`,
          `Focused: ${snap.meta.title} [${focus.kind}] (${focus.sourceLabel})`,
          `Members: ${st.total} total (${st.working} working, ${st.waiting} waiting, ${st.done} done, ${st.stalled + st.quota} alerts)`,
          `Board messages: ${st.messageCount}`,
        ];
        if (snap.alerts.length > 0) {
          lines.push(`Alerts: ${snap.alerts.map((a) => a.message).join(' | ')}`);
        }
        return lines.join('\n');
      })
    );
  }

  if (orca?.events?.on) {
    disposables.push(
      orca.events.on('agent.status.changed', () => {
        void refreshStatusBar(true);
      }),
      orca.events.on('workspace.changed', () => {
        scanCache.clear();
        void refreshStatusBar(true);
      })
    );
  }

  if (hasCap(orca, 'settings:own') && orca?.settings?.onDidChange) {
    disposables.push(
      orca.settings.onDidChange((changed) => {
        applySettingsPatch(changed);
        scanCache.clear();
        if (orca?.panels?.post) {
          try {
            orca.panels.post('hive.settings', safePanelSettings());
          } catch {
            // ignore
          }
        }
        void refreshStatusBar(false);
      })
    );
  }

  // Initial background status bar refresh & polling loop.
  void refreshStatusBar(false);
  activePollTimer = setInterval(() => {
    void refreshStatusBar(true);
  }, STATUS_POLL_MS);

  // Clean disposal reference for deactivate().
  activate._cleanup = () => {
    disposed = true;
    if (activePollTimer) {
      clearInterval(activePollTimer);
      activePollTimer = null;
    }
    while (disposables.length > 0) {
      const d = disposables.pop();
      try {
        d?.dispose?.();
      } catch {
        // ignore
      }
    }
    scanCache.clear();
  };
}

export async function deactivate() {
  if (typeof activate._cleanup === 'function') {
    activate._cleanup();
    activate._cleanup = null;
  }
}
