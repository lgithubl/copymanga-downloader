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
    const h = await range(f, 0, 4)
    if (h.readUInt32LE() === 0x75b22630) return null // ASF movie, despite .fpk extension.
    const count = h.readUInt32LE() & 0x7fffffff
    if (!count || count > 200000) throw Error('FPK entry count')
    const encrypted = !!(h.readUInt32LE() & 0x80000000)
    let raw,
      base,
      stride = 36,
      nameSize = 24
    if (encrypted) {
      const tail = await range(f, size - 8, 8)
      base = tail.readUInt32LE(4)
      if (base < 4 || base + count * 36 > size - 8) throw Error('FPK index bounds')
      raw = await range(f, base, count * 36)
      for (let i = 0; i < raw.length; i++) raw[i] ^= tail[i % 4]
    } else {
      base = 4
      let valid = false
      for (const n of [16, 24]) {
        const strideCandidate = n + 8
        if (4 + count * strideCandidate > size) continue
        const candidate = await range(f, 4, count * strideCandidate)
        if (
          Array.from({ length: count }, (_, i) => i * strideCandidate).every(
            (p) =>
              candidate.readUInt32LE(p) >= 4 + count * strideCandidate &&
              candidate.readUInt32LE(p) + candidate.readUInt32LE(p + 4) <= size,
          )
        ) {
          raw = candidate
          stride = strideCandidate
          nameSize = n
          valid = true
          break
        }
      }
      if (!valid) throw Error('FPK unencrypted index bounds')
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
      if (
        !name ||
        name.startsWith('/') ||
        name.split('/').some((s) => s === '..') ||
        offset < 4 ||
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
