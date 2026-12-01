// Artemis stores trimmed sprite origins (and optional animation cells) in PNG comments.
// Read chunk headers by seeking: metadata lookup must never inflate/read every portrait.
import { open } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
export async function readArtemisPngInfo(hit) {
  const f = await open(hit.file, 'r')
  const key = hit.key
  async function read(at, n) {
    if (at < 0 || at + n > hit.size) throw Error('Artemis PNG chunk outside entry')
    const b = Buffer.alloc(n)
    const r = await f.read(b, 0, n, hit.offset + at)
    if (r.bytesRead !== n) throw Error('Artemis PNG truncated')
    if (key) for (let i = 0; i < n; i++) b[i] ^= key[(at + i) % key.length]
    return b
  }
  try {
    const h = await read(0, 24)
    if (h.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw Error('Artemis portrait is not PNG')
    const info = { width: h.readUInt32BE(16), height: h.readUInt32BE(20), x: 0, y: 0 }
    let p = 8,
      comment = ''
    for (let chunks = 0; p + 12 <= hit.size && chunks < 10000; chunks++) {
      const h = await read(p, 8),
        n = h.readUInt32BE(0),
        type = h.toString('ascii', 4, 8)
      if (p + 12 + n > hit.size) throw Error('Artemis PNG invalid chunk size')
      if (['tEXt', 'zTXt', 'iTXt'].includes(type) && n <= 65536) {
        let b = await read(p + 8, n)
        if (type === 'zTXt') {
          const z = b.indexOf(0)
          if (z >= 0 && b[z + 1] === 0)
            b = Buffer.concat([b.subarray(0, z + 1), inflateSync(b.subarray(z + 2), { maxOutputLength: 65536 })])
        }
        const text = b.toString('utf8')
        const m = /(?:^|\0)pos,(-?\d+),(-?\d+)(?:,(\d+),(\d+),(\d+)(?:,([a-z]+))?)?/i.exec(text)
        if (m) {
          comment = m[0]
          info.x = Number(m[1])
          info.y = Number(m[2])
          if (m[5])
            info.animation = { width: Number(m[3]), height: Number(m[4]), frames: Number(m[5]), mode: m[6] || 'ani' }
        }
      }
      p += n + 12
      if (type === 'IEND') break
    }
    info.hasPosition = Boolean(comment)
    return info
  } finally {
    await f.close()
  }
}
