/**
 * How a share looks: a big QR code and, next to it or under it, what it is
 * (the domain biggest, the title, the rest small). Wide strips put the code
 * at the side, tall panels on top; a tile too small for a code that scans
 * (under 96 px either way, a 240×70 strip) shows the words only.
 *
 * Every size comes from the box; no text under 11 px; nothing outside it.
 */
import type { Box, Graphics, Localized, RenderContext } from '@kiosko/sdk';
import { shownHost, type Classified } from './classify.ts';
import { fill } from './i18n.ts';
import * as T from './labels.ts';
import { drawQr, planQr } from './qr.ts';
import type { Share } from './shares.ts';

/** The smallest text drawn, in px of the box: readable on a panel across the desk. */
export const MIN_PX = 11;
/** Smallest square, in px, worth a QR: under it the tile shows the words only. */
export const QR_MIN_ROOM = 96;
/** Least room left for the words next to the code. */
const TEXT_MIN_W = 90;
/** …and its share of a wide box. */
const TEXT_MIN_SHARE = 0.38;
const TEXT_MIN_H = 44;

export type Ctx = RenderContext<any, any>;
type Tone = 'accent' | 'warn' | 'dim' | 'ink';

/** What a share shows, before deciding sizes. */
export interface View {
  kicker?: { text: string; tone: Tone };
  title?: string;
  /** The biggest line: a domain (one line, shrunk to fit) or a text (wrapped). */
  main?: { text: string; wrap: boolean; mono?: boolean; maxPx?: number };
  detail?: { text: string; mono?: boolean; wrap?: boolean };
  footer?: string;
  /** What the QR says, when it has one. */
  qr?: string;
}

export interface ViewOptions {
  showPassword: boolean;
  /** Which of how many, when there are several to cycle through. */
  index: number;
  count: number;
}

const tr = (ctx: Ctx, l: Localized, v?: Record<string, string | number>) => ctx.t(v ? fill(l, v) : l);

/** The view of a share, in the widget's language. */
export function viewOf(ctx: Ctx, share: Share, cls: Classified, o: ViewOptions): View {
  const footerParts: string[] = [];
  if (share.origin === 'calendar' && share.startsAt) footerParts.push(ctx.fmt.time(share.startsAt));
  else footerParts.push(ctx.fmt.ago(share.at));
  if (o.count > 1) footerParts.push(`${o.index + 1}/${o.count}`);
  const footer = footerParts.join(' · ');
  const title = share.private ? tr(ctx, T.PRIVATE) : share.title;
  const withTitle = (v: View, extra?: string): View => {
    const tt = [title, extra].filter(Boolean).join(' — ');
    return tt ? { ...v, title: tt } : v;
  };
  if (cls.kind === 'text') return { ...(title ? { title } : {}), main: { text: cls.text, wrap: true }, footer };
  if (cls.kind === 'wifi') {
    const w = cls.wifi;
    const detail = w.security === 'nopass'
      ? tr(ctx, T.OPEN_NETWORK)
      : o.showPassword && w.password ? `${tr(ctx, T.PASSWORD)}: ${w.password}` : tr(ctx, T.PASSWORD_IN_CODE);
    return withTitle({
      kicker: { text: tr(ctx, T.WIFI) + (w.hidden ? ` · ${tr(ctx, T.HIDDEN_NETWORK)}` : ''), tone: 'accent' },
      main: { text: w.ssid, wrap: false },
      detail: { text: detail, mono: o.showPassword && !!w.password, wrap: true },
      footer,
      qr: cls.qr,
    }, cls.text);
  }
  if (cls.kind === 'blocked') {
    const [kicker, why] = cls.reason === 'scheme' ? [T.BLOCKED_SCHEME, T.BLOCKED_SCHEME_WHY] : cls.reason === 'domain' ? [T.BLOCKED_DOMAIN, T.BLOCKED_DOMAIN_WHY] : [T.BLOCKED_LONG, T.BLOCKED_LONG_WHY];
    return withTitle({
      kicker: { text: tr(ctx, kicker), tone: 'warn' },
      main: { text: cls.host ? shownHost(cls.host) : `${cls.scheme}:`, wrap: false },
      detail: { text: tr(ctx, why), wrap: true },
      footer,
    }, cls.text);
  }
  // A link.
  let kicker: string;
  if (share.origin === 'calendar') {
    const now = ctx.now;
    const when = !share.startsAt ? '' : share.startsAt > now ? tr(ctx, T.STARTS_IN, { d: ctx.fmt.duration(share.startsAt - now, { round: 'up' }) }) : now - share.startsAt < 60_000 ? tr(ctx, T.NOW) : tr(ctx, T.STARTED_AGO, { d: ctx.fmt.duration(now - share.startsAt) });
    kicker = [share.service ?? tr(ctx, T.JOIN_CALL), when].filter(Boolean).join(' · ');
  } else kicker = tr(ctx, cls.scheme === 'tel' ? T.CALL : cls.scheme === 'mailto' ? T.MAIL : cls.scheme === 'geo' ? T.PLACE : T.SCAN);
  const web = cls.scheme === 'http' || cls.scheme === 'https';
  const main = web ? shownHost(cls.host!) : (cls.detail ?? cls.qr);
  const detail = web ? cls.detail : undefined;
  return withTitle({
    kicker: { text: kicker, tone: share.origin === 'calendar' ? 'accent' : 'dim' },
    main: { text: main, wrap: false, ...(cls.scheme === 'tel' ? { mono: true } : {}) },
    ...(detail ? { detail: { text: detail } } : {}),
    footer,
    qr: cls.qr,
  }, cls.text);
}

/** Where the code and the words go in a box. */
export interface Placement {
  qr?: { x: number; y: number; plan: NonNullable<ReturnType<typeof planQr>> };
  text: Box | null;
}

/** Decides where the code goes: at the side of wide boxes, on top of tall ones, nowhere in small ones. */
export function place(box: Box, qr: string | undefined): Placement {
  if (!qr || Math.min(box.w, box.h) < QR_MIN_ROOM) return { text: box };
  const gap = Math.max(6, Math.round(Math.min(box.w, box.h) * 0.04));
  const landscape = box.w >= box.h * 1.15;
  let room: number;
  if (landscape) room = Math.min(box.h, box.w - Math.max(TEXT_MIN_W, box.w * TEXT_MIN_SHARE) - gap);
  else room = Math.min(box.w, box.h - TEXT_MIN_H - gap);
  // A box nearly square and small: the code alone, so it stays big enough to scan.
  if (room < QR_MIN_ROOM) room = Math.min(box.w, box.h);
  const plan = planQr(qr, room);
  if (!plan) return { text: box };
  const s = plan.side;
  if (landscape) {
    const x = box.x + box.w - s, y = box.y + (box.h - s) / 2;
    const w = box.w - s - gap;
    return { qr: { x, y, plan }, text: w >= TEXT_MIN_W * 0.7 ? { x: box.x, y: box.y, w, h: box.h } : null };
  }
  const x = box.x + (box.w - s) / 2, y = box.y;
  const h = box.h - s - gap;
  return { qr: { x, y, plan }, text: h >= MIN_PX * 1.3 ? { x: box.x, y: box.y + s + gap, w: box.w, h } : null };
}

interface Block {
  key: 'kicker' | 'title' | 'main' | 'detail' | 'footer';
  text: string;
  /** Size relative to the main line. */
  k: number;
  maxLines: number;
  family: string;
  color: string;
  /** Shrinks to fit one line rather than cutting (a domain must be read whole). */
  fit?: boolean;
  smallCaps?: boolean;
  maxPx?: number;
}

/** Lower first to go when the words don't fit. */
const DROP_ORDER: Block['key'][] = ['footer', 'detail', 'kicker', 'title'];

/** Paints a view's words in `box`: as big as they fit, centred in height, dropping the least important when they don't. */
export function drawWords(g: Graphics, ctx: Ctx, area: Box, view: View): void {
  const { theme, kit } = ctx;
  // A little in from the sides: some glyphs (a big «j») reach left of where they start.
  const box = { x: area.x + 3, y: area.y, w: Math.max(1, area.w - 4), h: area.h };
  const c = theme.colors;
  const tone = (t: Tone) => (t === 'accent' ? c.accent : t === 'warn' ? c.warn : t === 'ink' ? c.ink : c.inkDim);
  const all: Block[] = [];
  if (view.kicker) all.push({ key: 'kicker', text: view.kicker.text, k: 0.42, maxLines: 1, family: theme.fonts.sansBold, color: tone(view.kicker.tone), smallCaps: true });
  if (view.title) all.push({ key: 'title', text: view.title, k: 0.55, maxLines: 2, family: theme.fonts.sansBold, color: c.ink });
  if (view.main) all.push({ key: 'main', text: view.main.text, k: 1, maxLines: view.main.wrap ? 8 : 1, family: view.main.mono ? theme.fonts.monoBold : view.main.wrap ? theme.fonts.sans : theme.fonts.sansBold, color: c.ink, fit: !view.main.wrap, ...(view.main.maxPx ? { maxPx: view.main.maxPx } : {}) });
  if (view.detail) all.push({ key: 'detail', text: view.detail.text, k: 0.4, maxLines: view.detail.wrap ? 3 : 1, family: view.detail.mono ? theme.fonts.mono : theme.fonts.sans, color: c.inkDim });
  if (view.footer) all.push({ key: 'footer', text: view.footer, k: 0.34, maxLines: 1, family: theme.fonts.sans, color: c.inkFaint });
  if (!all.length) return;
  const LH = 1.22;
  const sizeOf = (b: Block, s: number) => Math.max(MIN_PX, Math.round(Math.min(b.k * s, b.maxPx ?? Infinity)));
  // Small caps shrink the lower-case letters: only where they stay readable.
  const fontOf = (b: Block, size: number) => ({ size, family: b.family, ...(b.smallCaps && size >= 14 ? { smallCaps: true, tracking: 1 } : {}) });
  // The longest word of a wrapped text must fit a line whole (not for Chinese: no spaces to wrap at).
  const longest = (text: string) => (kit.hasCjk(text) ? '' : text.split(/\s+/).reduce((a, w) => (w.length > a.length ? w : a), ''));
  // The lines of each block at scale `s`, and the height they take.
  const lay = (blocks: Block[], s: number) => {
    let h = 0;
    const main = blocks.find((b) => b.key === 'main');
    const mainSize = !main ? Infinity : main.fit ? Math.max(MIN_PX, Math.min(sizeOf(main, s), kit.fitSize(g, main.text, box.w, fontOf(main, sizeOf(main, s)), MIN_PX))) : sizeOf(main, s);
    const out = blocks.map((b) => {
      let size = sizeOf(b, s);
      // Nothing outgrows the main line, even when it had to shrink (a long domain in a narrow column).
      if (b.key !== 'main' && Number.isFinite(mainSize)) size = Math.max(MIN_PX, Math.min(size, Math.round(mainSize * Math.min(1, b.k * 1.25))));
      if (b.fit || b.key === 'kicker') size = Math.max(MIN_PX, Math.min(size, kit.fitSize(g, b.text, box.w, fontOf(b, size), MIN_PX)));
      else if (b.maxLines > 1) {
        const word = longest(b.text);
        if (word) size = Math.max(MIN_PX, Math.min(size, kit.fitSize(g, word, box.w, fontOf(b, size), MIN_PX)));
      }
      const lines = kit.wrapLines(g, b.text, box.w, b.maxLines, fontOf(b, size));
      h += lines.length * size * LH;
      return { b, size, lines };
    });
    return { out, h: h + (blocks.length - 1) * Math.max(2, s * 0.08) };
  };
  // A pixel or two to spare: Chinese glyphs come out a little taller than their size.
  const room = box.h - 2;
  let blocks = all;
  let best: ReturnType<typeof lay> | null = null;
  let scale = 0;
  for (;;) {
    const top = Math.min(room / LH, 160);
    // At the smallest sizes, does it fit at all? Otherwise drop a block.
    const floor = lay(blocks, MIN_PX);
    if (floor.h <= room || blocks.length === 1) {
      let lo = MIN_PX, hi = Math.max(MIN_PX, top);
      best = floor;
      scale = lo;
      for (let i = 0; i < 9 && hi - lo > 0.5; i++) {
        const mid = (lo + hi) / 2;
        const r = lay(blocks, mid);
        if (r.h <= room) (lo = mid), (best = r), (scale = mid);
        else hi = mid;
      }
      break;
    }
    const drop = DROP_ORDER.find((k) => blocks.some((b) => b.key === k));
    if (!drop) break;
    blocks = blocks.filter((b) => b.key !== drop);
  }
  if (!best) return;
  // Whatever still doesn't fit (a main text in a strip): as many lines as fit.
  let y = box.y + 1 + Math.max(0, (room - best.h) / 2);
  const gap = Math.max(2, scale * 0.08);
  for (const { b, size, lines } of best.out) {
    for (const line of lines) {
      if (y + size * LH > box.y + box.h + 0.5 && y > box.y + 1) return;
      const font = { ...fontOf(b, size), color: b.color };
      kit.drawTracked(g, kit.truncate(g, line, box.w, font), box.x, y + size * 0.92, font);
      y += size * LH;
    }
    y += gap;
  }
}

/** Paints a view: the code where it fits, the words next to it. */
export function drawView(g: Graphics, ctx: Ctx, view: View): void {
  const p = place(ctx.box, view.qr);
  if (p.qr) drawQr(g, p.qr.plan, p.qr.x, p.qr.y);
  if (p.text) drawWords(g, ctx, p.text, view);
}

/** One or two dim lines: why there's nothing, and what to do. */
export function drawHint(g: Graphics, ctx: Ctx, first: string, second?: string): void {
  drawWords(g, ctx, ctx.box, {
    // As big as an empty list's message (drawEmpty), not as a share.
    main: { text: first, wrap: true, maxPx: Math.max(MIN_PX, Math.min(32, ctx.box.h * 0.3)) },
    ...(second ? { detail: { text: second, wrap: true } } : {}),
  });
}
