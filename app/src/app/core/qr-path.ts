// The encoder alone: the package's entry point pulls in its canvas and file renderers.
import { create } from 'qrcode/lib/core/qrcode';

/** Light modules around the code: the QR standard asks for four. */
const QUIET_ZONE = 4;

/**
 * The QR code of `text` as one SVG path (dark modules), with the quiet zone
 * inside the view box. Drawn on the device: the text never leaves it. The
 * same drawing as on kubernanny.app/qr (website/src/app/qr/pair-qr.ts).
 */
export function qrPath(text: string): { viewBox: string; path: string } {
  const { modules } = create(text, { errorCorrectionLevel: 'M' });
  const count = modules.size;
  let path = '';
  for (let y = 0; y < count; y++) {
    let x = 0;
    while (x < count) {
      if (!modules.get(y, x)) {
        x++;
        continue;
      }
      const start = x;
      while (x < count && modules.get(y, x)) {
        x++;
      }
      // One rectangle per run of dark modules in a row.
      path += `M${start + QUIET_ZONE} ${y + QUIET_ZONE}h${x - start}v1h${start - x}z`;
    }
  }
  const size = count + 2 * QUIET_ZONE;
  return { viewBox: `0 0 ${size} ${size}`, path };
}
