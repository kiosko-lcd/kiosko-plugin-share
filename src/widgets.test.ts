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
import { THEMES, defaultsOf } from '@kiosko/sdk';
import { renderWidget, widgetState } from '@kiosko/sdk/testing';
import { LOCALES, LONG_URL, MIN, NOW, paintEverything, pushOf, variants } from './paint-cases.ts';
import { decodePicture } from './qr-decode.ts';
import { call, PUSH_SOURCE, qr } from './widgets.ts';

test('every widget paints at 8 sizes × 3 languages, in every state: no throwing, nothing outside its box, no text under 11 px', () => paintEverything());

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
  // Joined: where the line breaks depends on the font's measuring, not on what it says.
  assert.equal(render(v.refused!).texts.join(' '), 'ntfy.example.com refused the token HTTP 401: unauthorized');
});

test('the name in each language: «Pásalo al panel» only in Spanish', async () => {
  const plugin = (await import('./index.ts')).default;
  const names = [plugin.name, qr.name, plugin.templates![0]!.name] as Record<string, string>[];
  for (const n of names) assert.deepEqual(n, { en: 'Share to panel', es: 'Pásalo al panel', de: 'Ans Panel schicken', 'zh-Hans': '发送到副屏', 'zh-Hant': '傳到面板' });
  // Drawn in the tile when nothing is set up, in each language.
  const shown = (locale: string) => renderWidget(qr, { size: { w: 480, h: 240 }, locale, now: NOW, sources: variants().find(([n]) => n === 'not set up')![1] }).texts.join(' ');
  const first = ['Share to panel: not set up', 'Pásalo al panel: sin configurar', 'Ans Panel schicken: nicht eingerichtet', '发送到副屏：尚未设置', '傳到面板：尚未設定'];
  ['en', 'es', 'de', 'zh-Hans', 'zh-Hant'].forEach((l, i) => assert.ok(shown(l).startsWith(first[i]!), `${l}: ${shown(l)}`));
  // The demo speaks the language too (the store's pictures are painted with it).
  assert.ok(renderWidget(qr, { size: { w: 480, h: 240 }, locale: 'de', now: NOW }).texts.includes('Kiosko-Plugin-Store'));
});
