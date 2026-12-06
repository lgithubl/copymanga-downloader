// RPM/Ciel archives: bounded, read-only resource access. GARbro RPM format reference (MIT).
import { stat } from 'node:fs/promises'
import { softpalRead } from './softpal-assets.mjs'
import { lzssDecode } from './tomoe.mjs'
import { encodePng } from './bgi.mjs'
const MAX = 128 * 1024 * 1024
export async function cielIndex(file, { encoding = 'shift_jis', keys = ['FaultSA', 'while', 'inst'] } = {}) {
  const length = (await stat(file)).size,
    head = await softpalRead(file, 0, 8)
  const count = head.readUInt32LE(0),
    packed = head.readUInt32LE(4)
  if (!count || count > 100000 || packed > 1) throw Error('Ciel RPM header invalid: ' + file)
  for (const width of [32, 24]) {
    const end = 8 + count * (width + 12)
    if (end > length) continue
    const bytes = await softpalRead(file, 8, end - 8)
    for (const keyword of keys) {
      const key = Buffer.from(keyword, 'ascii')
      if (!key.length || key.length > 128) throw Error('Ciel RPM index key bounds')
      const table = Buffer.from(bytes)
      for (let i = 0; i < table.length; i++) table[i] = (bytes[i] + key[i % key.length]) & 255
      if (table.readUInt32LE(width + 8) !== end) continue
      const entries = [],
        decoder = new TextDecoder(encoding, { fatal: true })
      for (let i = 0; i < count; i++) {
        const at = i * (width + 12),
          name = decoder.decode(table.subarray(at, at + width)).split('\0')[0]
        const originalSize = table.readUInt32LE(at + width),
          size = table.readUInt32LE(at + width + 4),
          offset = table.readUInt32LE(at + width + 8)
        if (
          !name ||
          /[\\/\0]/.test(name) ||
          name === '..' ||
          offset < end ||
          offset + size > length ||
          originalSize > MAX ||
          (packed && size && !originalSize)
        )
          throw Error('Ciel RPM entry invalid: ' + name)
        entries.push({ file, name, size, offset, originalSize, packed: !!packed })
      }
      return entries
    }
  }
  throw Error('Ciel RPM index key/layout unsupported: ' + file)
}
export async function cielRead(e) {
  if (!e.size) return Buffer.alloc(0)
  const bytes = await softpalRead(e.file, e.offset, e.size)
  if (!e.packed) return bytes
  const out = lzssDecode(bytes, e.originalSize)
  if (out.length !== e.originalSize) throw Error('Ciel LZSS truncated: ' + e.name)
  return out
}
export function cielBitmapInfo(b) {
  if (b.length < 54 || b.toString('ascii', 0, 2) !== 'BM') throw Error('Ciel BMP signature')
  const width = b.readInt32LE(18),
    signedHeight = b.readInt32LE(22),
    height = Math.abs(signedHeight),
    bits = b.readUInt16LE(28),
    compression = b.readUInt32LE(30),
    offset = b.readUInt32LE(10)
  if (width < 1 || !height || width * height * 4 > MAX || ![24, 32].includes(bits) || compression !== 0 || offset < 54)
    throw Error('Ciel BMP layout unsupported')
  return { width, height, bits, offset, bottomUp: signedHeight > 0 }
}
export function cielBitmapPng(b, { colorKey = null } = {}) {
  const m = cielBitmapInfo(b),
    bytes = m.bits / 8,
    stride = (m.width * bytes + 3) & ~3
  if (m.offset + stride * m.height > b.length) throw Error('Ciel BMP pixels truncated')
  const rgba = Buffer.alloc(m.width * m.height * 4)
  for (let y = 0; y < m.height; y++)
    for (let x = 0; x < m.width; x++) {
      const p = m.offset + (m.bottomUp ? m.height - 1 - y : y) * stride + x * bytes,
        q = (y * m.width + x) * 4
      rgba[q] = b[p + 2]
      rgba[q + 1] = b[p + 1]
      rgba[q + 2] = b[p]
      rgba[q + 3] =
        colorKey !== null && ((b[p + 2] << 16) | (b[p + 1] << 8) | b[p]) === colorKey ? 0 : bytes === 4 ? b[p + 3] : 255
    }
  return encodePng(m.width, m.height, 4, rgba)
}
// Native ANI has forty 28-byte frame records followed by a fixed filename/footer.
// Frame delays are ticks; use a configurable 60 Hz playback clock.
export function cielAnimation(b, fps = 60) {
  if (b.length !== 1392 || !Number.isFinite(fps) || fps < 1 || fps > 240)
    throw Error('Ciel ANI layout/rate unsupported')
  const frames = []
  for (let at = 0; at < 1120; at += 28) {
    const v = Array.from({ length: 7 }, (_, n) => b.readInt32LE(at + n * 4))
    if (v.every((n) => n === 0)) continue
    if (v.slice(0, 6).every((n) => n === 0) && v[6] > 0) {
      frames.push({ placement: { alpha: 0 }, seconds: v[6] / fps })
      continue
    }
    if (v[0] < 0 || v[1] < 0 || v[2] < 1 || v[3] < 1 || v[4] !== 0 || v[5] !== 0 || v[6] < 1)
      throw Error('Ciel ANI frame unsupported')
    frames.push({ placement: { crop: v.slice(0, 4), alpha: 1 }, seconds: v[6] / fps })
  }
  if (!frames.length) throw Error('Ciel ANI frames absent')
  const nameBytes = b.subarray(1129, 1392),
    end = nameBytes.indexOf(0),
    texture = new TextDecoder('shift_jis', { fatal: true }).decode(
      nameBytes.subarray(0, end < 0 ? nameBytes.length : end),
    )
  if (!/^[^/\\\0]+\.bmp$/i.test(texture)) throw Error('Ciel ANI texture name unsupported')
  return { frames, texture }
}
export function cielMovie(b) {
  if (b.length < 54 || b.toString('ascii', 0, 2) !== 'BM') throw Error('Ciel movie wrapper absent')
  const prefix = b.readUInt32LE(2)
  if (prefix < 54 || prefix > 1024 * 1024 || b.length < prefix * 2) throw Error('Ciel movie wrapper bounds')
  const avi = Buffer.concat([b.subarray(b.length - prefix), b.subarray(prefix, b.length - prefix)])
  if (
    avi.toString('ascii', 0, 4) !== 'RIFF' ||
    avi.toString('ascii', 8, 12) !== 'AVI ' ||
    avi.readUInt32LE(4) + 8 !== avi.length
  )
    throw Error('Ciel movie RIFF reconstruction invalid')
  return avi
}
