/**
 * Overview view: compact live pixel-bee Hive strip, GOAL & task progress summary,
 * threads breakdown, The Team portrait cards, edited files hotspots, and progress frames.
 */
(() => {
  'use strict';

  const GLOBAL = (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!GLOBAL.SwarmHive) GLOBAL.SwarmHive = {};
  if (!GLOBAL.SwarmHive.views) GLOBAL.SwarmHive.views = {};

  const frameCache = new Map();
  let compactController = null;
  let compactCanvas = null;

  function disposeOverview() {
    if (compactController) {
      compactController.dispose();
      compactController = null;
      compactCanvas = null;
    }
  }

  function renderOverview(container, ctx) {
    const { snapshot, lang, onSelectMember, onOpenTab, onStatusFlash, selectedMember } = ctx;
    const { api, i18n, HiveCanvas } = GLOBAL.SwarmHive;
    const { el, clear, formatCompactNumber, formatRelativeTime, copyText, request, saveAs } = api;
    const tr = (k, v) => i18n.t(lang, k, v);

    if (!snapshot) {
      disposeOverview();
      clear(container);
      return;
    }

    // Preserve compact canvas animation smoothly if already mounted in this Overview container
    const prevCompactWrap = container.querySelector('.hive-compact-wrap');
    const canKeepCompact =
      Boolean(compactController) &&
      Boolean(compactCanvas?.isConnected) &&
      prevCompactWrap &&
      prevCompactWrap.parentElement === container;

    if (canKeepCompact) {
      // Clear everything after prevCompactWrap
      while (prevCompactWrap.nextSibling) {
        prevCompactWrap.nextSibling.remove();
      }
    } else {
      disposeOverview();
      clear(container);

      const canvas = el('canvas', { className: 'hive-compact-canvas' });
      compactCanvas = canvas;
      compactController = HiveCanvas.mountHiveStage(canvas, {
        compact: true,
        onSelectMember: (name) => onSelectMember?.(name),
      });

      const bar = el(
        'div',
        { className: 'hive-stage-bar' },
        el('strong', { id: 'hive-compact-title', className: 'hive-stage-title', text: snapshot.meta?.title || '' }),
        el(
          'div',
          { className: 'hive-stage-actions' },
          el('button', {
            type: 'button',
            className: 'hive-btn',
            text: tr('btnExportPng'),
            onClick: async () => {
              try {
                const bytes = compactController.capturePngBytes();
                const res = await saveAs({
                  suggestedName: `${snapshot.meta.id.slice(0, 8)}-hive.png`,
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
            className: 'hive-btn hive-btn-primary',
            text: tr('btnExportGif'),
            onClick: async () => {
              try {
                const bytes = compactController.captureAnimatedGifBytes();
                const res = await saveAs({
                  suggestedName: `${snapshot.meta.id.slice(0, 8)}-hive.gif`,
                  mimeType: 'image/gif',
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
            text: tr('expandHive'),
            onClick: () => onOpenTab?.('hive'),
          })
        )
      );

      container.appendChild(el('div', { className: 'hive-stage-wrap hive-compact-wrap' }, bar, canvas));
      compactController.startLoop();
    }

    const compactTitle = container.querySelector('#hive-compact-title');
    if (compactTitle) {
      compactTitle.textContent = snapshot.meta?.title || '';
      compactTitle.title = snapshot.meta?.title || '';
    }
    compactController.setSnapshot(snapshot, selectedMember);

    // 1. GOAL + Task Summary + Compact KPIs
    const stats = snapshot.stats || {};
    const totalTokens = (stats.totalInputTokens || 0) + (stats.totalOutputTokens || 0);
    const workers = (snapshot.members || []).filter(
      (m) => m.role !== 'coordinator' && m.role !== 'monitor' && m.role !== 'narrator'
    );
    const doneWorkers = workers.filter((m) => m.state === 'done' || m.state === 'killed').length;
    const totalWorkers = workers.length || (snapshot.members || []).length;
    const donePct = totalWorkers > 0 ? Math.round((doneWorkers / totalWorkers) * 100) : 0;

    const summaryBar = el(
      'div',
      { className: 'hive-summary-bar' },
      el('span', { className: 'hive-dot dot-done' }),
      el('span', {
        style: 'font-weight:600;',
        text: tr('tasksDoneSummary', { done: doneWorkers, total: totalWorkers }),
      }),
      el(
        'div',
        { className: 'hive-progress-track', style: 'flex:1;min-width:60px;' },
        el('div', { className: 'hive-progress-fill', style: `width:${donePct}%` })
      ),
      el('span', { style: 'font-size:10.5px;color:var(--hive-fg-muted);', text: `${donePct}%` })
    );

    const kpiGrid = el(
      'div',
      { className: 'hive-kpi-grid' },
      el('div', { className: 'hive-kpi' }, el('span', { className: 'hive-kpi-val', text: String(stats.working || 0) }), el('span', { className: 'hive-kpi-lbl', text: tr('statWorking') })),
      el('div', { className: 'hive-kpi' }, el('span', { className: 'hive-kpi-val', text: String(stats.waiting || 0) }), el('span', { className: 'hive-kpi-lbl', text: tr('statWaiting') })),
      el('div', { className: 'hive-kpi' }, el('span', { className: 'hive-kpi-val', text: String(stats.done || 0) }), el('span', { className: 'hive-kpi-lbl', text: tr('statDone') })),
      el('div', { className: 'hive-kpi' }, el('span', { className: 'hive-kpi-val', text: String(stats.messageCount || 0) }), el('span', { className: 'hive-kpi-lbl', text: tr('statMessages') })),
      el('div', { className: 'hive-kpi' }, el('span', { className: 'hive-kpi-val', text: formatCompactNumber(totalTokens) }), el('span', { className: 'hive-kpi-lbl', text: tr('statTokens') }))
    );

    const goalChildren = [
      el('div', { className: 'hive-card-title' }, el('span', { text: tr('goalCardTitle') }), el('span', { text: snapshot.meta?.sourceLabel || '' })),
      el('div', { style: 'font-weight:700;font-size:13px;', text: snapshot.meta?.goalTitle || snapshot.meta?.title || '' }),
    ];
    if (snapshot.meta?.goalLine) {
      goalChildren.push(el('div', { style: 'color:var(--hive-fg-muted);font-size:11.5px;', text: snapshot.meta.goalLine }));
    }
    if (snapshot.meta?.narratorSummary) {
      goalChildren.push(
        el(
          'div',
          { style: 'padding:6px 8px;border-radius:6px;background:var(--hive-bg);border:1px solid var(--hive-border);font-size:11px;' },
          el('strong', { text: `${tr('narratorNote')}: ` }),
          snapshot.meta.narratorSummary
        )
      );
    }
    goalChildren.push(summaryBar, kpiGrid);
    container.appendChild(el('div', { className: 'hive-card' }, ...goalChildren));

    // 2. Threads Breakdown
    const memberMap = new Map((snapshot.members || []).map((m) => [m.name, m]));
    const threads = snapshot.threads || [];
    if (threads.length > 0) {
      const threadsCard = el('div', { className: 'hive-card' });
      threadsCard.appendChild(el('div', { className: 'hive-card-title' }, el('span', { text: tr('workforceTier') })));

      for (const th of threads) {
        const pct = th.totalCount > 0 ? Math.round((th.doneCount / th.totalCount) * 100) : 0;
        const chipRow = el('div', { className: 'hive-chip-row' });
        for (const name of th.memberNames || []) {
          const m = memberMap.get(name);
          if (!m) continue;
          chipRow.appendChild(
            el(
              'button',
              {
                type: 'button',
                className: 'hive-chip',
                title: `${m.name} · ${tr(`state_${m.state}`)}${m.task ? ` — ${m.task}` : ''}`,
                onClick: () => onSelectMember?.(m.name),
              },
              el('span', { className: `hive-dot dot-${m.state}` }),
              el('span', { text: m.displayName || m.name }),
              m.stepCount ? el('span', { style: 'color:var(--hive-fg-muted);font-size:10px;', text: `${m.stepCount}s` }) : null
            )
          );
        }

        threadsCard.appendChild(
          el(
            'div',
            { className: 'hive-thread-item' },
            el(
              'div',
              { className: 'hive-thread-head' },
              el('span', { text: th.title }),
              el('span', { style: 'color:var(--hive-fg-muted);font-size:11px;', text: `${th.doneCount}/${th.totalCount}` })
            ),
            th.goal ? el('div', { style: 'font-size:11px;color:var(--hive-fg-muted);', text: th.goal }) : null,
            el('div', { className: 'hive-progress-track' }, el('div', { className: 'hive-progress-fill', style: `width:${pct}%` })),
            chipRow
          )
        );
      }
      container.appendChild(threadsCard);
    }

    // 3. The Team (pixel bee portrait cards)
    const teamCard = el('div', { className: 'hive-card' });
    teamCard.appendChild(
      el(
        'div',
        { className: 'hive-card-title' },
        el('span', { text: tr('teamSectionTitle') }),
        el('button', {
          type: 'button',
          className: 'hive-btn',
          text: `${tr('tabMembers')} (${(snapshot.members || []).length})`,
          onClick: () => onOpenTab?.('members'),
        })
      )
    );
    for (const m of (snapshot.members || []).slice(0, 8)) {
      const portrait = HiveCanvas.createBeePortraitCanvas(m, 44);
      teamCard.appendChild(
        el(
          'div',
          {
            className: 'hive-team-row',
            onClick: () => onSelectMember?.(m.name),
          },
          portrait,
          el(
            'div',
            { className: 'hive-team-info' },
            el(
              'div',
              { className: 'hive-member-head' },
              el('strong', { text: m.displayName || m.name }),
              el('span', { className: 'hive-badge', text: tr(`state_${m.state}`) }),
              m.model ? el('span', { className: 'hive-badge', text: m.model }) : null
            ),
            el('div', {
              className: 'hive-team-sub',
              text: m.task || m.lastTool || (m.lastActivityAt ? formatRelativeTime(m.lastActivityAt) : m.role),
            })
          )
        )
      );
    }
    container.appendChild(teamCard);

    // 4. Edited files hotspot list
    const editedFiles = snapshot.editedFiles || [];
    if (editedFiles.length > 0) {
      const filesCard = el('div', { className: 'hive-card' });
      filesCard.appendChild(el('div', { className: 'hive-card-title' }, el('span', { text: tr('editedFilesTitle') })));
      for (const f of editedFiles.slice(0, 12)) {
        const row = el(
          'div',
          {
            className: 'hive-file-row',
            title: f.path,
            onClick: () => {
              if (copyText(f.path)) {
                const orig = row.dataset.copied;
                if (!orig) {
                  row.dataset.copied = '1';
                  const tag = el('span', { className: 'hive-badge live', text: tr('copiedPath') });
                  row.appendChild(tag);
                  setTimeout(() => {
                    tag.remove();
                    delete row.dataset.copied;
                  }, 1400);
                }
              }
            },
          },
          el('span', { className: 'hive-file-path', text: f.path }),
          el(
            'span',
            { style: 'display:inline-flex;align-items:center;gap:4px;flex-shrink:0;' },
            el('span', { className: 'hive-badge', text: f.members.join(', ') }),
            el('span', { className: 'hive-badge', text: `×${f.count}` })
          )
        );
        filesCard.appendChild(row);
      }
      container.appendChild(filesCard);
    }

    // 5. Lazy-loaded Progress Frames
    const frames = snapshot.frames || [];
    if (frames.length > 0) {
      const framesCard = el('div', { className: 'hive-card' });
      framesCard.appendChild(
        el(
          'div',
          { className: 'hive-card-title' },
          el('span', { text: tr('framesTitle') }),
          el('span', { text: snapshot.meta?.updatedAt ? formatRelativeTime(snapshot.meta.updatedAt) : '' })
        )
      );
      const grid = el('div', { className: 'hive-frames-grid' });
      for (const fr of frames) {
        const img = el('img', { alt: fr.caption || fr.path });
        const card = el(
          'div',
          {
            className: 'hive-frame-card',
            onClick: () => {
              if (!img.src) return;
              const modal = el(
                'div',
                {
                  className: 'hive-drawer-backdrop',
                  style: 'align-items:center;justify-content:center;padding:14px;',
                  onClick: () => modal.remove(),
                },
                el(
                  'div',
                  { className: 'hive-card', style: 'max-width:95%;max-height:90%;overflow:auto;' },
                  el('img', { src: img.src, style: 'max-width:100%;max-height:72vh;border-radius:4px;' }),
                  el('div', { className: 'hive-hint', text: fr.caption || fr.path })
                )
              );
              document.body.appendChild(modal);
            },
          },
          img,
          el('div', { className: 'hive-frame-cap', text: fr.caption || fr.path })
        );
        grid.appendChild(card);

        const cacheKey = `${snapshot.meta.id}\0${fr.path}`;
        const cached = frameCache.get(cacheKey);
        if (cached) {
          img.src = cached;
        } else {
          void request('hive.frame', { sessionId: snapshot.meta.id, path: fr.path })
            .then((res) => {
              if (res?.ok && res.dataUrl) {
                if (frameCache.size > 40) frameCache.delete(frameCache.keys().next().value);
                frameCache.set(cacheKey, res.dataUrl);
                if (img.isConnected) img.src = res.dataUrl;
              }
            })
            .catch(() => {});
        }
      }
      framesCard.appendChild(grid);
      container.appendChild(framesCard);
    }
  }

  GLOBAL.SwarmHive.views.overview = { renderOverview, disposeOverview };
})();
