/**
 * Root controller for Antigravity Swarm Hive panel.
 */
(() => {
  'use strict';

  const GLOBAL = (typeof globalThis !== 'undefined' ? globalThis : window);
  const { api, i18n, HiveCanvas, views } = GLOBAL.SwarmHive;
  const { el, clear, request, readStorage, writeStorage, saveAs } = api;

  const STORAGE_SELECTED_KEY = 'selectedSession';
  const STORAGE_LANG_KEY = 'panelLanguage';
  const POLL_MS = 2500;

  const appState = {
    selection: 'auto', // 'auto' | sessionId
    tab: 'overview', // 'overview' | 'board' | 'members' | 'graph' | 'hive' | 'raw'
    langPref: 'auto',
    langOverride: null,
    lang: i18n.resolveLocale('auto'),
    showRawTab: false,
    sessions: [],
    matchedSessionId: null,
    snapshot: null,
    selectedMember: null,
    statusNote: '',
    hiveController: null,
    hiveCanvas: null,
  };

  const root = document.getElementById('app');

  function applyThemeClass(scheme) {
    const next =
      scheme === 'dark' || scheme === 'light'
        ? scheme
        : document.documentElement.classList.contains('light')
          ? 'light'
          : 'dark';
    document.documentElement.dataset.theme = next;
  }

  function updateEffectiveLang() {
    appState.lang = i18n.resolveLocale(appState.langOverride || appState.langPref);
  }

  function tr(key, vars) {
    return i18n.t(appState.lang, key, vars);
  }

  function setStatusFlash(text) {
    appState.statusNote = text;
    const badge = root.querySelector('#hive-flash-badge');
    if (badge) {
      badge.textContent = text;
      badge.style.display = text ? 'inline-flex' : 'none';
    }
    if (text) {
      setTimeout(() => {
        if (appState.statusNote === text) {
          appState.statusNote = '';
          const b = root.querySelector('#hive-flash-badge');
          if (b) b.style.display = 'none';
        }
      }, 2200);
    }
  }

  function openMemberInspector(memberName) {
    appState.selectedMember = memberName;
    appState.hiveController?.setSelected(memberName);
    views.inspector.openInspector(root, {
      snapshot: appState.snapshot,
      memberName,
      lang: appState.lang,
      onClose: () => {},
    });
  }

  function switchTab(nextTab) {
    if (appState.tab === 'graph' && nextTab !== 'graph') {
      views.graph.stopReplayTimer();
    }
    if (appState.tab === 'overview' && nextTab !== 'overview') {
      views.overview.disposeOverview();
    }
    if (appState.tab === 'hive' && nextTab !== 'hive') {
      disposeHiveCanvas();
    }
    appState.tab = nextTab;
    renderTabs();
    renderViewport();
  }

  function ensureShellMounted() {
    if (root.querySelector('.hive-topbar')) return;
    clear(root);

    const selectEl = el('select', { id: 'hive-session-select', className: 'hive-select' });
    selectEl.addEventListener('change', () => {
      appState.selection = selectEl.value || 'auto';
      appState.selectedMember = null;
      void writeStorage(STORAGE_SELECTED_KEY, appState.selection);
      void refreshSnapshot();
    });

    const langBtn = el('button', {
      id: 'hive-lang-btn',
      type: 'button',
      className: 'hive-btn',
      text: 'EN/中',
      onClick: () => {
        appState.langOverride = appState.lang === 'zh-CN' ? 'en' : 'zh-CN';
        updateEffectiveLang();
        void writeStorage(STORAGE_LANG_KEY, appState.langOverride);
        renderAll();
      },
    });

    const refreshBtn = el('button', {
      id: 'hive-refresh-btn',
      type: 'button',
      className: 'hive-btn',
      text: tr('btnRefresh'),
      onClick: () => void refreshAll(true),
    });

    const topbar = el(
      'div',
      { className: 'hive-topbar' },
      el('div', { className: 'hive-topbar-row' }, selectEl, langBtn, refreshBtn),
      el('div', { id: 'hive-meta-strip', className: 'hive-topbar-row', style: 'justify-content:space-between;' })
    );

    const alertsBar = el('div', { id: 'hive-alerts-bar', style: 'display:none;' });
    const tabBar = el('div', { id: 'hive-tab-bar', className: 'hive-tabs' });
    const mainViewport = el('div', { id: 'hive-main', className: 'hive-main' });

    root.appendChild(topbar);
    root.appendChild(alertsBar);
    root.appendChild(tabBar);
    root.appendChild(mainViewport);
  }

  function renderTopMetaAndSelect() {
    const selectEl = root.querySelector('#hive-session-select');
    const metaStrip = root.querySelector('#hive-meta-strip');
    const refreshBtn = root.querySelector('#hive-refresh-btn');
    if (refreshBtn) refreshBtn.textContent = tr('btnRefresh');

    if (selectEl) {
      clear(selectEl);
      const matched = appState.matchedSessionId
        ? appState.sessions.find((s) => s.id === appState.matchedSessionId)
        : null;
      const autoLabel = matched
        ? `${tr('autoSession')} (${matched.title})`
        : tr('autoSession');
      selectEl.appendChild(el('option', { value: 'auto', text: autoLabel }));

      const swarms = appState.sessions.filter((s) => s.kind === 'swarm');
      const subagents = appState.sessions.filter((s) => s.kind === 'subagent');

      const appendGroup = (label, list) => {
        if (list.length === 0) return;
        const grp = el('optgroup', { label });
        for (const s of list) {
          grp.appendChild(
            el('option', {
              value: s.id,
              text: `${s.active ? '● ' : ''}${s.title} (${s.memberCount})`,
            })
          );
        }
        selectEl.appendChild(grp);
      };

      appendGroup(tr('kindSwarm'), swarms);
      appendGroup(tr('kindSubagent'), subagents);
      selectEl.value = appState.sessions.some((s) => s.id === appState.selection)
        ? appState.selection
        : 'auto';
    }

    if (metaStrip) {
      clear(metaStrip);
      const snap = appState.snapshot;
      const left = el('div', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;' });
      if (snap?.meta) {
        left.appendChild(
          el('span', {
            className: `hive-badge kind-${snap.meta.kind}`,
            text: snap.meta.kind === 'swarm' ? tr('kindSwarm') : tr('kindSubagent'),
          })
        );
        if (snap.meta.active) {
          left.appendChild(el('span', { className: 'hive-badge live', text: 'LIVE' }));
        }
        if (appState.matchedSessionId && snap.meta.id === appState.matchedSessionId) {
          left.appendChild(el('span', { className: 'hive-badge', text: tr('autoMatchedTag') }));
        }
        if (snap.meta.sourceLabel) {
          left.appendChild(el('span', { className: 'hive-badge', text: snap.meta.sourceLabel }));
        }
      }
      const right = el('span', {
        id: 'hive-flash-badge',
        className: 'hive-badge live',
        style: appState.statusNote ? '' : 'display:none;',
        text: appState.statusNote,
      });
      metaStrip.appendChild(left);
      metaStrip.appendChild(right);
    }
  }

  function renderAlertsBar() {
    const bar = root.querySelector('#hive-alerts-bar');
    if (!bar) return;
    const alerts = appState.snapshot?.alerts || [];
    if (alerts.length === 0) {
      bar.style.display = 'none';
      clear(bar);
      return;
    }
    const hasDanger = alerts.some((a) => a.level === 'danger');
    bar.className = `hive-alerts${hasDanger ? '' : ' warn'}`;
    bar.style.display = 'flex';
    clear(bar);
    bar.appendChild(el('strong', { text: `${tr('alertsBannerPrefix')}:` }));
    for (const a of alerts) {
      bar.appendChild(
        el('span', {
          className: 'hive-alert-pill',
          text: a.message,
          onClick: () => {
            if (a.member) openMemberInspector(a.member);
          },
        })
      );
    }
  }

  function renderTabs() {
    const bar = root.querySelector('#hive-tab-bar');
    if (!bar) return;
    clear(bar);

    const msgCount = appState.snapshot?.messages?.length ?? 0;
    const memberCount = appState.snapshot?.members?.length ?? 0;

    const defs = [
      { id: 'overview', label: tr('tabOverview') },
      { id: 'board', label: tr('tabBoard'), count: msgCount },
      { id: 'members', label: tr('tabMembers'), count: memberCount },
      { id: 'graph', label: tr('tabGraph') },
      { id: 'hive', label: tr('tabHive') },
    ];
    if (appState.showRawTab) defs.push({ id: 'raw', label: tr('tabRaw') });

    if (!defs.some((d) => d.id === appState.tab)) appState.tab = 'overview';

    for (const d of defs) {
      const btn = el(
        'button',
        {
          type: 'button',
          className: `hive-tab${appState.tab === d.id ? ' active' : ''}`,
          onClick: () => switchTab(d.id),
        },
        el('span', { text: d.label }),
        typeof d.count === 'number'
          ? el('span', { className: 'hive-tab-count', text: String(d.count) })
          : null
      );
      bar.appendChild(btn);
    }
  }

  function disposeHiveCanvas() {
    if (appState.hiveController) {
      appState.hiveController.dispose();
      appState.hiveController = null;
      appState.hiveCanvas = null;
    }
  }

  function renderHiveTab(viewport) {
    const snap = appState.snapshot;
    viewport.className = 'hive-main canvas-mode';

    if (!appState.hiveController || !appState.hiveCanvas?.isConnected) {
      disposeHiveCanvas();
      clear(viewport);

      const canvas = el('canvas', { className: 'hive-canvas' });
      appState.hiveCanvas = canvas;
      appState.hiveController = HiveCanvas.mountHiveStage(canvas, {
        onSelectMember: (name) => openMemberInspector(name),
      });

      const stageBar = el(
        'div',
        { className: 'hive-stage-bar' },
        el('strong', { id: 'hive-stage-title', className: 'hive-stage-title', title: snap.meta?.title || '', text: snap.meta?.title || '' }),
        el(
          'div',
          { className: 'hive-stage-actions' },
          el('button', {
            type: 'button',
            className: 'hive-btn',
            text: tr('btnExportPng'),
            onClick: async () => {
              try {
                const bytes = appState.hiveController.capturePngBytes();
                const res = await saveAs({
                  suggestedName: `${snap.meta.id.slice(0, 8)}-hive.png`,
                  mimeType: 'image/png',
                  data: bytes,
                });
                setStatusFlash(res?.status === 'saved' ? tr('exportedOk') : tr('exportCancelled'));
              } catch {
                setStatusFlash(tr('exportFailed'));
              }
            },
          }),
          el('button', {
            type: 'button',
            className: 'hive-btn hive-btn-primary',
            text: tr('btnExportGif'),
            onClick: async () => {
              try {
                const bytes = appState.hiveController.captureAnimatedGifBytes();
                const res = await saveAs({
                  suggestedName: `${snap.meta.id.slice(0, 8)}-hive.gif`,
                  mimeType: 'image/gif',
                  data: bytes,
                });
                setStatusFlash(res?.status === 'saved' ? tr('exportedOk') : tr('exportCancelled'));
              } catch {
                setStatusFlash(tr('exportFailed'));
              }
            },
          })
        )
      );

      const legendStates = ['working', 'waiting', 'done', 'stalled', 'quota', 'stopped', 'killed'];
      const legend = el(
        'div',
        { className: 'hive-legend' },
        ...legendStates.map((st) =>
          el(
            'span',
            { className: 'hive-legend-item' },
            el('span', { className: `hive-dot dot-${st}` }),
            el('span', { text: tr(`state_${st}`) })
          )
        )
      );

      viewport.appendChild(el('div', { className: 'hive-stage-wrap' }, stageBar, canvas, legend));
      viewport.appendChild(el('div', { className: 'hive-hint', text: tr('hintClickBee') }));
      appState.hiveController.startLoop();
    } else {
      const stageTitle = viewport.querySelector('#hive-stage-title');
      if (stageTitle) {
        stageTitle.textContent = snap.meta?.title || '';
        stageTitle.title = snap.meta?.title || '';
      }
    }

    appState.hiveController.setSnapshot(snap, appState.selectedMember);
  }

  function renderViewport() {
    const viewport = root.querySelector('#hive-main');
    if (!viewport) return;

    if (!appState.snapshot) {
      disposeHiveCanvas();
      views.overview.disposeOverview();
      viewport.className = 'hive-main';
      clear(viewport);
      viewport.appendChild(
        el(
          'div',
          { className: 'hive-empty' },
          el('div', { className: 'hive-empty-title', text: tr('noSessions') }),
          el('div', { className: 'hive-empty-hint', text: tr('noSessionsHint') })
        )
      );
      return;
    }

    if (appState.tab === 'hive') {
      views.overview.disposeOverview();
      renderHiveTab(viewport);
      return;
    }

    disposeHiveCanvas();
    if (appState.tab !== 'overview') {
      views.overview.disposeOverview();
    }
    viewport.className = 'hive-main';

    const ctx = {
      snapshot: appState.snapshot,
      lang: appState.lang,
      showRawTab: appState.showRawTab,
      selectedMember: appState.selectedMember,
      onSelectMember: openMemberInspector,
      onOpenTab: (t) => switchTab(t),
      onStatusFlash: setStatusFlash,
    };

    if (appState.tab === 'overview') {
      views.overview.renderOverview(viewport, ctx);
    } else if (appState.tab === 'board') {
      views.board.renderBoard(viewport, ctx);
    } else if (appState.tab === 'members') {
      views.members.renderMembers(viewport, ctx);
    } else if (appState.tab === 'graph') {
      views.graph.renderGraph(viewport, ctx);
    } else if (appState.tab === 'raw') {
      void views.raw.renderRaw(viewport, ctx);
    }
  }

  function renderAll() {
    ensureShellMounted();
    renderTopMetaAndSelect();
    renderAlertsBar();
    renderTabs();
    renderViewport();
  }

  function applySettings(s) {
    if (!s || typeof s !== 'object') return;
    if (typeof s.showRawTab === 'boolean') appState.showRawTab = s.showRawTab;
    if (typeof s.language === 'string') appState.langPref = s.language;
    updateEffectiveLang();
  }

  async function refreshList() {
    try {
      const res = await request('hive.list', {});
      appState.sessions = Array.isArray(res?.sessions) ? res.sessions : [];
      appState.matchedSessionId = res?.matchedSessionId || null;
      applySettings(res?.settings);
    } catch {
      // ignore transient error
    }
  }

  let snapshotReqSeq = 0;

  async function refreshSnapshot() {
    const reqSeq = ++snapshotReqSeq;
    try {
      const input =
        appState.selection === 'auto'
          ? { currentSessionId: appState.snapshot?.meta?.id || '' }
          : { sessionId: appState.selection };
      const res = await request('hive.snapshot', input);
      if (reqSeq !== snapshotReqSeq) return;
      applySettings(res?.settings);
      if (res?.matchedSessionId !== undefined) appState.matchedSessionId = res.matchedSessionId;
      appState.snapshot = res?.ok ? res.snapshot : null;
    } catch {
      if (reqSeq !== snapshotReqSeq) return;
      appState.snapshot = null;
    }
    renderAll();
  }

  async function refreshAll(forceList = false) {
    if (forceList || appState.sessions.length === 0) {
      await refreshList();
    }
    await refreshSnapshot();
  }

  async function init() {
    applyThemeClass();
    if (GLOBAL.orca?.on) {
      GLOBAL.orca.on('theme', (payload) => {
        applyThemeClass(payload?.colorScheme);
        renderViewport();
      });
    }
    new MutationObserver(() => applyThemeClass()).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    const savedSel = await readStorage(STORAGE_SELECTED_KEY, 'auto');
    if (typeof savedSel === 'string' && savedSel) appState.selection = savedSel;

    const savedLang = await readStorage(STORAGE_LANG_KEY, null);
    if (savedLang === 'en' || savedLang === 'zh-CN') {
      appState.langOverride = savedLang;
      updateEffectiveLang();
    }

    ensureShellMounted();

    if (GLOBAL.orca?.plugin?.on) {
      GLOBAL.orca.plugin.on('hive.context', () => {
        void refreshAll(true);
      });
      GLOBAL.orca.plugin.on('hive.settings', (s) => {
        applySettings(s);
        void refreshAll(true);
      });
    }

    await refreshAll(true);

    setInterval(() => {
      if (document.hidden) return;
      void refreshAll(true);
    }, POLL_MS);
  }

  void init();
})();
