/**
 * Clean-room parser and snapshot builder for local Antigravity Swarm & Subagent sessions.
 *
 * Reads on-disk JSON/JSONL artifacts (`swarm.json`, `members.json`, `plan.json`,
 * `view.json`, `board.jsonl`, and `logs/transcript.jsonl`), computes member states,
 * @mention topologies, file-edit hotspots, token totals, alerts, and enforces strict
 * payload byte budgets (< 800 KB) for Orca's panel IPC bridge.
 */
import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { basename, join, resolve as resolvePath, sep } from 'node:path';
import { FRAME_MIME_BY_EXT, UUID_DIR_RE, unquoteToolString } from './scanner.mjs';

export const MAX_SNAPSHOT_BYTES = 780 * 1024;
const TAIL_TRANSCRIPT_BYTES = 512 * 1024;
const SUMMARY_TRANSCRIPT_BYTES = 256 * 1024;
const MAX_RAW_TOTAL_BYTES = 550 * 1024;
const STALL_THRESHOLD_MS = 10 * 60 * 1000;
const WORKING_RECENCY_MS = 90 * 1000;

const EDIT_TOOLS = new Set([
  'edit_file',
  'write_file',
  'replace_file_content',
  'multi_replace_file_content',
]);

const QUOTA_RE =
  /RESOURCE_EXHAUSTED|quota\s+exceeded|rate[\s-]limit(?:ed|\s+exceeded|\s+reached|\s+hit)|\b(?:http|status|error|code)\s*[:=]?\s*429\b|\b429\s+too\s+many\s+requests\b/i;
const PEER_MESSAGE_ENVELOPE_RE = /^\s*(?:The following is a <SYSTEM_MESSAGE>|\[Message\]\s+timestamp=)/i;
const MENTION_RE = /(?:^|[^a-zA-Z0-9_-])@([a-zA-Z0-9_-]+)/g;
const REF_SEQ_RE = /(?:^|[^a-zA-Z0-9_])#(\d+)\b/g;
const INLINE_TAG_RE = /^\s*\[([a-zA-Z0-9_-]{2,24})\]/;
const SCREENSHOT_LINE_RE = /^\s*(?:[-*]\s*)?screenshot:\s*`?([^\s`|]+\.(?:png|jpe?g|webp))`?(?:\s*\|\s*(.+))?$/gim;
const CREATED_SUBAGENT_RE = /Created the following subagent:\s*(\{[\s\S]*?\})/i;
const SUBAGENT_MSG_RE = /\[Message\]\s+timestamp=([^\s]+)\s+sender=([^\s]+)(?:\s+priority=[^\s]+)?\s+content=([\s\S]*)$/i;

const transcriptSummaryCache = new Map();

function safeStat(p) {
  try {
    return statSync(p);
  } catch {
    return null;
  }
}

function safeReadJson(p) {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

function safeRealpath(p) {
  try {
    return realpathSync(p);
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

function tailReadText(filePath, maxBytes) {
  let fd;
  try {
    fd = openSync(filePath, 'r');
    const st = fstatSync(fd);
    if (!st.isFile() || st.size === 0) return { text: '', size: 0, mtimeMs: st.mtimeMs, truncated: false };
    const toRead = Math.min(st.size, maxBytes);
    const offset = st.size - toRead;
    const buf = Buffer.allocUnsafe(toRead);
    let bytesRead = 0;
    while (bytesRead < toRead) {
      const n = readSync(fd, buf, bytesRead, toRead - bytesRead, offset + bytesRead);
      if (n <= 0) break;
      bytesRead += n;
    }
    let text = buf.subarray(0, bytesRead).toString('utf8');
    if (offset > 0) {
      const nl = text.indexOf('\n');
      if (nl !== -1) text = text.slice(nl + 1);
    }
    return { text, size: st.size, mtimeMs: st.mtimeMs, truncated: offset > 0 };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // ignore close error
      }
    }
  }
}

function extractToolFilePath(tc) {
  const args = tc?.args;
  if (!args || typeof args !== 'object') return '';
  const raw = args.Path ?? args.TargetFile ?? args.AbsolutePath ?? args.FilePath ?? args.path ?? '';
  return unquoteToolString(String(raw || ''));
}

function parseBoardMentions(text) {
  if (typeof text !== 'string' || !text) return [];
  const found = [];
  const seen = new Set();
  MENTION_RE.lastIndex = 0;
  let m;
  while ((m = MENTION_RE.exec(text)) !== null) {
    const name = m[1];
    if (!seen.has(name)) {
      seen.add(name);
      found.push(name);
    }
  }
  return found;
}

function parseSeqRefs(text) {
  if (typeof text !== 'string' || !text) return [];
  const refs = [];
  const seen = new Set();
  REF_SEQ_RE.lastIndex = 0;
  let m;
  while ((m = REF_SEQ_RE.exec(text)) !== null) {
    const seq = Number.parseInt(m[1], 10);
    if (Number.isFinite(seq) && seq > 0 && !seen.has(seq)) {
      seen.add(seq);
      refs.push(seq);
    }
  }
  return refs;
}

function detectMessageChannel(msg) {
  if (typeof msg.kind === 'string' && msg.kind.trim()) {
    return msg.kind.trim().toLowerCase();
  }
  const m = INLINE_TAG_RE.exec(String(msg.text || ''));
  if (m) return m[1].toLowerCase();
  return 'main';
}

function extractMessageFrames(text) {
  if (typeof text !== 'string' || !text) return [];
  const frames = [];
  SCREENSHOT_LINE_RE.lastIndex = 0;
  let m;
  while ((m = SCREENSHOT_LINE_RE.exec(text)) !== null) {
    frames.push({
      path: m[1].trim(),
      caption: (m[2] || '').trim() || basename(m[1].trim()),
      source: 'board',
    });
  }
  return frames;
}

function toTimestampMs(isoOrNum) {
  if (typeof isoOrNum === 'number' && Number.isFinite(isoOrNum)) return isoOrNum;
  if (typeof isoOrNum === 'string' && isoOrNum.trim()) {
    const ms = Date.parse(isoOrNum);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

function summarizeTranscriptFile(brainRoot, conversationId, limit = 25, maxBytes = SUMMARY_TRANSCRIPT_BYTES) {
  if (!brainRoot || !conversationId || !UUID_DIR_RE.test(conversationId)) {
    return {
      ok: false,
      error: 'invalid_conversation_id',
      model: '',
      totalSteps: 0,
      tokens: { input: 0, cacheRead: 0, output: 0 },
      editedFiles: [],
      lastActivityAt: '',
      lastActivityMs: 0,
      lastTool: '',
      quotaError: false,
      entries: [],
    };
  }

  const rootReal = safeRealpath(brainRoot);
  const candidate = resolvePath(brainRoot, conversationId, '.system_generated', 'logs', 'transcript.jsonl');
  const st = safeStat(candidate);
  if (!st?.isFile()) {
    return {
      ok: false,
      error: 'transcript_not_found',
      model: '',
      totalSteps: 0,
      tokens: { input: 0, cacheRead: 0, output: 0 },
      editedFiles: [],
      lastActivityAt: '',
      lastActivityMs: 0,
      lastTool: '',
      quotaError: false,
      entries: [],
    };
  }
  const realFile = safeRealpath(candidate);
  if (rootReal && (!realFile || !isContained(realFile, rootReal))) {
    return {
      ok: false,
      error: 'outside_brain_root',
      model: '',
      totalSteps: 0,
      tokens: { input: 0, cacheRead: 0, output: 0 },
      editedFiles: [],
      lastActivityAt: '',
      lastActivityMs: 0,
      lastTool: '',
      quotaError: false,
      entries: [],
    };
  }

  const cacheKey = `${realFile}:${limit}:${maxBytes}`;
  const cached = transcriptSummaryCache.get(cacheKey);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
    return cached.value;
  }

  const readRes = tailReadText(realFile, maxBytes);
  if (!readRes) {
    return {
      ok: false,
      error: 'read_failed',
      model: '',
      totalSteps: 0,
      tokens: { input: 0, cacheRead: 0, output: 0 },
      editedFiles: [],
      lastActivityAt: '',
      lastActivityMs: 0,
      lastTool: '',
      quotaError: false,
      entries: [],
    };
  }

  let model = '';
  let maxStepIndex = 0;
  const tokens = { input: 0, cacheRead: 0, output: 0 };
  const fileEditCounts = new Map();
  let lastActivityAt = '';
  let lastActivityMs = 0;
  let lastTool = '';
  let quotaError = false;
  const rawEntries = [];

  for (const line of readRes.text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }

    if (typeof rec.step_index === 'number' && rec.step_index >= maxStepIndex) {
      maxStepIndex = rec.step_index + 1;
    }
    if (typeof rec.model === 'string' && rec.model.trim()) {
      model = rec.model.trim();
    }
    if (typeof rec.input_tokens === 'number' && rec.input_tokens > 0) {
      tokens.input += rec.input_tokens;
    }
    if (typeof rec.cache_read_tokens === 'number' && rec.cache_read_tokens > 0) {
      tokens.cacheRead += rec.cache_read_tokens;
    }
    if (typeof rec.output_tokens === 'number' && rec.output_tokens > 0) {
      tokens.output += rec.output_tokens;
    }

    if (typeof rec.created_at === 'string' && rec.created_at) {
      const ts = toTimestampMs(rec.created_at);
      if (ts >= lastActivityMs) {
        lastActivityMs = ts;
        lastActivityAt = rec.created_at;
      }
    }

    const toolCalls = Array.isArray(rec.tool_calls) ? rec.tool_calls : [];
    const toolNames = [];
    const filePaths = [];

    for (const tc of toolCalls) {
      const name = typeof tc?.name === 'string' ? tc.name : '';
      if (!name) continue;
      toolNames.push(name);
      lastTool = name;
      if (EDIT_TOOLS.has(name)) {
        const fp = extractToolFilePath(tc);
        if (fp) {
          filePaths.push(fp);
          fileEditCounts.set(fp, (fileEditCounts.get(fp) || 0) + 1);
        }
      }
    }

    const contentStr = typeof rec.content === 'string' ? rec.content : '';
    const thinkingStr = typeof rec.thinking === 'string' ? rec.thinking : '';

    const isSystemRuntimeError =
      rec.type === 'SYSTEM_MESSAGE' &&
      !PEER_MESSAGE_ENVELOPE_RE.test(contentStr) &&
      QUOTA_RE.test(contentStr);
    const isPlannerQuotaError =
      rec.type === 'PLANNER_RESPONSE' &&
      toolNames.length === 0 &&
      (QUOTA_RE.test(contentStr) || QUOTA_RE.test(thinkingStr));

    if (isSystemRuntimeError || isPlannerQuotaError) {
      quotaError = true;
    } else if (rec.type === 'PLANNER_RESPONSE') {
      // Clear stale quota flag if subsequent planner steps succeed cleanly.
      quotaError = false;
    }

    let kind = '';
    let summary = '';
    if (rec.type === 'USER_INPUT') {
      kind = 'user';
      summary = contentStr.replace(/<\/?[A-Z_]+>/g, ' ').replace(/\s+/g, ' ').trim();
    } else if (rec.type === 'PLANNER_RESPONSE') {
      kind = toolNames.length > 0 ? 'tool' : 'thought';
      const thought = thinkingStr.replace(/\s+/g, ' ').trim();
      if (toolNames.length > 0) {
        const filesNote = filePaths.length ? ` (${filePaths.map((f) => basename(f)).join(', ')})` : '';
        const baseTools = `${toolNames.join(', ')}${filesNote}`;
        summary = thought ? `${baseTools} — ${thought}` : baseTools;
      } else {
        summary = thought || contentStr.replace(/\s+/g, ' ').trim();
      }
    } else if (rec.type === 'SYSTEM_MESSAGE' || QUOTA_RE.test(contentStr)) {
      kind = 'system';
      summary = contentStr.replace(/\s+/g, ' ').trim();
    } else if (rec.type === 'GENERIC' && (contentStr.includes('[Message]') || /error|failed/i.test(contentStr))) {
      kind = 'output';
      summary = contentStr.replace(/\s+/g, ' ').trim();
    }

    if (kind && summary) {
      rawEntries.push({
        stepIndex: typeof rec.step_index === 'number' ? rec.step_index : rawEntries.length,
        time: rec.created_at || '',
        kind,
        summary: summary.length > 360 ? `${summary.slice(0, 357)}...` : summary,
        toolNames,
        filePaths,
        status: rec.status || '',
      });
    }
  }

  if (!lastActivityMs && st.mtimeMs) {
    lastActivityMs = st.mtimeMs;
    lastActivityAt = new Date(st.mtimeMs).toISOString();
  }

  const editedFiles = [...fileEditCounts.entries()].map(([path, count]) => ({
    path,
    basename: basename(path),
    count,
  }));

  const value = {
    ok: true,
    model,
    totalSteps: Math.max(maxStepIndex, rawEntries.length),
    tokens,
    editedFiles,
    lastActivityAt,
    lastActivityMs,
    lastTool,
    quotaError,
    entries: rawEntries.slice(-Math.max(1, limit)).reverse(),
  };

  if (transcriptSummaryCache.size > 120) {
    transcriptSummaryCache.delete(transcriptSummaryCache.keys().next().value);
  }
  transcriptSummaryCache.set(cacheKey, { mtimeMs: st.mtimeMs, size: st.size, value });
  return value;
}

/**
 * Read a single member or subagent transcript for the Inspector Drawer.
 *
 * @param {string} brainRoot
 * @param {string} conversationId
 * @param {number} [limit]
 */
export function readMemberTranscript(brainRoot, conversationId, limit = 25) {
  return summarizeTranscriptFile(brainRoot, conversationId, limit, TAIL_TRANSCRIPT_BYTES);
}

function rolePriority(role, name) {
  const r = String(role || '').toLowerCase();
  const n = String(name || '').toLowerCase();
  if (r === 'coordinator' || r === 'lead' || n === 'coordinator') return 0;
  if (r === 'monitor' || /^monitor(?:-\d+)?$/.test(n)) return 1;
  if (r === 'narrator' || /^narrator(?:-\d+)?$/.test(n)) return 2;
  if (r === 'verifier' || r === 'reviewer' || /review|verify|audit|qa/.test(n)) return 3;
  return 4;
}

function normalizeRole(rawRole, name) {
  const r = String(rawRole || '').toLowerCase();
  const n = String(name || '').toLowerCase();
  if (r === 'coordinator' || n === 'coordinator') return 'coordinator';
  if (r === 'monitor' || /^monitor(?:-\d+)?$/.test(n)) return 'monitor';
  if (r === 'narrator' || /^narrator(?:-\d+)?$/.test(n)) return 'narrator';
  if (r === 'verifier' || r === 'reviewer' || /review|verify|audit|qa/.test(n)) return 'verifier';
  return r || 'worker';
}

function assignAutoThreadGroup(member) {
  const role = member.role;
  const hay = `${member.name} ${member.typeName || ''} ${member.task || ''}`.toLowerCase();
  if (role === 'coordinator' || role === 'monitor' || role === 'narrator') return 't-command';
  if (role === 'verifier' || /test|qa|verify|review|audit|check|research/.test(hay)) return 't-verify';
  if (/ui|fe|front|panel|css|canvas|html|icon|design|image|pixel/.test(hay)) return 't-frontend';
  if (/be|back|api|db|worker|server|store|parser|scanner/.test(hay)) return 't-backend';
  return 't-workers';
}

function buildThreadsList(members, planDoc) {
  const planThreads = Array.isArray(planDoc?.threads) ? planDoc.threads : [];
  if (planThreads.length > 0) {
    const memberByName = new Map(members.map((m) => [m.name, m]));
    const assigned = new Set();
    const threads = [];

    for (let i = 0; i < planThreads.length; i += 1) {
      const th = planThreads[i] || {};
      const id = String(th.id || `thread-${i + 1}`);
      const names = Array.isArray(th.tasks) ? th.tasks.map((n) => String(n)).filter((n) => memberByName.has(n)) : [];
      for (const n of names) {
        assigned.add(n);
        const m = memberByName.get(n);
        if (m && !m.threadId) m.threadId = id;
      }
      const ms = names.map((n) => memberByName.get(n)).filter(Boolean);
      const doneCount = ms.filter((m) => m.state === 'done' || m.state === 'killed').length;
      threads.push({
        id,
        title: String(th.title || id),
        goal: String(th.goal || ''),
        memberNames: names,
        doneCount,
        totalCount: names.length,
      });
    }

    const unassignedWorkers = members.filter(
      (m) => !assigned.has(m.name) && m.role !== 'coordinator' && m.role !== 'monitor' && m.role !== 'narrator'
    );
    if (unassignedWorkers.length > 0) {
      for (const m of unassignedWorkers) m.threadId = 't-unassigned';
      threads.push({
        id: 't-unassigned',
        title: 'Additional Workers',
        goal: '',
        memberNames: unassignedWorkers.map((m) => m.name),
        doneCount: unassignedWorkers.filter((m) => m.state === 'done' || m.state === 'killed').length,
        totalCount: unassignedWorkers.length,
      });
    }
    return threads;
  }

  const labels = {
    't-frontend': 'UI & Frontend',
    't-backend': 'Backend & Core',
    't-verify': 'Research & QA',
    't-workers': 'Execution',
  };
  const buckets = new Map();
  for (const m of members) {
    const g = assignAutoThreadGroup(m);
    if (g === 't-command') {
      m.threadId = 't-command';
      continue;
    }
    m.threadId = g;
    if (!buckets.has(g)) buckets.set(g, []);
    buckets.get(g).push(m);
  }
  return [...buckets.entries()].map(([id, ms]) => ({
    id,
    title: labels[id] || 'Execution',
    goal: '',
    memberNames: ms.map((m) => m.name),
    doneCount: ms.filter((m) => m.state === 'done' || m.state === 'killed').length,
    totalCount: ms.length,
  }));
}

function buildEdgeAggregates(messages, memberNames) {
  const known = new Set(memberNames);
  const workerNames = memberNames.filter((n) => n !== 'coordinator');
  const map = new Map();

  for (const msg of messages) {
    const from = msg.from;
    if (!from) continue;
    const rawTargets = Array.isArray(msg.to) ? msg.to : [];
    const targets = [];
    for (const t of rawTargets) {
      if (t === 'all') {
        for (const w of workerNames) {
          if (w !== from) targets.push(w);
        }
      } else if (known.has(t) && t !== from) {
        targets.push(t);
      }
    }
    for (const to of new Set(targets)) {
      const key = `${from}\0${to}`;
      const cur = map.get(key) || { from, to, count: 0, lastSeq: 0 };
      cur.count += 1;
      if (msg.seq > cur.lastSeq) cur.lastSeq = msg.seq;
      map.set(key, cur);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.from.localeCompare(b.from));
}

function buildFileHotspots(members) {
  const files = new Map();
  for (const m of members) {
    for (const f of m.editedFiles || []) {
      const cur = files.get(f.path) || {
        path: f.path,
        basename: f.basename || basename(f.path),
        members: [],
        count: 0,
      };
      if (!cur.members.includes(m.name)) cur.members.push(m.name);
      cur.count += f.count || 1;
      files.set(f.path, cur);
    }
  }
  return [...files.values()].sort((a, b) => b.count - a.count || a.basename.localeCompare(b.basename));
}

function enforceSnapshotBudget(snapshot) {
  let json = JSON.stringify(snapshot);
  if (Buffer.byteLength(json, 'utf8') <= MAX_SNAPSHOT_BYTES) {
    return snapshot;
  }

  // First pass: trim older message bodies beyond newest 50 to 320 chars.
  const msgs = snapshot.messages || [];
  const keepFullFrom = Math.max(0, msgs.length - 50);
  for (let i = 0; i < keepFullFrom; i += 1) {
    if (typeof msgs[i].text === 'string' && msgs[i].text.length > 320) {
      msgs[i].text = `${msgs[i].text.slice(0, 317)}...`;
      msgs[i].truncated = true;
    }
  }
  json = JSON.stringify(snapshot);
  if (Buffer.byteLength(json, 'utf8') <= MAX_SNAPSHOT_BYTES) {
    return snapshot;
  }

  // Second pass: drop oldest messages from snapshot until safely below budget.
  let dropCount = 0;
  while (snapshot.messages.length > 20 && Buffer.byteLength(json, 'utf8') > MAX_SNAPSHOT_BYTES) {
    const step = Math.max(1, Math.floor(snapshot.messages.length * 0.25));
    snapshot.messages = snapshot.messages.slice(step);
    dropCount += step;
    snapshot.meta.truncatedMessages = dropCount;
    json = JSON.stringify(snapshot);
  }
  return snapshot;
}

function buildSwarmSnapshot(sessionEntry) {
  const now = Date.now();
  const swarmDir = sessionEntry.swarmDir;
  const swarmDoc = safeReadJson(join(swarmDir, 'swarm.json')) || {};
  const membersDoc = safeReadJson(join(swarmDir, 'members.json')) || {};
  const planDoc = safeReadJson(join(swarmDir, 'plan.json')) || null;
  const viewDoc = safeReadJson(join(swarmDir, 'view.json')) || null;

  let boardLines = [];
  const boardPath = join(swarmDir, 'board.jsonl');
  if (existsSync(boardPath)) {
    try {
      const raw = readFileSync(boardPath, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          boardLines.push(JSON.parse(line));
        } catch {
          // Skip malformed trailing line during active write.
        }
      }
    } catch {
      boardLines = [];
    }
  }

  const rawMembers = membersDoc.members && typeof membersDoc.members === 'object' ? membersDoc.members : {};
  const memberNames = Object.keys(rawMembers);

  const messages = [];
  const seenFrames = new Map();
  const memberPostCounts = new Map();
  const memberDoneSeq = new Map();
  const memberLastMsgSeq = new Map();
  const memberBoardQuota = new Map();
  const memberBoardStall = new Map();

  for (let idx = 0; idx < boardLines.length; idx += 1) {
    const rawMsg = boardLines[idx];
    if (!rawMsg || typeof rawMsg !== 'object') continue;
    const seq = typeof rawMsg.seq === 'number' ? rawMsg.seq : idx + 1;
    const from = String(rawMsg.agent || 'system');
    const text = String(rawMsg.text || '');
    const time = typeof rawMsg.time === 'string' ? rawMsg.time : '';
    const timeMs = toTimestampMs(time) || 0;
    const to = parseBoardMentions(text);
    const channel = detectMessageChannel(rawMsg);
    const refs = parseSeqRefs(text);
    const msgFrames = extractMessageFrames(text);

    for (const f of msgFrames) {
      if (!seenFrames.has(f.path)) seenFrames.set(f.path, f);
    }

    memberPostCounts.set(from, (memberPostCounts.get(from) || 0) + 1);
    memberLastMsgSeq.set(from, seq);

    if (/^\s*\[done\]/i.test(text) || channel === 'done') {
      memberDoneSeq.set(from, seq);
      memberBoardQuota.delete(from);
    }
    if (QUOTA_RE.test(text)) {
      const rec = { seq, timeMs };
      memberBoardQuota.set(from, rec);
      const nonAllTargets = to.filter((target) => target !== 'all');
      if (nonAllTargets.length === 1 && (from === 'monitor' || from === 'coordinator')) {
        memberBoardQuota.set(nonAllTargets[0], rec);
      }
    } else {
      // Clear stale board quota flag once the member posts a normal follow-up message.
      memberBoardQuota.delete(from);
    }
    if (/\[stall\]/i.test(text) || channel === 'stall') {
      for (const target of to) {
        if (target !== 'all') memberBoardStall.set(target, timeMs || now);
      }
    }

    messages.push({
      seq,
      from,
      to,
      channel,
      text,
      time,
      kind: typeof rawMsg.kind === 'string' ? rawMsg.kind : '',
      refs,
      frames: msgFrames,
    });
  }

  // Include direct image files inside .system_generated/swarm/frames/
  const framesDir = join(swarmDir, 'frames');
  if (existsSync(framesDir)) {
    try {
      for (const ent of readdirSync(framesDir, { withFileTypes: true })) {
        if (!ent.isFile()) continue;
        const ext = ent.name.slice(ent.name.lastIndexOf('.')).toLowerCase();
        if (!FRAME_MIME_BY_EXT[ext]) continue;
        if (!seenFrames.has(ent.name)) {
          seenFrames.set(ent.name, { path: ent.name, caption: ent.name, source: 'frames' });
        }
      }
    } catch {
      // ignore frames scan errors
    }
  }

  const tasksMap = planDoc?.tasks && typeof planDoc.tasks === 'object' ? planDoc.tasks : {};
  const members = [];
  const alerts = [];

  for (const name of memberNames) {
    const info = rawMembers[name] && typeof rawMembers[name] === 'object' ? rawMembers[name] : {};
    const convId = typeof info.conversation_id === 'string' ? info.conversation_id : '';
    const tx = convId ? summarizeTranscriptFile(sessionEntry.brainRoot, convId, 12) : null;
    const role = normalizeRole(info.role, name);
    const killed = Boolean(info.killed || info.phase === 'KILLED' || info.desired_state === 'KILLED');
    const lastReadSeq = typeof info.last_read_seq === 'number' ? info.last_read_seq : 0;

    let unreadCount = 0;
    if (!killed) {
      for (const msg of messages) {
        if (msg.seq <= lastReadSeq || msg.from === name) continue;
        if (msg.to.includes(name) || msg.to.includes('all')) {
          unreadCount += 1;
        }
      }
    }

    const lastActivityMs = Math.max(tx?.lastActivityMs || 0, toTimestampMs(info.wait_since));
    const isRunningPhase = info.phase === 'RUNNING' || info.desired_state === 'RUNNING';
    const boardQuota = memberBoardQuota.get(name);
    const boardQuotaActive = Boolean(
      boardQuota &&
        !(
          !tx?.quotaError &&
          tx?.lastActivityMs &&
          boardQuota.timeMs > 0 &&
          tx.lastActivityMs > boardQuota.timeMs + 5000
        )
    );
    const hasQuota = Boolean(tx?.quotaError || boardQuotaActive);
    const stallMsgMs = memberBoardStall.get(name) || 0;
    const isActivelyWorking = info.wake_mode === 'working';
    const isStalled =
      !killed &&
      isRunningPhase &&
      ((isActivelyWorking && lastActivityMs > 0 && now - lastActivityMs > STALL_THRESHOLD_MS) ||
        (stallMsgMs > 0 && stallMsgMs >= lastActivityMs));
    const hasDoneMsg = memberDoneSeq.has(name);

    let state = 'stopped';
    let alertReason = '';
    if (killed) {
      state = 'killed';
    } else if (hasQuota) {
      state = 'quota';
      alertReason = 'Quota / 429 rate limit detected';
    } else if (isStalled) {
      state = 'stalled';
      alertReason = 'No recent activity (>10m) or stall flagged';
    } else if (isRunningPhase && (info.wake_mode === 'working' || (lastActivityMs > 0 && now - lastActivityMs < WORKING_RECENCY_MS))) {
      state = 'working';
    } else if (hasDoneMsg && (!isRunningPhase || info.wake_mode !== 'working')) {
      state = 'done';
    } else if (isRunningPhase) {
      state = 'waiting';
    } else if (info.phase === 'COMPLETED' || info.desired_state === 'DONE' || hasDoneMsg) {
      state = 'done';
    }

    if (state === 'quota') {
      alerts.push({ level: 'danger', member: name, code: 'quota_429', message: `${name}: API quota / 429 exhausted` });
    } else if (state === 'stalled') {
      alerts.push({ level: 'warning', member: name, code: 'stalled', message: `${name}: possible stall detected` });
    }

    members.push({
      name,
      displayName: name,
      role,
      conversationId: convId,
      state,
      model: String(info.applied_model || info.desired_model || info.model || tx?.model || ''),
      task: String(tasksMap[name] || ''),
      threadId: '',
      addedBy: typeof info.added_by === 'string' ? info.added_by : 'coordinator',
      workspaceMode: String(info.workspace_mode || 'inherit'),
      stepCount: tx?.totalSteps || 0,
      postCount: memberPostCounts.get(name) || 0,
      unreadCount,
      tokens: tx?.tokens || { input: 0, cacheRead: 0, output: 0 },
      lastActivityAt: tx?.lastActivityAt || (lastActivityMs ? new Date(lastActivityMs).toISOString() : ''),
      lastTool: tx?.lastTool || '',
      editedFiles: tx?.editedFiles || [],
      alertReason,
    });
  }

  members.sort((a, b) => rolePriority(a.role, a.name) - rolePriority(b.role, b.name) || a.name.localeCompare(b.name));

  const threads = buildThreadsList(members, planDoc);
  const edges = buildEdgeAggregates(messages, memberNames);
  const editedFiles = buildFileHotspots(members);
  const frames = [...seenFrames.values()].slice(0, 24);

  const stats = countMemberStats(members, messages);
  const goalTitle = String(planDoc?.goal?.title || membersDoc.title || sessionEntry.title || sessionEntry.id);
  const goalLine = String(planDoc?.goal?.line || '');

  const snapshot = {
    meta: {
      id: sessionEntry.id,
      kind: 'swarm',
      title: String(membersDoc.title || goalTitle),
      goalTitle,
      goalLine,
      sourceLabel: sessionEntry.sourceLabel,
      createdAt: String(swarmDoc.created_at || sessionEntry.createdAt || ''),
      updatedAt: sessionEntry.updatedAt,
      active: members.some((m) => m.state === 'working' || m.state === 'waiting') || sessionEntry.active,
      alertCount: alerts.length,
      backend: String(swarmDoc.backend || 'local'),
      narratorSummary: viewDoc ? extractPlainViewSummary(viewDoc) : '',
      truncatedMessages: 0,
    },
    members,
    threads,
    messages,
    edges,
    editedFiles,
    alerts,
    frames,
    stats,
  };

  return enforceSnapshotBudget(snapshot);
}

function extractPlainViewSummary(viewDoc) {
  if (!viewDoc || typeof viewDoc !== 'object') return '';
  if (typeof viewDoc.summary === 'string') return viewDoc.summary;
  if (typeof viewDoc.headline === 'string') return viewDoc.headline;
  if (typeof viewDoc.text === 'string') return viewDoc.text;
  return '';
}

function slugifyMemberName(raw, usedSet) {
  const base = String(raw || 'subagent')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28) || 'subagent';
  if (!usedSet.has(base)) {
    usedSet.add(base);
    return base;
  }
  let n = 2;
  while (usedSet.has(`${base}-${n}`)) n += 1;
  const candidate = `${base}-${n}`;
  usedSet.add(candidate);
  return candidate;
}

function buildSubagentSnapshot(sessionEntry) {
  const now = Date.now();
  const txPath = sessionEntry.transcriptPath;
  let lines = [];
  if (txPath && existsSync(txPath)) {
    try {
      const content = readFileSync(txPath, 'utf8');
      for (const l of content.split(/\r?\n/)) {
        if (!l.trim()) continue;
        try {
          lines.push(JSON.parse(l));
        } catch {
          // ignore malformed line
        }
      }
    } catch {
      lines = [];
    }
  }

  const usedNames = new Set(['coordinator']);
  const spawns = [];
  const byChildCid = new Map();
  const pendingSpawns = [];
  const rawEvents = [];

  let userGoalTitle = '';
  let leadModel = '';

  for (let i = 0; i < lines.length; i += 1) {
    const rec = lines[i];
    if (!rec || typeof rec !== 'object') continue;
    const time = typeof rec.created_at === 'string' ? rec.created_at : '';

    if (rec.model && typeof rec.model === 'string') leadModel = rec.model;

    if (!userGoalTitle && rec.type === 'USER_INPUT' && typeof rec.content === 'string') {
      userGoalTitle = rec.content
        .replace(/<\/?[A-Z_]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120);
    }

    if (Array.isArray(rec.tool_calls)) {
      for (const tc of rec.tool_calls) {
        if (!tc || typeof tc !== 'object') continue;
        if (tc.name === 'invoke_subagent') {
          const args = tc.args || {};
          const roleLabel = unquoteToolString(args.Role || args.role || '');
          const typeName = unquoteToolString(args.TypeName || args.type_name || 'subagent');
          const prompt = unquoteToolString(args.Prompt || args.prompt || '');
          const model = unquoteToolString(args.Model || args.model || '');
          const workspace = unquoteToolString(args.Workspace || args.workspace || 'inherit');
          const name = slugifyMemberName(roleLabel || typeName, usedNames);

          const spawn = {
            name,
            displayName: roleLabel || name,
            typeName: typeName || 'subagent',
            prompt,
            requestedModel: model === 'inherit' ? '' : model,
            workspaceMode: workspace || 'inherit',
            conversationId: '',
            createdAt: time,
            repliedAt: '',
          };
          spawns.push(spawn);
          pendingSpawns.push(spawn);
          rawEvents.push({
            from: 'coordinator',
            targetName: name,
            targetCid: '',
            channel: 'dispatch',
            text: `@${name} ${prompt || `(spawned ${typeName})`}`,
            time,
            spawnRef: spawn,
          });
        } else if (tc.name === 'send_message') {
          const args = tc.args || {};
          const recipient = unquoteToolString(args.Recipient || args.recipient || '');
          const message = unquoteToolString(args.Message || args.message || '');
          if (recipient && message) {
            rawEvents.push({
              from: 'coordinator',
              targetCid: recipient,
              channel: 'message',
              text: message,
              time,
            });
          }
        }
      }
    }

    if (rec.type === 'GENERIC' && typeof rec.content === 'string' && rec.content.includes('Created the following subagent')) {
      const match = CREATED_SUBAGENT_RE.exec(rec.content);
      if (match) {
        try {
          const parsed = JSON.parse(match[1]);
          const cid = typeof parsed?.conversationId === 'string' ? parsed.conversationId : '';
          if (cid && pendingSpawns.length > 0) {
            const targetSpawn = pendingSpawns.shift();
            targetSpawn.conversationId = cid;
            byChildCid.set(cid, targetSpawn);
          }
        } catch {
          // ignore unparseable creation payload
        }
      }
    }

    if (rec.type === 'SYSTEM_MESSAGE' && typeof rec.content === 'string' && rec.content.includes('[Message]')) {
      const m = SUBAGENT_MSG_RE.exec(rec.content);
      if (m) {
        const msgTime = m[1] || time;
        const senderCid = m[2];
        const senderSpawn = byChildCid.get(senderCid);
        if (!senderSpawn) continue; // Ignore background tasks (<cid>/task-*) and system notices
        const body = m[3].replace(/\s*<\/?SYSTEM_MESSAGE>\s*/gi, '').trim();
        if (!body) continue;
        if (!senderSpawn.repliedAt) {
          senderSpawn.repliedAt = msgTime;
        }
        rawEvents.push({
          from: senderSpawn.name,
          to: ['coordinator'],
          channel: 'reply',
          text: `@coordinator ${body}`,
          time: msgTime,
        });
      }
    }
  }

  const leadTx = summarizeTranscriptFile(sessionEntry.brainRoot, sessionEntry.id, 12, TAIL_TRANSCRIPT_BYTES);
  const alerts = [];
  const members = [
    {
      name: 'coordinator',
      displayName: 'Lead Agent',
      role: 'coordinator',
      conversationId: sessionEntry.id,
      state:
        leadTx.quotaError
          ? 'quota'
          : leadTx.lastActivityMs && now - leadTx.lastActivityMs < WORKING_RECENCY_MS
            ? 'working'
            : 'waiting',
      model: leadModel || leadTx.model,
      task: userGoalTitle || sessionEntry.title,
      threadId: 't-command',
      addedBy: '',
      workspaceMode: 'inherit',
      stepCount: leadTx.totalSteps,
      postCount: 0,
      unreadCount: 0,
      tokens: leadTx.tokens,
      lastActivityAt: leadTx.lastActivityAt,
      lastTool: leadTx.lastTool,
      editedFiles: leadTx.editedFiles,
      alertReason: leadTx.quotaError ? 'Quota / 429 rate limit detected' : '',
    },
  ];

  for (const sp of spawns) {
    const childTx = sp.conversationId
      ? summarizeTranscriptFile(sessionEntry.brainRoot, sp.conversationId, 12, SUMMARY_TRANSCRIPT_BYTES)
      : null;
    const isWorking =
      !sp.repliedAt && childTx?.lastActivityMs && now - childTx.lastActivityMs < WORKING_RECENCY_MS;
    const isStalled =
      !sp.repliedAt && !isWorking && childTx?.lastActivityMs && now - childTx.lastActivityMs > STALL_THRESHOLD_MS;

    let state = 'done';
    let alertReason = '';
    if (childTx?.quotaError) {
      state = 'quota';
      alertReason = 'Quota / 429 rate limit detected';
      alerts.push({ level: 'danger', member: sp.name, code: 'quota_429', message: `${sp.name}: API quota / 429 exhausted` });
    } else if (sp.repliedAt) {
      state = 'done';
    } else if (isWorking) {
      state = 'working';
    } else if (isStalled) {
      state = 'stalled';
      alertReason = 'Subagent inactive without reply (>10m)';
      alerts.push({ level: 'warning', member: sp.name, code: 'stalled', message: `${sp.name}: inactive without reply` });
    } else if (childTx?.ok && childTx.totalSteps > 0) {
      state = 'done';
    } else {
      state = 'waiting';
    }

    members.push({
      name: sp.name,
      displayName: sp.displayName,
      role: normalizeRole(sp.typeName, sp.name),
      typeName: sp.typeName,
      conversationId: sp.conversationId,
      state,
      model: childTx?.model || sp.requestedModel || leadModel,
      task: sp.prompt.slice(0, 140),
      threadId: '',
      addedBy: 'coordinator',
      workspaceMode: sp.workspaceMode,
      stepCount: childTx?.totalSteps || 0,
      postCount: 0,
      unreadCount: 0,
      tokens: childTx?.tokens || { input: 0, cacheRead: 0, output: 0 },
      lastActivityAt: childTx?.lastActivityAt || sp.createdAt || '',
      lastTool: childTx?.lastTool || '',
      editedFiles: childTx?.editedFiles || [],
      alertReason,
    });
  }

  const validEvents = rawEvents.filter(
    (ev) => ev.channel !== 'message' || (ev.targetCid && byChildCid.has(ev.targetCid))
  );

  const messages = validEvents.map((ev, idx) => {
    let targetName = ev.targetName || '';
    if (!targetName && ev.targetCid) {
      const targetSpawn = byChildCid.get(ev.targetCid);
      targetName = targetSpawn ? targetSpawn.name : '';
    }
    const text =
      ev.channel === 'message' && targetName && !ev.text.startsWith(`@${targetName}`)
        ? `@${targetName} ${ev.text}`
        : ev.text;
    const to = ev.to || (targetName ? [targetName] : parseBoardMentions(text));
    return {
      seq: idx + 1,
      from: ev.from,
      to,
      channel: ev.channel,
      text,
      time: ev.time,
      kind: ev.channel,
      refs: parseSeqRefs(text),
      frames: [],
    };
  });

  const postCounts = new Map();
  for (const m of messages) {
    postCounts.set(m.from, (postCounts.get(m.from) || 0) + 1);
  }
  for (const mem of members) {
    mem.postCount = postCounts.get(mem.name) || 0;
  }

  const threads = buildThreadsList(members, null);
  const edges = buildEdgeAggregates(
    messages,
    members.map((m) => m.name)
  );
  const editedFiles = buildFileHotspots(members);
  const stats = countMemberStats(members, messages);

  const snapshot = {
    meta: {
      id: sessionEntry.id,
      kind: 'subagent',
      title: sessionEntry.title,
      goalTitle: sessionEntry.title,
      goalLine: userGoalTitle && userGoalTitle !== sessionEntry.title ? userGoalTitle : `${spawns.length} subagents dispatched`,
      sourceLabel: sessionEntry.sourceLabel,
      createdAt: sessionEntry.createdAt,
      updatedAt: sessionEntry.updatedAt,
      active: members.some((m) => m.state === 'working') || sessionEntry.active,
      alertCount: alerts.length,
      backend: 'subagent',
      narratorSummary: '',
      truncatedMessages: 0,
    },
    members,
    threads,
    messages,
    edges,
    editedFiles,
    alerts,
    frames: [],
    stats,
  };

  return enforceSnapshotBudget(snapshot);
}

function countMemberStats(members, messages) {
  const counts = {
    total: members.length,
    working: 0,
    waiting: 0,
    done: 0,
    stopped: 0,
    killed: 0,
    stalled: 0,
    quota: 0,
    messageCount: messages.length,
    totalInputTokens: 0,
    totalOutputTokens: 0,
  };
  for (const m of members) {
    if (m.state in counts) counts[m.state] += 1;
    counts.totalInputTokens += m.tokens?.input || 0;
    counts.totalOutputTokens += m.tokens?.output || 0;
  }
  return counts;
}

/**
 * Build a unified read-only snapshot for either a `/swarm` or `subagent` session.
 */
export function buildSessionSnapshot(sessionEntry) {
  if (!sessionEntry) return null;
  if (sessionEntry.kind === 'swarm' && sessionEntry.swarmDir) {
    return buildSwarmSnapshot(sessionEntry);
  }
  return buildSubagentSnapshot(sessionEntry);
}

/**
 * Read bounded formatted raw data files for the optional Raw tab.
 */
export function readRawSessionFiles(sessionEntry) {
  if (!sessionEntry) return { ok: false, error: 'session_not_found' };

  const out = {
    ok: true,
    kind: sessionEntry.kind,
    id: sessionEntry.id,
    files: {},
  };

  let usedBytes = 0;
  const addFile = (label, filePath, isTailJsonl = false) => {
    if (!filePath || !existsSync(filePath)) return;
    const remaining = Math.max(0, MAX_RAW_TOTAL_BYTES - usedBytes);
    if (remaining < 1024) return;
    let text = '';
    let truncated = false;
    if (isTailJsonl) {
      const res = tailReadText(filePath, Math.min(remaining, 220 * 1024));
      if (!res) return;
      text = res.text;
      truncated = res.truncated;
    } else {
      try {
        const full = readFileSync(filePath, 'utf8');
        if (Buffer.byteLength(full, 'utf8') > remaining) {
          text = `${full.slice(0, Math.floor(remaining * 0.85))}\n... [truncated]`;
          truncated = true;
        } else {
          text = full;
        }
      } catch {
        return;
      }
    }
    usedBytes += Buffer.byteLength(text, 'utf8');
    out.files[label] = { text, truncated };
  };

  if (sessionEntry.swarmDir) {
    addFile('swarm.json', join(sessionEntry.swarmDir, 'swarm.json'));
    addFile('members.json', join(sessionEntry.swarmDir, 'members.json'));
    addFile('plan.json', join(sessionEntry.swarmDir, 'plan.json'));
    addFile('view.json', join(sessionEntry.swarmDir, 'view.json'));
    addFile('board.jsonl', join(sessionEntry.swarmDir, 'board.jsonl'), true);
  }
  if (sessionEntry.transcriptPath) {
    addFile('transcript.jsonl (tail)', sessionEntry.transcriptPath, true);
  }

  return out;
}
