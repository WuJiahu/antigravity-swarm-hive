/**
 * Clean-room Canvas 2D pixel-art honeycomb stage for Antigravity Swarm Hive.
 *
 * Features:
 *  - Two-tier hexagonal honeycomb layout (Command Cell + grouped Thread Bays)
 *  - Original 16x16 procedural pixel bee sprites (Coordinator crown, Worker goggles,
 *    Verifier visor, Monitor bell, Subagent tag) with wing-beat & state animations
 *  - Animated pollen-packet particles flowing along active @mention edges
 *  - Interactive hover tooltips & click-to-inspect hit-testing
 *  - Synchronous PNG and looping GIF89a capture for Orca's gesture-gated saveAs
 */
(() => {
  'use strict';

  const GLOBAL = (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!GLOBAL.SwarmHive) GLOBAL.SwarmHive = {};

  const STATE_COLORS = {
    working: '#f59e0b',
    waiting: '#38bdf8',
    done: '#34d399',
    stalled: '#fb923c',
    quota: '#f87171',
    stopped: '#94a3b8',
    killed: '#475569',
  };

  // Original 14x12 pixel bee base template:
  // '.' empty, 'k' outline, 'b' body stripe, 'w' wing, 'e' eye, 'g' goggle/accent
  const BEE_BODY_ROWS = [
    '....ww..ww....',
    '...wwwwwwww...',
    '..wkkwwwwkkw..',
    '..kbbkkkkbbk..',
    '.kbbbbkkkkbbk.',
    '.kbbggkbbbbbk.',
    'kkbbbbkbbbbkk.',
    '.kbbbbkbbbbk..',
    '..kbbkkkkbbk..',
    '...kkkkkkkk...',
    '....k....k....',
  ];

  const BEE_WING_UP_ROWS = [
    '...www..www...',
    '..wwwwwwwwww..',
    '..wkkwwwwkkw..',
    '..kbbkkkkbbk..',
    '.kbbbbkkkkbbk.',
    '.kbbggkbbbbbk.',
    'kkbbbbkbbbbkk.',
    '.kbbbbkbbbbk..',
    '..kbbkkkkbbk..',
    '...kkkkkkkk...',
    '....k....k....',
  ];

  const ROLE_PALETTES = {
    coordinator: { body: '#fbbf24', stripe: '#92400e', accent: '#fde68a', outline: '#1c1917', wing: '#fef3c7' },
    verifier: { body: '#34d399', stripe: '#065f46', accent: '#a7f3d0', outline: '#0f172a', wing: '#d1fae5' },
    monitor: { body: '#38bdf8', stripe: '#075985', accent: '#bae6fd', outline: '#0f172a', wing: '#e0f2fe' },
    narrator: { body: '#c084fc', stripe: '#581c87', accent: '#e9d5ff', outline: '#0f172a', wing: '#f3e8ff' },
    subagent: { body: '#818cf8', stripe: '#312e81', accent: '#c7d2fe', outline: '#0f172a', wing: '#e0e7ff' },
    worker: { body: '#f59e0b', stripe: '#451a03', accent: '#67e8f9', outline: '#18181b', wing: '#f8fafc' },
  };

  function getThemeColors() {
    const isLight =
      document.documentElement.classList.contains('light') ||
      document.documentElement.dataset.theme === 'light';
    if (isLight) {
      return {
        bg: '#f8fafc',
        gridDot: 'rgba(15, 23, 42, 0.08)',
        hexFill: '#ffffff',
        hexEmpty: '#f1f5f9',
        hexStroke: 'rgba(217, 119, 6, 0.28)',
        tierBg: 'rgba(245, 158, 11, 0.07)',
        fg: '#111827',
        muted: '#64748b',
        edge: 'rgba(100, 116, 139, 0.26)',
        edgeHot: '#d97706',
        tooltipBg: '#0f172a',
        tooltipFg: '#f8fafc',
      };
    }
    return {
      bg: '#13161b',
      gridDot: 'rgba(255, 255, 255, 0.06)',
      hexFill: '#1c2129',
      hexEmpty: '#171b22',
      hexStroke: 'rgba(245, 158, 11, 0.24)',
      tierBg: 'rgba(245, 158, 11, 0.05)',
      fg: '#e7ebf3',
      muted: '#94a3b8',
      edge: 'rgba(148, 163, 184, 0.22)',
      edgeHot: '#fbbf24',
      tooltipBg: '#090b0f',
      tooltipFg: '#f8fafc',
    };
  }

  function drawHexagon(ctx, cx, cy, r) {
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const ang = (Math.PI / 180) * (60 * i - 30);
      const px = cx + r * Math.cos(ang);
      const py = cy + r * Math.sin(ang);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function drawPixelBee(ctx, cx, cy, member, phaseClock, pxSize = 2) {
    const isKilled = member.state === 'killed';
    const isStopped = member.state === 'stopped';
    const isWorking = member.state === 'working';
    const isSubagent = Boolean(member.typeName);
    const palKey = isSubagent && member.role === 'worker' ? 'subagent' : (ROLE_PALETTES[member.role] ? member.role : 'worker');
    const pal = ROLE_PALETTES[palKey];

    const flapFast = isWorking && Math.floor(phaseClock * 12) % 2 === 1;
    const flapSlow = !isWorking && !isKilled && !isStopped && Math.floor(phaseClock * 3) % 2 === 1;
    const rows = flapFast || flapSlow ? BEE_WING_UP_ROWS : BEE_BODY_ROWS;

    const hoverY = isWorking
      ? Math.round(Math.sin(phaseClock * 7) * 2)
      : member.state === 'waiting'
        ? Math.round(Math.sin(phaseClock * 2.5) * 1.5)
        : 0;

    const ox = Math.round(cx - (14 * pxSize) / 2);
    const oy = Math.round(cy - (11 * pxSize) / 2) + hoverY;

    ctx.save();
    if (isKilled) ctx.globalAlpha = 0.35;
    else if (isStopped) ctx.globalAlpha = 0.62;

    // Optional golden pixel crown on coordinator above head
    if (member.role === 'coordinator') {
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(ox + 5 * pxSize, oy - 2 * pxSize, pxSize, pxSize);
      ctx.fillRect(ox + 7 * pxSize, oy - 3 * pxSize, pxSize, 2 * pxSize);
      ctx.fillRect(ox + 9 * pxSize, oy - 2 * pxSize, pxSize, pxSize);
      ctx.fillRect(ox + 5 * pxSize, oy - pxSize, 5 * pxSize, pxSize);
    }

    for (let y = 0; y < rows.length; y += 1) {
      const row = rows[y];
      for (let x = 0; x < row.length; x += 1) {
        const ch = row[x];
        if (ch === '.') continue;
        if (ch === 'k') {
          ctx.fillStyle = isKilled ? '#64748b' : pal.outline;
        } else if (ch === 'w') {
          ctx.fillStyle = isKilled ? '#94a3b8' : pal.wing;
        } else if (ch === 'g') {
          ctx.fillStyle = isKilled ? '#94a3b8' : pal.accent;
        } else if (ch === 'b') {
          const isStripe = x === 6 || x === 7 || x === 10;
          ctx.fillStyle = isKilled ? '#64748b' : isStripe ? pal.stripe : pal.body;
        }
        ctx.fillRect(ox + x * pxSize, oy + y * pxSize, pxSize, pxSize);
      }
    }

    // Role mini-badge or status glyph
    if (member.state === 'quota') {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(ox + 11 * pxSize, oy - 2 * pxSize, 3 * pxSize, 4 * pxSize);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ox + 12 * pxSize, oy - pxSize, pxSize, 2 * pxSize);
    } else if (member.state === 'stalled') {
      ctx.fillStyle = '#f97316';
      ctx.fillRect(ox + 11 * pxSize, oy - 2 * pxSize, 2 * pxSize, 3 * pxSize);
      ctx.fillRect(ox + 11 * pxSize, oy + 2 * pxSize, 2 * pxSize, pxSize);
    } else if (member.state === 'done') {
      ctx.fillStyle = '#10b981';
      ctx.fillRect(ox + 11 * pxSize, oy, 3 * pxSize, 3 * pxSize);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ox + 12 * pxSize, oy + pxSize, pxSize, pxSize);
    } else if (isStopped) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 9px ui-monospace, monospace';
      const floatZ = Math.floor(phaseClock * 2) % 2;
      ctx.fillText('z', ox + 11 * pxSize, oy + (floatZ ? 0 : 2));
      ctx.fillText('Z', ox + 13 * pxSize, oy - 3);
    }

    ctx.restore();
  }

  function truncateLabel(text, max = 12) {
    const s = String(text || '');
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
  }

  function computeHiveLayout(snapshot, width) {
    const padX = 16;
    const usableW = Math.max(240, width - padX * 2);
    const members = Array.isArray(snapshot?.members) ? snapshot.members : [];

    const commandMembers = members.filter(
      (m) => m.role === 'coordinator' || m.role === 'monitor' || m.role === 'narrator'
    );
    const workers = members.filter(
      (m) => m.role !== 'coordinator' && m.role !== 'monitor' && m.role !== 'narrator'
    );

    const threads = Array.isArray(snapshot?.threads) ? snapshot.threads : [];
    const groups = [];
    const placed = new Set(commandMembers.map((m) => m.name));

    for (const th of threads) {
      const thMembers = th.memberNames
        .map((n) => workers.find((w) => w.name === n))
        .filter(Boolean);
      if (thMembers.length > 0) {
        groups.push({ id: th.id, title: th.title, members: thMembers });
        for (const m of thMembers) placed.add(m.name);
      }
    }

    const leftovers = workers.filter((w) => !placed.has(w.name));
    if (leftovers.length > 0) {
      groups.push({ id: 't-other', title: 'Workers', members: leftovers });
    }

    const cols = usableW >= 410 ? 3 : 2;
    const hexR = usableW >= 410 ? 33 : 30;
    const rowStepY = hexR * 2 + 34;

    const nodes = [];
    const tiers = [];

    let cursorY = 16;
    // Command Tier
    if (commandMembers.length > 0) {
      const tierH = hexR * 2 + 52;
      tiers.push({ title: snapshot?.meta?.kind === 'subagent' ? 'LEAD AGENT' : 'COMMAND CELL', y: cursorY, h: tierH });
      const spacing = Math.min(116, usableW / Math.max(1, commandMembers.length));
      const startX = width / 2 - ((commandMembers.length - 1) * spacing) / 2;
      const centerY = cursorY + 26 + hexR;
      commandMembers.forEach((m, idx) => {
        nodes.push({
          member: m,
          cx: startX + idx * spacing,
          cy: centerY,
          r: hexR + 3,
        });
      });
      cursorY += tierH + 14;
    }

    // Worker / Thread Bays
    for (const grp of groups) {
      const numRows = Math.ceil(grp.members.length / cols);
      const tierH = 24 + numRows * rowStepY;
      tiers.push({ title: grp.title, y: cursorY, h: tierH });

      for (let i = 0; i < grp.members.length; i += 1) {
        const row = Math.floor(i / cols);
        const col = i % cols;
        const itemsInRow = Math.min(cols, grp.members.length - row * cols);
        const rowSpacing = Math.min(124, usableW / Math.max(1, itemsInRow));
        const rowStartX = width / 2 - ((itemsInRow - 1) * rowSpacing) / 2;
        const offsetX = row % 2 === 1 && itemsInRow < cols ? 10 : 0;
        const cx = rowStartX + col * rowSpacing + offsetX;
        const cy = cursorY + 28 + hexR + row * rowStepY;
        nodes.push({
          member: grp.members[i],
          cx,
          cy,
          r: hexR,
        });
      }
      cursorY += tierH + 10;
    }

    return {
      width,
      height: Math.max(300, cursorY + 12),
      tiers,
      nodes,
      nodeByName: new Map(nodes.map((n) => [n.member.name, n])),
    };
  }

  function renderHiveFrame(ctx, snapshot, layout, options = {}) {
    const {
      clock = 0,
      selectedMember = null,
      hoveredMember = null,
    } = options;
    const theme = getThemeColors();
    const { width, height, tiers, nodes, nodeByName } = layout;

    // 1. Background & subtle honeycomb dot grid
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = theme.gridDot;
    for (let y = 12; y < height; y += 22) {
      for (let x = (y % 44 === 12 ? 10 : 21); x < width; x += 22) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }

    // 2. Tier header cards
    for (const tier of tiers) {
      ctx.save();
      ctx.fillStyle = theme.tierBg;
      ctx.strokeStyle = theme.hexStroke;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(10, tier.y, width - 20, tier.h, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = theme.muted;
      ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(truncateLabel(tier.title.toUpperCase(), 38), 18, tier.y + 15);
      ctx.restore();
    }

    // 3. Message links + travelling pollen packets
    const edges = Array.isArray(snapshot?.edges) ? snapshot.edges : [];
    const focusName = hoveredMember || selectedMember;

    for (let i = 0; i < edges.length; i += 1) {
      const edge = edges[i];
      const src = nodeByName.get(edge.from);
      const dst = nodeByName.get(edge.to);
      if (!src || !dst) continue;

      const isHot = !focusName || edge.from === focusName || edge.to === focusName;
      const midX = (src.cx + dst.cx) / 2 + ((i % 2 === 0 ? 1 : -1) * 14);
      const midY = (src.cy + dst.cy) / 2 - 12;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(src.cx, src.cy);
      ctx.quadraticCurveTo(midX, midY, dst.cx, dst.cy);
      ctx.strokeStyle = isHot && focusName ? theme.edgeHot : theme.edge;
      ctx.lineWidth = isHot && focusName ? 2 : 1.1;
      ctx.globalAlpha = focusName && !isHot ? 0.2 : 0.85;
      ctx.stroke();

      // Animated pollen particle moving along curve when active or focused
      if (isHot) {
        const t = ((clock * 0.45 + i * 0.27) % 1 + 1) % 1;
        const u = 1 - t;
        const px = u * u * src.cx + 2 * u * t * midX + t * t * dst.cx;
        const py = u * u * src.cy + 2 * u * t * midY + t * t * dst.cy;
        ctx.fillStyle = '#fbbf24';
        ctx.globalAlpha = 0.95;
        ctx.fillRect(Math.round(px - 2), Math.round(py - 2), 4, 4);
      }
      ctx.restore();
    }

    // 4. Honeycomb chambers + pixel bees + labels
    for (const node of nodes) {
      const m = node.member;
      const stateColor = STATE_COLORS[m.state] || STATE_COLORS.stopped;
      const isSelected = selectedMember === m.name;
      const isHovered = hoveredMember === m.name;

      ctx.save();
      drawHexagon(ctx, node.cx, node.cy, node.r);
      ctx.fillStyle = m.state === 'killed' ? theme.hexEmpty : theme.hexFill;
      ctx.fill();

      // Active pulse ring for working/alerts
      if (m.state === 'working' || m.state === 'quota' || m.state === 'stalled') {
        const pulse = 0.35 + 0.35 * Math.sin(clock * 4.5);
        ctx.strokeStyle = stateColor;
        ctx.globalAlpha = pulse;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.strokeStyle = isSelected || isHovered ? stateColor : theme.hexStroke;
      ctx.lineWidth = isSelected || isHovered ? 2.2 : 1.3;
      ctx.stroke();

      // Inner state corner dot
      ctx.fillStyle = stateColor;
      ctx.beginPath();
      ctx.arc(node.cx + node.r * 0.54, node.cy - node.r * 0.56, 3.6, 0, Math.PI * 2);
      ctx.fill();

      // Unread pill if > 0
      if ((m.unreadCount || 0) > 0) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(node.cx - node.r * 0.54, node.cy - node.r * 0.56, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(m.unreadCount > 9 ? '9+' : String(m.unreadCount), node.cx - node.r * 0.54, node.cy - node.r * 0.56);
      }

      // Pixel bee sprite
      drawPixelBee(ctx, node.cx, node.cy - 3, m, clock, 2);

      // Member name cleanly below bottom vertex of hexagon
      ctx.fillStyle = m.state === 'killed' ? theme.muted : theme.fg;
      ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(truncateLabel(m.displayName || m.name, 14), node.cx, node.cy + node.r + 5);
      ctx.restore();
    }

    // 5. Hover tooltip pill
    if (hoveredMember) {
      const target = nodeByName.get(hoveredMember);
      if (target) {
        const m = target.member;
        const line1 = `${m.name} (${m.state})`;
        const line2 = m.lastTool ? `last: ${m.lastTool}` : m.model || m.role;
        ctx.save();
        ctx.font = 'bold 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
        const w1 = ctx.measureText(line1).width;
        ctx.font = '10px ui-monospace, monospace';
        const w2 = ctx.measureText(line2).width;
        const boxW = Math.min(width - 16, Math.max(w1, w2) + 18);
        const boxH = 34;
        const bx = Math.max(8, Math.min(width - boxW - 8, target.cx - boxW / 2));
        const by = target.cy - target.r - boxH - 6 > 4
          ? target.cy - target.r - boxH - 6
          : target.cy + target.r + 12;

        ctx.fillStyle = theme.tooltipBg;
        ctx.globalAlpha = 0.94;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 6);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = theme.tooltipFg;
        ctx.font = 'bold 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(line1, bx + 9, by + 13);
        ctx.fillStyle = '#fbbf24';
        ctx.font = '10px ui-monospace, monospace';
        ctx.fillText(truncateLabel(line2, 32), bx + 9, by + 26);
        ctx.restore();
      }
    }
  }

  /**
   * Create and manage a mounted Hive Canvas stage controller.
   */
  function mountHiveStage(canvas, handlers = {}) {
    let snapshot = null;
    let selectedMember = null;
    let hoveredMember = null;
    let layout = null;
    let rafId = null;
    let startTs = performance.now();
    let disposed = false;

    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => drawOnce())
      : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);

    function hitTest(clientX, clientY) {
      if (!layout) return null;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      for (let i = layout.nodes.length - 1; i >= 0; i -= 1) {
        const n = layout.nodes[i];
        const dx = x - n.cx;
        const dy = y - n.cy;
        if (dx * dx + dy * dy <= (n.r + 4) * (n.r + 4)) {
          return n.member.name;
        }
      }
      return null;
    }

    canvas.addEventListener('mousemove', (ev) => {
      const hit = hitTest(ev.clientX, ev.clientY);
      if (hit !== hoveredMember) {
        hoveredMember = hit;
        canvas.style.cursor = hit ? 'pointer' : 'default';
        drawOnce();
      }
    });

    canvas.addEventListener('mouseleave', () => {
      if (hoveredMember) {
        hoveredMember = null;
        canvas.style.cursor = 'default';
        drawOnce();
      }
    });

    canvas.addEventListener('click', (ev) => {
      const hit = hitTest(ev.clientX, ev.clientY);
      if (hit) {
        selectedMember = hit;
        drawOnce();
        handlers.onSelectMember?.(hit);
      }
    });

    function drawOnce() {
      if (disposed || !snapshot) return;
      const parentW = canvas.parentElement?.clientWidth || canvas.clientWidth || 380;
      const width = Math.max(280, Math.floor(parentW));
      layout = computeHiveLayout(snapshot, width);
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      if (canvas.width !== width * dpr || canvas.height !== layout.height * dpr) {
        canvas.width = width * dpr;
        canvas.height = layout.height * dpr;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${layout.height}px`;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      const clock = (performance.now() - startTs) / 1000;
      renderHiveFrame(ctx, snapshot, layout, { clock, selectedMember, hoveredMember });
    }

    function tick() {
      if (disposed) return;
      if (!document.hidden) {
        drawOnce();
      }
      rafId = window.requestAnimationFrame(tick);
    }

    function startLoop() {
      if (rafId !== null || disposed) return;
      rafId = window.requestAnimationFrame(tick);
    }

    function stopLoop() {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function setSnapshot(nextSnap, nextSelected) {
      snapshot = nextSnap;
      if (nextSelected !== undefined) selectedMember = nextSelected;
      drawOnce();
    }

    function capturePngBytes() {
      drawOnce();
      const dataUrl = canvas.toDataURL('image/png');
      const b64 = dataUrl.split(',')[1] || '';
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
      return out;
    }

    function captureAnimatedGifBytes() {
      if (!snapshot || !GLOBAL.SwarmHive.GifEncoder) {
        throw new Error('GIF encoder unavailable');
      }
      const w = 380;
      const simLayout = computeHiveLayout(snapshot, w);
      const h = Math.min(420, simLayout.height);
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const ctx = off.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingEnabled = false;

      const frames = [];
      const totalFrames = 18;
      for (let i = 0; i < totalFrames; i += 1) {
        const clock = (i / totalFrames) * 2.4;
        renderHiveFrame(ctx, snapshot, simLayout, {
          clock,
          selectedMember,
          hoveredMember: null,
        });
        const img = ctx.getImageData(0, 0, w, h);
        frames.push({ rgba: img.data, delayCs: 11 });
      }
      return GLOBAL.SwarmHive.GifEncoder.encodeGif(w, h, frames);
    }

    return {
      setSnapshot,
      setSelected(name) {
        selectedMember = name;
        drawOnce();
      },
      startLoop,
      stopLoop,
      capturePngBytes,
      captureAnimatedGifBytes,
      dispose() {
        disposed = true;
        stopLoop();
        ro?.disconnect();
      },
    };
  }

  GLOBAL.SwarmHive.HiveCanvas = {
    STATE_COLORS,
    computeHiveLayout,
    renderHiveFrame,
    mountHiveStage,
  };
})();
