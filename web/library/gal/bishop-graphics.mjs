// BSS-Graphics channels: raw / RLE / differential LZ. Native image origins
// are returned separately; callers must not stretch cropped sprites to screen.
import { encodePng } from './bgi.mjs'
export function bsgMetadata(b) {
  let base = b.toString('ascii', 0, 15) === 'BSS-Composition' ? 32 : 0
  if (b.toString('ascii', base, base + 12) !== 'BSS-Graphics' || b.length < base + 64) throw Error('Not BSS-Graphics')
  const w = b.readUInt16LE(base + 22),
    h = b.readUInt16LE(base + 24),
    mode = b[base + 48],
    compression = b[base + 49]
  if (!w || !h || w * h > 32 * 1024 * 1024 || mode > 2 || compression > 2)
    throw Error('Unsupported BSG dimensions/format')
  return {
    base,
    width: w,
    height: h,
    x: b.readInt16LE(base + 32),
    y: b.readInt16LE(base + 34),
    mode,
    compression,
    unpacked: b.readUInt32LE(base + 18),
    offset: base + b.readUInt32LE(base + 50),
    size: b.readUInt32LE(base + 54),
    palette: base + b.readUInt32LE(base + 58),
  }
}
export function decodeBsg(b) {
  const m = bsgMetadata(b),
    stride = m.mode === 2 ? 1 : 4,
    n = m.width * m.height * stride
  if (m.unpacked !== n || m.offset + m.size > b.length) throw Error('BSG length mismatch')
  const pixels = Buffer.alloc(n)
  let p = m.offset
  const byte = () => {
      if (p >= b.length) throw Error('BSG channel truncated')
      return b[p++]
    },
    int = () => {
      if (p + 4 > b.length) throw Error('BSG length truncated')
      const n = b.readUInt32LE(p)
      p += 4
      return n
    }
  if (!m.compression) {
    if (m.mode === 1) {
      for (let i = 0; i < n; i += 4) for (let c = 0; c < 3; c++) pixels[i + c] = byte()
    } else {
      if (p + n > b.length) throw Error('BSG raw pixels truncated')
      b.copy(pixels, 0, p, p + n)
    }
  } else
    for (let channel = 0; channel < (m.mode === 0 ? 4 : m.mode === 1 ? 3 : 1); channel++) {
      let out = channel
      const put = (v) => {
        if (out >= n) throw Error('BSG output overflow')
        pixels[out] = v
        out += stride
      }
      if (m.compression === 1) {
        let remaining = int()
        const end = p + remaining
        if (end > b.length) throw Error('BSG RLE outside entry')
        while (p < end) {
          const c = byte(),
            count = c < 128 ? c + 1 : 257 - c
          if (c < 128) for (let j = 0; j < count; j++) put(byte())
          else {
            const v = byte()
            for (let j = 0; j < count; j++) put(v)
          }
        }
        if (p !== end) throw Error('BSG RLE size mismatch')
      } else {
        const control = byte(),
          len = int(),
          end = p + len - 5
        if (end > b.length || len < 5) throw Error('BSG LZ length')
        while (p < end) {
          const v = byte()
          if (v === control) {
            let off = byte()
            if (off !== control) {
              const count = byte()
              if (off > control) off--
              off *= stride
              if (off <= 0 || out - off < 0) throw Error('BSG LZ backreference')
              for (let j = 0; j < count; j++) put(pixels[out - off])
              continue
            }
          }
          put(v)
        }
        for (let i = channel + stride; i < n; i += stride) pixels[i] = (pixels[i] + pixels[i - stride]) & 255
      }
      if (out !== n - stride + channel + stride) throw Error('BSG channel decoded size mismatch')
    }
  const rgba = Buffer.alloc(m.width * m.height * 4)
  for (let y = 0; y < m.height; y++)
    for (let x = 0; x < m.width; x++) {
      const src = ((m.height - 1 - y) * m.width + x) * stride,
        dst = (y * m.width + x) * 4
      if (m.mode === 2) {
        const at = m.palette + pixels[src] * 4
        if (at + 4 > b.length) throw Error('BSG palette outside entry')
        rgba[dst] = b[at + 2]
        rgba[dst + 1] = b[at + 1]
        rgba[dst + 2] = b[at]
        rgba[dst + 3] = 255
      } else {
        rgba[dst] = pixels[src + 2]
        rgba[dst + 1] = pixels[src + 1]
        rgba[dst + 2] = pixels[src]
        rgba[dst + 3] = m.mode === 0 ? pixels[src + 3] : 255
      }
    }
  return { ...m, rgba }
}
export const bsgPng = (b) => {
  const i = decodeBsg(b)
  return encodePng(i.width, i.height, 4, i.rgba)
}
