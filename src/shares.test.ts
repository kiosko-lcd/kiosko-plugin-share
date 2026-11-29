/**
 * The inputs and how long shares last: payloads from Kiosko's push source
 * (`core/push`), a fake ntfy stream through the `share/ntfy` source (and its
 * RAM cache), the ttl, the history and which share is shown when.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { liveShares, NEWEST_MS, pickIndex, readPayload, sharesFromPush, isFresh, type Share } from './shares.ts';
import { cacheFileOf, startWatch, type NtfyData, type NtfySourceOptions } from './source.ts';
import { ntfyEvent, subscribeUrl } from './ntfy.ts';
import { sharesOf, liveOf, configured, qrOptions } from './widgets.ts';
import { defaultsOf } from '@kiosko/sdk';

const NOW = Date.parse('2026-11-29T10:42:00Z');
const MIN = 60_000;
const FIXTURE = readFileSync(new URL('./fixtures/ntfy-share.ndjson', import.meta.url), 'utf8');

test('payloads: {url|text, title, ttlMs}, plain text, JSON inside a text', () => {
  assert.deepEqual(readPayload({ url: ' https://kioskolcd.dev ', title: 'Store', ttlMs: 600_000 }), { url: 'https://kioskolcd.dev', title: 'Store', ttlMs: 600_000 });
  assert.deepEqual(readPayload({ message: 'Hola', link: 'https://x.dev' }), { url: 'https://x.dev', text: 'Hola' });
  assert.deepEqual(readPayload('https://kioskolcd.dev'), { text: 'https://kioskolcd.dev' });
  assert.deepEqual(readPayload('{"text":"WIFI:S:Home;T:nopass;;","ttlMs":60000}'), { text: 'WIFI:S:Home;T:nopass;;', ttlMs: 60000 });
  // ttlMs: positive, at most 30 days.
  assert.equal(readPayload({ text: 'x', ttlMs: 9e12 }).ttlMs, 30 * 24 * 3_600_000);
  assert.equal(readPayload({ text: 'x', ttlMs: -5 }).ttlMs, undefined);
  assert.deepEqual(readPayload([1, 2]), {});
});

const push = (records: { at: number; payload: unknown }[], extra: Record<string, unknown> = {}) => {
  const last = records.at(-1)!;
  return { hooks: { share: { ...last, history: records, ...extra }, other: null } };
};

test('push: every payload in the name\'s history, newest first; the latest with Kiosko\'s expiry', () => {
  const data = push([
    { at: NOW - 40 * MIN, payload: { text: 'old' } },
    { at: NOW - 5 * MIN, payload: { url: 'https://kioskolcd.dev', title: 'Store', ttlMs: 3_600_000 } },
    { at: NOW - MIN, payload: { text: 'WIFI:S:Home;T:nopass;;' } },
  ], { expiresAt: NOW + 10 * MIN });
  const s = sharesFromPush(data, 'share');
  assert.deepEqual(s.map((x) => x.text ?? x.url), ['WIFI:S:Home;T:nopass;;', 'https://kioskolcd.dev', 'old']);
  assert.equal(s[0]!.expiresAt, NOW + 10 * MIN);
  assert.equal(s[1]!.expiresAt, NOW - 5 * MIN + 3_600_000);
  assert.deepEqual(sharesFromPush(data, 'other'), []);
  assert.deepEqual(sharesFromPush(data, 'nope'), []);
  assert.deepEqual(sharesFromPush(undefined, 'share'), []);
  // A deleted push (null) or one never sent: nothing.
  assert.deepEqual(sharesFromPush({ hooks: { share: null } }, 'share'), []);
});

test('ttl: 30 min by default, a share\'s own ttlMs wins, 0 keeps them until newer ones push them out', () => {
  const s: Share[] = [
    { id: 'a', origin: 'push', at: NOW - 31 * MIN, text: 'run out' },
    { id: 'b', origin: 'push', at: NOW - 29 * MIN, text: 'still on' },
    { id: 'c', origin: 'push', at: NOW - 2 * MIN, expiresAt: NOW - MIN, text: 'its own ttl ran out' },
    { id: 'd', origin: 'ntfy', at: NOW - 3 * 3_600_000, expiresAt: NOW + MIN, text: 'its own ttl, long' },
  ];
  assert.deepEqual(liveShares(s, NOW, { ttlMs: 30 * MIN, maxShares: 5 }).map((x) => x.id), ['b', 'd']);
  assert.deepEqual(liveShares(s, NOW, { ttlMs: 0, maxShares: 5 }).map((x) => x.id), ['b', 'a', 'd']);
  // Thirty minutes later, nothing.
  assert.deepEqual(liveShares(s, NOW + 31 * MIN, { ttlMs: 30 * MIN, maxShares: 5 }), []);
});

test('history: the newest few, the same thing sent twice once', () => {
  const s: Share[] = Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, origin: 'push' as const, at: NOW - i * MIN, url: `https://example.com/${i % 6}` }));
  const live = liveShares(s, NOW, { ttlMs: 30 * MIN, maxShares: 5 });
  assert.deepEqual(live.map((x) => x.id), ['s0', 's1', 's2', 's3', 's4']);
  // s6 and s7 repeat s0 and s1: only the newer of each counts.
  assert.deepEqual(liveShares(s, NOW, { ttlMs: 30 * MIN, maxShares: 20 }).map((x) => x.id), ['s0', 's1', 's2', 's3', 's4', 's5']);
});

test('which one shows: the newest for its first minute, then each in turn', () => {
  const live: Share[] = [
    { id: 'n', origin: 'push', at: NOW, text: 'new' },
    { id: 'o1', origin: 'push', at: NOW - 5 * MIN, text: 'older' },
    { id: 'o2', origin: 'ntfy', at: NOW - 9 * MIN, text: 'oldest' },
  ];
  assert.equal(pickIndex(live, NOW + 30_000, 20_000), 0);
  assert.equal(isFresh(live, NOW + 30_000), true);
  assert.equal(isFresh(live, NOW + NEWEST_MS), false);
  const turns = [0, 1, 2, 3].map((i) => pickIndex(live, NOW + NEWEST_MS + i * 20_000 + 1, 20_000));
  assert.deepEqual(turns, [0, 1, 2, 0]);
  assert.equal(pickIndex(live, NOW + 10 * MIN, 0), 0, 'rotateMs 0: always the newest');
  assert.equal(pickIndex(live.slice(0, 1), NOW + 10 * MIN, 20_000), 0);
});

test('ntfy events: a link, a text, JSON, the click action as the link, deletions', () => {
  const lines = FIXTURE.split('\n').filter(Boolean);
  const ev = lines.map((l) => {
    try {
      return ntfyEvent(JSON.parse(l));
    } catch {
      return null;
    }
  });
  assert.deepEqual(ev[0], { kind: 'open' });
  assert.deepEqual(ev[1], { kind: 'share', id: 'm1', share: { id: 'ntfy:m1', origin: 'ntfy', at: 1795945260_000, text: 'https://kioskolcd.dev/store/', title: 'Kiosko plugin store' } });
  const wifi = ev[3] as { share: Share };
  assert.equal(wifi.share.text, 'WIFI:T:WPA;S:Casa-Invitados;P:limonada\\;2026;;');
  assert.equal(wifi.share.expiresAt, 1795945380_000 + 7_200_000);
  const click = ev[6] as { share: Share };
  assert.equal(click.share.url, 'https://example.org/receta?id=42');
  assert.equal(click.share.text, 'Mira esto');
  assert.deepEqual(ev[7], { kind: 'delete', id: 'd1', key: 'm2' });
  assert.equal(subscribeUrl({ url: 'ntfy.sh/', topics: ['a', 'bad topic!', 'b'], sinceMs: 3_600_000 }, undefined, false), 'https://ntfy.sh/a,b/json?since=3600s');
  assert.equal(subscribeUrl({ url: 'https://ntfy.example.com', topics: ['a'], sinceMs: 0 }, 'm5', true), 'https://ntfy.example.com/a/json?poll=1&since=m5');
});

/** A fetch that answers the subscription with the fixture, a few lines at a time, then stays open until aborted. */
function fakeNtfy(body: string, seen: { url?: string; headers?: Record<string, string> }) {
  return (async (url: string | URL, init?: RequestInit) => {
    seen.url = String(url);
    seen.headers = init?.headers as Record<string, string>;
    const enc = new TextEncoder();
    const chunks = body.match(/[\s\S]{1,90}/g)!; // cut mid-line, mid-character too
    const stream = new ReadableStream<Uint8Array>({
      async start(c) {
        for (const ch of chunks) c.enqueue(enc.encode(ch));
        init?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
      },
    });
    return new Response(stream, { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
  }) as typeof fetch;
}

/** Waits until `ok()` holds (checked every few ms), failing after `ms`: no fixed sleeps that a slow runner outruns. */
async function until(ok: () => boolean, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

const ctxOf = (cacheDir: string, options: Partial<NtfySourceOptions>) => {
  const ac = new AbortController();
  const logs: string[] = [];
  return {
    ac,
    logs,
    ctx: {
      options: { url: 'https://ntfy.sh', topics: ['share-to-panel-k3x9'], token: 'tk_secret', sinceMs: 3_600_000, ...options },
      signal: ac.signal,
      cacheDir,
      dataDir: cacheDir,
      log: (m: string) => logs.push(m),
    } as never,
  };
};

test('share/ntfy: a fake stream becomes shares, newest first; deletions apply; kept in the RAM cache', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'share-ntfy-'));
  try {
    const seen: { url?: string; headers?: Record<string, string> } = {};
    const emitted: NtfyData[] = [];
    const { ctx, ac } = ctxOf(dir, {});
    const stop = startWatch(ctx, (d) => emitted.push(d), { fetch: fakeNtfy(FIXTURE, seen), emitDelayMs: 5, saveDelayMs: 5 });
    // Every line delivered: the last event of the fixture is the deletion of m2.
    await until(() => emitted.at(-1)?.state === 'live' && emitted.at(-1)!.shares.length === 4 && !emitted.at(-1)!.shares.some((s) => s.id === 'ntfy:m2'), 'the stream');
    const last = emitted.at(-1)!;
    assert.equal(last.state, 'live');
    assert.equal(last.server, 'ntfy.sh');
    assert.deepEqual(last.shares.map((s) => s.id), ['ntfy:m5', 'ntfy:m4', 'ntfy:m3', 'ntfy:m1'], 'm2 was deleted');
    assert.equal(seen.url, 'https://ntfy.sh/share-to-panel-k3x9/json?since=3600s');
    assert.equal(seen.headers?.authorization, 'Bearer tk_secret');
    // Stopping writes what is pending and says when it is on file.
    await stop();
    ac.abort();
    const saved = JSON.parse(readFileSync(cacheFileOf(dir), 'utf8')) as { lastId: string; shares: Share[] };
    assert.equal(saved.lastId, 'd1');
    assert.equal(saved.shares.length, 4);
    assert.ok(!JSON.stringify(saved).includes('tk_secret'), 'never the token');
    // Started again: what was kept shows at once, and the stream resumes from the last id.
    const seen2: { url?: string } = {};
    const again: NtfyData[] = [];
    const second = ctxOf(dir, {});
    const stop2 = startWatch(second.ctx, (d) => again.push(d), { fetch: fakeNtfy('', seen2), emitDelayMs: 5 });
    await until(() => !!again.length && !!seen2.url, 'the restart');
    assert.equal(again[0]!.shares.length, 4);
    assert.equal(seen2.url, 'https://ntfy.sh/share-to-panel-k3x9/json?since=d1');
    await stop2();
    second.ac.abort();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('share/ntfy: when the server ends the stream, what came is on file without stopping', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'share-ntfy-'));
  try {
    const { ctx, ac } = ctxOf(dir, {});
    let calls = 0;
    // The whole fixture, then the server closes; the reconnect waits until the end of the test.
    const closing = (async () => (calls++, new Response(FIXTURE, { status: 200 }))) as typeof fetch;
    const stop = startWatch(ctx, () => {}, { fetch: closing, saveDelayMs: 5, emitDelayMs: 5, sleep: (_ms, signal) => new Promise((r) => signal.addEventListener('abort', () => r(), { once: true })) });
    await until(() => existsSync(cacheFileOf(dir)) && JSON.parse(readFileSync(cacheFileOf(dir), 'utf8')).lastId === 'd1', 'the cache file');
    assert.equal(calls, 1);
    assert.equal((JSON.parse(readFileSync(cacheFileOf(dir), 'utf8')) as { shares: Share[] }).shares.length, 4);
    await stop();
    ac.abort();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('share/ntfy: without a topic it says so and connects nowhere; a refused token stops', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'share-ntfy-'));
  try {
    const out: NtfyData[] = [];
    let calls = 0;
    startWatch(ctxOf(dir, { topics: [] }).ctx, (d) => out.push(d), { fetch: (async () => (calls++, new Response(''))) as never });
    assert.deepEqual(out, [{ state: 'unconfigured', server: 'ntfy.sh', topics: [], shares: [] }]);
    assert.equal(calls, 0);
    const refused: NtfyData[] = [];
    const { ctx, ac } = ctxOf(dir, {});
    startWatch(ctx, (d) => refused.push(d), { fetch: (async () => new Response('{"error":"unauthorized"}', { status: 401 })) as never, emitDelayMs: 5 });
    await until(() => refused.at(-1)?.state === 'auth', 'the refusal');
    assert.equal(refused.at(-1)!.state, 'auth');
    assert.equal(refused.at(-1)!.error, 'HTTP 401: unauthorized');
    ac.abort();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the widget reads both inputs together: push and ntfy, newest first', () => {
  const o = { ...(defaultsOf(qrOptions as never) as object), pushName: 'share' } as never;
  const sources = {
    'core/push': push([{ at: NOW - 2 * MIN, payload: { url: 'https://kioskolcd.dev' } }]),
    'share/ntfy': { state: 'live', server: 'ntfy.sh', topics: ['t'], shares: [{ id: 'ntfy:x', origin: 'ntfy', at: NOW - MIN, text: 'from the phone' }] },
  };
  assert.deepEqual(sharesOf(sources, o).map((s) => s.origin).sort(), ['ntfy', 'push']);
  assert.deepEqual(liveOf(sources, o, NOW).map((s) => s.origin), ['ntfy', 'push']);
  assert.equal(configured(sources, o), true);
  assert.equal(configured({ 'core/push': { hooks: {} }, 'share/ntfy': { state: 'unconfigured', server: 'ntfy.sh', topics: [], shares: [] } }, o), false);
  assert.equal(configured({ 'core/push': { hooks: { share: null } } }, o), true, 'the push name exists, nothing sent yet');
});
