// GYU codec: format reference GARbro ImageGYU.cs (morkt, MIT).
import { encodePng } from './bgi.mjs'
import { lzssDecode } from './tomoe.mjs'
import { exhibitKey } from './exhibit-rld.mjs'
function gyuUnpack(b, size) {
  let p = 4,
    q = 0,
    bits = 0,
    mask = 0
  const out = Buffer.alloc(size),
    byte = () => {
      if (p >= b.length) throw Error('GYU bitstream truncated')
      return b[p++]
    },
    bit = () => {
      if (!mask) {
        bits = byte()
        mask = 128
      }
      const v = !!(bits & mask)
      mask >>= 1
      return v
    }
  out[q++] = byte()
  while (q < size) {
    if (bit()) {
      out[q++] = byte()
      continue
    }
    let n, off
    if (bit()) {
      const v = byte() * 256 + byte()
      off = (-1 << 13) | (v >>> 3)
      n = v & 7
      if (n) n++
      else {
        n = byte()
        if (!n) break
      }
    } else {
      n = 1 + Number(bit()) * 2 + Number(bit())
      off = (-1 << 8) | byte()
    }
    n++
    if (q + off < 0 || q + n > size) throw Error('GYU copy bounds')
    for (let i = 0; i < n; i++) {
      out[q] = out[q + off]
      q++
    }
  }
  if (q !== size) throw Error('GYU output length')
  return out
}
export function gyuPng(input, { paletteZeroTransparent = false } = {}) {
  const b = Buffer.from(input)
  if (b.length < 36 || b.subarray(0, 4).toString() !== 'GYU\x1a') throw Error('GYU signature')
  const flags = b.readUInt16LE(4),
    codec = b.readUInt16LE(6),
    key = b.readUInt32LE(8),
    bpp = b.readUInt32LE(12),
    w = b.readUInt32LE(16),
    h = b.readUInt32LE(20),
    size = b.readUInt32LE(24),
    alphaSize = b.readUInt32LE(28),
    colors = b.readUInt32LE(32),
    stride = (((w * bpp) / 8 + 3) | 0) & ~3,
    at = 36 + colors * 4
  if (
    !w ||
    !h ||
    w * h > 32000000 ||
    ![8, 24, 32].includes(bpp) ||
    colors > 256 ||
    (bpp === 8 && !colors) ||
    at + size + alphaSize !== b.length
  )
    throw Error('GYU header bounds')
  if (!key) throw Error('GYU external key table required')
  const packed = Buffer.from(b.subarray(at, at + size))
  if (key !== 0xffffffff) {
    const rand = exhibitKey(key).map((v) => (v ^ key) >>> 0)
    for (let n = 0; n < 20; n += 2) {
      const a = rand[n] % packed.length,
        c = rand[n + 1] % packed.length
      ;[packed[a], packed[c]] = [packed[c], packed[a]]
    }
  }
  const pixels =
    codec === 0x100 ? packed : codec === 0x800 ? gyuUnpack(packed, stride * h) : lzssDecode(packed, stride * h)
  if (pixels.length !== stride * h) throw Error('GYU color output length')
  const as = (w + 3) & ~3,
    a = alphaSize ? (alphaSize === as * h ? b.subarray(at + size) : lzssDecode(b.subarray(at + size), as * h)) : null
  if (a && a.length !== as * h) throw Error('GYU alpha output length')
  const out = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let p = y * stride + x * (bpp / 8)
      if (bpp === 8) p = 36 + pixels[p] * 4
      const src = bpp === 8 ? b : pixels,
        q = ((h - 1 - y) * w + x) * 4
      out[q] = src[p + 2]
      out[q + 1] = src[p + 1]
      out[q + 2] = src[p]
      const alpha = a ? a[y * as + x] : 255
      out[q + 3] =
        paletteZeroTransparent && bpp === 8 && pixels[y * stride + x] === 0
          ? 0
          : a && flags !== 3
            ? alpha >= 16
              ? 255
              : alpha * 16
            : alpha
    }
  return encodePng(w, h, 4, out)
}
