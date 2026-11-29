/**
 * ntfy (https://ntfy.sh, or your own server), the way the ntfy plugin
 * listens, on its own so that plugin needn't be installed: one long-lived
 * request to `/<topic>/json` sending a JSON object per line, resumed with
 * `since=<last id>`, opened again after a pause that doubles up to a
 * minute, dropped and opened again when nothing (not even ntfy's
 * keepalive, every 45 s) comes for two and a half minutes. When the stream
 * never gets going (a proxy holding the body back) it polls every minute.
 *
 * With the ntfy app, a phone's share menu sends a link or a text to a
 * topic: the message is the text (or `{ "url", "text", "title", "ttlMs" }`
 * as JSON), its click action a link.
 */
import { shareOf, type Share } from './shares.ts';

/** ntfy's topic names: letters, digits, `_` and `-`, up to 64. */
export const TOPIC_RE = /^[-_A-Za-z0-9]{1,64}$/;

export const validTopics = (topics: readonly string[]): string[] => [...new Set(topics.map((t) => t.trim()).filter((t) => TOPIC_RE.test(t)))];

export interface NtfyOptions {
  url: string;
  topics: string[];
  token: string;
  /** How far back to ask for on the first connection (0: only new ones). */
  sinceMs: number;
}

/** One line of the stream, as shares go. */
export type NtfyEvent = { kind: 'open' } | { kind: 'keepalive' } | { kind: 'share'; id: string; share: Share | null } | { kind: 'delete'; id: string; key: string } | { kind: 'other' };

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

/** A parsed line of ntfy's JSON stream as an event; null for what isn't one. */
export function ntfyEvent(raw: unknown): NtfyEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const event = str(o.event);
  const id = str(o.id);
  if (!event) return null;
  if (event === 'open') return { kind: 'open' };
  if (event === 'keepalive') return { kind: 'keepalive' };
  if (event === 'message_delete' && id) return { kind: 'delete', id, key: str(o.sequence_id) ?? id };
  if (event !== 'message' || !id) return { kind: 'other' };
  const at = (typeof o.time === 'number' ? o.time : 0) * 1000;
  const body = typeof o.message === 'string' ? o.message : '';
  const click = str(o.click);
  const title = str(o.title);
  // The message as a payload (text, or JSON in it); the click action is the link when the message has none.
  const base = shareOf(body, at, 'ntfy', `ntfy:${str(o.sequence_id) ?? id}`);
  const share = base ?? (click ? { id: `ntfy:${str(o.sequence_id) ?? id}`, origin: 'ntfy' as const, at } : null);
  if (share) {
    if (click && !share.url) share.url = click;
    if (title && !share.title) share.title = title;
  }
  return { kind: 'share', id, share };
}

/**
 * Cuts a byte stream into lines, decoding UTF-8 across chunks (a character
 * split between two reads stays whole); a line only once its newline came.
 */
export class LineSplitter {
  private rest = '';
  private decoder = new TextDecoder('utf-8');
  push(chunk: Uint8Array | string): string[] {
    this.rest += typeof chunk === 'string' ? chunk : this.decoder.decode(chunk, { stream: true });
    const parts = this.rest.split('\n');
    this.rest = parts.pop() ?? '';
    return parts.map((l) => l.replace(/\r$/, '')).filter((l) => l.trim());
  }
  end(): string[] {
    const last = (this.rest + this.decoder.decode()).trim();
    this.rest = '';
    return last ? [last] : [];
  }
}

/** Lines into events, skipping those that aren't JSON (a proxy's banner). */
export function parseLines(lines: readonly string[]): NtfyEvent[] {
  const out: NtfyEvent[] = [];
  for (const l of lines) {
    try {
      const e = ntfyEvent(JSON.parse(l));
      if (e) out.push(e);
    } catch {
      /* not JSON */
    }
  }
  return out;
}

/** The base URL without a trailing slash, `https://` added when there is no scheme. */
export function baseUrl(url: string): string {
  const u = url.trim().replace(/\/+$/, '');
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(u) ? u : `https://${u}`;
}

export function hostOf(url: string): string {
  try {
    return new URL(baseUrl(url)).host;
  } catch {
    return url;
  }
}

/** `https://ntfy.sh/mytopic/json?since=…` (`poll=1` for one answer and done). */
export function subscribeUrl(o: Pick<NtfyOptions, 'url' | 'topics' | 'sinceMs'>, lastId: string | undefined, poll: boolean): string {
  const q = new URLSearchParams();
  if (poll) q.set('poll', '1');
  if (lastId) q.set('since', lastId);
  else if (o.sinceMs > 0) q.set('since', `${Math.max(1, Math.round(o.sinceMs / 1000))}s`);
  else if (poll) q.set('since', 'latest');
  const qs = q.toString();
  return `${baseUrl(o.url)}/${validTopics(o.topics).join(',')}/json${qs ? `?${qs}` : ''}`;
}

export const authHeaders = (o: Pick<NtfyOptions, 'token'>): Record<string, string> => (o.token.trim() ? { authorization: `Bearer ${o.token.trim()}` } : {});

/** The server refused the token: retrying won't help until it changes. */
export class AuthError extends Error {}

export type ConnState = 'unconfigured' | 'connecting' | 'live' | 'polling' | 'retrying' | 'auth';

export interface Sink {
  event(e: NtfyEvent): void;
  status(s: { state: ConnState; error?: string }): void;
  lastId(): string | undefined;
}

export interface ConnDeps {
  fetch: typeof fetch;
  signal: AbortSignal;
  agent: string;
  log?: (m: string) => void;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  backoffMs?: (n: number) => number;
  pollMs?: number;
  idleMs?: number;
}

export const defaultSleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });

export const defaultBackoff = (n: number): number => Math.min(60_000, 1000 * 2 ** Math.min(n, 6)) * (0.8 + Math.random() * 0.4);

/** "ECONNREFUSED", "HTTP 502", "timeout": a few words. */
export function shortError(err: unknown): string {
  const e = err as { name?: string; message?: string; cause?: { code?: string } };
  if (e?.cause?.code) return e.cause.code;
  if (e?.name === 'TimeoutError') return 'timeout';
  const m = (e?.message ?? String(err)).replace(/^fetch failed$/, 'network error');
  return m.length > 60 ? `${m.slice(0, 59)}…` : m;
}

async function failure(res: Response): Promise<Error> {
  let detail = '';
  try {
    const j = (await res.json()) as { error?: string };
    if (j?.error) detail = `: ${j.error}`;
  } catch {
    /* no JSON */
  }
  const msg = `HTTP ${res.status}${detail}`;
  return res.status === 401 || res.status === 403 ? new AuthError(msg) : new Error(msg);
}

function deliver(events: NtfyEvent[], sink: Sink, onOpen: () => void): void {
  for (const e of events) {
    if (e.kind === 'open') onOpen();
    else if (e.kind === 'share' || e.kind === 'delete') sink.event(e);
  }
}

async function streamOnce(o: NtfyOptions, sink: Sink, deps: ConnDeps, opened: () => void): Promise<void> {
  const ac = new AbortController();
  const stop = () => ac.abort();
  deps.signal.addEventListener('abort', stop, { once: true });
  const idleMs = deps.idleMs ?? 150_000;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const arm = () => {
    clearTimeout(idle);
    idle = setTimeout(() => ((timedOut = true), ac.abort()), idleMs);
  };
  try {
    arm();
    const res = await deps.fetch(subscribeUrl(o, sink.lastId(), false), { headers: { ...authHeaders(o), 'user-agent': deps.agent, accept: 'application/x-ndjson' }, signal: ac.signal });
    if (!res.ok) throw await failure(res);
    if (!res.body) throw new Error('no body');
    const split = new LineSplitter();
    const reader = res.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      arm();
      deliver(parseLines(split.push(value)), sink, opened);
    }
    deliver(parseLines(split.end()), sink, opened);
  } catch (err) {
    if (timedOut) throw new Error('no keepalive');
    throw err;
  } finally {
    clearTimeout(idle);
    deps.signal.removeEventListener('abort', stop);
  }
}

async function pollOnce(o: NtfyOptions, sink: Sink, deps: ConnDeps): Promise<void> {
  const res = await deps.fetch(subscribeUrl(o, sink.lastId(), true), { headers: { ...authHeaders(o), 'user-agent': deps.agent }, signal: AbortSignal.any([deps.signal, AbortSignal.timeout(30_000)]) });
  if (!res.ok) throw await failure(res);
  const split = new LineSplitter();
  deliver(parseLines([...split.push(await res.text()), ...split.end()]), sink, () => {});
}

/** After this many streams in a row that never opened, poll instead (and try streaming again every 10 polls). */
const STREAM_TRIES = 3;
const POLLS_BEFORE_RETRY = 10;

/** Connects and stays connected until `deps.signal` aborts. Never throws. */
export async function runNtfy(o: NtfyOptions, sink: Sink, deps: ConnDeps): Promise<void> {
  const sleep = deps.sleep ?? defaultSleep;
  const backoff = deps.backoffMs ?? defaultBackoff;
  const pollMs = deps.pollMs ?? 60_000;
  let mode: 'stream' | 'poll' = 'stream';
  let attempt = 0, unopened = 0, polls = 0;
  while (!deps.signal.aborted) {
    let open = false;
    try {
      if (mode === 'stream') {
        sink.status({ state: 'connecting' });
        await streamOnce(o, sink, deps, () => {
          open = true;
          attempt = 0;
          unopened = 0;
          sink.status({ state: 'live' });
        });
        if (deps.signal.aborted) return;
        // The server ended it (a restart, a proxy's time limit): open it again.
        throw new Error('stream closed');
      }
      await pollOnce(o, sink, deps);
      attempt = 0;
      sink.status({ state: 'polling' });
      await sleep(pollMs, deps.signal);
      if (++polls >= POLLS_BEFORE_RETRY) (mode = 'stream'), (unopened = STREAM_TRIES - 1);
    } catch (err) {
      if (deps.signal.aborted) return;
      if (err instanceof AuthError) {
        sink.status({ state: 'auth', error: err.message });
        deps.log?.(`refused: ${err.message}`);
        return;
      }
      if (mode === 'stream') unopened = open ? 0 : unopened + 1;
      if (mode === 'stream' && unopened >= STREAM_TRIES) {
        deps.log?.(`streaming didn't work (${shortError(err)}): polling instead`);
        mode = 'poll';
        polls = 0;
        continue;
      }
      const wait = Math.max(mode === 'poll' ? pollMs : 0, backoff(attempt++));
      sink.status({ state: 'retrying', error: shortError(err) });
      await sleep(wait, deps.signal);
    }
  }
}
