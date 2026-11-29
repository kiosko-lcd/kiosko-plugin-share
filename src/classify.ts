/**
 * What a share is, and whether it may become a QR code.
 *
 * Only a few kinds of link are ever turned into a QR: web pages (`http`,
 * `https`), Wi-Fi networks (`WIFI:`), phone numbers (`tel:`), e-mail
 * addresses (`mailto:`) and places (`geo:`). Everything else (`javascript:`,
 * `file:`, `data:`, `intent:`, `smb:`…) is shown as "not shown", never as a
 * code someone's phone would open. With a list of allowed domains, a web
 * link to any other domain is held back the same way. The domain of a web
 * link is always what the panel shows biggest, in its ASCII form
 * (`xn--pple-43d.com`, not `аpple.com`), so a link that pretends to be
 * something else is visible before anyone scans it.
 *
 * Plain data in, plain data out: no Node, no canvas.
 */

/** The schemes that become a QR. */
export const QR_SCHEMES = ['http', 'https', 'wifi', 'tel', 'mailto', 'geo'] as const;
export type QrScheme = (typeof QR_SCHEMES)[number];

/** Longest link turned into a QR: longer ones make codes too dense to scan across a room. */
export const MAX_QR_CHARS = 1000;
/** Longest text kept. */
export const MAX_TEXT_CHARS = 1000;

export interface Wifi {
  ssid: string;
  /** `WPA` (WPA, WPA2, WPA3), `WEP`, or `nopass` for an open network. */
  security: 'WPA' | 'WEP' | 'nopass' | string;
  password?: string;
  hidden?: boolean;
}

export type Classified =
  /** A link that becomes a QR. */
  | { kind: 'link'; scheme: Exclude<QrScheme, 'wifi'>; qr: string; host?: string; detail?: string; text?: string }
  /** A Wi-Fi network: the QR joins it. */
  | { kind: 'wifi'; qr: string; wifi: Wifi; text?: string }
  /** Words, with no link in them. */
  | { kind: 'text'; text: string }
  /** A link that may not become a QR: a scheme not allowed, a domain not on the list, or too long. */
  | { kind: 'blocked'; reason: 'scheme' | 'domain' | 'long'; scheme: string; host?: string; text?: string };

/** What a share carries. */
export interface ShareInput {
  url?: string;
  text?: string;
}

// Control characters, bidirectional overrides and zero-width characters: they can hide or reorder
// what a link says (`https://example.com/‮gpj.exe`).
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F؜​-‏‪-‮⁠-⁤⁦-⁯﻿]/g;

/** Text without invisible or reordering characters, its spaces made plain, cut to `max`. */
export function cleanText(s: string, max = MAX_TEXT_CHARS): string {
  const t = s.replace(INVISIBLE, '').replace(/\r\n?/g, '\n').replace(/[ \t ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** `example.com`, `https://Example.com/x`, `*.example.com` → `example.com` (ASCII form); '' when it isn't a domain. */
export function normalizeDomain(d: string): string {
  let s = d.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^\*?\./, '');
  s = s.split(/[/?#]/)[0]!.replace(/:\d+$/, '').replace(/\.$/, '');
  if (!s) return '';
  try {
    return new URL(`http://${s}`).hostname;
  } catch {
    return '';
  }
}

/**
 * Whether a host may become a QR under the list of allowed domains: an empty
 * list allows every one; `example.com` allows it and its subdomains
 * (`www.example.com`, `docs.example.com`), never `badexample.com`.
 */
export function domainAllowed(host: string, domains: readonly string[]): boolean {
  const list = domains.map(normalizeDomain).filter(Boolean);
  if (!list.length) return true;
  const h = host.toLowerCase().replace(/\.$/, '');
  return list.some((d) => h === d || h.endsWith(`.${d}`));
}

/** The scheme of a link, lowercase (`https`, `javascript`), or undefined when it has none. */
export function schemeOf(s: string): string | undefined {
  const m = /^([a-z][a-z0-9+.-]{0,31}):/i.exec(s.trim());
  return m ? m[1]!.toLowerCase() : undefined;
}

/** Splits a `WIFI:` field list at the separators that aren't escaped with `\`. */
function splitUnescaped(s: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '\\' && i + 1 < s.length) {
      cur += c + s[i + 1];
      i++;
    } else if (c === sep) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

const unescapeWifi = (s: string) => s.replace(/\\(.)/g, '$1');

/**
 * A Wi-Fi code as phones read it (`WIFI:T:WPA;S:Home;P:secret;H:false;;`):
 * fields in any order, `\` escaping `;`, `,`, `:`, `"` and `\`. Null when it
 * isn't one, or has no network name.
 */
export function parseWifi(s: string): Wifi | null {
  const t = s.trim();
  if (!/^WIFI:/i.test(t)) return null;
  const fields: Record<string, string> = {};
  for (const part of splitUnescaped(t.slice(5), ';')) {
    const m = /^([A-Za-z]{1,4}):([\s\S]*)$/.exec(part);
    if (m) fields[m[1]!.toUpperCase()] ??= unescapeWifi(m[2]!);
  }
  const ssid = fields.S;
  if (!ssid) return null;
  const type = (fields.T ?? '').trim();
  const security = !type || /^nopass$/i.test(type) ? (fields.P ? 'WPA' : 'nopass') : /^(wpa\d?|sae|wpa2-eap)$/i.test(type) ? 'WPA' : type.toUpperCase();
  const wifi: Wifi = { ssid, security };
  if (fields.P && security !== 'nopass') wifi.password = fields.P;
  if (/^true$/i.test(fields.H ?? '')) wifi.hidden = true;
  return wifi;
}

const escapeWifi = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');

/** The Wi-Fi code for a network, the way phones expect it. */
export function wifiCode(w: Wifi): string {
  const parts = [`T:${w.security === 'nopass' ? 'nopass' : w.security}`, `S:${escapeWifi(w.ssid)}`];
  if (w.password) parts.push(`P:${escapeWifi(w.password)}`);
  if (w.hidden) parts.push('H:true');
  return `WIFI:${parts.join(';')};;`;
}

// A web address inside a sentence. Trailing punctuation is not part of it.
const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"'`{}|\\^]+/i;
const TRAILING = /[).,;:!?»”’\]]+$/;
// A whole text that is only an address without its scheme: `example.com/x`, `www.example.com`.
const BARE_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?::\d{2,5})?(?:[/?#]\S*)?$/i;

/** Finds the link a share is about: its `url`, a whole text that is a link, or the first web address in it. */
function linkOf(input: ShareInput): { link?: string; rest?: string } {
  const url = input.url ? cleanText(input.url, 4096).replace(/\s+/g, '') : '';
  const text = input.text ? cleanText(input.text) : '';
  if (url) return { link: url, ...(text ? { rest: text } : {}) };
  if (!text) return {};
  if (/^WIFI:/i.test(text)) return { link: text };
  if (BARE_HOST.test(text)) return { link: `https://${text}` };
  // A text that is a single word with a scheme (`tel:+34…`, `javascript:…`) is the link itself;
  // `localhost:8080` is a host and a port, not a scheme.
  const sch = schemeOf(text);
  if (!/\s/.test(text) && sch && ((QR_SCHEMES as readonly string[]).includes(sch) || !/^[a-z][\w.-]*:\d+(?:[/?#]|$)/i.test(text))) return { link: text };
  const m = URL_IN_TEXT.exec(text);
  if (!m) return { rest: text };
  const link = m[0].replace(TRAILING, '');
  const rest = cleanText(`${text.slice(0, m.index)} ${text.slice(m.index + link.length)}`.replace(/^[\s:;,.–—-]+|[\s:;,.–—-]+$/g, ''));
  return { link, ...(rest ? { rest } : {}) };
}

/** `a@b.com` from `mailto:a@b.com?subject=…`, `+34 600 000 000` from `tel:+34600000000`, `40.4168, -3.7038` from `geo:`. */
function detailOf(scheme: string, link: string): string {
  const body = link.slice(scheme.length + 1);
  try {
    if (scheme === 'mailto') return decodeURIComponent(body.split('?')[0]!);
    if (scheme === 'tel') return decodeURIComponent(body);
    if (scheme === 'geo') {
      const [lat, lon] = body.split(/[;?]/)[0]!.split(',');
      return lat && lon ? `${lat}, ${lon}` : body;
    }
  } catch {
    /* badly escaped: as it is */
  }
  return body;
}

export interface ClassifyOptions {
  /** Allowed domains for web links; empty: any. */
  domains?: readonly string[];
}

/** What a share is: a link that becomes a QR, a Wi-Fi network, words, or a link held back (and why). */
export function classify(input: ShareInput, o: ClassifyOptions = {}): Classified | null {
  const { link, rest } = linkOf(input);
  const text = rest;
  if (!link) return text ? { kind: 'text', text } : null;
  const scheme = schemeOf(link);
  if (!scheme) return { kind: 'text', text: text ? `${text} ${link}` : link };
  if (scheme === 'wifi') {
    const wifi = parseWifi(link);
    if (!wifi) return { kind: 'text', text: text ?? link };
    return { kind: 'wifi', qr: wifiCode(wifi), wifi, ...(text ? { text } : {}) };
  }
  if (!(QR_SCHEMES as readonly string[]).includes(scheme)) return { kind: 'blocked', reason: 'scheme', scheme, ...(text ? { text } : {}) };
  if (scheme === 'http' || scheme === 'https') {
    let u: URL;
    try {
      u = new URL(link);
    } catch {
      return { kind: 'text', text: text ? `${text} ${link}` : link };
    }
    if (!u.hostname) return { kind: 'text', text: text ?? link };
    // `https://bank.com@evil.example` goes to evil.example: the part before @ only misleads. Never in the code.
    u.username = '';
    u.password = '';
    const host = u.hostname;
    if (!domainAllowed(host, o.domains ?? [])) return { kind: 'blocked', reason: 'domain', scheme, host, ...(text ? { text } : {}) };
    const qr = u.href;
    if (qr.length > MAX_QR_CHARS) return { kind: 'blocked', reason: 'long', scheme, host, ...(text ? { text } : {}) };
    const path = decodeSafe(`${u.pathname === '/' ? '' : u.pathname}${u.search}${u.hash}`);
    return { kind: 'link', scheme, qr, host, ...(path ? { detail: path } : {}), ...(text ? { text } : {}) };
  }
  if (link.length > MAX_QR_CHARS) return { kind: 'blocked', reason: 'long', scheme, ...(text ? { text } : {}) };
  const detail = detailOf(scheme, link);
  if (!detail.trim()) return { kind: 'text', text: text ?? link };
  return { kind: 'link', scheme: scheme as 'tel' | 'mailto' | 'geo', qr: link, detail: cleanText(detail, 200), ...(text ? { text } : {}) };
}

function decodeSafe(s: string): string {
  try {
    return cleanText(decodeURI(s), 300);
  } catch {
    return s;
  }
}

/** `docs.example.com` → `docs.example.com`, `www.example.com` → `example.com`: the domain as shown. */
export const shownHost = (host: string): string => host.replace(/^www\./i, '');
