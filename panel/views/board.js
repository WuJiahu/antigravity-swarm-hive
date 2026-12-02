/**
 * Board view: filterable, searchable message feed with mini pixel-bee avatars,
 * clickable @mentions and #seq reference jumps.
 */
(() => {
  'use strict';

  const GLOBAL = (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!GLOBAL.SwarmHive) GLOBAL.SwarmHive = {};
  if (!GLOBAL.SwarmHive.views) GLOBAL.SwarmHive.views = {};

  const TOKEN_RE = /(@[a-zA-Z0-9_-]+|#\d+\b)/g;

  function renderRichText(text, onMention, onJumpSeq) {
    const frag = document.createDocumentFragment();
    const s = String(text || '');
    TOKEN_RE.lastIndex = 0;
    let last = 0;
    let m;
    while ((m = TOKEN_RE.exec(s)) !== null) {
      if (m.index > last) {
        frag.appendChild(document.createTextNode(s.slice(last, m.index)));
      }
      const token = m[1];
      const pill = document.createElement('span');
      pill.className = 'hive-pill-link';
      pill.textContent = token;
      if (token.startsWith('@')) {
        const name = token.slice(1);
        pill.addEventListener('click', (e) => {
          e.stopPropagation();
          onMention?.(name);
        });
      } else if (token.startsWith('#')) {
        const seq = Number.parseInt(token.slice(1), 10);
        pill.addEventListener('click', (e) => {
          e.stopPropagation();
          onJumpSeq?.(seq);
        });
      }
      frag.appendChild(pill);
      last = m.index + token.length;
    }
    if (last < s.length) {
      frag.appendChild(document.createTextNode(s.slice(last)));
    }
    return frag;
  }

  const state = {
    sessionId: '',
    memberFilter: 'all',
    channelFilter: 'all',
    query: '',
    followTail: true,
    flashSeq: 0,
  };

  function jumpToMessage(container, seq) {
    state.flashSeq = seq;
    const target = container.querySelector(`[data-seq="${seq}"]`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.add('flash');
      setTimeout(() => target.classList.remove('flash'), 1600);
    }
  }

  function renderBoard(container, ctx, forceResetScroll = false) {
    const { snapshot, lang, onSelectMember } = ctx;
    const { api, i18n, HiveCanvas } = GLOBAL.SwarmHive;
    const { el, clear, formatRelativeTime } = api;
    const tr = (k, v) => i18n.t(lang, k, v);

    if (!snapshot) {
      clear(container);
      return;
    }

    if (state.sessionId !== snapshot.meta?.id) {
      state.sessionId = snapshot.meta?.id || '';
      state.memberFilter = 'all';
      state.channelFilter = 'all';
      state.query = '';
      state.followTail = true;
    }

    const prevList = container.querySelector('.hive-board-feed');
    const prevScrollTop = prevList ? prevList.scrollTop : 0;

    clear(container);

    const messages = snapshot.messages || [];
    const memberByName = new Map((snapshot.members || []).map((m) => [m.name, m]));
    const channels = [...new Set(messages.map((m) => m.channel).filter(Boolean))];
    const authors = [...new Set(messages.map((m) => m.from).filter(Boolean))];

    const searchInput = el('input', {
      type: 'search',
      className: 'hive-input',
      placeholder: tr('filterPlaceholder'),
      value: state.query,
    });
    searchInput.addEventListener('input', () => {
      state.query = searchInput.value;
      state.followTail = false;
      renderMessagesList();
    });

    const channelRow = el('div', { className: 'hive-chip-row' });
    const makeChip = (label, active, onClick) =>
      el(
        'button',
        { type: 'button', className: `hive-chip${active ? ' active' : ''}`, onClick },
        label
      );

    channelRow.appendChild(
      makeChip(tr('filterAll'), state.channelFilter === 'all', () => {
        state.channelFilter = 'all';
        renderBoard(container, ctx);
      })
    );
    for (const ch of channels) {
      channelRow.appendChild(
        makeChip(ch, state.channelFilter === ch, () => {
          state.channelFilter = ch;
          renderBoard(container, ctx);
        })
      );
    }

    const memberSelect = el('select', { className: 'hive-select', style: 'height:24px;font-size:11px;' });
    memberSelect.appendChild(el('option', { value: 'all', text: `${tr('filterAll')} (${authors.length})` }));
    for (const a of authors) {
      memberSelect.appendChild(el('option', { value: a, text: `@${a}` }));
    }
    memberSelect.value = state.memberFilter;
    memberSelect.addEventListener('change', () => {
      state.memberFilter = memberSelect.value;
      renderMessagesList();
    });

    const followBtn = el('button', {
      type: 'button',
      className: `hive-btn${state.followTail ? ' hive-btn-primary' : ''}`,
      text: tr('followTail'),
      onClick: () => {
        state.followTail = !state.followTail;
        renderBoard(container, ctx);
      },
    });
    const latestBtn = el('button', {
      type: 'button',
      className: 'hive-btn',
      text: tr('jumpLatest'),
      onClick: () => {
        state.followTail = true;
        feed.scrollTop = feed.scrollHeight;
      },
    });

    const toolbar = el(
      'div',
      { className: 'hive-toolbar' },
      el('div', { className: 'hive-topbar-row' }, searchInput),
      el('div', { className: 'hive-topbar-row' }, memberSelect, followBtn, latestBtn),
      channels.length > 1 ? channelRow : null
    );
    container.appendChild(toolbar);

    if (snapshot.meta?.truncatedMessages > 0) {
      container.appendChild(
        el('div', {
          className: 'hive-hint',
          text: tr('truncatedNote', { n: snapshot.meta.truncatedMessages }),
        })
      );
    }

    const feed = el('div', {
      className: 'hive-board-feed',
      style: 'flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding-right:2px;',
    });
    container.appendChild(feed);

    function renderMessagesList() {
      clear(feed);
      const q = state.query.trim().toLowerCase();
      const filtered = messages.filter((msg) => {
        if (state.channelFilter !== 'all' && msg.channel !== state.channelFilter) return false;
        if (
          state.memberFilter !== 'all' &&
          msg.from !== state.memberFilter &&
          !(msg.to || []).includes(state.memberFilter)
        ) {
          return false;
        }
        if (q) {
          const hay = `#${msg.seq} ${msg.from} ${(msg.to || []).join(' ')} ${msg.text}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      if (filtered.length === 0) {
        feed.appendChild(el('div', { className: 'hive-hint', text: tr('noMessages') }));
        return;
      }

      for (const msg of filtered) {
        const body = el('div', { className: 'hive-msg-body' });
        body.appendChild(
          renderRichText(
            msg.text,
            (name) => {
              if (name !== 'all') onSelectMember?.(name);
            },
            (seq) => {
              state.memberFilter = 'all';
              state.channelFilter = 'all';
              state.query = '';
              state.followTail = false;
              renderBoard(container, ctx);
              setTimeout(() => jumpToMessage(container, seq), 20);
            }
          )
        );

        const authorMember = memberByName.get(msg.from) || { name: msg.from, role: 'worker', state: 'waiting' };
        const miniAvatar = HiveCanvas.createBeePortraitCanvas(authorMember, 22, { hideDot: true });

        const card = el(
          'div',
          {
            className: `hive-msg${state.flashSeq === msg.seq ? ' flash' : ''}`,
            dataset: { seq: msg.seq },
          },
          el(
            'div',
            { className: 'hive-msg-head' },
            miniAvatar,
            el('span', { className: 'hive-msg-seq', text: `#${msg.seq}` }),
            el('span', {
              className: 'hive-msg-author',
              text: msg.from,
              onClick: () => onSelectMember?.(msg.from),
            }),
            msg.channel && msg.channel !== 'main'
              ? el('span', { className: 'hive-badge', text: msg.channel })
              : null,
            msg.time
              ? el('span', {
                  style: 'margin-left:auto;font-size:10px;color:var(--hive-fg-muted);',
                  title: msg.time,
                  text: formatRelativeTime(msg.time),
                })
              : null
          ),
          body
        );
        feed.appendChild(card);
      }

      if (state.followTail || forceResetScroll) {
        feed.scrollTop = feed.scrollHeight;
      } else {
        feed.scrollTop = prevScrollTop;
      }
    }

    renderMessagesList();
  }

  GLOBAL.SwarmHive.views.board = { renderBoard };
})();
