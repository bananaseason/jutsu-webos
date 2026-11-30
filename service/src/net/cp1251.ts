// windows-1251 (jut.su pages and DLE forms). Node 8's TextDecoder may lack the legacy encodings, so this is a table.
import { bufferFrom } from "./compat";

/** code points of bytes 0x80..0xBF (0xC0..0xFF are U+0410..U+044F) */
const HIGH_TABLE = [
  0x0402, 0x0403, 0x201a, 0x0453, 0x201e, 0x2026, 0x2020, 0x2021, 0x20ac, 0x2030, 0x0409, 0x2039, 0x040a,
  0x040c, 0x040b, 0x040f, 0x0452, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x0098, 0x2122,
  0x0459, 0x203a, 0x045a, 0x045c, 0x045b, 0x045f, 0x00a0, 0x040e, 0x045e, 0x0408, 0x00a4, 0x0490, 0x00a6,
  0x00a7, 0x0401, 0x00a9, 0x0404, 0x00ab, 0x00ac, 0x00ad, 0x00ae, 0x0407, 0x00b0, 0x00b1, 0x0406, 0x0456,
  0x0491, 0x00b5, 0x00b6, 0x00b7, 0x0451, 0x2116, 0x0454, 0x00bb, 0x0458, 0x0405, 0x0455, 0x0457,
];

const DECODE: string[] = [];
const ENCODE: { [codePoint: number]: number } = {};
for (let b = 0; b < 256; b++) {
  let cp: number;
  if (b < 0x80) cp = b;
  else if (b < 0xc0) cp = HIGH_TABLE[b - 0x80];
  else cp = 0x0410 + (b - 0xc0);
  DECODE[b] = String.fromCharCode(cp);
  ENCODE[cp] = b;
}

export function decodeCp1251(buf: Buffer): string {
  let out = "";
  const chunk = 8192;
  for (let i = 0; i < buf.length; i += chunk) {
    const end = Math.min(buf.length, i + chunk);
    const parts: string[] = new Array(end - i);
    for (let j = i; j < end; j++) parts[j - i] = DECODE[buf[j]];
    out += parts.join("");
  }
  return out;
}

/** Characters windows-1251 cannot represent become `&#N;` (what a browser puts into a form post). */
export function encodeCp1251(text: string): Buffer {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let cp = text.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < text.length) {
      const lo = text.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        cp = (cp - 0xd800) * 0x400 + (lo - 0xdc00) + 0x10000;
        i++;
      }
    }
    const b = ENCODE[cp];
    if (b !== undefined) bytes.push(b);
    else {
      const ref = "&#" + cp + ";";
      for (let k = 0; k < ref.length; k++) bytes.push(ref.charCodeAt(k));
    }
  }
  return bufferFrom(bytes);
}

const HEX = "0123456789ABCDEF";

/** application/x-www-form-urlencoded escaping of one field, bytes in windows-1251 (space → "+"). */
export function percentEncodeCp1251(text: string): string {
  const bytes = encodeCp1251(text);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (
      (b >= 0x30 && b <= 0x39) ||
      (b >= 0x41 && b <= 0x5a) ||
      (b >= 0x61 && b <= 0x7a) ||
      b === 0x2a ||
      b === 0x2d ||
      b === 0x2e ||
      b === 0x5f
    ) {
      out += String.fromCharCode(b);
    } else if (b === 0x20) out += "+";
    else out += "%" + HEX.charAt(b >> 4) + HEX.charAt(b & 15);
  }
  return out;
}

/** `a=b&c=d` with both names and values in windows-1251 percent-encoding. */
export function encodeForm(fields: { [name: string]: string | number | undefined }): string {
  const parts: string[] = [];
  Object.keys(fields).forEach((k) => {
    const v = fields[k];
    if (v === undefined) return;
    parts.push(percentEncodeCp1251(k) + "=" + percentEncodeCp1251(String(v)));
  });
  return parts.join("&");
}

/** charset=… of a Content-Type header, lower-case, or undefined */
export function charsetOf(contentType: string | undefined): string | undefined {
  if (!contentType) return undefined;
  const m = /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType);
  return m ? m[1].toLowerCase() : undefined;
}

/** Decode a response body: utf-8 when the Content-Type says so, windows-1251 otherwise (the site's own encoding). */
export function decodeBody(body: Buffer, contentType?: string): string {
  const cs = charsetOf(contentType);
  if (cs === "utf-8" || cs === "utf8") return body.toString("utf8");
  return decodeCp1251(body);
}
