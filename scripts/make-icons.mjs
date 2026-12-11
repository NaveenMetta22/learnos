// Writes public/icon-192.png and icon-512.png (dark square, light vertical bar) with no dependencies.
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0 }
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]) }
function png(s) {
  const raw = Buffer.alloc((s * 3 + 1) * s)
  const x0 = Math.round(s * 216 / 512), x1 = Math.round(s * 296 / 512), y0 = Math.round(s * 136 / 512), y1 = Math.round(s * 376 / 512)
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const on = x >= x0 && x < x1 && y >= y0 && y < y1, o = y * (s * 3 + 1) + 1 + x * 3
    const v = on ? [0xef, 0xee, 0xea] : [0x11, 0x11, 0x11]
    raw[o] = v[0]; raw[o + 1] = v[1]; raw[o + 2] = v[2]
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(s, 0); ihdr.writeUInt32BE(s, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
for (const s of [192, 512]) writeFileSync(new URL(`../public/icon-${s}.png`, import.meta.url), png(s))
