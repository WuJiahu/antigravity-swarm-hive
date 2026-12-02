/**
 * Graph & Time-Travel Replay view: interactive SVG @mention topology with
 * embedded pixel-bee avatars, edge message-count pills, replay scrubber,
 * and PNG / GIF89a export.
 */
(() => {
  'use strict';

  const GLOBAL = (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!GLOBAL.SwarmHive) GLOBAL.SwarmHive = {};
  if (!GLOBAL.SwarmHive.views) GLOBAL.SwarmHive.views = {};

  const SVG_NS = 'http://www.w3.org/2000/svg';

  const STATE_COLORS = {
    working: '#f59e0b',
    waiting: '#38bdf8',
    done: '#34d399',
    stalled: '#fb923c',
    quota: '#f87171',
    stopped: '#94a3b8',
    killed: '#475569',
  };

  function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined) node.textContent = String(text);
    return node;
  }

  function computeGraphPositions(members, width = 400, height = 264) {
    const list = Array.isArray(members) ? members : [];
    const lead = list.find((m) => m.role === 'coordinator') || list[0];
    const others = list.filter((m) => m !== lead);
    const pos = new Map();

    if (!lead) return pos;
    pos.set(lead.name, { x: width / 2, y: 54, member: lead });

    if (others.length === 1) {
      pos.set(others[0].name, { x: width / 2, y: height - 54, member: others[0] });
      return pos;
    }

    const rx = width * 0.39;
    const ry = height * 0.35;
    const cy = height * 0.56;
    for (let i = 0; i < others.length; i += 1) {
      const frac = others.length === 1 ? 0.5 : i / (others.length - 1);
      const ang = Math.PI * (0.14 + 0.72 * frac);
      const x = width / 2 - rx * Math.cos(ang);
      const y = cy + ry * Math.sin(ang);
      pos.set(others[i].name, { x, y, member: others[i] });
    }
    return pos;
  }

  function resolveMessageEdges(messagesUpToCursor, members) {
    const memberSet = new Set(members.map((m) => m.name));
    const workerNames = members.filter((m) => m.name !== 'coordinator').map((m) => m.name);
    const edgeMap = new Map();
    let activeMessage = null;

    for (const msg of messagesUpToCursor) {
      activeMessage = msg;
      const targets = [];
      for (const t of msg.to || []) {
        if (t === 'all') targets.push(...workerNames.filter((w) => w !== msg.from));
        else if (memberSet.has(t) && t !== msg.from) targets.push(t);
      }
      for (const to of new Set(targets)) {
        const key = `${msg.from}\0${to}`;
        const cur = edgeMap.get(key) || { from: msg.from, to, count: 0, lastSeq: 0 };
        cur.count += 1;
        cur.lastSeq = msg.seq;
        edgeMap.set(key, cur);
      }
    }

    return {
      edges: [...edgeMap.values()],
      activeSeq: activeMessage?.seq || 0,
      activeMessage,
    };
  }

  function renderGraphToCanvas(snapshot, cursorIdx, width = 400, height = 320) {
    const { HiveCanvas } = GLOBAL.SwarmHive;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;

    const isLight =
      document.documentElement.classList.contains('light') ||
      document.documentElement.dataset.theme === 'light';
    const bg = isLight ? '#f8fafc' : '#13161b';
    const surface = isLight ? '#ffffff' : '#1b1f26';
    const fg = isLight ? '#111827' : '#e7ebf3';
    const muted = isLight ? '#64748b' : '#94a3b8';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const members = snapshot.members || [];
    const messages = snapshot.messages || [];
    const slice = messages.slice(0, cursorIdx);
    const pos = computeGraphPositions(members, width, height - 56);
    const { edges, activeSeq, activeMessage } = resolveMessageEdges(slice, members);

    for (const e of edges) {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) continue;
      const isActive = e.lastSeq === activeSeq;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = isActive ? '#f59e0b' : muted;
      ctx.lineWidth = isActive ? 2.6 : Math.min(2.2, 0.9 + e.count * 0.25);
      ctx.globalAlpha = isActive ? 1 : 0.45;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    for (const [name, p] of pos.entries()) {
      const col = STATE_COLORS[p.member.state] || STATE_COLORS.stopped;
      const isSender = activeMessage?.from === name;
      const r = isSender ? 19 : 16;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = surface;
      ctx.fill();
      ctx.lineWidth = isSender ? 3 : 2;
      ctx.strokeStyle = isSender ? '#f59e0b' : col;
      ctx.stroke();

      HiveCanvas?.renderBeeSprite?.(ctx, p.x, p.y, p.member, 0.2, 1.05);

      const isTopLead = p.member.role === 'coordinator' || p.y < 80;
      ctx.fillStyle = fg;
      ctx.font = 'bold 10px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      const label = name.length > 13 ? `${name.slice(0, 12)}…` : name;
      ctx.fillText(label, p.x, isTopLead ? p.y - 25 : p.y + 30);
    }

    ctx.fillStyle = surface;
    ctx.fillRect(8, height - 48, width - 16, 40);
    ctx.strokeStyle = isLight ? '#cbd5e1' : '#334155';
    ctx.lineWidth = 1;
    ctx.strokeRect(8, height - 48, width - 16, 40);
    ctx.textAlign = 'left';
    if (activeMessage) {
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 10.5px ui-monospace, monospace';
      ctx.fillText(`#${activeMessage.seq} ${activeMessage.from}`, 16, height - 31);
      ctx.fillStyle = fg;
      ctx.font = '10.5px -apple-system, sans-serif';
      const snippet = String(activeMessage.text || '').replace(/\s+/g, ' ').slice(0, 48);
      ctx.fillText(snippet, 16, height - 16);
    } else {
      ctx.fillStyle = muted;
      ctx.font = '11px -apple-system, sans-serif';
      ctx.fillText('No messages in replay window', 16, height - 24);
    }

    return canvas;
  }

  const replayState = {
    sessionId: '',
    playing: false,
    speed: 1,
    cursor: 0,
    live: true,
    timerId: null,
  };

  function stopReplayTimer() {
    if (replayState.timerId !== null) {
      clearInterval(replayState.timerId);
      replayState.timerId = null;
    }
    replayState.playing = false;
  }

  function renderGraph(container, ctx) {
    const { snapshot, lang, onSelectMember, onStatusFlash } = ctx;
    const { api, i18n, GifEncoder, HiveCanvas } = GLOBAL.SwarmHive;
    const { el, clear, saveAs, formatRelativeTime } = api;
    const tr = (k, v) => i18n.t(lang, k, v);

    clear(container);
    if (!snapshot) {
      stopReplayTimer();
      return;
    }

    const messages = snapshot.messages || [];
    const maxCursor = messages.length;

    if (replayState.sessionId !== snapshot.meta?.id) {
      stopReplayTimer();
      replayState.sessionId = snapshot.meta?.id || '';
      replayState.live = true;
      replayState.cursor = maxCursor;
    } else if (replayState.live || replayState.cursor > maxCursor) {
      replayState.cursor = maxCursor;
    }

    const members = snapshot.members || [];
    const slice = messages.slice(0, replayState.cursor);
    const { edges, activeSeq, activeMessage } = resolveMessageEdges(slice, members);

    const svgW = 400;
    const svgH = 264;
    const pos = computeGraphPositions(members, svgW, svgH);

    const svg = svgEl('svg', { viewBox: `0 0 ${svgW} ${svgH}` });
    const defs = svgEl('defs');
    const marker = svgEl('marker', {
      id: 'hive-arrow',
      viewBox: '0 0 10 10',
      refX: '9',
      refY: '5',
      markerWidth: '5',
      markerHeight: '5',
      orient: 'auto-start-reverse',
    });
    marker.appendChild(svgEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: 'currentColor' }));
    defs.appendChild(marker);

    // Clip circles per node for embedded pixel-bee portraits
    let nodeIdx = 0;
    const clipIdByName = new Map();
    for (const [name, p] of pos.entries()) {
      const clipId = `hive-node-clip-${nodeIdx++}`;
      clipIdByName.set(name, clipId);
      const cp = svgEl('clipPath', { id: clipId });
      cp.appendChild(svgEl('circle', { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: '15' }));
      defs.appendChild(cp);
    }
    svg.appendChild(defs);

    const edgeGroup = svgEl('g');
    const edgeLabelsGroup = svgEl('g');
    for (const e of edges) {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const rPad = 21;
      const x1 = a.x + (dx / len) * rPad;
      const y1 = a.y + (dy / len) * rPad;
      const x2 = b.x - (dx / len) * (rPad + 4);
      const y2 = b.y - (dy / len) * (rPad + 4);
      const isActive = e.lastSeq === activeSeq;

      edgeGroup.appendChild(
        svgEl('line', {
          x1: x1.toFixed(1),
          y1: y1.toFixed(1),
          x2: x2.toFixed(1),
          y2: y2.toFixed(1),
          stroke: isActive ? '#f59e0b' : 'var(--hive-fg-muted)',
          'stroke-opacity': isActive ? '1' : '0.45',
          'stroke-width': isActive ? '2.5' : String(Math.min(2.4, 1 + e.count * 0.25)),
          'marker-end': 'url(#hive-arrow)',
          style: isActive ? 'color:#f59e0b;' : 'color:var(--hive-fg-muted);',
        })
      );

      if (e.count > 1 || isActive) {
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        edgeLabelsGroup.appendChild(
          svgEl('rect', {
            x: (mx - 11).toFixed(1),
            y: (my - 7).toFixed(1),
            width: '22',
            height: '14',
            rx: '7',
            fill: 'var(--hive-surface)',
            stroke: isActive ? '#f59e0b' : 'var(--hive-border)',
            'stroke-width': '1',
          })
        );
        edgeLabelsGroup.appendChild(
          svgEl(
            'text',
            {
              x: mx.toFixed(1),
              y: (my + 3).toFixed(1),
              'text-anchor': 'middle',
              fill: isActive ? '#f59e0b' : 'var(--hive-fg-muted)',
              'font-size': '8.5',
              'font-weight': '700',
            },
            `×${e.count}`
          )
        );
      }
    }
    svg.appendChild(edgeGroup);
    svg.appendChild(edgeLabelsGroup);

    const nodeGroup = svgEl('g');
    for (const [name, p] of pos.entries()) {
      const col = STATE_COLORS[p.member.state] || STATE_COLORS.stopped;
      const isSpeaker = activeMessage?.from === name;
      const g = svgEl('g', { style: 'cursor:pointer;' });
      g.addEventListener('click', () => onSelectMember?.(name));
      g.appendChild(
        svgEl('circle', {
          cx: p.x.toFixed(1),
          cy: p.y.toFixed(1),
          r: isSpeaker ? '19' : '16.5',
          fill: 'var(--hive-surface)',
          stroke: isSpeaker ? '#f59e0b' : col,
          'stroke-width': isSpeaker ? '3' : '2',
        })
      );

      const beeUrl = HiveCanvas?.getBeeAvatarDataUrl?.(p.member, 38);
      if (beeUrl) {
        g.appendChild(
          svgEl('image', {
            href: beeUrl,
            x: (p.x - 14).toFixed(1),
            y: (p.y - 14).toFixed(1),
            width: '28',
            height: '28',
            'clip-path': `url(#${clipIdByName.get(name)})`,
            style: 'image-rendering:pixelated;',
          })
        );
      }

      const isTopLead = p.member.role === 'coordinator' || p.y < 80;
      const lbl = name.length > 13 ? `${name.slice(0, 12)}…` : name;
      g.appendChild(
        svgEl(
          'text',
          {
            x: p.x.toFixed(1),
            y: (isTopLead ? p.y - 25 : p.y + 30).toFixed(1),
            'text-anchor': 'middle',
            fill: 'var(--hive-fg)',
            'font-size': '10',
            'font-weight': '600',
          },
          lbl
        )
      );
      nodeGroup.appendChild(g);
    }
    svg.appendChild(nodeGroup);

    const headerActions = el(
      'div',
      { className: 'hive-stage-actions' },
      el('button', {
        type: 'button',
        className: 'hive-btn',
        text: tr('btnExportPng'),
        onClick: async () => {
          try {
            const c = renderGraphToCanvas(snapshot, replayState.cursor, 440, 340);
            const dataUrl = c.toDataURL('image/png');
            const bin = atob(dataUrl.split(',')[1] || '');
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
            const res = await saveAs({
              suggestedName: `${snapshot.meta.id.slice(0, 8)}-graph.png`,
              mimeType: 'image/png',
              data: bytes,
            });
            onStatusFlash?.(res?.status === 'saved' ? tr('exportedOk') : tr('exportCancelled'));
          } catch {
            onStatusFlash?.(tr('exportFailed'));
          }
        },
      }),
      el('button', {
        type: 'button',
        className: 'hive-btn',
        disabled: maxCursor === 0,
        text: tr('btnExportGif'),
        onClick: async () => {
          try {
            const steps = [];
            const maxFrames = 24;
            if (maxCursor <= maxFrames) {
              for (let k = 1; k <= maxCursor; k += 1) steps.push(k);
            } else {
              for (let f = 0; f < maxFrames; f += 1) {
                steps.push(Math.max(1, Math.round(((f + 1) / maxFrames) * maxCursor)));
              }
            }
            const frames = steps.map((cursor) => {
              const c = renderGraphToCanvas(snapshot, cursor, 380, 300);
              const img = c.getContext('2d').getImageData(0, 0, 380, 300);
              return { rgba: img.data, delayCs: 38 };
            });
            const gifBytes = GifEncoder.encodeGif(380, 300, frames);
            const res = await saveAs({
              suggestedName: `${snapshot.meta.id.slice(0, 8)}-replay.gif`,
              mimeType: 'image/gif',
              data: gifBytes,
            });
            onStatusFlash?.(res?.status === 'saved' ? tr('exportedOk') : tr('exportCancelled'));
          } catch {
            onStatusFlash?.(tr('exportFailed'));
          }
        },
      })
    );

    const svgWrap = el(
      'div',
      { className: 'hive-svg-box' },
      el('div', { className: 'hive-card-title', style: 'margin-bottom:4px;' }, el('span', { text: tr('tabGraph') }), headerActions),
      svg
    );
    container.appendChild(svgWrap);

    const slider = el('input', {
      type: 'range',
      className: 'hive-range',
      min: maxCursor === 0 ? 0 : 1,
      max: maxCursor,
      value: replayState.cursor,
      disabled: maxCursor === 0,
    });
    slider.addEventListener('input', () => {
      stopReplayTimer();
      replayState.live = false;
      replayState.cursor = Number(slider.value);
      renderGraph(container, ctx);
    });

    const togglePlay = () => {
      if (maxCursor === 0) return;
      if (replayState.playing) {
        stopReplayTimer();
        renderGraph(container, ctx);
        return;
      }
      if (replayState.cursor >= maxCursor) replayState.cursor = 1;
      replayState.live = false;
      replayState.playing = true;
      const intervalMs = Math.max(180, Math.round(900 / replayState.speed));
      replayState.timerId = setInterval(() => {
        if (!container.isConnected) {
          stopReplayTimer();
          return;
        }
        if (replayState.cursor < maxCursor) {
          replayState.cursor += 1;
          renderGraph(container, ctx);
        } else {
          stopReplayTimer();
          replayState.live = true;
          renderGraph(container, ctx);
        }
      }, intervalMs);
      renderGraph(container, ctx);
    };

    const replayBar = el(
      'div',
      { className: 'hive-replay-bar' },
      el(
        'div',
        { className: 'hive-replay-controls' },
        el('button', {
          type: 'button',
          className: `hive-btn${replayState.playing ? ' hive-btn-primary' : ''}`,
          disabled: maxCursor === 0,
          text: replayState.playing ? tr('replayPause') : tr('replayPlay'),
          onClick: togglePlay,
        }),
        el('button', {
          type: 'button',
          className: 'hive-btn',
          disabled: replayState.cursor <= 1,
          text: tr('replayPrev'),
          onClick: () => {
            stopReplayTimer();
            replayState.live = false;
            replayState.cursor = Math.max(1, replayState.cursor - 1);
            renderGraph(container, ctx);
          },
        }),
        el('button', {
          type: 'button',
          className: 'hive-btn',
          disabled: replayState.cursor >= maxCursor,
          text: tr('replayNext'),
          onClick: () => {
            stopReplayTimer();
            replayState.live = false;
            replayState.cursor = Math.min(maxCursor, replayState.cursor + 1);
            renderGraph(container, ctx);
          },
        }),
        el('button', {
          type: 'button',
          className: 'hive-btn',
          text: `${replayState.speed}x`,
          onClick: () => {
            replayState.speed = replayState.speed === 1 ? 2 : replayState.speed === 2 ? 4 : 1;
            if (replayState.playing) {
              stopReplayTimer();
              togglePlay();
            } else {
              renderGraph(container, ctx);
            }
          },
        }),
        el('button', {
          type: 'button',
          className: `hive-btn${replayState.live ? ' hive-btn-primary' : ''}`,
          disabled: maxCursor === 0,
          text: tr('replayLive'),
          onClick: () => {
            stopReplayTimer();
            replayState.live = true;
            replayState.cursor = maxCursor;
            renderGraph(container, ctx);
          },
        }),
        el('span', {
          style: 'margin-left:auto;font-size:10.5px;color:var(--hive-fg-muted);',
          text: maxCursor > 0 ? tr('replayCursor', { seq: replayState.cursor, max: maxCursor }) : '0 / 0',
        })
      ),
      slider
    );
    container.appendChild(replayBar);

    if (activeMessage) {
      container.appendChild(
        el(
          'div',
          { className: 'hive-msg' },
          el(
            'div',
            { className: 'hive-msg-head' },
            el('span', { className: 'hive-msg-seq', text: `#${activeMessage.seq}` }),
            el('span', {
              className: 'hive-msg-author',
              text: activeMessage.from,
              onClick: () => onSelectMember?.(activeMessage.from),
            }),
            activeMessage.channel ? el('span', { className: 'hive-badge', text: activeMessage.channel }) : null,
            activeMessage.time
              ? el('span', {
                  style: 'margin-left:auto;font-size:10px;color:var(--hive-fg-muted);',
                  text: formatRelativeTime(activeMessage.time),
                })
              : null
          ),
          el('div', { className: 'hive-msg-body', text: activeMessage.text })
        )
      );
    }
  }

  GLOBAL.SwarmHive.views.graph = { renderGraph, stopReplayTimer };
})();
