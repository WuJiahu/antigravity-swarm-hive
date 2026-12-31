import { test, describe, beforeEach, afterEach, assert, mockHost, mountWorker } from 'orca/testing';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import * as workerMod from './worker.mjs';
import { discoverBrainRoots, resolveSafeFramePath, scanSessions } from './scanner.mjs';
import { buildSessionSnapshot, MAX_SNAPSHOT_BYTES, readMemberTranscript, readRawSessionFiles } from './parser.mjs';

const VALID_PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

let tmpRoot = '';
let brainRoot = '';
let outsideDir = '';

function makeSessionDirs(convId, withSwarm = true) {
  const sdir = join(brainRoot, convId);
  const logsDir = join(sdir, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  if (withSwarm) {
    mkdirSync(join(sdir, '.system_generated', 'swarm', 'frames'), { recursive: true });
  }
  return {
    sdir,
    logsDir,
    swarmDir: withSwarm ? join(sdir, '.system_generated', 'swarm') : null,
  };
}

function writeJson(filePath, obj) {
  writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf8');
}

function writeJsonl(filePath, lines) {
  writeFileSync(
    filePath,
    lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n',
    'utf8'
  );
}

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), 'swarm-hive-test-'));
  brainRoot = join(tmpRoot, 'profile', 'brain');
  outsideDir = join(tmpRoot, 'outside');
  mkdirSync(brainRoot, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });
});

afterEach(async () => {
  await workerMod.deactivate?.();
  if (tmpRoot) {
    rmSync(tmpRoot, { recursive: true, force: true });
    tmpRoot = '';
  }
});

describe('scanner & parser clean-room suite', () => {
  test('parses native swarm threads, @mentions, #seq refs, alerts, tokens and edited files', () => {
    const swarmId = 'aaaaaaaa-1111-2222-3333-444444444444';
    const worker1Cid = 'bbbbbbbb-1111-2222-3333-444444444444';
    const worker2Cid = 'cccccccc-1111-2222-3333-444444444444';

    const { swarmDir, logsDir } = makeSessionDirs(swarmId, true);
    const w1 = makeSessionDirs(worker1Cid, false);
    const w2 = makeSessionDirs(worker2Cid, false);

    const nowIso = new Date().toISOString();
    const oldIso = new Date(Date.now() - 25 * 60 * 1000).toISOString();

    writeJson(join(swarmDir, 'swarm.json'), {
      version: 1,
      backend: 'local',
      swarm_id: swarmId,
      created_at: nowIso,
    });
    writeJson(join(swarmDir, 'members.json'), {
      title: 'Test Beehive Build',
      members: {
        coordinator: {
          conversation_id: swarmId,
          role: 'coordinator',
          phase: 'RUNNING',
          desired_state: 'RUNNING',
          wake_mode: 'working',
          applied_model: 'gemini-4-pro',
          last_read_seq: 3,
        },
        'ui-bee': {
          conversation_id: worker1Cid,
          role: 'worker',
          phase: 'RUNNING',
          desired_state: 'RUNNING',
          wake_mode: 'working',
          applied_model: 'gemini-flash',
          last_read_seq: 0,
        },
        'qa-bee': {
          conversation_id: worker2Cid,
          role: 'verifier',
          phase: 'RUNNING',
          desired_state: 'RUNNING',
          wake_mode: 'mention',
          wait_since: oldIso,
          applied_model: 'gemini-flash',
          last_read_seq: 1,
        },
      },
    });
    writeJson(join(swarmDir, 'plan.json'), {
      goal: { title: 'Test Beehive Build', line: 'Ship canvas & QA verification' },
      tasks: { 'ui-bee': 'Build canvas', 'qa-bee': 'Verify rendering' },
      threads: [
        { id: 't-ui', title: 'UI', goal: 'Render stage', tasks: ['ui-bee'] },
        { id: 't-qa', title: 'QA', goal: 'Test checks', tasks: ['qa-bee'] },
      ],
    });
    writeJsonl(join(swarmDir, 'board.jsonl'), [
      { seq: 1, agent: 'coordinator', text: '@all Kickoff build', time: nowIso, kind: 'plan' },
      { seq: 2, agent: 'ui-bee', text: '@qa-bee See #1 frame ready\nscreenshot: `demo.png` | Canvas preview', time: nowIso },
      { seq: 3, agent: 'qa-bee', text: 'Hit HTTP 429 RESOURCE_EXHAUSTED during verify', time: nowIso },
    ]);
    writeFileSync(join(swarmDir, 'frames', 'demo.png'), VALID_PNG_1X1);

    writeJsonl(join(logsDir, 'transcript.jsonl'), [
      { step_index: 0, type: 'PLANNER_RESPONSE', created_at: nowIso, model: 'gemini-4-pro', input_tokens: 1200, cache_read_tokens: 300, output_tokens: 200, thinking: 'Dispatching team' },
    ]);
    writeJsonl(join(w1.logsDir, 'transcript.jsonl'), [
      {
        step_index: 0,
        type: 'PLANNER_RESPONSE',
        created_at: nowIso,
        model: 'gemini-flash',
        input_tokens: 500,
        cache_read_tokens: 100,
        output_tokens: 90,
        thinking: 'Editing hive canvas',
        tool_calls: [{ name: 'edit_file', args: { Path: '/repo/panel/hive-canvas.js' } }],
      },
    ]);
    writeJsonl(join(w2.logsDir, 'transcript.jsonl'), [
      { step_index: 0, type: 'SYSTEM_MESSAGE', created_at: oldIso, content: '429 RESOURCE_EXHAUSTED' },
    ]);

    const roots = discoverBrainRoots('', [brainRoot]);
    const sessions = scanSessions({ roots, includeSubagents: true });
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].kind, 'swarm');
    assert.equal(sessions[0].title, 'Test Beehive Build');

    const snap = buildSessionSnapshot(sessions[0]);
    assert.equal(snap.meta.id, swarmId);
    assert.equal(snap.members.length, 3);
    assert.equal(snap.threads.length, 2);
    assert.equal(snap.messages.length, 3);
    assert.deepEqual(snap.messages[1].to, ['qa-bee']);
    assert.deepEqual(snap.messages[1].refs, [1]);
    assert.equal(snap.frames.length, 1);
    assert.equal(snap.frames[0].path, 'demo.png');

    const qa = snap.members.find((m) => m.name === 'qa-bee');
    assert.equal(qa.state, 'quota');
    assert.ok(snap.alerts.some((a) => a.member === 'qa-bee' && a.code === 'quota_429'));

    const ui = snap.members.find((m) => m.name === 'ui-bee');
    assert.equal(ui.state, 'working');
    assert.equal(ui.unreadCount, 1); // seq 1 (@all) unread because last_read_seq=0
    assert.equal(snap.editedFiles.length, 1);
    assert.equal(snap.editedFiles[0].path, '/repo/panel/hive-canvas.js');
    assert.equal(snap.stats.totalInputTokens, 1700);
    assert.equal(snap.stats.totalOutputTokens, 290);
  });

  test('detects subagent sessions from invoke_subagent transcripts and respects includeSubagents flag', () => {
    const parentCid = 'dddddddd-1111-2222-3333-444444444444';
    const childCid = 'eeeeeeee-1111-2222-3333-444444444444';
    const nowIso = new Date().toISOString();

    const p = makeSessionDirs(parentCid, false);
    const c = makeSessionDirs(childCid, false);

    writeJsonl(join(p.logsDir, 'transcript.jsonl'), [
      {
        step_index: 0,
        type: 'USER_INPUT',
        created_at: nowIso,
        content: '<USER_REQUEST>\nAudit auth module with a researcher\n</USER_REQUEST>',
      },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        created_at: nowIso,
        model: 'gemini-4-pro',
        input_tokens: 900,
        output_tokens: 150,
        thinking: 'Spawning researcher subagent',
        tool_calls: [
          {
            name: 'invoke_subagent',
            args: {
              Role: '"Code Researcher"',
              TypeName: '"research"',
              Prompt: '"Inspect src/auth.js for token leaks"',
              Workspace: 'inherit',
            },
          },
        ],
      },
      {
        step_index: 2,
        type: 'GENERIC',
        created_at: nowIso,
        content: `Created the following subagent:\n{ "conversationId": "${childCid}" }`,
      },
      {
        step_index: 3,
        type: 'SYSTEM_MESSAGE',
        created_at: nowIso,
        content: `[Message] timestamp=${nowIso} sender=system priority=LOW content=[Notice] All your subagents and background tasks have been stopped.</SYSTEM_MESSAGE>`,
      },
      {
        step_index: 4,
        type: 'SYSTEM_MESSAGE',
        created_at: nowIso,
        content: `[Message] timestamp=${nowIso} sender=${parentCid}/task-999 priority=HIGH content=Task finished with shell log output\n</SYSTEM_MESSAGE>`,
      },
      {
        step_index: 5,
        type: 'SYSTEM_MESSAGE',
        created_at: nowIso,
        content: `[Message] timestamp=${nowIso} sender=${childCid} priority=HIGH content=Found zero leaks in src/auth.js.\n</SYSTEM_MESSAGE>`,
      },
    ]);

    writeJsonl(join(c.logsDir, 'transcript.jsonl'), [
      {
        step_index: 0,
        type: 'PLANNER_RESPONSE',
        created_at: nowIso,
        model: 'gemini-flash',
        input_tokens: 400,
        output_tokens: 80,
        thinking: 'Scanning auth file',
        tool_calls: [{ name: 'write_file', args: { Path: '/repo/report.md' } }],
      },
    ]);

    const roots = discoverBrainRoots('', [brainRoot]);
    const disabled = scanSessions({ roots, includeSubagents: false });
    assert.equal(disabled.length, 0);

    const enabled = scanSessions({ roots, includeSubagents: true });
    assert.equal(enabled.length, 1); // childCid excluded as standalone parent
    assert.equal(enabled[0].kind, 'subagent');
    assert.ok(enabled[0].title.includes('Audit auth module'));

    const snap = buildSessionSnapshot(enabled[0]);
    assert.equal(snap.meta.kind, 'subagent');
    assert.equal(snap.members.length, 2);
    const worker = snap.members.find((m) => m.name !== 'coordinator');
    assert.equal(worker.conversationId, childCid);
    assert.equal(worker.state, 'done');
    assert.equal(snap.messages.length, 2);
    assert.equal(snap.messages[0].from, 'coordinator');
    assert.equal(snap.messages[1].from, worker.name);
    assert.ok(!snap.messages[1].text.includes('</SYSTEM_MESSAGE>'));
    assert.ok(!snap.messages.some((m) => m.text.includes('Task finished with shell log') || m.text.includes('background tasks have been stopped')));
    assert.equal(snap.editedFiles[0].path, '/repo/report.md');
  });

  test('rejects unsafe frame paths, path traversal, symlinks outside root, non-images, and oversized files', () => {
    const swarmId = 'ffffffff-1111-2222-3333-444444444444';
    const { sdir, swarmDir } = makeSessionDirs(swarmId, true);
    const session = { sessionDir: sdir, brainRoot };

    writeFileSync(join(swarmDir, 'frames', 'ok.png'), VALID_PNG_1X1);
    writeFileSync(join(swarmDir, 'frames', 'bad.txt'), 'not an image');
    writeFileSync(join(swarmDir, 'frames', 'huge.png'), Buffer.alloc(700 * 1024, 1));
    writeFileSync(join(outsideDir, 'secret.png'), VALID_PNG_1X1);
    symlinkSync(join(outsideDir, 'secret.png'), join(swarmDir, 'frames', 'escape.png'));

    const ok = resolveSafeFramePath(session, 'ok.png');
    assert.equal(ok.ok, true);
    assert.equal(ok.mimeType, 'image/png');

    assert.equal(resolveSafeFramePath(session, '../secret.png').error, 'path_traversal_rejected');
    assert.equal(resolveSafeFramePath(session, 'bad.txt').error, 'unsupported_extension');
    assert.equal(resolveSafeFramePath(session, 'huge.png').error, 'file_too_large');
    assert.equal(resolveSafeFramePath(session, 'escape.png').error, 'outside_allowed_root');
    assert.equal(resolveSafeFramePath(session, join(outsideDir, 'secret.png')).error, 'outside_allowed_root');
  });

  test('enforces snapshot byte budget (< MAX_SNAPSHOT_BYTES) on huge message boards', () => {
    const swarmId = '11111111-aaaa-bbbb-cccc-222222222222';
    const { swarmDir } = makeSessionDirs(swarmId, true);
    const nowIso = new Date().toISOString();

    writeJson(join(swarmDir, 'members.json'), {
      title: 'Oversized Board',
      members: { coordinator: { conversation_id: swarmId, role: 'coordinator', phase: 'RUNNING' } },
    });

    const bigBody = 'x'.repeat(8000);
    const msgs = Array.from({ length: 180 }, (_, idx) => ({
      seq: idx + 1,
      agent: 'coordinator',
      text: `@all #${idx + 1} ${bigBody}`,
      time: nowIso,
    }));
    writeJsonl(join(swarmDir, 'board.jsonl'), msgs);

    const sessions = scanSessions({ roots: discoverBrainRoots('', [brainRoot]) });
    const snap = buildSessionSnapshot(sessions[0]);
    const bytes = Buffer.byteLength(JSON.stringify(snap), 'utf8');
    assert.ok(bytes <= MAX_SNAPSHOT_BYTES, `expected ${bytes} <= ${MAX_SNAPSHOT_BYTES}`);
  });

  test('avoids quota_429 and parked-stall false positives and clears recovered board alerts', () => {
    const swarmId = '77777777-1111-2222-3333-444444444444';
    const workerCid = '88888888-1111-2222-3333-444444444444';
    const { swarmDir, logsDir } = makeSessionDirs(swarmId, true);
    const w = makeSessionDirs(workerCid, false);
    const nowIso = new Date().toISOString();
    const oldIso = new Date(Date.now() - 25 * 60 * 1000).toISOString();

    writeJson(join(swarmDir, 'members.json'), {
      title: 'Rate Limit Feature Build',
      members: {
        coordinator: {
          conversation_id: swarmId,
          role: 'coordinator',
          phase: 'RUNNING',
          wake_mode: 'mentions',
          wait_since: oldIso,
        },
        backend: { conversation_id: workerCid, role: 'worker', phase: 'RUNNING', wake_mode: 'working' },
      },
    });
    writeJsonl(join(swarmDir, 'board.jsonl'), [
      { seq: 1, agent: 'coordinator', text: '@backend Implement basic rate_limit and rate limit config on line 429', time: nowIso },
      { seq: 2, agent: 'backend', text: 'Hit HTTP 429 RESOURCE_EXHAUSTED temporarily', time: nowIso },
      { seq: 3, agent: 'backend', text: '[progress] Retry succeeded, rate_limit tests green', time: nowIso },
    ]);
    writeJsonl(join(logsDir, 'transcript.jsonl'), [
      { step_index: 0, type: 'SYSTEM_MESSAGE', created_at: oldIso, content: 'The following is a <SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-31T00:00:00Z sender=user content=Add rate limit middleware' },
      { step_index: 1, type: 'GENERIC', created_at: oldIso, content: 'read_file output: const QUOTA_RE = /RESOURCE_EXHAUSTED|429/;' },
      { step_index: 2, type: 'PLANNER_RESPONSE', created_at: oldIso, thinking: 'Reviewing rate_limit module', tool_calls: [{ name: 'read_file', args: { Path: '/repo/rate_limit.py' } }] },
    ]);
    writeJsonl(join(w.logsDir, 'transcript.jsonl'), [
      { step_index: 0, type: 'GENERIC', created_at: nowIso, content: 'grep output: rate_limit_per_min = 20 # line 429 RESOURCE_EXHAUSTED' },
      { step_index: 1, type: 'PLANNER_RESPONSE', created_at: nowIso, thinking: 'Updated rate_limit logic cleanly', tool_calls: [{ name: 'edit_file', args: { Path: '/repo/rate_limit.py' } }] },
    ]);

    const sessions = scanSessions({ roots: discoverBrainRoots('', [brainRoot]) });
    const snap = buildSessionSnapshot(sessions[0]);
    assert.equal(snap.alerts.length, 0);
    assert.equal(snap.members.find((m) => m.name === 'coordinator').state, 'waiting');
    assert.notEqual(snap.members.find((m) => m.name === 'backend').state, 'quota');
  });
});

describe('worker RPC, auto-match & GIF89a encoder', () => {
  test('mounts worker via orca/testing, serves RPCs, auto-matches sessionId and runs hive.status command', async () => {
    const swarmId = '22222222-aaaa-bbbb-cccc-333333333333';
    const childCid = '33333333-aaaa-bbbb-cccc-444444444444';
    const { swarmDir, logsDir } = makeSessionDirs(swarmId, true);
    const child = makeSessionDirs(childCid, false);
    const nowIso = new Date().toISOString();

    writeJson(join(swarmDir, 'members.json'), {
      title: 'Live Orca Worker Test',
      members: {
        coordinator: { conversation_id: swarmId, role: 'coordinator', phase: 'RUNNING' },
        worker1: { conversation_id: childCid, role: 'worker', phase: 'RUNNING', wake_mode: 'working' },
      },
    });
    writeJsonl(join(swarmDir, 'board.jsonl'), [
      { seq: 1, agent: 'coordinator', text: '@worker1 inspect module', time: nowIso },
    ]);
    writeFileSync(join(swarmDir, 'frames', 'shot.png'), VALID_PNG_1X1);
    writeJsonl(join(logsDir, 'transcript.jsonl'), [{ step_index: 0, type: 'USER_INPUT', created_at: nowIso, content: 'Start' }]);
    writeJsonl(join(child.logsDir, 'transcript.jsonl'), [
      { step_index: 0, type: 'PLANNER_RESPONSE', created_at: nowIso, thinking: 'Checking code', tool_calls: [{ name: 'read_file', args: { Path: '/x.js' } }] },
    ]);

    const host = mockHost({
      settings: {
        includeSubagents: true,
        showRawTab: true,
        language: 'en',
        extraBrainDirs: brainRoot,
      },
      results: {
        'agents.list': {
          agents: [
            {
              terminalId: 'term-1',
              title: 'antigravity',
              agent: 'antigravity',
              state: 'working',
              stateStartedAt: Date.now(),
              sessionId: childCid,
            },
          ],
        },
        'statusBar.update': { ok: true },
      },
    });

    const w = await mountWorker(workerMod, { host });

    const listRes = await w.request('hive.list', {});
    assert.equal(listRes.matchedSessionId, swarmId);
    assert.ok(listRes.sessions.some((s) => s.id === swarmId));

    const snapRes = await w.request('hive.snapshot', { sessionId: swarmId });
    assert.equal(snapRes.ok, true);
    assert.equal(snapRes.snapshot.meta.title, 'Live Orca Worker Test');

    const txRes = await w.request('hive.transcript', { sessionId: swarmId, conversationId: childCid, limit: 10 });
    assert.equal(txRes.ok, true);
    assert.equal(txRes.entries.length, 1);

    const frameRes = await w.request('hive.frame', { sessionId: swarmId, path: 'shot.png' });
    assert.equal(frameRes.ok, true);
    assert.match(frameRes.dataUrl, /^data:image\/png;base64,/);

    const rawRes = await w.request('hive.raw', { sessionId: swarmId });
    assert.equal(rawRes.ok, true);
    assert.ok(rawRes.files['members.json']);

    const statusOut = await w.command('hive.status');
    assert.match(String(statusOut), /Live Orca Worker Test/);

    const badTx = readMemberTranscript(brainRoot, '../outside');
    assert.equal(badTx.ok, false);
    assert.equal(readRawSessionFiles(null).ok, false);

    assert.equal(w.refusals.length, 0);
    await w.deactivate();
  });

  test('keeps auto mode sticky across concurrent active swarms until focused workspace matches another session', async () => {
    const swarmA = '44444444-aaaa-bbbb-cccc-111111111111';
    const swarmB = '55555555-aaaa-bbbb-cccc-222222222222';
    const dirA = makeSessionDirs(swarmA, true);
    const dirB = makeSessionDirs(swarmB, true);
    const nowIso = new Date().toISOString();

    writeJson(join(dirA.swarmDir, 'members.json'), {
      title: 'Swarm Alpha',
      members: { coordinator: { conversation_id: swarmA, role: 'coordinator', phase: 'RUNNING', wake_mode: 'working' } },
    });
    writeJson(join(dirB.swarmDir, 'members.json'), {
      title: 'Swarm Beta',
      members: { coordinator: { conversation_id: swarmB, role: 'coordinator', phase: 'RUNNING', wake_mode: 'working' } },
    });

    const host = mockHost({
      settings: {
        includeSubagents: true,
        showRawTab: false,
        language: 'en',
        extraBrainDirs: brainRoot,
      },
      results: {
        'agents.list': { agents: [] },
        'statusBar.update': { ok: true },
      },
    });

    const w = await mountWorker(workerMod, { host });

    // Panel reports viewing swarmA while in auto mode with no focused workspace match.
    const r1 = await w.request('hive.snapshot', { currentSessionId: swarmA });
    assert.equal(r1.ok, true);
    assert.equal(r1.session.id, swarmA);

    // Even after swarmB gets fresh board activity, auto mode stays sticky on swarmA.
    writeJsonl(join(dirB.swarmDir, 'board.jsonl'), [
      { seq: 1, agent: 'coordinator', text: 'Fresh activity in Beta', time: nowIso },
    ]);
    const r2 = await w.request('hive.snapshot', { currentSessionId: swarmA });
    assert.equal(r2.ok, true);
    assert.equal(r2.session.id, swarmA);

    await w.deactivate();
  });

  test('encodes multi-frame RGBA data into valid GIF89a bytes', () => {
    const srcPath = resolve(import.meta.dirname, '..', 'panel', 'gif-encoder.js');
    const code = readFileSync(srcPath, 'utf8');
    const sandbox = { globalThis: {} };
    sandbox.globalThis = sandbox;
    runInNewContext(code, sandbox);

    const encoder = sandbox.SwarmHive?.GifEncoder;
    assert.ok(encoder && typeof encoder.encodeGif === 'function');

    const w = 16;
    const h = 16;
    const f1 = new Uint8Array(w * h * 4);
    const f2 = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      const o = i * 4;
      // Mix grayscale and chromatic pixels to exercise both palette paths
      if (i % 2 === 0) {
        f1[o] = 245; f1[o + 1] = 158; f1[o + 2] = 11; f1[o + 3] = 255;
        f2[o] = 52;  f2[o + 1] = 211; f2[o + 2] = 153; f2[o + 3] = 255;
      } else {
        f1[o] = 24; f1[o + 1] = 24; f1[o + 2] = 26; f1[o + 3] = 255;
        f2[o] = 220; f2[o + 1] = 220; f2[o + 2] = 224; f2[o + 3] = 255;
      }
    }

    const bytes = encoder.encodeGif(w, h, [
      { rgba: f1, delayCs: 10 },
      { rgba: f2, delayCs: 10 },
    ]);

    assert.ok(ArrayBuffer.isView(bytes) && bytes.BYTES_PER_ELEMENT === 1);
    assert.equal(Buffer.from(bytes.slice(0, 6)).toString('ascii'), 'GIF89a');
    assert.equal(bytes[bytes.length - 1], 0x3b);
    assert.ok(Buffer.from(bytes).includes(Buffer.from('NETSCAPE2.0', 'ascii')));
    assert.ok(bytes.length > 800); // > header + 768 byte GCT + 2 frames
  });
});
