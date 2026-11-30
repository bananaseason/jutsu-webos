// QR code → one SVG path (qrcode-generator, MIT, ES5). Pure; the quiet zone is part of the drawing.
import qrcode from "qrcode-generator";

export const QUIET_ZONE = 4;

export interface QrShape {
  /** modules per side including the quiet zone (the viewBox is `0 0 size size`) */
  size: number;
  /** dark modules as horizontal runs: `M x y h w v1 h-w z` */
  path: string;
}

export function qrShape(text: string): QrShape {
  const qr = qrcode(0, "M"); // type 0 = smallest version that fits
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  let path = "";
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!qr.isDark(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < n && qr.isDark(r, c)) c++;
      path +=
        "M" + (start + QUIET_ZONE) + " " + (r + QUIET_ZONE) + "h" + (c - start) + "v1h-" + (c - start) + "z";
    }
  }
  return { size: n + QUIET_ZONE * 2, path };
}
