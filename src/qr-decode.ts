/**
 * For the tests (never in the bundle): reads a QR code back from a picture
 * with jsQR (Apache-2.0, a devDependency), the way a phone's camera would.
 */
import { createCanvas, loadImage } from '@napi-rs/canvas';
import jsQRModule from 'jsqr';

type Decoder = (data: Uint8ClampedArray, width: number, height: number, o?: { inversionAttempts?: string }) => { data: string; version: number } | null;
// jsQR is a UMD bundle: its function is the module itself, or its `default`.
const jsQR = ((jsQRModule as unknown as { default?: Decoder }).default ?? (jsQRModule as unknown as Decoder)) as Decoder;

/** Decodes the QR code in a PNG (or any picture `loadImage` reads): its text, or null when none is found. */
export async function decodePicture(bytes: Buffer): Promise<string | null> {
  const img = await loadImage(bytes);
  const c = createCanvas(img.width, img.height);
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const { data } = g.getImageData(0, 0, img.width, img.height);
  return jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), img.width, img.height)?.data ?? null;
}
