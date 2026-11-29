/**
 * The pictures in docs/ (the README's and the store's, named by the
 * manifest): each widget with its demo data at its preferred size, plus
 * the Wi-Fi card and a strip, on the default theme's tile.
 *
 *   node --conditions=source scripts/docs.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { registerFonts, setFontLocale } from '@kiosko/core';
import { themeById, type WidgetDefinition } from '@kiosko/sdk';
import { renderWidget } from '@kiosko/sdk/testing';
import { DEMO_WIFI } from '../src/demo.ts';
import { call, qr } from '../src/widgets.ts';

registerFonts();
setFontLocale('en');
const theme = themeById('midnight');
const now = Date.parse('2026-11-29T10:42:00');
const PAD = 12;
mkdirSync('docs', { recursive: true });

function shot(file: string, w: WidgetDefinition<any, any>, size: { w: number; h: number }, o: { sources?: Record<string, unknown>; options?: Record<string, unknown> } = {}) {
  const r = renderWidget(w, { size, now, theme, locale: 'en', ...o });
  if (r.error || r.outside) throw new Error(`${file}: ${r.error ?? `${r.outside} px outside`}`);
  const c = createCanvas(size.w + 2 * PAD, size.h + 2 * PAD);
  const g = c.getContext('2d');
  g.fillStyle = theme.colors.surface;
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(r.canvas, PAD - r.box.x, PAD - r.box.y);
  writeFileSync(`docs/${file}`, c.toBuffer('image/png'));
  console.log(`docs/${file}`);
}

shot('qr.png', qr, qr.size!.preferred!);
shot('call.png', call, call.size!.preferred!);
const wifi = { hooks: { share: { at: now - 2 * 60_000, payload: { text: DEMO_WIFI, title: 'Guests' }, history: [] } } };
shot('wifi.png', qr, { w: 480, h: 240 }, { sources: { 'core/push': wifi, 'share/ntfy': { state: 'unconfigured', server: 'ntfy.sh', topics: [], shares: [] } }, options: { showPassword: true } });
shot('strip.png', qr, { w: 1920, h: 140 });
