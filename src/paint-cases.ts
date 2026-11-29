/**
 * The states and sizes every widget is painted in by the tests, and a light painter that
 * records every text with its size and counts the pixels painted outside the box.
 * For the tests only (never in the bundle).
 */
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import * as kit from '@loksly/lcd-canvas-kit';
import { THEMES, createBaseContext, defaultsOf, type WidgetDefinition } from '@kiosko/sdk';
import { MIN_PX } from './draw.ts';
import { NTFY_SOURCE, type NtfyData } from './source.ts';
import { call, CALENDAR_SOURCE, PUSH_SOURCE, qr } from './widgets.ts';

export const NOW = Date.parse('2026-11-29T10:42:00Z');
export const MIN = 60_000;
export const SIZES = [{ w: 172, h: 320 }, { w: 240, h: 70 }, { w: 320, h: 200 }, { w: 480, h: 240 }, { w: 800, h: 160 }, { w: 1920, h: 140 }, { w: 200, h: 36 }, { w: 320, h: 480 }];
export const LOCALES = ['en', 'es', 'zh-Hant'];

export const pushOf = (...payloads: unknown[]) => {
  const history = payloads.map((payload, i) => ({ at: NOW - (payloads.length - i) * MIN, payload }));
  return { hooks: { share: { ...history.at(-1)!, history } } };
};
export const ntfyOf = (shares: NtfyData['shares'], state: NtfyData['state'] = 'live'): NtfyData => ({ state, server: 'ntfy.example.com', topics: ['t'], shares, ...(state === 'auth' ? { error: 'HTTP 401: unauthorized' } : {}) });
export const unconfiguredNtfy = ntfyOf([], 'unconfigured');

export const LONG_TEXT = 'Recordad que mañana a las 9:00 viene el técnico de la caldera; alguien tiene que estar en casa para abrirle y enseñarle dónde está el contador del gas, que está detrás de la puerta del garaje.';
export const LONG_URL = 'https://docs.example-company-intranet.co.uk/projects/2026/q4/planning/very-long-document-name-with-many-words?view=edit&section=budget#heading=h.4k2j3h4';

export function variants(): [string, Record<string, unknown>][] {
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

export const M = 16;

/** Paints a widget in a box with a margin: every text with its size, the pixels painted in the margin, what it threw. */
export function paint(w: WidgetDefinition<any, any>, sources: Record<string, unknown>, size: { w: number; h: number }, locale: string, options: Record<string, unknown> = {}) {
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

/** Every widget in every state at every size and language: no throwing, nothing outside its box, text painted, none under 11 px. */
export function paintEverything(): void {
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
}
