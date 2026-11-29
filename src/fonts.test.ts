/**
 * The same paint check with other fonts behind Kiosko's font names: a serif
 * whose «j» reaches left of where it starts, italics whose last letter
 * reaches right of its advance. The tests don't register Kiosko's own
 * fonts, so on macOS and Windows the system's fallback fonts paint the
 * text, and the layout must measure where glyphs really reach rather than
 * assume DejaVu's shapes. Each file runs in a process of its own, so the
 * fonts registered here don't change the other tests.
 */
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { GlobalFonts } from '@napi-rs/canvas';
import { paintEverything } from './paint-cases.ts';

const CANDIDATES = [
  // Linux
  '/usr/share/fonts/opentype/urw-base35/C059-Roman.otf',
  '/usr/share/fonts/truetype/freefont/FreeSansOblique.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSerif-Italic.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf',
  // macOS
  '/System/Library/Fonts/Supplemental/Times New Roman Italic.ttf',
  '/System/Library/Fonts/Supplemental/Georgia.ttf',
  // Windows
  'C:\\Windows\\Fonts\\timesi.ttf',
  'C:\\Windows\\Fonts\\georgia.ttf',
];
const fonts = CANDIDATES.filter((f) => existsSync(f));

for (const file of fonts)
  test(`every widget, every state and size, painted in ${file}: nothing outside its box, no text under 11 px`, () => {
    for (const family of ['KioskoSans', 'KioskoSansBold', 'KioskoMono', 'KioskoMonoBold']) GlobalFonts.registerFromPath(file, family);
    paintEverything();
  });

test('some font of the system was tried', { skip: fonts.length ? false : 'none of the fonts is on this system' }, () => {});
