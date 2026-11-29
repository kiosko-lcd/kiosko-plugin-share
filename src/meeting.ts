/**
 * The next call's link: a Teams, Google Meet, Zoom or Jitsi address found in
 * a calendar event (its location, description, URL or the fields Outlook and
 * Google add), shown a few minutes before the call starts so a phone or a
 * tablet joins it with one scan.
 *
 * The meetings come from the Calendar plugin's `calendar/events` source when
 * it is installed. Its events carry what it reads of each one; whatever
 * fields with a link they have are searched, and with none (older versions
 * keep only the title and the times) the widget simply has nothing to show.
 * `icsEvents` reads the same fields straight from an iCalendar text.
 */
import type { Share } from './shares.ts';

export type Service = 'Teams' | 'Google Meet' | 'Zoom' | 'Jitsi';

/** The services and the addresses that join one of their calls. */
const SERVICES: { service: Service; re: RegExp }[] = [
  { service: 'Teams', re: /^https:\/\/(?:teams\.microsoft\.com\/(?:l\/meetup-join|meet)\/|teams\.live\.com\/meet\/|gov\.teams\.microsoft\.us\/l\/meetup-join\/)/i },
  { service: 'Google Meet', re: /^https:\/\/meet\.google\.com\/(?:[a-z]{3}-[a-z]{4}-[a-z]{3}|lookup\/)/i },
  { service: 'Zoom', re: /^https:\/\/(?:[\w-]+\.)?zoom(?:gov)?\.(?:us|com)\/(?:j|my|w|s|wc\/join)\//i },
  { service: 'Jitsi', re: /^https:\/\/(?:meet\.jit\.si|8x8\.vc)\/[^\s/?#]+/i },
];

const URLS = /https:\/\/[^\s<>"'`{}|\\^]+/gi;
const TRAILING = /[).,;:!?»”’\]>]+$/;

/** The first call link in a text, with its service. */
export function findCallLink(text: string): { url: string; service: Service } | undefined {
  for (const m of text.matchAll(URLS)) {
    const url = m[0].replace(TRAILING, '');
    const s = SERVICES.find((x) => x.re.test(url));
    if (s) return { url, service: s.service };
  }
  return undefined;
}

/** Fields of an event that may hold its call link, most telling first. */
const LINK_FIELDS = ['joinUrl', 'onlineMeetingUrl', 'conferenceUrl', 'hangoutLink', 'url', 'location', 'description', 'body', 'notes'];

/** The call link of a meeting as a calendar source gives it (any of `LINK_FIELDS`, or `conference.url`). */
export function callLinkOf(m: unknown): { url: string; service: Service } | undefined {
  if (!m || typeof m !== 'object') return undefined;
  const o = m as Record<string, unknown>;
  const texts: string[] = [];
  for (const k of LINK_FIELDS) if (typeof o[k] === 'string') texts.push(o[k] as string);
  const conf = o.conference as Record<string, unknown> | undefined;
  if (conf && typeof conf.url === 'string') texts.unshift(conf.url);
  for (const t of texts) {
    const l = findCallLink(t);
    if (l) return l;
  }
  return undefined;
}

/** One event of an iCalendar text, as far as calls go. */
export interface IcsEvent {
  title: string;
  startsAt?: number;
  endsAt?: number;
  /** Every property, unescaped, by name (`DESCRIPTION`, `LOCATION`, `X-GOOGLE-CONFERENCE`…). */
  props: Record<string, string>;
}

const unescapeIcs = (s: string) => s.replace(/\\[nN]/g, '\n').replace(/\\([,;\\])/g, '$1');

/** `20261129T100000Z` (UTC) or `20261129T100000` (local, or a TZID read as local) → epoch ms. */
function icsTime(v: string): number | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v.trim());
  if (!m) return undefined;
  const [, y, mo, d, h = '0', mi = '0', s = '0', z] = m;
  const args = [Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)] as const;
  return z ? Date.UTC(...args) : new Date(...args).getTime();
}

/**
 * The events of an iCalendar text with their properties: lines unfolded,
 * texts unescaped. Enough to find call links; times without recurrence.
 */
export function icsEvents(ics: string): IcsEvent[] {
  const lines = ics.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out: IcsEvent[] = [];
  let cur: Record<string, string> | null = null;
  let depth = 0;
  for (const line of lines) {
    if (/^BEGIN:VEVENT$/i.test(line)) (cur = {}), (depth = 0);
    else if (cur && /^BEGIN:/i.test(line)) depth++;
    else if (cur && /^END:VEVENT$/i.test(line)) {
      const e: IcsEvent = { title: cur.SUMMARY ?? '', props: cur };
      const s = cur.DTSTART ? icsTime(cur.DTSTART) : undefined;
      const en = cur.DTEND ? icsTime(cur.DTEND) : undefined;
      if (s !== undefined) e.startsAt = s;
      if (en !== undefined) e.endsAt = en;
      out.push(e);
      cur = null;
    } else if (cur && /^END:/i.test(line)) depth--;
    else if (cur && depth === 0) {
      const m = /^([A-Za-z0-9-]+)((?:;[^:]*)?):([\s\S]*)$/.exec(line);
      if (m) cur[m[1]!.toUpperCase()] ??= unescapeIcs(m[3]!);
    }
  }
  return out;
}

/** The call link of an iCalendar event: Outlook's and Google's own fields first, then the location, URL and description. */
export function icsCallLink(e: IcsEvent): { url: string; service: Service } | undefined {
  const p = e.props;
  for (const k of ['X-MICROSOFT-SKYPETEAMSMEETINGURL', 'X-MICROSOFT-ONLINEMEETINGCONFLINK', 'X-GOOGLE-CONFERENCE', 'URL', 'LOCATION', 'DESCRIPTION', 'X-ALT-DESC']) {
    const v = p[k];
    const l = v ? findCallLink(v) : undefined;
    if (l) return l;
  }
  return undefined;
}

export interface CallOptions {
  /** Shown from this long before it starts. */
  beforeMs: number;
  /** …until this long after it started (0: until it ends). */
  afterMs: number;
}

/** A meeting as `calendar/events` gives it, at least. */
interface MeetingLike {
  title?: string;
  startsAt?: number;
  endsAt?: number;
  allDay?: boolean;
  private?: boolean;
}

/**
 * The call to show now: the first meeting with a call link that starts
 * within `beforeMs` or started less than `afterMs` ago (and hasn't ended),
 * as a share. Undefined when there is none, or no calendar.
 */
export function nextCall(meetings: unknown, now: number, o: CallOptions): Share | undefined {
  if (!Array.isArray(meetings)) return undefined;
  let best: Share | undefined;
  for (const m of meetings as MeetingLike[]) {
    if (!m || typeof m.startsAt !== 'number' || m.allDay) continue;
    const ends = typeof m.endsAt === 'number' && m.endsAt > m.startsAt ? m.endsAt : m.startsAt + 30 * 60_000;
    const until = o.afterMs > 0 ? Math.min(ends, m.startsAt + o.afterMs) : ends;
    if (now < m.startsAt - o.beforeMs || now >= until) continue;
    if (best && best.startsAt! <= m.startsAt) continue;
    const link = callLinkOf(m);
    if (!link) continue;
    best = {
      id: `call:${m.startsAt}:${link.url}`,
      origin: 'calendar',
      at: m.startsAt - o.beforeMs,
      expiresAt: until,
      url: link.url,
      service: link.service,
      startsAt: m.startsAt,
      endsAt: ends,
      ...(m.title && !m.private ? { title: m.title } : {}),
      ...(m.private ? { private: true } : {}),
    };
  }
  return best;
}
