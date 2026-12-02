// SystemC FPK and ZLC2. Format references: GARbro ArcFPK.cs / ArcFPK2.cs
// (morkt, MIT); see THIRD_PARTY_NOTICES.md. Archives are indexed without reading media bodies.
import { open } from 'node:fs/promises'
import { encodePng } from './bgi.mjs'
const cp932 = new TextDecoder('shift_jis', { fatal: true })
async function range(f, offset, size) {
  if (
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(size) ||
    offset < 0 ||
    size < 0 ||
    size > 128 * 1024 * 1024
  )
    throw Error('FPK range bounds')
  const b = Buffer.alloc(size),
    r = await f.read(b, 0, size, offset)
  if (r.bytesRead !== size) throw Error('FPK truncated range')
  return b
}
export async function fpkIndex(file) {
  const f = await open(file, 'r')
  try {
    const size = (await f.stat()).size
    if (size < 8) return null
    const h = await range(f, 0, Math.min(32, size))
    if (h.readUInt32LE() === 0x75b22630) return null // ASF movie, despite .fpk extension.
    const v2 = h.subarray(0, 8).toString('ascii') === 'FPK 2.00'
    if (h.subarray(0, 4).toString('ascii') === 'FPK ' && !v2) throw Error('FPK version unsupported')
    if (v2 && h.length < 32) throw Error('FPK2 header truncated')
    const extendedNames = !v2 && ((h.readUInt32LE() & 0xe0000000) >>> 0) === 0xa0000000
    const count = v2 ? h.readUInt32LE(28) : h.readUInt32LE() & (extendedNames ? 0x1fffffff : 0x7fffffff)
    if (!count || count > 200000) throw Error('FPK entry count')
    const encrypted = !v2 && !!(h.readUInt32LE() & 0x80000000)
    let raw,
      base,
      stride = extendedNames ? 272 : 36,
      nameSize = extendedNames ? 260 : 24
    if (v2) {
      base = 32; stride = 32
      if (base + count * stride > size) throw Error('FPK2 index bounds')
      raw = await range(f, base, count * stride)
    } else if (encrypted) {
      const tail = await range(f, size - 8, 8)
      base = tail.readUInt32LE(4)
      if (base < 4 || base + count * stride > size - 8) throw Error('FPK index bounds')
      raw = await range(f, base, count * stride)
      for (let i = 0; i < raw.length; i++) raw[i] ^= tail[i % 4]
    } else {
      base = 4
      const candidates = []
      for (const n of [16, 24]) {
        const step = n + 8, end = 4 + count * step
        if (end > size) continue
        const candidate = await range(f, 4, count * step)
        let first = size, valid = true
        for (let i = 0; i < count; i++) {
          const offset = candidate.readUInt32LE(i * step), bytes = candidate.readUInt32LE(i * step + 4)
          if (offset < end || offset + bytes > size) { valid = false; break }
          first = Math.min(first, offset)
        }
        if (valid) candidates.push({ raw: candidate, stride: step, nameSize: n, gap: first - end })
      }
      // With a single entry both widths can pass placement checks. Prefer the
      // layout whose index ends at the actual data, retaining long filenames.
      candidates.sort((a, b) => a.gap - b.gap)
      if (!candidates.length) throw Error('FPK unencrypted index bounds')
      ;({ raw, stride, nameSize } = candidates[0])
    }
    const seen = new Set(),
      entries = []
    for (let i = 0; i < count; i++) {
      const p = i * stride,
        offset = raw.readUInt32LE(p),
        bytes = raw.readUInt32LE(p + 4),
        name = cp932
          .decode(
            raw
              .subarray(p + 8, p + 8 + nameSize)
              .subarray(
                0,
                raw.subarray(p + 8, p + 8 + nameSize).indexOf(0) < 0
                  ? nameSize
                  : raw.subarray(p + 8, p + 8 + nameSize).indexOf(0),
              ),
          )
          .replaceAll('\\', '/')
      if (v2 && name.startsWith('/')) continue // FPK2 directory marker, not a file.
      if (
        !name ||
        name.startsWith('/') ||
        name.split('/').some((s) => s === '..') ||
        offset < (v2 ? 32 + count * stride : 4) ||
        offset + bytes > size ||
        seen.has(name.toLowerCase())
      )
        throw Error('FPK invalid entry: ' + name)
      seen.add(name.toLowerCase())
      entries.push({ file, name, offset, size: bytes })
    }
    return entries
  } finally {
    await f.close()
  }
}
export function unpackZlc(input, { maxBytes = 128 * 1024 * 1024 } = {}) {
  let b = Buffer.from(input)
  for (let depth = 0; depth < 8; depth++) {
    if (b.subarray(0, 4).toString() !== 'ZLC2') return b
    if (b.length < 8) throw Error('ZLC2 truncated header')
    const size = b.readUInt32LE(4)
    if (!size || size > maxBytes) throw Error('ZLC2 output limit')
    const out = Buffer.alloc(size)
    let p = 8,
      q = 0
    while (q < size) {
      if (p >= b.length) throw Error('ZLC2 truncated control')
      const flags = b[p++]
      for (let bit = 7; bit >= 0 && q < size; bit--) {
        if (flags & (1 << bit)) {
          if (p + 2 > b.length) throw Error('ZLC2 truncated copy')
          const a = b[p++],
            c = b[p++],
            off = a | ((c & 240) << 4) || 4096,
            n = (c & 15) + 3
          if (off > q || q + n > size) throw Error('ZLC2 copy bounds')
          for (let j = 0; j < n; j++) {
            out[q] = out[q - off]
            q++
          }
        } else {
          if (p >= b.length) throw Error('ZLC2 truncated literal')
          out[q++] = b[p++]
        }
      }
    }
    b = out
  }
  throw Error('ZLC2 nesting limit')
}
export async function readFpkEntry(e) {
  const f = await open(e.file, 'r')
  try {
    return unpackZlc(await range(f, e.offset, e.size))
  } finally {
    await f.close()
  }
}
export function kgPng(b) {
  if (b.subarray(0, 4).toString() !== 'GCGK') throw Error('KG signature')
  const w = b.readUInt16LE(4),
    h = b.readUInt16LE(6),
    base = 12 + h * 4
  if (!w || !h || w * h > 32000000 || base > b.length) throw Error('KG dimensions')
  const pixels = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++) {
    let p = base + b.readUInt32LE(12 + y * 4),
      x = 0
    while (x < w) {
      if (p + 2 > b.length) throw Error('KG run truncated')
      const alpha = b[p++],
        n = b[p++] || 256
      if (x + n > w) throw Error('KG row overflow')
      if (alpha) {
        if (p + n * 3 > b.length) throw Error('KG pixels truncated')
        for (let i = 0; i < n; i++) {
          const q = (y * w + x + i) * 4
          pixels[q] = b[p++]
          pixels[q + 1] = b[p++]
          pixels[q + 2] = b[p++]
          pixels[q + 3] = alpha
        }
      }
      x += n
    }
  }
  return encodePng(w, h, 4, pixels)
}
