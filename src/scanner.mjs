/**
 * Clean-room local Antigravity brain scanner and safe frame resolver.
 *
 * Strictly read-only: discovers local Antigravity brain directories under
 * `~/.gemini/<profile>/brain`, Orca managed `agy-sessions/<slot>/brain`
 * (and legacy `antigravity-acp/brain`), plus optional user-configured
 * directories; indexes both native `/swarm` sessions and `invoke_subagent`
 * sessions; and validates screenshot/frame file paths against
 * directory-containment rules.
 */
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, isAbsolute, join, resolve as resolvePath, sep } from 'node:path';

export const UUID_DIR_RE = /^[0-9a-f-]{8,}$/i;
export const DEFAULT_SCAN_TTL_MS = 2500;
export const MAX_FRAME_BYTES = 650 * 1024;

export const FRAME_MIME_BY_EXT = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
});

const SUBAGENT_CID_RE = /"conversationId"\s*:\s*"([0-9a-f-]{8,})"/gi;
const ORCA_SLOT_HASH_RE = /^[0-9a-f]{16,}$/i;
const MAX_INDEX_TRANSCRIPT_BYTES = 8 * 1024 * 1024;
const ACTIVE_WINDOW_MS = 90 * 1000;
const ROOT_DIR_REVALIDATE_MS = 15 * 1000;
const COLD_SESSION_AGE_MS = 10 * 60 * 1000;
const COLD_SESSION_REVALIDATE_MS = 15 * 1000;

function safeStat(filePath) {
  try {
    return statSync(filePath);
  } catch {
    return null;
  }
}

function safeReaddir(dirPath) {
  try {
    return readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
}

function safeRealpath(targetPath) {
  try {
    return realpathSync(targetPath);
  } catch {
    return null;
  }
}

function safeReadJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function isContained(targetReal, rootReal) {
  if (!targetReal || !rootReal) return false;
  if (targetReal === rootReal) return true;
  const prefix = rootReal.endsWith(sep) ? rootReal : `${rootReal}${sep}`;
  return targetReal.startsWith(prefix);
}

function expandHome(rawPath, homeDir = homedir()) {
  const trimmed = String(rawPath || '').trim();
  if (!trimmed) return '';
  if (trimmed === '~') return homeDir;
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return join(homeDir, trimmed.slice(2));
  }
  return trimmed;
}

function isOrcaSessionsDir(dirPath) {
  return basename(dirPath).toLowerCase() === 'agy-sessions';
}

function formatOrcaSlotLabel(slotName, hashLen = 8) {
  const clean = String(slotName || '').trim();
  if (!clean) return 'orca';
  if (ORCA_SLOT_HASH_RE.test(clean)) {
    return `orca:${clean.slice(0, hashLen).toLowerCase()}`;
  }
  return `orca:${clean}`;
}

function getDefaultOrcaDataDirs(homeDir, platform, env) {
  if (platform === 'win32') {
    const appData = env?.APPDATA || join(homeDir, 'AppData', 'Roaming');
    return [join(appData, 'orca')];
  }
  if (platform === 'darwin') {
    return [join(homeDir, 'Library', 'Application Support', 'orca')];
  }
  const xdgConfig = env?.XDG_CONFIG_HOME || join(homeDir, '.config');
  return [join(xdgConfig, 'orca')];
}

function collectContainerBrains(containerDir, candidates) {
  const fromOrcaSessions = isOrcaSessionsDir(containerDir);
  let added = 0;
  for (const entry of safeReaddir(containerDir)) {
    if (!entry.isDirectory()) continue;
    const nestedBrain = join(containerDir, entry.name, 'brain');
    const st = safeStat(nestedBrain);
    if (!st?.isDirectory()) continue;
    candidates.push({
      dir: nestedBrain,
      label: fromOrcaSessions ? formatOrcaSlotLabel(entry.name) : entry.name,
      orcaSlot: fromOrcaSessions ? entry.name : '',
    });
    added += 1;
  }
  return added;
}

/**
 * Strip stray outer quotes that Antigravity's serializer sometimes emits inside JSON tool args.
 */
export function unquoteToolString(value) {
  if (typeof value !== 'string') return '';
  let s = value.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      const parsed = JSON.parse(s);
      if (typeof parsed === 'string') s = parsed;
    } catch {
      s = s.slice(1, -1);
    }
  }
  return s.trim();
}

function cleanTitleText(raw) {
  if (typeof raw !== 'string') return '';
  const stripped = raw
    .replace(/<\/?[A-Z_]+>/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return '';
  return stripped.length > 72 ? `${stripped.slice(0, 69).trimEnd()}...` : stripped;
}

/**
 * Discover readable local Antigravity brain directories.
 *
 * @param {string} [extraDirsCsv] Comma-separated user-configured data, container, or brain directories.
 * @param {string[]} [defaultRoots] Optional explicit list of brain root directories (mainly for tests).
 * @param {{ homeDir?: string, platform?: string, env?: Record<string, string | undefined> }} [envOptions]
 * @returns {{ rootDir: string, sourceLabel: string }[]}
 */
export function discoverBrainRoots(extraDirsCsv = '', defaultRoots, envOptions = {}) {
  const homeDir = envOptions?.homeDir || homedir();
  const platform = envOptions?.platform || process.platform;
  const env = envOptions?.env || process.env;
  const candidates = [];

  if (Array.isArray(defaultRoots)) {
    for (const item of defaultRoots) {
      if (!item) continue;
      if (typeof item === 'string') {
        candidates.push({ dir: item, label: basename(dirnameOrSelf(item)), orcaSlot: '' });
      } else if (item.rootDir) {
        candidates.push({
          dir: item.rootDir,
          label: item.sourceLabel || basename(item.rootDir),
          orcaSlot: '',
        });
      }
    }
  } else {
    const geminiRoot = join(homeDir, '.gemini');
    for (const entry of safeReaddir(geminiRoot)) {
      if (!entry.isDirectory()) continue;
      if (entry.name === 'brain') {
        candidates.push({ dir: join(geminiRoot, 'brain'), label: 'gemini', orcaSlot: '' });
        continue;
      }
      const nestedBrain = join(geminiRoot, entry.name, 'brain');
      const st = safeStat(nestedBrain);
      if (st?.isDirectory()) {
        candidates.push({ dir: nestedBrain, label: entry.name, orcaSlot: '' });
      }
    }

    for (const orcaDir of getDefaultOrcaDataDirs(homeDir, platform, env)) {
      collectContainerBrains(join(orcaDir, 'agy-sessions'), candidates);
      const acpBrain = join(orcaDir, 'antigravity-acp', 'brain');
      if (safeStat(acpBrain)?.isDirectory()) {
        candidates.push({ dir: acpBrain, label: 'orca-acp', orcaSlot: '' });
      }
    }
  }

  if (typeof extraDirsCsv === 'string' && extraDirsCsv.trim()) {
    for (const part of extraDirsCsv.split(',')) {
      const expanded = expandHome(part, homeDir);
      if (!expanded) continue;
      const abs = resolvePath(expanded);
      const nested = join(abs, 'brain');
      const nestedStat = safeStat(nested);
      if (nestedStat?.isDirectory()) {
        const parentDir = resolvePath(abs, '..');
        const fromOrcaSessions = isOrcaSessionsDir(parentDir);
        const slot = basename(abs);
        candidates.push({
          dir: nested,
          label: fromOrcaSessions ? formatOrcaSlotLabel(slot) : slot || 'custom',
          orcaSlot: fromOrcaSessions ? slot : '',
        });
        continue;
      }
      const selfStat = safeStat(abs);
      if (selfStat?.isDirectory()) {
        if (basename(abs) === 'brain') {
          const parentDir = resolvePath(abs, '..');
          const grandDir = resolvePath(parentDir, '..');
          const fromOrcaSessions = isOrcaSessionsDir(grandDir);
          const slot = basename(parentDir);
          candidates.push({
            dir: abs,
            label: fromOrcaSessions ? formatOrcaSlotLabel(slot) : slot || 'custom',
            orcaSlot: fromOrcaSessions ? slot : '',
          });
          continue;
        }
        // Expand 1-level container directories such as `<orca>/agy-sessions` or `~/.gemini`.
        const expandedCount = collectContainerBrains(abs, candidates);
        if (expandedCount > 0) continue;
        candidates.push({ dir: abs, label: basename(abs) || 'custom', orcaSlot: '' });
      }
    }
  }

  const seen = new Set();
  const resolved = [];
  for (const item of candidates) {
    const real = safeRealpath(item.dir);
    if (!real || seen.has(real)) continue;
    const st = safeStat(real);
    if (!st?.isDirectory()) continue;
    seen.add(real);
    resolved.push({
      rootDir: real,
      sourceLabel: item.label || 'local',
      orcaSlot: item.orcaSlot || '',
    });
  }

  // Disambiguate shortened Orca hash labels if two distinct slots share the same 8-char prefix.
  const labelCounts = new Map();
  for (const item of resolved) {
    labelCounts.set(item.sourceLabel, (labelCounts.get(item.sourceLabel) || 0) + 1);
  }
  return resolved.map((item) => {
    if (item.orcaSlot && labelCounts.get(item.sourceLabel) > 1) {
      return { rootDir: item.rootDir, sourceLabel: formatOrcaSlotLabel(item.orcaSlot, 12) };
    }
    return { rootDir: item.rootDir, sourceLabel: item.sourceLabel };
  });
}

function dirnameOrSelf(p) {
  const abs = resolvePath(p);
  return basename(abs) === 'brain' ? resolvePath(abs, '..') : abs;
}

function indexTranscriptSubagents(transcriptPath, cacheMap) {
  const st = safeStat(transcriptPath);
  if (!st || !st.isFile() || st.size === 0) {
    return null;
  }

  const prev = cacheMap?.get(transcriptPath);
  if (prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size) {
    return prev.info;
  }

  let text = '';
  try {
    if (st.size <= MAX_INDEX_TRANSCRIPT_BYTES) {
      text = readFileSync(transcriptPath, 'utf8');
    } else {
      // Oversized transcripts still usually keep USER_INPUT near start and recent invokes near tail.
      text = readFileSync(transcriptPath, { encoding: 'utf8' }).slice(-MAX_INDEX_TRANSCRIPT_BYTES);
    }
  } catch {
    return null;
  }

  if (!text.includes('invoke_subagent')) {
    const info = { hasSubagents: false, title: '', childIds: [], createdAt: '', updatedMs: st.mtimeMs };
    cacheMap?.set(transcriptPath, { mtimeMs: st.mtimeMs, size: st.size, info });
    return info;
  }

  let title = '';
  let createdAt = '';
  let spawnCount = 0;
  const childIds = new Set();

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    if (!createdAt && typeof rec.created_at === 'string') {
      createdAt = rec.created_at;
    }
    if (!title && rec.type === 'USER_INPUT' && typeof rec.content === 'string') {
      title = cleanTitleText(rec.content);
    }
    if (Array.isArray(rec.tool_calls)) {
      for (const tc of rec.tool_calls) {
        if (tc?.name === 'invoke_subagent') {
          spawnCount += 1;
        }
      }
    }
    if (rec.type === 'GENERIC' && typeof rec.content === 'string' && rec.content.includes('conversationId')) {
      SUBAGENT_CID_RE.lastIndex = 0;
      let m;
      while ((m = SUBAGENT_CID_RE.exec(rec.content)) !== null) {
        childIds.add(m[1]);
      }
    }
  }

  const info = {
    hasSubagents: spawnCount > 0,
    spawnCount,
    title,
    childIds: [...childIds],
    createdAt,
    updatedMs: st.mtimeMs,
  };
  cacheMap?.set(transcriptPath, { mtimeMs: st.mtimeMs, size: st.size, info });
  return info;
}

/**
 * Scan brain root directories for Swarm and Subagent sessions.
 *
 * @param {object} options
 * @param {{ rootDir: string, sourceLabel: string }[]} options.roots
 * @param {boolean} [options.includeSubagents]
 * @param {Map<string, any>} [options.cache]
 * @param {number} [options.ttlMs]
 * @returns {Array<object>}
 */
export function scanSessions({
  roots,
  includeSubagents = true,
  cache = new Map(),
  ttlMs = DEFAULT_SCAN_TTL_MS,
} = {}) {
  const rootList = Array.isArray(roots) ? roots : [];
  const cacheKey = `${includeSubagents ? '1' : '0'}|${rootList.map((r) => r.rootDir).join('|')}`;
  const now = Date.now();
  const cachedScan = cache.get(`scan:${cacheKey}`);
  if (cachedScan && now - cachedScan.at < ttlMs) {
    return cachedScan.sessions;
  }

  let transcriptCache = cache.get('transcriptIndex');
  if (!(transcriptCache instanceof Map)) {
    transcriptCache = new Map();
    cache.set('transcriptIndex', transcriptCache);
  }

  let rootDirCache = cache.get('rootDirIndex');
  if (!(rootDirCache instanceof Map)) {
    rootDirCache = new Map();
    cache.set('rootDirIndex', rootDirCache);
  }

  let swarmMetaCache = cache.get('swarmMetaIndex');
  if (!(swarmMetaCache instanceof Map)) {
    swarmMetaCache = new Map();
    cache.set('swarmMetaIndex', swarmMetaCache);
  }

  const coldCacheKey = `coldConvIndex:${includeSubagents ? '1' : '0'}`;
  let coldConvCache = cache.get(coldCacheKey);
  if (!(coldConvCache instanceof Map)) {
    coldConvCache = new Map();
    cache.set(coldCacheKey, coldConvCache);
  }

  const rawEntries = [];
  const knownChildIds = new Set();

  for (const root of rootList) {
    const rootStat = safeStat(root.rootDir);
    if (!rootStat?.isDirectory()) continue;

    const cachedRoot = rootDirCache.get(root.rootDir);
    let convIds;
    if (
      cachedRoot &&
      cachedRoot.mtimeMs === rootStat.mtimeMs &&
      ttlMs > 0 &&
      now - cachedRoot.checkedAt < ROOT_DIR_REVALIDATE_MS
    ) {
      convIds = cachedRoot.convIds;
    } else {
      convIds = [];
      for (const dirEnt of safeReaddir(root.rootDir)) {
        if (dirEnt.isDirectory() && UUID_DIR_RE.test(dirEnt.name)) {
          convIds.push(dirEnt.name);
        }
      }
      rootDirCache.set(root.rootDir, { mtimeMs: rootStat.mtimeMs, checkedAt: now, convIds });
    }

    for (const convId of convIds) {
      const sessionDir = join(root.rootDir, convId);
      const coldRec = coldConvCache.get(sessionDir);
      if (
        coldRec &&
        ttlMs > 0 &&
        now - coldRec.checkedAt < COLD_SESSION_REVALIDATE_MS
      ) {
        continue;
      }

      const sysDir = join(sessionDir, '.system_generated');
      const swarmDir = join(sysDir, 'swarm');
      const membersPath = join(swarmDir, 'members.json');
      const transcriptPath = join(sysDir, 'logs', 'transcript.jsonl');

      const membersStat = safeStat(membersPath);
      if (membersStat?.isFile()) {
        coldConvCache.delete(sessionDir);
        const swarmMetaPath = join(swarmDir, 'swarm.json');
        const swarmMetaStat = safeStat(swarmMetaPath);
        const cachedMeta = swarmMetaCache.get(membersPath);
        let membersDoc;
        let swarmMeta;
        if (
          cachedMeta &&
          cachedMeta.membersMtimeMs === membersStat.mtimeMs &&
          cachedMeta.membersSize === membersStat.size &&
          cachedMeta.swarmMetaMtimeMs === (swarmMetaStat?.mtimeMs || 0) &&
          cachedMeta.swarmMetaSize === (swarmMetaStat?.size || 0)
        ) {
          membersDoc = cachedMeta.membersDoc;
          swarmMeta = cachedMeta.swarmMeta;
        } else {
          membersDoc = safeReadJson(membersPath) || {};
          swarmMeta = swarmMetaStat?.isFile() ? safeReadJson(swarmMetaPath) || {} : {};
          swarmMetaCache.set(membersPath, {
            membersMtimeMs: membersStat.mtimeMs,
            membersSize: membersStat.size,
            swarmMetaMtimeMs: swarmMetaStat?.mtimeMs || 0,
            swarmMetaSize: swarmMetaStat?.size || 0,
            membersDoc,
            swarmMeta,
          });
        }

        const boardStat = safeStat(join(swarmDir, 'board.jsonl'));
        const planStat = safeStat(join(swarmDir, 'plan.json'));
        const txStat = safeStat(transcriptPath);
        const membersMap =
          membersDoc.members && typeof membersDoc.members === 'object' ? membersDoc.members : {};
        const childIds = [];
        let hasRunning = false;

        for (const m of Object.values(membersMap)) {
          if (!m || typeof m !== 'object') continue;
          const cid = typeof m.conversation_id === 'string' ? m.conversation_id : '';
          if (cid && cid !== convId) {
            knownChildIds.add(cid);
            childIds.push(cid);
          }
          if (!m.killed && (m.phase === 'RUNNING' || m.desired_state === 'RUNNING')) {
            hasRunning = true;
          }
        }

        const updatedMs = Math.max(
          membersStat.mtimeMs,
          boardStat?.mtimeMs || 0,
          planStat?.mtimeMs || 0,
          txStat?.mtimeMs || 0
        );

        rawEntries.push({
          id: convId,
          kind: 'swarm',
          title: (typeof membersDoc.title === 'string' && membersDoc.title.trim()) || convId.slice(0, 8),
          sourceLabel: root.sourceLabel,
          brainRoot: root.rootDir,
          sessionDir,
          swarmDir,
          transcriptPath: txStat?.isFile() ? transcriptPath : null,
          createdAt: typeof swarmMeta.created_at === 'string' ? swarmMeta.created_at : '',
          updatedAt: new Date(updatedMs).toISOString(),
          updatedMs,
          memberCount: Object.keys(membersMap).length,
          active: hasRunning || now - updatedMs < ACTIVE_WINDOW_MS,
          childConversationIds: childIds,
        });
        continue;
      }

      if (includeSubagents) {
        const subInfo = indexTranscriptSubagents(transcriptPath, transcriptCache);
        if (subInfo?.hasSubagents) {
          coldConvCache.delete(sessionDir);
          for (const cid of subInfo.childIds) {
            if (cid !== convId) knownChildIds.add(cid);
          }
          rawEntries.push({
            id: convId,
            kind: 'subagent',
            title: subInfo.title || `Subagents (${convId.slice(0, 8)})`,
            sourceLabel: root.sourceLabel,
            brainRoot: root.rootDir,
            sessionDir,
            swarmDir: null,
            transcriptPath,
            createdAt: subInfo.createdAt || new Date(subInfo.updatedMs).toISOString(),
            updatedAt: new Date(subInfo.updatedMs).toISOString(),
            updatedMs: subInfo.updatedMs,
            memberCount: Math.max(1, subInfo.childIds.length + 1),
            active: now - subInfo.updatedMs < ACTIVE_WINDOW_MS,
            childConversationIds: subInfo.childIds,
          });
          continue;
        }
        const lastTouchedMs = subInfo?.updatedMs ?? safeStat(sessionDir)?.mtimeMs ?? 0;
        if (lastTouchedMs > 0 && now - lastTouchedMs > COLD_SESSION_AGE_MS) {
          coldConvCache.set(sessionDir, { checkedAt: now });
        } else {
          coldConvCache.delete(sessionDir);
        }
      } else {
        const sessionMtimeMs = safeStat(sessionDir)?.mtimeMs ?? 0;
        if (sessionMtimeMs > 0 && now - sessionMtimeMs > COLD_SESSION_AGE_MS) {
          coldConvCache.set(sessionDir, { checkedAt: now });
        }
      }
    }
  }

  // Keep swarm sessions always; filter out subagent sessions that are already children of another session.
  const deduped = [];
  const seenKey = new Set();
  for (const item of rawEntries) {
    if (item.kind === 'subagent' && knownChildIds.has(item.id)) continue;
    const key = `${item.brainRoot}:${item.id}`;
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    deduped.push(item);
  }

  deduped.sort((a, b) => b.updatedMs - a.updatedMs || a.id.localeCompare(b.id));
  cache.set(`scan:${cacheKey}`, { at: now, sessions: deduped });
  return deduped;
}

/**
 * Resolve and validate a screenshot/frame path strictly within a session's
 * swarm/frames directory or local brain directory.
 *
 * Rejects relative traversal (`..`), non-image extensions, missing files,
 * symlinks escaping allowed roots, and oversized files (> 650 KB).
 *
 * @param {object|string} sessionOrDir
 * @param {string} requestedPath
 * @returns {{ ok: true, filePath: string, mimeType: string, size: number } | { ok: false, error: string }}
 */
export function resolveSafeFramePath(sessionOrDir, requestedPath) {
  if (typeof requestedPath !== 'string' || !requestedPath.trim()) {
    return { ok: false, error: 'invalid_path' };
  }
  const raw = requestedPath.trim();
  const ext = extname(raw).toLowerCase();
  const mimeType = FRAME_MIME_BY_EXT[ext];
  if (!mimeType) {
    return { ok: false, error: 'unsupported_extension' };
  }

  const sessionDir = typeof sessionOrDir === 'string' ? sessionOrDir : sessionOrDir?.sessionDir;
  const brainRoot = typeof sessionOrDir === 'string' ? '' : sessionOrDir?.brainRoot;
  if (!sessionDir) {
    return { ok: false, error: 'missing_session_dir' };
  }

  const swarmDir = join(sessionDir, '.system_generated', 'swarm');
  const framesDir = join(swarmDir, 'frames');

  if (!isAbsolute(raw)) {
    const normalizedParts = raw.replace(/\\/g, '/').split('/');
    if (normalizedParts.some((seg) => seg === '..')) {
      return { ok: false, error: 'path_traversal_rejected' };
    }
  }

  const candidatePaths = isAbsolute(raw)
    ? [raw]
    : [resolvePath(framesDir, raw), resolvePath(swarmDir, raw)];

  const allowedRealRoots = [
    safeRealpath(framesDir),
    safeRealpath(swarmDir),
    safeRealpath(sessionDir),
    brainRoot ? safeRealpath(brainRoot) : null,
  ].filter(Boolean);

  for (const candidate of candidatePaths) {
    if (!existsSync(candidate)) continue;
    const realFile = safeRealpath(candidate);
    if (!realFile) continue;
    const allowed = allowedRealRoots.some((root) => isContained(realFile, root));
    if (!allowed) {
      return { ok: false, error: 'outside_allowed_root' };
    }
    const st = safeStat(realFile);
    if (!st || !st.isFile()) {
      return { ok: false, error: 'not_a_file' };
    }
    if (st.size === 0 || st.size > MAX_FRAME_BYTES) {
      return { ok: false, error: 'file_too_large' };
    }
    return { ok: true, filePath: realFile, mimeType, size: st.size };
  }

  return { ok: false, error: 'not_found' };
}
