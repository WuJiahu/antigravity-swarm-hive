/**
 * Safe Orca host bridge and XSS-safe DOM helper utilities.
 *
 * All dynamic text MUST be written via `textContent` (never `innerHTML`).
 */
(() => {
  'use strict';

  const GLOBAL = (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!GLOBAL.SwarmHive) GLOBAL.SwarmHive = {};

  function getOrca() {
    return GLOBAL.orca || null;
  }

  async function request(name, input) {
    const orca = getOrca();
    if (!orca?.plugin?.request) {
      throw new Error('Orca panel bridge is not available');
    }
    return orca.plugin.request(name, input);
  }

  async function readStorage(key, fallback = null) {
    const orca = getOrca();
    try {
      if (orca?.storage?.get) {
        const val = await orca.storage.get(key);
        return val === null || val === undefined ? fallback : val;
      }
    } catch {
      // ignore storage read error
    }
    return fallback;
  }

  async function writeStorage(key, value) {
    const orca = getOrca();
    try {
      if (orca?.storage?.set) {
        await orca.storage.set(key, value);
      }
    } catch {
      // ignore storage write error
    }
  }

  async function saveAs(options) {
    const orca = getOrca();
    if (!orca?.files?.saveAs) {
      throw new Error('Save dialog API is unavailable in this host');
    }
    return orca.files.saveAs(options);
  }

  function formatRelativeTime(iso) {
    if (!iso) return '';
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return '';
    const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diff < 60) return `${diff}s`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
    return `${Math.floor(diff / 86400)}d`;
  }

  function formatCompactNumber(num) {
    const n = Number(num) || 0;
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
  }

  function copyText(str) {
    if (!str) return false;
    try {
      if (navigator?.clipboard?.writeText) {
        void navigator.clipboard.writeText(str);
        return true;
      }
    } catch {
      // fallback below
    }
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  /**
   * Create a DOM element safely using properties/attributes/textContent (never innerHTML).
   */
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs && typeof attrs === 'object') {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'className' || k === 'class') {
          node.className = String(v);
        } else if (k === 'text') {
          node.textContent = String(v);
        } else if (k === 'dataset' && typeof v === 'object') {
          for (const [dk, dv] of Object.entries(v)) {
            if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
          }
        } else if (k.startsWith('on') && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (v === true) {
          node.setAttribute(k, '');
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    for (const child of children) {
      appendChildSafe(node, child);
    }
    return node;
  }

  function appendChildSafe(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      for (const item of child) appendChildSafe(parent, item);
      return;
    }
    if (child instanceof Node) {
      parent.appendChild(child);
      return;
    }
    parent.appendChild(document.createTextNode(String(child)));
  }

  GLOBAL.SwarmHive.api = {
    request,
    readStorage,
    writeStorage,
    saveAs,
    formatRelativeTime,
    formatCompactNumber,
    copyText,
    el,
    clear(node) {
      while (node && node.firstChild) node.removeChild(node.firstChild);
    },
  };
})();
