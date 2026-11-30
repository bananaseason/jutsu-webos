// Node 0.12 (webOS 4.x) has no Buffer.from / Buffer.alloc, and core-js cannot polyfill Buffer. Everything that
// creates a Buffer goes through here.

/* eslint-disable @typescript-eslint/no-explicit-any */
const B: any = Buffer;
const hasFrom = typeof B.from === "function" && B.from !== (Uint8Array as any).from;

export function bufferFrom(data: string | number[] | Buffer, encoding?: string): Buffer {
  if (typeof data === "string") {
    return hasFrom ? B.from(data, encoding || "utf8") : new B(data, encoding || "utf8");
  }
  if (Buffer.isBuffer(data)) return data;
  return hasFrom ? B.from(data) : new B(data);
}

export function bufferAlloc(size: number): Buffer {
  if (typeof B.alloc === "function") return B.alloc(size);
  const b = new B(size);
  b.fill(0);
  return b;
}
