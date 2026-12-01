import { encodePng } from './bgi.mjs'
export function nekoBitmapPng(b, alpha = null) {
  if (b.length < 54 || b.toString('ascii', 0, 2) !== 'BM') throw Error('Not BMP')
  const offset = b.readUInt32LE(10),
    w = b.readInt32LE(18),
    rawH = b.readInt32LE(22),
    h = Math.abs(rawH),
    bpp = b.readUInt16LE(28),
    compression = b.readUInt32LE(30)
  if (w <= 0 || !h || w * h > 32 * 1024 * 1024 || ![24, 32].includes(bpp) || compression !== 0)
    throw Error('Unsupported Neko BMP layout')
  const stride = Math.ceil((w * bpp) / 32) * 4
  if (offset + stride * h > b.length) throw Error('BMP pixels truncated')
  let as = 0
  if (alpha) {
    as = alpha.length === w * h ? w : Math.ceil(w / 4) * 4
    if (alpha.length !== as * h) throw Error('ALP dimensions do not match BMP')
  }
  const rgba = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sy = rawH > 0 ? h - 1 - y : y,
        s = offset + sy * stride + x * (bpp / 8),
        d = (y * w + x) * 4
      rgba[d] = b[s + 2]
      rgba[d + 1] = b[s + 1]
      rgba[d + 2] = b[s]
      rgba[d + 3] = alpha ? alpha[y * as + x] : 255
    }
  return encodePng(w, h, 4, rgba)
}
