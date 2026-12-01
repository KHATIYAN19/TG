/*
  ONE ZIP, MADE WHILE IT IS BEING DOWNLOADED. Nothing is held in memory or written to disk: each file is read
  from storage and passed straight on.

  Files are not compressed (PDFs and audio already are). They are still marked "deflate" and wrapped in
  deflate's uncompressed blocks, because some unzippers (Android apps built on Java's ZipInputStream) refuse
  a "stored" entry whose checksum comes after its data. This way every unzipper opens it, and the total
  size is known before the first byte, so browsers can show real progress.

  Plain ZIP (no ZIP64): callers keep the total well under 4 GB.
*/
import zlib from "node:zlib";

const BLOCK = 65535; // the most one uncompressed deflate block can hold
const FLAGS = 0x0808; // sizes follow the data | names are UTF-8
const DEFLATE = 8;

/* Node has zlib.crc32 from 20.15 / 22.2; the table is for older servers. */
const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export const crc32 = zlib.crc32
  ? (data, previous = 0) => zlib.crc32(data, previous)
  : (data, previous = 0) => {
      let c = (previous ^ 0xffffffff) >>> 0;
      for (const byte of data) c = TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };

const wrappedSize = (size) => size + 5 * Math.max(1, Math.ceil(size / BLOCK));

/* The exact length of the finished ZIP. entries: [{ name, size }] */
export const zipSize = (entries) =>
  entries.reduce((total, e) => total + 2 * Buffer.byteLength(e.name) + 30 + wrappedSize(e.size) + 16 + 46, 22);

const dosTime = (date) => ({
  time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
  day: ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
});

const record = (length, fields) => {
  const out = Buffer.alloc(length);
  for (const [offset, bytes, value] of fields) {
    if (bytes === 4) out.writeUInt32LE(value >>> 0, offset);
    else out.writeUInt16LE(value, offset);
  }
  return out;
};

const blockHeader = (length, last) => record(5, [[1, 2, length], [3, 2, ~length & 0xffff]]).fill(last ? 1 : 0, 0, 1);

/*
  entries: [{ name, size, open: async () => readable stream }]. Each file must be exactly `size` bytes,
  or the ZIP is abandoned (a cut-off download is obvious; a quietly wrong one is not).
*/
export async function* zipChunks(entries, now = new Date()) {
  const { time, day } = dosTime(now);
  const directory = [];
  let offset = 0;
  const out = (buffer) => { offset += buffer.length; return buffer; };

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const start = offset;
    yield out(Buffer.concat([record(30, [[0, 4, 0x04034b50], [4, 2, 20], [6, 2, FLAGS], [8, 2, DEFLATE], [10, 2, time], [12, 2, day], [26, 2, name.length]]), name]));

    let crc = 0;
    let read = 0;
    let waiting = [];
    let held = 0;
    const block = (length) => {
      const all = waiting.length === 1 ? waiting[0] : Buffer.concat(waiting);
      waiting = all.length > length ? [all.subarray(length)] : [];
      held -= length;
      const written = read - held;
      return Buffer.concat([blockHeader(length, written === entry.size), all.subarray(0, length)]);
    };

    const source = await entry.open();
    try {
      for await (const chunk of source) {
        read += chunk.length;
        if (read > entry.size) throw new Error(`"${entry.name}" is larger than expected`);
        crc = crc32(chunk, crc);
        waiting.push(chunk);
        held += chunk.length;
        while (held >= BLOCK) yield out(block(BLOCK));
      }
    } finally {
      source.destroy?.();
    }
    if (read !== entry.size) throw new Error(`"${entry.name}" ended early`);
    if (held) yield out(block(held));
    if (!entry.size) yield out(blockHeader(0, true));

    const packed = wrappedSize(entry.size);
    yield out(record(16, [[0, 4, 0x08074b50], [4, 4, crc], [8, 4, packed], [12, 4, entry.size]]));
    directory.push(Buffer.concat([
      record(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [8, 2, FLAGS], [10, 2, DEFLATE], [12, 2, time], [14, 2, day], [16, 4, crc], [20, 4, packed], [24, 4, entry.size], [28, 2, name.length], [42, 4, start]]),
      name,
    ]));
  }

  const at = offset;
  const central = Buffer.concat(directory);
  yield central;
  yield record(22, [[0, 4, 0x06054b50], [8, 2, directory.length], [10, 2, directory.length], [12, 4, central.length], [16, 4, at]]);
}
