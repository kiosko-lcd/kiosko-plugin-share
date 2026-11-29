/**
 * Shares: what was sent to the panel, from whichever input, as one list.
 *
 * - **Push** (`core/push`, Kiosko's `POST /api/push/<name>`): every payload
 *   the name keeps in its history, `{ "url", "text", "title", "ttlMs" }`
 *   or plain text.
 * - **ntfy** (`share/ntfy`, this plugin's source): the messages of a topic
 *   the phone's share menu sends to with the ntfy app.
 * - **The calendar** (`calendar/events`): the next call's link (meeting.ts).
 *
 * Each share lasts its `ttlMs`, or the widget's (30 min by default); the
 * newest live ones are kept, a few of them, to cycle through.
 */
import { cleanText } from './classify.ts';

export type Origin = 'push' | 'ntfy' | 'calendar';

export interface Share {
  /** Stable while it is the same share. */
  id: string;
  origin: Origin;
  /** When it arrived (epoch ms). */
  at: number;
  /** When it stops showing, when it said so (`ttlMs`) or it is a meeting's. */
  expiresAt?: number;
  title?: string;
  text?: string;
  url?: string;
  /** A call: when it starts and ends, and the service (`Teams`, `Zoom`…). */
  startsAt?: number;
  endsAt?: number;
  service?: string;
  private?: boolean;
}

/** Longest `ttlMs` honoured, as Kiosko's pushes: 30 days. */
export const MAX_TTL_MS = 30 * 24 * 3_600_000;
/** A new share is shown alone for this long before the others take turns. */
export const NEWEST_MS = 60_000;

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : typeof v === 'number' ? String(v) : undefined);

/** What a share's payload says: `{ url | link, text | message | body, title, ttlMs }`, plain text, or JSON in a text. */
export function readPayload(payload: unknown): Pick<Share, 'title' | 'text' | 'url'> & { ttlMs?: number } {
  if (typeof payload === 'string') {
    const t = payload.trim();
    // ntfy, a shortcut that sends JSON as the message body.
    if (t.startsWith('{') && t.endsWith('}')) {
      try {
        const j = JSON.parse(t) as unknown;
        if (j && typeof j === 'object' && !Array.isArray(j)) return readPayload(j);
      } catch {
        /* just text */
      }
    }
    return t ? { text: cleanText(t) } : {};
  }
  if (typeof payload === 'number') return { text: String(payload) };
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
  const p = payload as Record<string, unknown>;
  const url = str(p.url) ?? str(p.link) ?? str(p.href);
  const text = str(p.text) ?? str(p.message) ?? str(p.body) ?? str(p.value);
  const title = str(p.title);
  const ttl = typeof p.ttlMs === 'number' && Number.isFinite(p.ttlMs) && p.ttlMs > 0 ? Math.min(MAX_TTL_MS, p.ttlMs) : undefined;
  return {
    ...(url ? { url: url.trim() } : {}),
    ...(text ? { text: cleanText(text) } : {}),
    ...(title ? { title: cleanText(title, 200) } : {}),
    ...(ttl ? { ttlMs: ttl } : {}),
  };
}

/** A share from a payload, or null when it carries nothing to show. */
export function shareOf(payload: unknown, at: number, origin: Origin, id: string): Share | null {
  const p = readPayload(payload);
  if (!p.url && !p.text) return null;
  return {
    id,
    origin,
    at,
    ...(p.ttlMs ? { expiresAt: at + p.ttlMs } : {}),
    ...(p.title ? { title: p.title } : {}),
    ...(p.text ? { text: p.text } : {}),
    ...(p.url ? { url: p.url } : {}),
  };
}

/** `core/push`'s data, as far as shares go (see Kiosko's plugins/core/src/push-store.ts). */
interface PushRecord {
  at: number;
  payload: unknown;
}
interface PushEntry extends PushRecord {
  expiresAt?: number;
  history?: PushRecord[];
}
export interface PushData {
  hooks?: Record<string, PushEntry | null>;
}

/** Whether `core/push` has that name set up (a name that isn't there can't be pushed to). */
export const pushNameExists = (data: unknown, name: string): boolean => !!name.trim() && !!(data as PushData | undefined)?.hooks && name.trim() in (data as PushData).hooks!;

/** The shares a push name has: its history, newest first. */
export function sharesFromPush(data: unknown, name: string): Share[] {
  const n = name.trim();
  const e = n ? (data as PushData | undefined)?.hooks?.[n] : undefined;
  if (!e || typeof e !== 'object') return [];
  const records = Array.isArray(e.history) && e.history.length ? e.history : [e];
  const out: Share[] = [];
  for (const r of records) {
    if (!r || typeof r.at !== 'number') continue;
    const s = shareOf(r.payload, r.at, 'push', `push:${n}:${r.at}`);
    if (!s) continue;
    // The latest one: Kiosko worked out when it ends.
    if (r.at === e.at && e.expiresAt && !s.expiresAt) s.expiresAt = e.expiresAt;
    out.push(s);
  }
  return out.sort((a, b) => b.at - a.at);
}

export interface LiveOptions {
  /** How long a share without a `ttlMs` of its own lasts; 0: until newer ones push it out. */
  ttlMs: number;
  /** How many are kept to cycle through. */
  maxShares: number;
}

/** When a share stops showing; Infinity for never. */
export const endOf = (s: Share, ttlMs: number): number => s.expiresAt ?? (ttlMs > 0 ? s.at + ttlMs : Infinity);

const sameThing = (a: Share, b: Share) => (a.url ?? '') === (b.url ?? '') && (a.text ?? '') === (b.text ?? '') && (a.title ?? '') === (b.title ?? '');

/**
 * The shares still on: not run out, newest first, the same link sent twice
 * once (the newer), at most `maxShares`.
 */
export function liveShares(all: readonly Share[], now: number, o: LiveOptions): Share[] {
  const alive = all.filter((s) => s.at <= now + 60_000 && endOf(s, o.ttlMs) > now).sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
  const out: Share[] = [];
  for (const s of alive) {
    if (out.some((x) => sameThing(x, s))) continue;
    out.push(s);
    if (out.length >= Math.max(1, o.maxShares)) break;
  }
  return out;
}

/**
 * Which of the live shares to show now: the newest for its first minute,
 * then each in turn for `rotateMs` (0: always the newest).
 */
export function pickIndex(live: readonly Share[], now: number, rotateMs: number): number {
  if (live.length <= 1 || rotateMs <= 0) return 0;
  const since = now - live[0]!.at - NEWEST_MS;
  if (since < 0) return 0;
  return Math.floor(since / rotateMs) % live.length;
}

/** Whether the newest share just came (it keeps its tile for a minute). */
export const isFresh = (live: readonly Share[], now: number): boolean => !!live[0] && live[0].origin !== 'calendar' && now - live[0].at < NEWEST_MS;
