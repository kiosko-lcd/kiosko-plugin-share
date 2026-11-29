/**
 * The QR codes: what is painted reads back as what was meant (decoded from
 * the PNG with jsQR, as a phone would), crisp (whole-pixel modules, only
 * black and white, a quiet zone of four modules), and with as much error
 * correction as the room allows.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { drawQr, enoughPx, planQr, QUIET } from './qr.ts';
import { decodePicture } from './qr-decode.ts';
import { qrcodegen } from './vendor/qrcodegen.js';

const PAYLOADS = [
  'https://kioskolcd.dev/store/',
  'WIFI:T:WPA;S:Casa-Invitados;P:limonada\\;2026;;',
  'tel:+34600123456',
  'mailto:ana@example.com?subject=Hola',
  'geo:40.4168,-3.7038',
  'https://example.com/ñandú?q=café&x=1#frag',
  `https://teams.microsoft.com/l/meetup-join/19%3ameeting_${'NjA2YTk0ZDMtYjE2Ni00OTJiLWI4ZTUtMDI3'.repeat(3)}%40thread.v2/0?context=%7b%22Tid%22%3a%2272f988bf%22%7d`,
];

async function roundTrip(text: string, room: number): Promise<{ decoded: string | null; plan: NonNullable<ReturnType<typeof planQr>> }> {
  const plan = planQr(text, room);
  assert.ok(plan, `${text} fits in ${room} px`);
  // On a dark background, offset by a fraction of a pixel: it is rounded to whole pixels.
  const c = createCanvas(room + 40, room + 40);
  const g = c.getContext('2d');
  g.fillStyle = '#0b0f14';
  g.fillRect(0, 0, c.width, c.height);
  drawQr(g as never, plan, 20.4, 19.6);
  return { decoded: await decodePicture(c.toBuffer('image/png')), plan };
}

test('every kind of link reads back as itself, at several sizes', async () => {
  for (const text of PAYLOADS)
    for (const room of [120, 200, 400]) {
      if (!planQr(text, room)) continue; // the long Teams link doesn't fit 120 px with modules of 2 px
      const { decoded } = await roundTrip(text, room);
      assert.equal(decoded, text, `${text} at ${room} px`);
    }
  // The long one, at least where a phone could read it.
  assert.equal((await roundTrip(PAYLOADS.at(-1)!, 400)).decoded, PAYLOADS.at(-1));
});

test('crisp: whole-pixel modules, only black and white, a quiet zone of four modules', () => {
  const plan = planQr('https://kioskolcd.dev/store/', 173)!;
  assert.equal(plan.side, plan.px * (plan.size + 2 * QUIET));
  assert.ok(Number.isInteger(plan.px) && plan.px >= 2);
  const c = createCanvas(plan.side + 10, plan.side + 10);
  const g = c.getContext('2d');
  drawQr(g as never, plan, 5.5, 5.5);
  const px = g.getImageData(0, 0, c.width, c.height).data;
  const at = (x: number, y: number) => {
    const i = (y * c.width + x) * 4;
    return [px[i], px[i + 1], px[i + 2], px[i + 3]].join(',');
  };
  // Rounded to (6, 6): every pixel of the square is pure black or pure white, nothing in between.
  for (let y = 6; y < 6 + plan.side; y++)
    for (let x = 6; x < 6 + plan.side; x++) assert.ok(at(x, y) === '0,0,0,255' || at(x, y) === '255,255,255,255', `(${x}, ${y}) is ${at(x, y)}`);
  // The quiet zone is white all round.
  for (let i = 6; i < 6 + plan.side; i++) {
    for (const [x, y] of [[i, 6], [6, i], [i, 5 + plan.side], [5 + plan.side, i]] as const) assert.equal(at(x, y), '255,255,255,255');
    assert.equal(at(6 + QUIET * plan.px - 1, i), '255,255,255,255');
  }
  // The finder pattern's corner starts right after the quiet zone.
  assert.equal(at(6 + QUIET * plan.px, 6 + QUIET * plan.px), '0,0,0,255');
});

test('the error correction is chosen by size: more room, more correction; never smaller modules for it', () => {
  const url = 'https://kioskolcd.dev/store/plugins/share';
  const small = planQr(url, 120)!;
  const big = planQr(url, 600)!;
  assert.equal(big.ecc, 'H');
  assert.ok(['L', 'M'].includes(small.ecc), small.ecc); // H would make its modules 2 px instead of 3
  // The modules are as big as with the least correction (or three quarters of that, when they are big).
  const low = qrcodegen.QrCode.encodeText(url, qrcodegen.QrCode.Ecc.LOW).size;
  for (const room of [100, 150, 240, 320, 600]) {
    const p = planQr(url, room)!;
    const best = Math.floor(room / (low + 2 * QUIET));
    assert.ok(p.px >= enoughPx(best), `${room}: ${p.px} px, ${best} possible`);
    assert.ok(p.px >= Math.min(best, 6), `${room}: ${p.px} px`);
    assert.ok(p.side <= room, `${room}: ${p.side} > room`);
  }
});

test('too long or too small: no code at all rather than one nobody can scan', () => {
  assert.equal(planQr('https://example.com/', 40), null);
  assert.equal(planQr(`https://example.com/${'x'.repeat(3000)}`, 2000), null);
});
