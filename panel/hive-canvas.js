/**
 * Clean-room Canvas 2D pixel-art honeycomb & 20x16 shaded bee renderer.
 *
 * Exports on `window.SwarmHive.HiveCanvas`:
 *  - `mountHiveStage(canvas, { compact?, onSelectMember? })`
 *  - `createBeePortraitCanvas(member, size, options)`
 *  - `getBeeAvatarDataUrl(member, size)`
 *  - `STATE_COLORS`, `renderBeeSprite`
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

  // Original 20x16 multi-tone shaded bee templates:
  // '.' empty, 'k' outline, 'h' highlight, 'b' primary body, 'd' shadow,
  // 's' stripe dark, 'S' stripe sheen, 'w' wing fill, 'W' wing sheen,
  // 'e' eye dark, 'x' eye glint, 'g' visor/goggle, 'a' cheek/antenna
  const BEE_SPRITE_DOWN = [
    '......a......a......',
    '.......k....k.......',
    '....WWk......kWW....',
    '...Wwwk.kkkk.kwwW...',
    '..WwwkkhhhhhhkkwwW..',
    '..WwkkhhbbbbbbkkwW..',
    '...kkhbbgbbbeexkb...',
    '..kShbbggggbbeekbk..',
    '.kSSdbbbbbbdbbbbdk..',
    'kSSddssbbssdbbbddk..',
    'kssddssbbssddbbddk..',
    '.kssddssbbssddddk...',
    '..kkksssssssskkk....',
    '.....k.k..k.k.......',
    '....................',
    '....................',
  ];

  const BEE_SPRITE_UP = [
    '...WW.a......a.WW...',
    '..WwwW.k....k.WwwW..',
    '.Wwwwwk......kwwwwW.',
    '.Wwwwkk.kkkk.kkwwwW.',
    '..WwwkhhhhhhhhkwwW..',
    '...kkhhbbbbbbbhkk...',
    '...kkhbbgbbbeexkk...',
    '..kShbbggggbbeekbk..',
    '.kSSdbbbbbbdbbbbdk..',
    'kSSddssbbssdbbbddk..',
    'kssddssbbssddbbddk..',
    '.kssddssbbssddddk...',
    '..kkksssssssskkk....',
    '.....k.k..k.k.......',
    '....................',
    '....................',
  ];

  const WORKER_ACCENTS = ['#38bdf8', '#a78bfa', '#f472b6', '#2dd4bf', '#fb7185', '#a3e635'];

  function hashString(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function resolveBeePalette(member) {
    const role = String(member?.role || 'worker').toLowerCase();
    const isSubagent = Boolean(member?.typeName);
    const workerAccent = WORKER_ACCENTS[hashString(member?.name) % WORKER_ACCENTS.length];

    if (role === 'coordinator') {
      return {
        outline: '#1c1917',
        highlight: '#fef08a',
        body: '#f59e0b',
        shadow: '#b45309',
        stripe: '#451a03',
        stripeSheen: '#78350f',
        wing: '#fefce8',
        wingSheen: '#ffffff',
        accent: '#fef08a',
        antenna: '#fbbf24',
      };
    }
    if (role === 'verifier') {
      return {
        outline: '#0f172a',
        highlight: '#a7f3d0',
        body: '#10b981',
        shadow: '#047857',
        stripe: '#064e3b',
        stripeSheen: '#065f46',
        wing: '#ecfdf5',
        wingSheen: '#ffffff',
        accent: '#fde047',
        antenna: '#34d399',
      };
    }
    if (role === 'monitor') {
      return {
        outline: '#0f172a',
        highlight: '#bae6fd',
        body: '#0ea5e9',
        shadow: '#0369a1',
        stripe: '#0c4a6e',
        stripeSheen: '#075985',
        wing: '#f0f9ff',
        wingSheen: '#ffffff',
        accent: '#fef08a',
        antenna: '#38bdf8',
      };
    }
    if (role === 'narrator') {
      return {
        outline: '#1e1b4b',
        highlight: '#e9d5ff',
        body: '#a855f7',
        shadow: '#7e22ce',
        stripe: '#3b0764',
        stripeSheen: '#581c87',
        wing: '#faf5ff',
        wingSheen: '#ffffff',
        accent: '#fbcfe8',
        antenna: '#c084fc',
      };
    }
    if (isSubagent) {
      return {
        outline: '#0f172a',
        highlight: '#c7d2fe',
        body: '#6366f1',
        shadow: '#4338ca',
        stripe: '#1e1b4b',
        stripeSheen: '#312e81',
        wing: '#eef2ff',
        wingSheen: '#ffffff',
        accent: workerAccent,
        antenna: '#818cf8',
      };
    }
    return {
      outline: '#18181b',
      highlight: '#fde68a',
      body: '#fbbf24',
      shadow: '#d97706',
      stripe: '#292524',
      stripeSheen: '#57534e',
      wing: '#f8fafc',
      wingSheen: '#ffffff',
      accent: workerAccent,
      antenna: workerAccent,
    };
  }

  function getThemeColors() {
    const isLight =
      document.documentElement.classList.contains('light') ||
      document.documentElement.dataset.theme === 'light';
    if (isLight) {
      return {
        mode: 'light',
        bg: '#f8fafc',
        gridDot: 'rgba(15, 23, 42, 0.08)',
        hexFill: '#ffffff',
        hexEmpty: '#f1f5f9',
        hexStroke: 'rgba(217, 119, 6, 0.28)',
        tierBg: 'rgba(245, 158, 11, 0.06)',
        fg: '#111827',
        muted: '#64748b',
        edge: 'rgba(100, 116, 139, 0.28)',
        edgeHot: '#d97706',
        tooltipBg: '#0f172a',
        tooltipFg: '#f8fafc',
        portraitBg: '#1b2029',
        portraitBorder: 'rgba(15, 23, 42, 0.14)',
      };
    }
    return {
      mode: 'dark',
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
      portraitBg: '#141820',
      portraitBorder: 'rgba(245, 158, 11, 0.24)',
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

  function renderBeeSprite(ctx, cx, cy, member, phaseClock = 0, pxSize = 2) {
    const state = member?.state || 'waiting';
    const isKilled = state === 'killed';
    const isStopped = state === 'stopped';
    const isWorking = state === 'working';
    const pal = resolveBeePalette(member);

    const flapFast = isWorking && Math.floor(phaseClock * 12) % 2 === 1;
    const flapSlow = !isWorking && !isKilled && !isStopped && Math.floor(phaseClock * 3) % 2 === 1;
    const rows = flapFast || flapSlow ? BEE_SPRITE_UP : BEE_SPRITE_DOWN;

    const hoverY = isWorking
      ? Math.round(Math.sin(phaseClock * 7) * 2)
      : state === 'waiting'
        ? Math.round(Math.sin(phaseClock * 2.5) * 1.2)
        : 0;

    const ox = Math.round(cx - (20 * pxSize) / 2);
    const oy = Math.round(cy - (14 * pxSize) / 2) + hoverY;

    ctx.save();
    if (isKilled) ctx.globalAlpha = 0.34;
    else if (isStopped) ctx.globalAlpha = 0.68;

    // Role accessory above head
    if (member?.role === 'coordinator') {
      // 3-tooth shaded crown with gem
      ctx.fillStyle = isKilled ? '#64748b' : '#f59e0b';
      ctx.fillRect(ox + 7 * pxSize, oy + 1 * pxSize, 6 * pxSize, 2 * pxSize);
      ctx.fillStyle = isKilled ? '#94a3b8' : '#fef08a';
      ctx.fillRect(ox + 7 * pxSize, oy - 1 * pxSize, pxSize, 2 * pxSize);
      ctx.fillRect(ox + 9.5 * pxSize, oy - 2 * pxSize, pxSize, 3 * pxSize);
      ctx.fillRect(ox + 12 * pxSize, oy - 1 * pxSize, pxSize, 2 * pxSize);
      ctx.fillStyle = isKilled ? '#64748b' : '#ef4444';
      ctx.fillRect(ox + 9.5 * pxSize, oy + 1 * pxSize, pxSize, pxSize);
    } else if (member?.role === 'verifier') {
      // Emerald loupe shine
      ctx.fillStyle = isKilled ? '#64748b' : '#a7f3d0';
      ctx.fillRect(ox + 15 * pxSize, oy + 5 * pxSize, 2 * pxSize, 2 * pxSize);
    }

    const colorMap = isKilled
      ? {
          k: '#475569',
          h: '#94a3b8',
          b: '#64748b',
          d: '#475569',
          s: '#334155',
          S: '#475569',
          w: '#94a3b8',
          W: '#cbd5e1',
          e: '#334155',
          x: '#cbd5e1',
          g: '#94a3b8',
          a: '#94a3b8',
        }
      : {
          k: pal.outline,
          h: pal.highlight,
          b: pal.body,
          d: pal.shadow,
          s: pal.stripe,
          S: pal.stripeSheen,
          w: pal.wing,
          W: pal.wingSheen,
          e: '#09090b',
          x: '#ffffff',
          g: pal.accent,
          a: pal.antenna,
        };

    for (let y = 0; y < rows.length; y += 1) {
      const row = rows[y];
      for (let x = 0; x < row.length; x += 1) {
        const ch = row[x];
        if (ch === '.') continue;
        const fill = colorMap[ch];
        if (!fill) continue;
        ctx.fillStyle = fill;
        ctx.fillRect(ox + x * pxSize, oy + y * pxSize, pxSize, pxSize);
      }
    }

    // Working kinetic spark dots
    if (isWorking && pxSize >= 1.5) {
      const sparkStep = Math.floor(phaseClock * 6) % 3;
      ctx.fillStyle = '#fef08a';
      if (sparkStep === 0) ctx.fillRect(ox + 1 * pxSize, oy + 8 * pxSize, pxSize, pxSize);
      if (sparkStep === 1) ctx.fillRect(ox + 0, oy + 10 * pxSize, pxSize, pxSize);
      if (sparkStep === 2) ctx.fillRect(ox + 2 * pxSize, oy + 11 * pxSize, pxSize, pxSize);
    }

    // Status corner emblem
    if (state === 'quota') {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(ox + 15 * pxSize, oy - pxSize, 4 * pxSize, 5 * pxSize);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ox + 16.5 * pxSize, oy, pxSize, 2 * pxSize);
      ctx.fillRect(ox + 16.5 * pxSize, oy + 3 * pxSize, pxSize, pxSize);
    } else if (state === 'stalled') {
      ctx.fillStyle = '#f97316';
      ctx.fillRect(ox + 16 * pxSize, oy - pxSize, 2 * pxSize, 3 * pxSize);
      ctx.fillRect(ox + 16 * pxSize, oy + 3 * pxSize, 2 * pxSize, pxSize);
    } else if (state === 'done') {
      ctx.fillStyle = '#10b981';
      ctx.fillRect(ox + 15 * pxSize, oy + 10 * pxSize, 4 * pxSize, 4 * pxSize);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ox + 16 * pxSize, oy + 11.5 * pxSize, pxSize, pxSize);
      ctx.fillRect(ox + 17 * pxSize, oy + 10.5 * pxSize, pxSize, pxSize);
    } else if (isStopped) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = `bold ${Math.max(8, pxSize * 5)}px ui-monospace, monospace`;
      const bob = Math.floor(phaseClock * 2) % 2;
      ctx.fillText('z', ox + 15 * pxSize, oy + (bob ? 2 : 4));
      ctx.fillText('Z', ox + 18 * pxSize, oy - 1);
    }

    ctx.restore();
  }

  /**
   * Paint a crisp square portrait canvas for Overview/Members/Board/Inspector cards.
   */
  function paintBeePortrait(canvas, member, size = 48, options = {}) {
    const dpr = options.forceOneDpr ? 1 : Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    const theme = getThemeColors();
    const stateColor = STATE_COLORS[member?.state] || STATE_COLORS.stopped;

    if (!options.transparentBg) {
      const r = Math.max(6, Math.round(size * 0.2));
      ctx.fillStyle = theme.portraitBg;
      ctx.beginPath();
      ctx.roundRect(0, 0, size, size, r);
      ctx.fill();

      // Subtle inner honeycomb ring
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.16)';
      ctx.lineWidth = 1;
      drawHexagon(ctx, size / 2, size / 2, size * 0.42);
      ctx.stroke();
    }

    const pxSize = size >= 64 ? 2.6 : size >= 40 ? 1.8 : size >= 28 ? 1.3 : 0.95;
    renderBeeSprite(ctx, size / 2, size / 2 + 1, member, 0.3, pxSize);

    if (!options.hideDot && size >= 26) {
      const dotR = size >= 44 ? 4 : 3;
      ctx.fillStyle = stateColor;
      ctx.beginPath();
      ctx.arc(size - dotR - 3, dotR + 3, dotR, 0, Math.PI * 2);
      ctx.fill();
    }

    return canvas;
  }

  function createBeePortraitCanvas(member, size = 48, options = {}) {
    const canvas = document.createElement('canvas');
    canvas.className = size <= 24 ? 'hive-mini-avatar' : 'hive-bee-portrait';
    return paintBeePortrait(canvas, member, size, options);
  }

  const avatarUrlCache = new Map();

  function getBeeAvatarDataUrl(member, size = 38) {
    const theme = getThemeColors().mode;
    const key = `${member?.name}|${member?.role}|${member?.state}|${member?.typeName || ''}|${theme}|${size}`;
    if (avatarUrlCache.has(key)) return avatarUrlCache.get(key);

    const canvas = document.createElement('canvas');
    paintBeePortrait(canvas, member, size, {
      transparentBg: true,
      hideDot: true,
      forceOneDpr: true,
    });
    const url = canvas.toDataURL('image/png');
    if (avatarUrlCache.size > 140) {
      avatarUrlCache.delete(avatarUrlCache.keys().next().value);
    }
    avatarUrlCache.set(key, url);
    return url;
  }

  function truncateLabel(text, max = 12) {
    const s = String(text || '');
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
  }

  function computeCompactLayout(snapshot, width) {
    const members = Array.isArray(snapshot?.members) ? snapshot.members : [];
    const lead = members.find((m) => m.role === 'coordinator') || members[0];
    const rest = members.filter((m) => m !== lead);

    const hexR = 25;
    const nodes = [];
    const tiers = [];

    const hasWorkers = rest.length > 0;
    const rowsNeeded = hasWorkers ? Math.ceil(rest.length / Math.max(2, Math.floor((width - 110) / 76))) : 0;
    const totalRows = Math.max(1, rowsNeeded);
    const rowH = hexR * 2 + 28;
    const height = Math.max(138, 28 + totalRows * rowH);

    tiers.push({
      title: snapshot?.meta?.kind === 'subagent' ? 'LIVE SUBAGENT HIVE' : 'LIVE SWARM HIVE',
      y: 8,
      h: height - 16,
    });

    if (lead) {
      nodes.push({
        member: lead,
        cx: hasWorkers ? 54 : width / 2,
        cy: Math.round(height / 2) + 2,
        r: hexR + 2,
      });
    }

    if (hasWorkers) {
      const startZoneX = 104;
      const zoneW = Math.max(140, width - startZoneX - 18);
      const cols = Math.max(2, Math.floor(zoneW / 76));
      const actualCols = Math.min(cols, rest.length);
      const spacingX = Math.min(92, zoneW / Math.max(1, actualCols));
      const rows = Math.ceil(rest.length / cols);

      for (let i = 0; i < rest.length; i += 1) {
        const r = Math.floor(i / cols);
        const c = i % cols;
        const inThisRow = Math.min(cols, rest.length - r * cols);
        const rowLeft = startZoneX + (zoneW - (inThisRow - 1) * spacingX) / 2;
        const cx = rowLeft + c * spacingX;
        const cy = 28 + hexR + 10 + r * rowH + (rows === 1 ? (height - 40 - rowH) / 2 : 0);
        nodes.push({
          member: rest[i],
          cx,
          cy,
          r: hexR,
        });
      }
    }

    return {
      width,
      height,
      compact: true,
      tiers,
      nodes,
      nodeByName: new Map(nodes.map((n) => [n.member.name, n])),
    };
  }

  function computeFullHiveLayout(snapshot, width) {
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
    const hexR = usableW >= 410 ? 34 : 31;
    const rowStepY = hexR * 2 + 34;

    const nodes = [];
    const tiers = [];

    let cursorY = 16;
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

    for (const grp of groups) {
      const numRows = Math.ceil(grp.members.length / cols);
      const tierH = 26 + numRows * rowStepY;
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
      height: Math.max(290, cursorY + 12),
      compact: false,
      tiers,
      nodes,
      nodeByName: new Map(nodes.map((n) => [n.member.name, n])),
    };
  }

  function renderHiveFrame(ctx, snapshot, layout, options = {}) {
    const { clock = 0, selectedMember = null, hoveredMember = null } = options;
    const theme = getThemeColors();
    const { width, height, compact, tiers, nodes, nodeByName } = layout;

    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = theme.gridDot;
    for (let y = 10; y < height; y += 20) {
      for (let x = (y % 40 === 10 ? 10 : 20); x < width; x += 20) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }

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
      ctx.font = 'bold 9.5px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(truncateLabel(tier.title.toUpperCase(), 38), 18, tier.y + 15);
      ctx.restore();
    }

    const edges = Array.isArray(snapshot?.edges) ? snapshot.edges : [];
    const focusName = hoveredMember || selectedMember;

    for (let i = 0; i < edges.length; i += 1) {
      const edge = edges[i];
      const src = nodeByName.get(edge.from);
      const dst = nodeByName.get(edge.to);
      if (!src || !dst) continue;

      const isHot = !focusName || edge.from === focusName || edge.to === focusName;
      const midX = (src.cx + dst.cx) / 2 + ((i % 2 === 0 ? 1 : -1) * 12);
      const midY = (src.cy + dst.cy) / 2 - 10;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(src.cx, src.cy);
      ctx.quadraticCurveTo(midX, midY, dst.cx, dst.cy);
      ctx.strokeStyle = isHot && focusName ? theme.edgeHot : theme.edge;
      ctx.lineWidth = isHot && focusName ? 2 : 1.1;
      ctx.globalAlpha = focusName && !isHot ? 0.2 : 0.85;
      ctx.stroke();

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

    const spritePx = compact ? 1.45 : 1.9;
    for (const node of nodes) {
      const m = node.member;
      const stateColor = STATE_COLORS[m.state] || STATE_COLORS.stopped;
      const isSelected = selectedMember === m.name;
      const isHovered = hoveredMember === m.name;

      ctx.save();
      drawHexagon(ctx, node.cx, node.cy, node.r);
      ctx.fillStyle = m.state === 'killed' ? theme.hexEmpty : theme.hexFill;
      ctx.fill();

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

      ctx.fillStyle = stateColor;
      ctx.beginPath();
      ctx.arc(node.cx + node.r * 0.54, node.cy - node.r * 0.56, compact ? 3 : 3.6, 0, Math.PI * 2);
      ctx.fill();

      if ((m.unreadCount || 0) > 0) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(node.cx - node.r * 0.54, node.cy - node.r * 0.56, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(m.unreadCount > 9 ? '9+' : String(m.unreadCount), node.cx - node.r * 0.54, node.cy - node.r * 0.56);
      }

      renderBeeSprite(ctx, node.cx, node.cy - 2, m, clock, spritePx);

      ctx.fillStyle = m.state === 'killed' ? theme.muted : theme.fg;
      ctx.font = `600 ${compact ? 9.5 : 10.5}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(
        truncateLabel(m.displayName || m.name, compact ? 10 : 14),
        node.cx,
        node.cy + node.r + (compact ? 3 : 5)
      );
      ctx.restore();
    }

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
        const by = target.cy - target.r - boxH - 4 > 4
          ? target.cy - target.r - boxH - 4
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

  function mountHiveStage(canvas, handlers = {}) {
    const compact = Boolean(handlers.compact);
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
      layout = compact ? computeCompactLayout(snapshot, width) : computeFullHiveLayout(snapshot, width);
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
      const simLayout = compact ? computeCompactLayout(snapshot, w) : computeFullHiveLayout(snapshot, w);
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
    renderBeeSprite,
    createBeePortraitCanvas,
    getBeeAvatarDataUrl,
    computeFullHiveLayout,
    renderHiveFrame,
    mountHiveStage,
  };
})();
