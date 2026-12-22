/** A plain ZIP file, its contents stored as they are. Enough for a folder of notes. */
export interface ZipEntry {
  /** Path inside the archive, with forward slashes. */
  path: string;
  data: string | Uint8Array;
}

let table: Uint32Array | null = null;
export function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(entries: ZipEntry[], when = new Date()): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const files = entries.map((e) => {
    const data = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    return { name: enc.encode(e.path), data, crc: crc32(data), at: 0 };
  });
  const LOCAL = 30;
  const CENTRAL = 46;
  const END = 22;
  const out = new Uint8Array(files.reduce((n, f) => n + LOCAL + CENTRAL + 2 * f.name.length + f.data.length, END));
  const view = new DataView(out.buffer);
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = (Math.max(0, when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  let p = 0;
  const u16 = (v: number) => {
    view.setUint16(p, v, true);
    p += 2;
  };
  const u32 = (v: number) => {
    view.setUint32(p, v, true);
    p += 4;
  };
  const put = (b: Uint8Array) => {
    out.set(b, p);
    p += b.length;
  };
  /** The fields both headers share: version, flags (names are UTF-8), stored, time, sum and sizes. */
  const common = (f: (typeof files)[number]) => {
    u16(20);
    u16(0x0800);
    u16(0);
    u16(time);
    u16(date);
    u32(f.crc);
    u32(f.data.length);
    u32(f.data.length);
    u16(f.name.length);
    u16(0);
  };
  for (const f of files) {
    f.at = p;
    u32(0x04034b50);
    common(f);
    put(f.name);
    put(f.data);
  }
  const start = p;
  for (const f of files) {
    u32(0x02014b50);
    u16(20);
    common(f);
    u16(0); // comment
    u16(0); // disk
    u16(0); // internal attributes
    u32(0); // external attributes
    u32(f.at);
    put(f.name);
  }
  const size = p - start;
  u32(0x06054b50);
  u16(0);
  u16(0);
  u16(files.length);
  u16(files.length);
  u32(size);
  u32(start);
  u16(0);
  return out;
}
