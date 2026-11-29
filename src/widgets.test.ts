/**
 * The widgets: at 8 sizes × 3 languages, in every state (a link, a Wi-Fi
 * network, a text, a phone number, a blocked link, a domain not allowed,
 * several to cycle, Chinese, nothing yet, not set up, ntfy refused), without
 * throwing, without painting outside their box and without text under
 * 11 px; the QR painted reads back as the link (decoded from the PNG); what
 * they say; and `empty`, so a tile with nothing to share passes its turn.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import * as kit from '@loksly/lcd-canvas-kit';
import { THEMES, createBaseContext, defaultsOf, type WidgetDefinition } from '@kiosko/sdk';
import { renderWidget, widgetState } from '@kiosko/sdk/testing';
import { MIN_PX } from './draw.ts';
import { decodePicture } from './qr-decode.ts';
import { NTFY_SOURCE, type NtfyData } from './source.ts';
import { call, CALENDAR_SOURCE, PUSH_SOURCE, qr } from './widgets.ts';

const NOW = Date.parse('2026-11-29T10:42:00Z');
const MIN = 60_000;
const SIZES = [{ w: 172, h: 320 }, { w: 240, h: 70 }, { w: 320, h: 200 }, { w: 480, h: 240 }, { w: 800, h: 160 }, { w: 1920, h: 140 }, { w: 200, h: 36 }, { w: 320, h: 480 }];
const LOCALES = ['en', 'es', 'zh-Hant'];

const pushOf = (...payloads: unknown[]) => {
  const history = payloads.map((payload, i) => ({ at: NOW - (payloads.length - i) * MIN, payload }));
  return { hooks: { share: { ...history.at(-1)!, history } } };
};
const ntfyOf = (shares: NtfyData['shares'], state: NtfyData['state'] = 'live'): NtfyData => ({ state, server: 'ntfy.example.com', topics: ['t'], shares, ...(state === 'auth' ? { error: 'HTTP 401: unauthorized' } : {}) });
const unconfiguredNtfy = ntfyOf([], 'unconfigured');

const LONG_TEXT = 'Recordad que mañana a las 9:00 viene el técnico de la caldera; alguien tiene que estar en casa para abrirle y enseñarle dónde está el contador del gas, que está detrás de la puerta del garaje.';
const LONG_URL = 'https://docs.example-company-intranet.co.uk/projects/2026/q4/planning/very-long-document-name-with-many-words?view=edit&section=budget#heading=h.4k2j3h4';

function variants(): [string, Record<string, unknown>][] {
  return [
    ['link', { [PUSH_SOURCE]: pushOf({ url: 'https://kioskolcd.dev/store/', title: 'Kiosko plugin store' }), [NTFY_SOURCE]: unconfiguredNtfy }],
    ['long link', { [PUSH_SOURCE]: pushOf({ url: LONG_URL, title: 'Q4 planning: budget, hiring and the roadmap for the next two quarters' }), [NTFY_SOURCE]: unconfiguredNtfy }],
    ['wifi', { [PUSH_SOURCE]: pushOf({ text: 'WIFI:T:WPA;S:Casa-Invitados;P:limonada-2026;;' }), [NTFY_SOURCE]: unconfiguredNtfy }],
    ['text', { [PUSH_SOURCE]: pushOf({ text: LONG_TEXT, title: 'Caldera' }), [NTFY_SOURCE]: unconfiguredNtfy }],
    ['tel', { [PUSH_SOURCE]: pushOf({ url: 'tel:+34600123456', title: 'Fontanero' }), [NTFY_SOURCE]: unconfiguredNtfy }],
    ['blocked', { [PUSH_SOURCE]: pushOf({ text: 'javascript:alert(document.cookie)' }), [NTFY_SOURCE]: unconfiguredNtfy }],
    ['chinese', { [PUSH_SOURCE]: { hooks: {} }, [NTFY_SOURCE]: ntfyOf([{ id: 'zh', origin: 'ntfy', at: NOW - MIN, title: '家庭聚会的地址和停车说明', text: '请在下午六点前到达，停车场入口在大楼北侧，密码是 4821。' }]) }],
    ['several', { [PUSH_SOURCE]: pushOf({ url: 'https://kioskolcd.dev' }, { text: 'Milk and eggs' }, { text: 'WIFI:T:nopass;S:Cafe;;' }), [NTFY_SOURCE]: unconfiguredNtfy }],
    ['nothing', { [PUSH_SOURCE]: { hooks: { share: null } }, [NTFY_SOURCE]: unconfiguredNtfy }],
    ['not set up', { [PUSH_SOURCE]: { hooks: {} }, [NTFY_SOURCE]: unconfiguredNtfy }],
    ['refused', { [PUSH_SOURCE]: { hooks: {} }, [NTFY_SOURCE]: ntfyOf([], 'auth') }],
  ];
}

const M = 16;

/** Paints a widget in a box with a margin: every text with its size, the pixels painted in the margin, what it threw. */
function paint(w: WidgetDefinition<any, any>, sources: Record<string, unknown>, size: { w: number; h: number }, locale: string, options: Record<string, unknown> = {}) {
  const texts: { text: string; size: number }[] = [];
  const spy = { ...kit, drawTracked: (g: never, text: string, x: number, y: number, o: { size: number }) => (texts.push({ text, size: o.size }), kit.drawTracked(g, text, x, y, o as never)) };
  const W = size.w + 2 * M, H = size.h + 2 * M;
  const g = createCanvas(W, H).getContext('2d');
  const theme = THEMES[0]!;
  let error: string | undefined;
  try {
    w.render(g as never, { ...createBaseContext({ now: NOW, locale }), options: { ...(defaultsOf(w.options as never) as object), ...options }, data: undefined, sources, working: true, box: { x: M, y: M, w: size.w, h: size.h }, theme, fonts: theme.fonts, kit: spy, canvas: { createCanvas }, preview: false } as never);
  } catch (err) {
    error = String(err);
  }
  let outside = 0;
  for (const [x, y, sw, sh] of [[0, 0, W, M], [0, H - M, W, M], [0, M, M, size.h], [W - M, M, M, size.h]] as const) {
    const px = g.getImageData(x, y, sw, sh).data;
    for (let i = 3; i < px.length; i += 4) if (px[i]! > 24) outside++;
  }
  return { texts, outside, error };
}

test('every widget paints at 8 sizes × 3 languages, in every state: no throwing, nothing outside its box, no text under 11 px', () => {
  const calls: [string, Record<string, unknown>][] = [['call', { [CALENDAR_SOURCE]: [{ title: 'Weekly planning with the whole product and design team', startsAt: NOW + 4 * MIN, endsAt: NOW + 34 * MIN, location: 'https://meet.google.com/abc-defg-hij' }] }], ['no call', {}]];
  const cases: [WidgetDefinition<any, any>, string, Record<string, unknown>][] = [...variants().map(([n, s]) => [qr, n, s] as [WidgetDefinition<any, any>, string, Record<string, unknown>]), ...calls.map(([n, s]) => [call, n, s] as [WidgetDefinition<any, any>, string, Record<string, unknown>])];
  for (const [w, name, sources] of cases)
    for (const size of SIZES)
      for (const locale of LOCALES) {
        const r = paint(w, sources, size, locale, name === 'wifi' ? { showPassword: true } : {});
        const where = `${w.id} ${name} ${size.w}x${size.h} ${locale}`;
        assert.equal(r.error, undefined, where);
        assert.equal(r.outside, 0, `${where}: ${r.texts.map((x) => `${x.text}@${x.size}`).join(' | ')}`);
        assert.ok(r.texts.length > 0, `${where} paints text`);
        assert.deepEqual(r.texts.filter((x) => x.size < MIN_PX), [], where);
      }
});

test('the same with the SDK\'s own check, at the preferred size and every theme', () => {
  for (const w of [qr, call])
    for (const theme of THEMES)
      for (const locale of LOCALES) {
        const r = renderWidget(w, { locale, now: NOW, theme });
        assert.equal(r.error, undefined, `${w.id} ${theme.id} ${locale}`);
        assert.equal(r.outside, 0, `${w.id} ${theme.id} ${locale}`);
      }
});

const render = (sources: Record<string, unknown>, o: { size?: { w: number; h: number }; locale?: string; options?: Record<string, unknown>; now?: number; theme?: string } = {}) =>
  renderWidget(qr, { size: o.size ?? { w: 480, h: 240 }, locale: o.locale ?? 'en', now: o.now ?? NOW, sources, ...(o.options ? { options: o.options } : {}), ...(o.theme ? { theme: o.theme } : {}) });

const decodeRendered = async (r: ReturnType<typeof render>) => decodePicture(r.canvas.toBuffer('image/png'));

test('the QR painted by the widget scans as the link, in every theme and at the sizes that have one', async () => {
  const v = Object.fromEntries(variants());
  for (const theme of THEMES.map((t) => t.id))
    for (const size of [{ w: 172, h: 320 }, { w: 320, h: 200 }, { w: 480, h: 240 }, { w: 800, h: 160 }, { w: 1920, h: 140 }, { w: 320, h: 480 }]) {
      const r = render(v.link!, { size, theme });
      assert.equal(await decodeRendered(r), 'https://kioskolcd.dev/store/', `${theme} ${size.w}x${size.h}`);
    }
  assert.equal(await decodeRendered(render(v.wifi!)), 'WIFI:T:WPA;S:Casa-Invitados;P:limonada-2026;;');
  assert.equal(await decodeRendered(render(v.tel!)), 'tel:+34600123456');
  assert.equal(await decodeRendered(render(v['long link']!, { size: { w: 320, h: 480 } })), LONG_URL);
  // Text, a blocked link, a strip too small: no code at all.
  for (const r of [render(v.text!), render(v.blocked!), render(v.link!, { size: { w: 240, h: 70 } }), render(v.link!, { options: { domains: ['example.com'] } })]) assert.equal(await decodeRendered(r), null);
});

test('what it says: the domain biggest, the title, the path; Wi-Fi as a card; texts as text; blocked links say why', () => {
  const v = Object.fromEntries(variants());
  assert.deepEqual(render(v.link!).texts, ['Scan to open', 'Kiosko plugin store', 'kioskolcd.dev', '/store/', '1 min ago']);
  const es = render(v.wifi!, { locale: 'es' }).texts;
  assert.deepEqual(es.join(' '), 'Conéctate a la Wi-Fi Casa-Invitados La contraseña va en el código hace 1 min');
  assert.ok(render(v.wifi!, { options: { showPassword: true } }).texts.includes('Password: limonada-2026'));
  const de = render(v.text!, { locale: 'de' }).texts.join(' ');
  assert.match(de, /Caldera/);
  assert.match(de, /Recordad que mañana/);
  assert.deepEqual(render(v.blocked!).texts.join(' '), 'Not shown as a QR javascript: Only web, Wi-Fi, phone, e-mail and map links become a QR 1 min ago');
  assert.deepEqual(render(v.link!, { options: { domains: ['example.com'] } }).texts.join(' '), 'Domain not allowed Kiosko plugin store kioskolcd.dev Not on this widget\'s list of allowed domains 1 min ago');
  assert.deepEqual(render(v.tel!).texts.slice(0, 3), ['Call', 'Fontanero', '+34600123456']);
  // A strip too small for a code: the words only, the domain first to stay.
  assert.ok(render(v.link!, { size: { w: 200, h: 36 } }).texts.includes('kioskolcd.dev'));
  assert.ok(render(v.chinese!, { locale: 'zh-Hant' }).texts.some((t) => t.includes('家庭聚会')));
});

test('several: the newest first, then each in turn, with which of how many', () => {
  const v = Object.fromEntries(variants());
  const at = (now: number) => render(v.several!, { now, size: { w: 800, h: 160 } }).texts;
  // The newest is the Wi-Fi network (a minute ago): shown alone for its first minute… it is already past it here.
  assert.ok(at(NOW - 30_000).includes('Cafe'));
  const seen = [0, 1, 2].map((i) => at(NOW + i * 20_000 + 1).join(' '));
  assert.match(seen[0]!, /Cafe.*1\/3/);
  assert.match(seen[1]!, /Milk and eggs.*2\/3/);
  assert.match(seen[2]!, /kioskolcd\.dev.*3\/3/);
  assert.deepEqual(qr.redraw instanceof Function && qr.redraw({ options: defaultsOf(qr.options as never), sources: v.several!, data: undefined, now: NOW, working: true } as never), { everyMs: 20_000 });
});

test('empty: nothing live passes the turn; not set up and refused are worth seeing; a new share keeps the tile', () => {
  const v = Object.fromEntries(variants());
  const st = (hook: 'empty' | 'urgent', sources: Record<string, unknown>, now = NOW, options: Record<string, unknown> = {}) => widgetState(qr, hook, { now, sources, options, demo: false });
  assert.equal(st('empty', v.link!), false);
  assert.equal(st('empty', v.nothing!), true);
  assert.equal(st('empty', v['not set up']!), false);
  // Refused with nothing kept: nothing to share (alone in its tile it says why, and Settings → Data sources too).
  assert.equal(st('empty', v.refused!), true);
  // It runs out after 30 min (the default), or its own ttlMs.
  assert.equal(st('empty', v.link!, NOW + 30 * MIN), true);
  assert.equal(st('empty', v.link!, NOW + 30 * MIN, { ttlMs: 0 }), false);
  assert.equal(st('empty', { [PUSH_SOURCE]: pushOf({ url: 'https://kioskolcd.dev', ttlMs: 2 * MIN }) }, NOW + 2 * MIN), true);
  // Just came: urgent for its first minute.
  assert.equal(st('urgent', v.link!, NOW - MIN + 30_000), true);
  assert.equal(st('urgent', v.link!, NOW), false);
  assert.deepEqual(render(v.nothing!).texts, ['Nothing shared', 'POST /api/push/share']);
  assert.equal(render(v['not set up']!, { locale: 'es' }).texts.join(' '), 'Pásalo al panel: sin configurar Crea el push «share» en Ajustes → Push, o un tema de ntfy en Fuentes de datos');
  assert.deepEqual(render(v.refused!).texts, ['ntfy.example.com refused the token', 'HTTP 401: unauthorized']);
});
