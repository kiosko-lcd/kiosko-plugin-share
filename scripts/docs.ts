/**
 * The pictures in docs/ (the README's and the store's): each widget with
 * its demo data at its preferred size, plus the Wi-Fi card and a strip, on
 * the default theme's tile, in every language the plugin speaks. English
 * keeps the plain names (`docs/qr.png`), the others get theirs
 * (`docs/qr-de.png`, `docs/qr-zh-Hant.png`).
 *
 * Then the manifest names them, per widget and language (`screenshots`),
 * so the store shows each language's pictures with its own words. Run it
 * after `kiosko plugins manifest`, which writes the manifest afresh:
 *
 *   kiosko plugins manifest . && node --conditions=source scripts/docs.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { registerFonts, setFontLocale } from '@kiosko/core';
import { themeById, type WidgetDefinition } from '@kiosko/sdk';
import { renderWidget } from '@kiosko/sdk/testing';
import { DEMO_WIFI, word } from '../src/demo.ts';
import { LANGUAGES } from '../src/i18n.ts';
import { call, qr } from '../src/widgets.ts';

registerFonts();
const THEME = 'midnight';
const theme = themeById(THEME);
const now = Date.parse('2026-11-29T10:42:00');
const PAD = 12;
mkdirSync('docs', { recursive: true });

const fileOf = (name: string, lang: string) => (lang === 'en' ? `docs/${name}.png` : `docs/${name}-${lang}.png`);

function shot(file: string, w: WidgetDefinition<any, any>, size: { w: number; h: number }, locale: string, o: { sources?: Record<string, unknown>; options?: Record<string, unknown> } = {}) {
  const r = renderWidget(w, { size, now, theme, locale, ...o });
  if (r.error || r.outside) throw new Error(`${file}: ${r.error ?? `${r.outside} px outside`}`);
  const c = createCanvas(size.w + 2 * PAD, size.h + 2 * PAD);
  const g = c.getContext('2d');
  g.fillStyle = theme.colors.surface;
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(r.canvas, PAD - r.box.x, PAD - r.box.y);
  writeFileSync(file, c.toBuffer('image/png'));
  console.log(file);
  return { w: c.width, h: c.height };
}

const shots: Record<string, { file: string; theme: string; lang: string; w: number; h: number }[]> = { 'share/qr': [], 'share/call': [] };
for (const lang of LANGUAGES) {
  // Chinese glyphs drawn the way the panel draws them for that script.
  setFontLocale(lang);
  const q = shot(fileOf('qr', lang), qr, qr.size!.preferred!, lang);
  shots['share/qr']!.push({ file: fileOf('qr', lang), theme: THEME, lang, ...q });
  const c = shot(fileOf('call', lang), call, call.size!.preferred!, lang);
  shots['share/call']!.push({ file: fileOf('call', lang), theme: THEME, lang, ...c });
  const wifi = { hooks: { share: { at: now - 2 * 60_000, payload: { text: DEMO_WIFI, title: word('guests', lang) }, history: [] } } };
  shot(fileOf('wifi', lang), qr, { w: 480, h: 240 }, lang, { sources: { 'core/push': wifi, 'share/ntfy': { state: 'unconfigured', server: 'ntfy.sh', topics: [], shares: [] } }, options: { showPassword: true } });
  shot(fileOf('strip', lang), qr, { w: 1920, h: 140 }, lang);
}

const manifestFile = 'kiosko-manifest.json';
if (existsSync(manifestFile)) {
  const m = JSON.parse(readFileSync(manifestFile, 'utf8')) as { widgets: { type: string; screenshot?: string; screenshots?: unknown[] }[] };
  for (const w of m.widgets) if (shots[w.type]) w.screenshots = shots[w.type];
  writeFileSync(manifestFile, `${JSON.stringify(m, null, 2)}\n`);
  console.log(`${manifestFile}: pictures in ${LANGUAGES.join(', ')}`);
}
