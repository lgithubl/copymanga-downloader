// Read-only native VN containers. No executables or network access.
import { readNeko1Index, neko1Payload } from './nekopack1.mjs'
import { open } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
const sjis = new TextDecoder('shift-jis'),
  MAX_INDEX = 64 * 1024 * 1024,
  MAX_BODY = 256 * 1024 * 1024
export const nativePath = (n) => String(n).replace(/\\/g, '/').replace(/\0+$/, '')
const safe = (n) => {
  n = nativePath(n)
  if (!n || n.startsWith('/') || n.split('/').some((p) => p === '..' || p === '.') || /[:\x00-\x1f]/.test(n))
    throw Error('Unsafe archive name')
  return n
}
async function range(f, p, n) {
  if (!Number.isSafeInteger(p) || !Number.isSafeInteger(n) || p < 0 || n < 0 || n > MAX_BODY)
    throw Error('Invalid archive range')
  const b = Buffer.alloc(n)
  let i = 0
  while (i < n) {
    const r = await f.read(b, i, n - i, p + i)
    if (!r.bytesRead) throw Error('Truncated native archive')
    i += r.bytesRead
  }
  return b
}
export async function readNativeIndex(file, format) {
  if (format === 'nekopack1') return readNeko1Index(file)
  const f = await open(file, 'r')
  try {
    const { size } = await f.stat(),
      h = await range(f, 0, Math.min(size, 32))
    let entries = []
    const add = (name, offset, n, extra = {}) => {
      if (!Number.isSafeInteger(offset) || offset < 0 || n < 0 || offset + n > size)
        throw Error(`Native archive entry outside file: ${name}`)
      entries.push({ name: safe(name), offset, size: n, ...extra })
    }
    if (format === 'nekopack') {
      if (h.toString('ascii', 0, 10) !== 'NEKOPACK4A') throw Error('Only NEKOPACK4A supported')
      const n = h.readUInt32LE(10)
      if (n > MAX_INDEX || n + 14 > size) throw Error('Bad NEKOPACK index')
      const b = await range(f, 14, n)
      let p = 0
      while (p + 4 <= b.length) {
        const len = b.readUInt32LE(p)
        p += 4
        if (!len) break
        if (len > 1024 || p + len + 8 > b.length) throw Error('Bad NEKOPACK filename')
        const nb = b.subarray(p, p + len)
        p += len
        let key = 0
        for (const x of nb) key = (key + (x < 128 ? x : x - 256)) | 0
        const off = (b.readUInt32LE(p) ^ key) >>> 0,
          sz = (b.readUInt32LE(p + 4) ^ key) >>> 0
        p += 8
        add(sjis.decode(nb).replace(/\0+$/, ''), off, sz, { compression: 'neko' })
      }
    } else if (format === 'ypf') {
      if (h.toString('ascii', 0, 4) !== 'YPF\0') throw Error('Not YPF')
      const version = h.readUInt32LE(4),
        count = h.readUInt32LE(8),
        len = h.readUInt32LE(12)
      if (version < 300 || version > 500) throw Error(`YPF version ${version} not yet verified`)
      if (len > MAX_INDEX || len > size || count > 500000) throw Error('Bad YPF index')
      const b = await range(f, 0, Math.min(size, len + 32))
      const swap = Array.from({ length: 256 }, (_, i) => i)
      const swaps = [
        version === 500 ? [3, 10] : [3, 72],
        version === 500 ? [17, 24] : [17, 25],
        version === 500 ? [20, 46] : [46, 50],
        [6, 53],
        [9, 11],
        [12, 16],
        [13, 19],
        [21, 27],
        [28, 30],
        [32, 35],
        [38, 41],
        [44, 47],
      ]
      for (const [a, c] of swaps.filter(([a]) => version >= 0x196 || ![3, 17, 6, 12, 28].includes(a)))
        [swap[a], swap[c]] = [swap[c], swap[a]]
      let p = 32,
        nameKey = null
      for (let i = 0; i < count; i++) {
        if (p + 5 > b.length) throw Error('Truncated YPF name')
        const n = swap[b[p + 4] ^ 255]
        p += 5
        const width = version >= 0x1d9 ? 22 : 18
        if (p + n + width > b.length) throw Error('Truncated YPF entry')
        const type = b[p + n],
          expectedExt =
            version === 500
              ? ['ybn', 'bmp', 'png', 'jpg', 'gif', 'wav', 'ogg', 'psd', 'ycg', 'psb', 'webp'][type]
              : null
        if (version === 500 && !expectedExt) throw Error('YPF 500 unknown resource type: ' + type)
        if (nameKey === null) {
          const suffix = expectedExt ? expectedExt.length + 1 : 4
          nameKey = n >= suffix ? b[p + n - suffix] ^ 46 : 255
        }
        const name = sjis.decode(Uint8Array.from(b.subarray(p, p + n), (x) => x ^ nameKey))
        if (expectedExt && !name.toLowerCase().endsWith('.' + expectedExt) && !(type === 8 && /\.png$/i.test(name)) && !(type===0 && /\.txt$/i.test(name)))
          throw Error('YPF 500 name/type validation failed: ' + name + ' (' + expectedExt + ')')
        p += n
        const packed = b[p + 1],
          unpacked = b.readUInt32LE(p + 2),
          sz = b.readUInt32LE(p + 6),
          off = b.readUInt32LE(p + 10)
        p += width
        if (version === 500 && (packed > 1 || off < len)) throw Error('YPF 500 descriptor validation failed')
        add(name, off, sz, { compression: packed ? 'zlib' : 'none', unpacked })
      }
      if (version === 500 && p !== len) throw Error('YPF 500 index end mismatch')
    } else if (format === 'bsa') {
      if (h.toString('ascii', 0, 6) !== 'BSArc\0' || h.readUInt16LE(8) !== 3) throw Error('Only BSArc v3 supported')
      const count = h.readUInt16LE(10),
        off = h.readUInt32LE(12)
      if (size - off > MAX_INDEX || off + count * 12 > size) throw Error('Bad BSA index')
      const b = await range(f, off, size - off),
        dirs = []
      for (let i = 0; i < count; i++) {
        const no = b.readUInt32LE(i * 12) + count * 12
        if (no >= b.length) throw Error('BSA name offset outside index')
        const end = b.indexOf(0, no)
        if (end < 0) throw Error('BSA name unterminated')
        const name = sjis.decode(b.subarray(no, end))
        if (name[0] === '>') {
          dirs.push(safe(name.slice(1)))
          continue
        }
        if (name[0] === '<') {
          dirs.pop()
          continue
        }
        add([...dirs, name].join('/'), b.readUInt32LE(i * 12 + 4), b.readUInt32LE(i * 12 + 8))
      }
    } else throw Error(`Unknown native container ${format}`)
    return { size, entries }
  } finally {
    await f.close()
  }
}
export function decodeNativePayload(b, entry) {
  if (entry.compression === 'neko1') return neko1Payload(b)
  if (entry.compression === 'neko') {
    const raw = Buffer.from(b)
    let key = (raw.length / 8 + 0x22) | 0
    for (let i = 0; i < 4 && i < raw.length; i++) {
      raw[i] ^= key & 255
      key <<= 3
    }
    const expected = raw.readUInt32LE(raw.length - 4)
    if (expected > MAX_BODY) throw Error('Neko inflated size exceeds cap')
    const out = inflateSync(raw.subarray(0, -4), { maxOutputLength: MAX_BODY })
    if (out.length !== expected) throw Error('Neko inflated length mismatch')
    return out
  }
  if (entry.compression === 'zlib') {
    if (entry.unpacked > MAX_BODY) throw Error('YPF inflated size exceeds cap')
    const out = inflateSync(b, { maxOutputLength: MAX_BODY })
    if (out.length !== entry.unpacked) throw Error('YPF inflated length mismatch')
    return out
  }
  return b
}
export async function readNativeEntry(file, entry) {
  const f = await open(file, 'r')
  try {
    return decodeNativePayload(await range(f, entry.offset, entry.size), entry)
  } finally {
    await f.close()
  }
}
