/**
 * Optional read-only Raw JSON/JSONL inspector tab.
 */
(() => {
  'use strict';

  const GLOBAL = (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!GLOBAL.SwarmHive) GLOBAL.SwarmHive = {};
  if (!GLOBAL.SwarmHive.views) GLOBAL.SwarmHive.views = {};

  async function renderRaw(container, ctx) {
    const { snapshot, lang, showRawTab } = ctx;
    const { api, i18n } = GLOBAL.SwarmHive;
    const { el, clear, request, copyText } = api;
    const tr = (k, v) => i18n.t(lang, k, v);

    clear(container);
    if (!showRawTab) {
      container.appendChild(el('div', { className: 'hive-hint', text: tr('rawDisabled') }));
      return;
    }
    if (!snapshot?.meta?.id) return;

    container.appendChild(el('div', { className: 'hive-hint', text: tr('loading') }));

    try {
      const res = await request('hive.raw', { sessionId: snapshot.meta.id });
      if (!container.isConnected) return;
      clear(container);

      const entries = Object.entries(res?.files || {});
      if (!res?.ok || entries.length === 0) {
        container.appendChild(el('div', { className: 'hive-hint', text: tr('rawEmpty') }));
        return;
      }

      for (const [name, info] of entries) {
        const pre = el('pre', { className: 'hive-pre', text: info.text || '' });
        const card = el(
          'div',
          { className: 'hive-card' },
          el(
            'div',
            { className: 'hive-card-title' },
            el('span', { text: `${name}${info.truncated ? ' (tail)' : ''}` }),
            el('button', {
              type: 'button',
              className: 'hive-btn',
              text: 'Copy',
              onClick: () => copyText(info.text || ''),
            })
          ),
          pre
        );
        container.appendChild(card);
      }
    } catch {
      if (!container.isConnected) return;
      clear(container);
      container.appendChild(el('div', { className: 'hive-hint', text: tr('rawEmpty') }));
    }
  }

  GLOBAL.SwarmHive.views.raw = { renderRaw };
})();
