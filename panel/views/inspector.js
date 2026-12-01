/**
 * Slide-over Agent Inspector Drawer: live transcript steps, model, tokens, and edited files.
 */
(() => {
  'use strict';

  const GLOBAL = (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!GLOBAL.SwarmHive) GLOBAL.SwarmHive = {};
  if (!GLOBAL.SwarmHive.views) GLOBAL.SwarmHive.views = {};

  function openInspector(mountRoot, ctx) {
    const { snapshot, memberName, lang, onClose } = ctx;
    const { api, i18n } = GLOBAL.SwarmHive;
    const { el, clear, request, formatCompactNumber, formatRelativeTime, copyText } = api;
    const tr = (k, v) => i18n.t(lang, k, v);

    const existing = mountRoot.querySelector('.hive-drawer-backdrop');
    if (existing) existing.remove();

    const member = (snapshot?.members || []).find((m) => m.name === memberName);
    if (!member) return;

    const timelineBox = el('div', { style: 'display:flex;flex-direction:column;gap:6px;' });
    const filesBox = el('div', { style: 'display:flex;flex-direction:column;gap:5px;' });

    function close() {
      backdrop.remove();
      onClose?.();
    }

    async function loadTranscript() {
      clear(timelineBox);
      timelineBox.appendChild(el('div', { className: 'hive-hint', text: tr('inspectorLoading') }));
      try {
        const res = await request('hive.transcript', {
          sessionId: snapshot.meta.id,
          conversationId: member.conversationId || snapshot.meta.id,
          limit: 20,
        });
        if (!backdrop.isConnected) return;
        clear(timelineBox);
        if (!res?.ok || !Array.isArray(res.entries) || res.entries.length === 0) {
          timelineBox.appendChild(el('div', { className: 'hive-hint', text: tr('inspectorEmpty') }));
          return;
        }
        // Refresh edited files from detailed tail read if richer
        const files = res.editedFiles?.length ? res.editedFiles : (member.editedFiles || []);
        renderFilesList(files);

        for (const entry of res.entries) {
          const card = el(
            'div',
            { className: 'hive-step-card' },
            el(
              'div',
              { className: 'hive-step-head' },
              el('span', { text: `#${entry.stepIndex} · ${entry.kind}` }),
              el('span', { text: entry.time ? formatRelativeTime(entry.time) : '' })
            ),
            el('div', { className: 'hive-step-text', text: entry.summary })
          );
          timelineBox.appendChild(card);
        }
      } catch {
        if (!backdrop.isConnected) return;
        clear(timelineBox);
        timelineBox.appendChild(el('div', { className: 'hive-hint', text: tr('inspectorEmpty') }));
      }
    }

    function renderFilesList(files) {
      clear(filesBox);
      if (!files || files.length === 0) {
        filesBox.appendChild(el('div', { className: 'hive-hint', text: tr('noEditedFiles') }));
        return;
      }
      for (const f of files.slice(0, 12)) {
        filesBox.appendChild(
          el(
            'div',
            {
              className: 'hive-file-row',
              title: f.path,
              onClick: () => copyText(f.path),
            },
            el('span', { className: 'hive-file-path', text: f.path }),
            el('span', { className: 'hive-badge', text: `×${f.count || 1}` })
          )
        );
      }
    }

    renderFilesList(member.editedFiles || []);

    const tok = member.tokens || { input: 0, cacheRead: 0, output: 0 };
    const tokenSummary = `${formatCompactNumber(tok.input)} / ${formatCompactNumber(tok.cacheRead)} / ${formatCompactNumber(tok.output)}`;

    const drawer = el(
      'div',
      {
        className: 'hive-drawer',
        onClick: (e) => e.stopPropagation(),
      },
      el(
        'div',
        { className: 'hive-drawer-head' },
        el(
          'div',
          { style: 'display:flex;align-items:center;gap:8px;min-width:0;' },
          el('span', { className: `hive-dot dot-${member.state}` }),
          el('strong', { style: 'font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', text: member.displayName || member.name }),
          el('span', { className: 'hive-badge', text: tr(`state_${member.state}`) })
        ),
        el(
          'div',
          { style: 'display:flex;gap:4px;' },
          el('button', { type: 'button', className: 'hive-btn', text: tr('btnRefresh'), onClick: () => void loadTranscript() }),
          el('button', { type: 'button', className: 'hive-btn', text: tr('inspectorClose'), onClick: close })
        )
      ),
      el(
        'div',
        { className: 'hive-drawer-body' },
        member.alertReason
          ? el('div', { className: 'hive-alerts', style: 'border-radius:6px;', text: member.alertReason })
          : null,
        el(
          'div',
          { className: 'hive-kv-grid' },
          el('div', { className: 'hive-kv' }, el('div', { className: 'hive-kv-k', text: tr('inspectorRole') }), el('div', { className: 'hive-kv-v', text: member.typeName || member.role })),
          el('div', { className: 'hive-kv' }, el('div', { className: 'hive-kv-k', text: tr('inspectorModel') }), el('div', { className: 'hive-kv-v', text: member.model || '—' })),
          el('div', { className: 'hive-kv' }, el('div', { className: 'hive-kv-k', text: tr('inspectorWorkspace') }), el('div', { className: 'hive-kv-v', text: member.workspaceMode || 'inherit' })),
          el('div', { className: 'hive-kv' }, el('div', { className: 'hive-kv-k', text: tr('inspectorTokens') }), el('div', { className: 'hive-kv-v', text: tokenSummary }))
        ),
        member.task
          ? el(
              'div',
              { className: 'hive-card' },
              el('div', { className: 'hive-card-title', text: tr('inspectorTask') }),
              el('div', { style: 'font-size:11.5px;white-space:pre-wrap;', text: member.task })
            )
          : null,
        el(
          'div',
          { className: 'hive-card' },
          el('div', { className: 'hive-card-title', text: tr('inspectorFiles') }),
          filesBox
        ),
        el(
          'div',
          { className: 'hive-card' },
          el('div', { className: 'hive-card-title', text: tr('inspectorTimeline') }),
          timelineBox
        )
      )
    );

    const backdrop = el('div', { className: 'hive-drawer-backdrop', onClick: close }, drawer);
    mountRoot.appendChild(backdrop);
    void loadTranscript();
  }

  GLOBAL.SwarmHive.views.inspector = { openInspector };
})();
