/**
 * QR codes for the panel, made with Nayuki's QR Code generator (vendored,
 * MIT) and painted crisp: every module a whole number of pixels, on whole
 * pixels, black on white with the four-module quiet zone the standard asks
 * for, no smoothing. That survives any panel, a 1-bit e-ink one too, and a
 * phone reads it from across the room.
 *
 * The error correction is chosen by size: as much as the room allows
 * without making the modules smaller (more correction makes a code survive
 * glare, a scratch or a fingerprint on the screen).
 */
import type { Graphics } from '@kiosko/sdk';
import { qrcodegen } from './vendor/qrcodegen.js';

const { QrCode } = qrcodegen;
type Ecc = qrcodegen.QrCode.Ecc;

/** The quiet zone, in modules: four, as ISO/IEC 18004 asks. */
export const QUIET = 4;
/** Modules smaller than this aren't drawn: no phone reads them on a panel. */
export const MIN_MODULE_PX = 2;

export type EccName = 'L' | 'M' | 'Q' | 'H';
const ECCS: [EccName, Ecc][] = [
  ['H', QrCode.Ecc.HIGH],
  ['Q', QrCode.Ecc.QUARTILE],
  ['M', QrCode.Ecc.MEDIUM],
  ['L', QrCode.Ecc.LOW],
];

export interface QrPlan {
  /** Modules per side, without the quiet zone. */
  size: number;
  /** Pixels per module. */
  px: number;
  /** Pixels per side, quiet zone included. */
  side: number;
  ecc: EccName;
  version: number;
  /** Rows of dark modules, `true` dark. */
  modules: boolean[][];
}

function encode(text: string, ecc: Ecc): qrcodegen.QrCode | null {
  try {
    return QrCode.encodeText(text, ecc);
  } catch {
    return null; // too long for a QR at this level
  }
}

/** How small the modules may get for more error correction, from the largest that fit. */
export const enoughPx = (best: number): number => (best <= 6 ? best : Math.max(6, Math.ceil(best * 0.75)));

const cache = new Map<string, QrPlan | null>();

/**
 * The code for `text` in a square of `room` pixels: the largest modules that
 * fit, with the most error correction that keeps them that large; when they
 * are big (over 6 px), the most that keeps three quarters of them (never
 * under 6 px). Null when it can't fit with modules of `MIN_MODULE_PX` or the
 * text is too long for any QR.
 */
export function planQr(text: string, room: number): QrPlan | null {
  const key = `${Math.floor(room)}\n${text}`;
  if (cache.has(key)) return cache.get(key)!;
  const options = ECCS.map(([name, ecc]) => {
    const q = encode(text, ecc);
    return q ? { name, q, px: Math.floor(room / (q.size + 2 * QUIET)) } : null;
  }).filter((x): x is NonNullable<typeof x> => !!x);
  let plan: QrPlan | null = null;
  if (options.length) {
    const best = Math.max(...options.map((o) => o.px));
    const enough = enoughPx(best);
    const pick = options.find((o) => o.px >= enough && o.px >= MIN_MODULE_PX);
    if (pick) {
      const { q, px, name } = pick;
      const modules = Array.from({ length: q.size }, (_, y) => Array.from({ length: q.size }, (_, x) => q.getModule(x, y)));
      plan = { size: q.size, px, side: px * (q.size + 2 * QUIET), ecc: name, version: q.version, modules };
    }
  }
  if (cache.size > 64) cache.clear();
  cache.set(key, plan);
  return plan;
}

/** Paints the code with its top-left corner at (x, y), rounded to whole pixels: white square, black modules. */
export function drawQr(g: Graphics, plan: QrPlan, x: number, y: number, colors = { dark: '#000000', light: '#ffffff' }): void {
  const x0 = Math.round(x), y0 = Math.round(y), { px, size, modules } = plan;
  const smoothing = (g as { imageSmoothingEnabled?: boolean }).imageSmoothingEnabled;
  (g as { imageSmoothingEnabled?: boolean }).imageSmoothingEnabled = false;
  g.fillStyle = colors.light;
  g.fillRect(x0, y0, plan.side, plan.side);
  g.fillStyle = colors.dark;
  const ox = x0 + QUIET * px, oy = y0 + QUIET * px;
  for (let r = 0; r < size; r++) {
    const row = modules[r]!;
    // A run of dark modules in a row is one rectangle: fewer edges, and faster.
    for (let c = 0; c < size; ) {
      if (!row[c]) {
        c++;
        continue;
      }
      let e = c;
      while (e < size && row[e]) e++;
      g.fillRect(ox + c * px, oy + r * px, (e - c) * px, px);
      c = e;
    }
  }
  if (smoothing !== undefined) (g as { imageSmoothingEnabled?: boolean }).imageSmoothingEnabled = smoothing;
}
