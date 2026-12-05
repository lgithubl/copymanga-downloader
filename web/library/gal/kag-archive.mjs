import { openHxv4Archive } from './krkr-hxv4.mjs'
import { adler32 } from './krkr-hxv4.mjs'
import { open } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'

export function kagHashFilter(buffer, entry) {
  if (!(entry.flags & 0x80000000)) return buffer
  let hash = entry.adler & 0x7fffffff
  hash = ((hash << 31) | hash) >>> 0
  const key = Buffer.alloc(31)
  for (let i = 0; i < 31; i++) {
    key[i] = hash & 255
    hash = (((hash & 0xfffffffe) << 23) | (hash >>> 8)) >>> 0
  }
  const out = Buffer.from(buffer)
  for (let i = 0; i < out.length; i++) out[i] ^= key[i % 31]
  return out
}
export async function kagArchive(file, { encryption = 'neko-hash' } = {}) {
  if (!['none', 'neko-hash'].includes(encryption)) throw Error('Unsupported KAG XP3 filter: ' + encryption)
  return openHxv4Archive(file, null, {
    allowPlain: true,
    plainFilter: encryption === 'neko-hash' ? kagHashFilter : null,
  })
}
export async function readKagEntry(file, entry, { encryption = 'neko-hash' } = {}) {
  const f = await open(file, 'r')
  try {
    const parts = []
    let total = 0
    for (const segment of entry.segments) {
      if ((total += segment.originalSize) > 256 * 1024 * 1024 || segment.archiveSize > 256 * 1024 * 1024)
        throw Error('KAG entry size limit')
      const b = Buffer.alloc(segment.archiveSize)
      if ((await f.read(b, 0, b.length, segment.offset)).bytesRead !== b.length) throw Error('KAG segment truncated')
      const raw =
        (segment.flags & 7) === 1
          ? inflateSync(b, { maxOutputLength: 256 * 1024 * 1024 })
          : (segment.flags & 7) === 0
            ? b
            : null
      if (!raw || raw.length !== segment.originalSize) throw Error('KAG segment length/codec')
      parts.push(raw)
    }
    let data = Buffer.concat(parts)
    if (encryption === 'neko-hash') data = kagHashFilter(data, entry)
    else if (encryption !== 'none') throw Error('KAG filter unsupported')
    if (data.length !== entry.originalSize || (entry.adler !== null && adler32(data) !== entry.adler))
      throw Error('KAG entry checksum: ' + entry.name)
    return data
  } finally {
    await f.close()
  }
}
