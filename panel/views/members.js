/**
 * Members view: dedicated roster of rich pixel-bee cards grouped by Command / Workers.
 */
(() => {
  'use strict';

  const GLOBAL = (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!GLOBAL.SwarmHive) GLOBAL.SwarmHive = {};
  if (!GLOBAL.SwarmHive.views) GLOBAL.SwarmHive.views = {};

  const state = {
    sessionId: '',
    filter: 'all', // 'all' | 'working' | 'waiting' | 'done' | 'alerts' | 'stopped'
  };

  function matchesFilter(member, filter) {
    if (filter === 'all') return true;
    if (filter === 'alerts') return member.state === 'stalled' || member.state === 'quota';
    if (filter === 'stopped') return member.state === 'stopped' || member.state === 'killed';
    return member.state === filter;
  }

  function renderMemberCard(member, tr, ctx) {
    const { api, HiveCanvas } = GLOBAL.SwarmHive;
    const { el, formatCompactNumber } = api;
    const portrait = HiveCanvas.createBeePortraitCanvas(member, 52);

    const tokTotal = (member.tokens?.input || 0) + (member.tokens?.output || 0);
    const metaBadges = [
      el('span', { className: 'hive-badge', text: member.typeName || member.role }),
      el('span', { className: `hive-badge state-pill-${member.state}`, text: tr(`state_${member.state}`) }),
    ];
    if (member.model) {
      metaBadges.push(el('span', { className: 'hive-badge', text: member.model }));
    }
    if (member.workspaceMode && member.workspaceMode !== 'inherit') {
      metaBadges.push(el('span', { className: 'hive-badge', text: member.workspaceMode }));
    }

    const footParts = [
      el('span', { text: `${tr('stepsLabel')}: ${member.stepCount || 0}` }),
      el('span', { text: `${tr('postsLabel')}: ${member.postCount || 0}` }),
      tokTotal > 0 ? el('span', { text: `${tr('statTokens')}: ${formatCompactNumber(tokTotal)}` }) : null,
      member.editedFiles?.length
        ? el('span', { text: `${tr('filesLabel')}: ${member.editedFiles.length}` })
        : null,
      member.lastTool
        ? el('span', { className: 'hive-member-tool', text: member.lastTool })
        : null,
    ];

    const headRow = el(
      'div',
      { className: 'hive-member-head' },
      el('span', { className: 'hive-member-name', text: member.displayName || member.name }),
      (member.unreadCount || 0) > 0
        ? el('span', { className: 'hive-unread-pill', text: `${member.unreadCount} unread` })
        : null
    );

    const taskEl = member.alertReason
      ? el('div', { className: 'hive-member-task alert', text: member.alertReason })
      : member.task
        ? el('div', { className: 'hive-member-task', text: member.task })
        : null;

    return el(
      'div',
      {
        className: 'hive-member-card',
        onClick: () => ctx.onSelectMember?.(member.name),
      },
      portrait,
      el(
        'div',
        { className: 'hive-member-body' },
        headRow,
        el('div', { className: 'hive-member-badges' }, ...metaBadges),
        taskEl,
        el('div', { className: 'hive-member-foot' }, ...footParts)
      )
    );
  }

  function renderMembers(container, ctx) {
    const { snapshot, lang } = ctx;
    const { api, i18n } = GLOBAL.SwarmHive;
    const { el, clear } = api;
    const tr = (k, v) => i18n.t(lang, k, v);

    clear(container);
    if (!snapshot) return;

    if (state.sessionId !== snapshot.meta?.id) {
      state.sessionId = snapshot.meta?.id || '';
      state.filter = 'all';
    }

    const members = snapshot.members || [];
    const counts = {
      all: members.length,
      working: members.filter((m) => m.state === 'working').length,
      waiting: members.filter((m) => m.state === 'waiting').length,
      done: members.filter((m) => m.state === 'done').length,
      alerts: members.filter((m) => m.state === 'stalled' || m.state === 'quota').length,
      stopped: members.filter((m) => m.state === 'stopped' || m.state === 'killed').length,
    };

    const filterDefs = [
      { id: 'all', label: `${tr('filterAll')} (${counts.all})` },
      { id: 'working', label: `${tr('state_working')} (${counts.working})` },
      { id: 'waiting', label: `${tr('state_waiting')} (${counts.waiting})` },
      { id: 'done', label: `${tr('state_done')} (${counts.done})` },
    ];
    if (counts.alerts > 0) filterDefs.push({ id: 'alerts', label: `${tr('alertsBannerPrefix')} (${counts.alerts})` });
    if (counts.stopped > 0) filterDefs.push({ id: 'stopped', label: `${tr('state_stopped')} (${counts.stopped})` });

    const chipRow = el('div', { className: 'hive-chip-row' });
    for (const f of filterDefs) {
      chipRow.appendChild(
        el('button', {
          type: 'button',
          className: `hive-chip${state.filter === f.id ? ' active' : ''}`,
          text: f.label,
          onClick: () => {
            state.filter = f.id;
            renderMembers(container, ctx);
          },
        })
      );
    }
    container.appendChild(chipRow);

    const visible = members.filter((m) => matchesFilter(m, state.filter));
    if (visible.length === 0) {
      container.appendChild(el('div', { className: 'hive-hint', text: tr('membersEmpty') }));
      return;
    }

    const commandList = visible.filter(
      (m) => m.role === 'coordinator' || m.role === 'monitor' || m.role === 'narrator'
    );
    const workerList = visible.filter((m) => !commandList.includes(m));

    if (commandList.length > 0) {
      container.appendChild(el('div', { className: 'hive-section-label', text: tr('commandGroup') }));
      for (const m of commandList) {
        container.appendChild(renderMemberCard(m, tr, ctx));
      }
    }

    if (workerList.length > 0) {
      container.appendChild(el('div', { className: 'hive-section-label', text: tr('workersGroup') }));
      for (const m of workerList) {
        container.appendChild(renderMemberCard(m, tr, ctx));
      }
    }
  }

  GLOBAL.SwarmHive.views.members = { renderMembers };
})();
