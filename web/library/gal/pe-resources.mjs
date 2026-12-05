// Bounded read-only PE resource access; never loads or executes native code.
import { open } from 'node:fs/promises'
export async function peResources(file, type, id, { fileOffset = 0 } = {}) {
  if (!Number.isSafeInteger(fileOffset) || fileOffset < 0) throw Error('PE file offset bounds')
  const f = await open(file, 'r')
  try {
    const size = (await f.stat()).size - fileOffset,
      read = async (at, n) => {
        if (at < 0 || n < 0 || at + n > size || n > 48 * 1024 * 1024) throw Error('PE resource read bounds')
        const b = Buffer.alloc(n)
        let q = 0
        while (q < n) {
          const r = await f.read(b, q, n - q, fileOffset + at + q)
          if (!r.bytesRead) throw Error('PE resource truncated')
          q += r.bytesRead
        }
        return b
      },
      dos = await read(0, 64)
    if (dos.readUInt16LE() !== 0x5a4d) throw Error('PE DOS signature')
    const pe = dos.readUInt32LE(60),
      h = await read(pe, 24)
    if (h.readUInt32LE() !== 0x4550) throw Error('PE signature')
    const n = h.readUInt16LE(6),
      opt = await read(pe + 24, h.readUInt16LE(20))
    if (n > 96) throw Error('PE section count')
    const magic = opt.readUInt16LE(),
      dir = (magic === 0x20b ? 112 : magic === 0x10b ? 96 : -1000) + 16
    if (dir < 0 || dir + 8 > opt.length) throw Error('PE optional header')
    const rva = opt.readUInt32LE(dir),
      table = await read(pe + 24 + opt.length, n * 40)
    let sec
    for (let i = 0; i < n; i++) {
      const p = i * 40,
        va = table.readUInt32LE(p + 12),
        raw = table.readUInt32LE(p + 16)
      if (rva >= va && rva < va + raw) sec = { va, raw, at: table.readUInt32LE(p + 20) }
    }
    if (!sec) throw Error('PE resource section absent')
    const b = await read(sec.at, sec.raw),
      base = rva - sec.va,
      entries = (o) => {
        if (o < 0 || o + 16 > b.length) throw Error('PE directory bounds')
        const count = b.readUInt16LE(o + 12) + b.readUInt16LE(o + 14)
        if (count > 10000 || o + 16 + count * 8 > b.length) throw Error('PE directory count')
        return Array.from({ length: count }, (_, i) => ({
          id: b.readUInt32LE(o + 16 + i * 8),
          ptr: b.readUInt32LE(o + 20 + i * 8),
        }))
      },
      child = (e) => {
        if (!(e.ptr & 0x80000000)) throw Error('PE resource expected directory')
        return entries(base + (e.ptr & 0x7fffffff))
      },
      resourceName = (e) => {
        if (!(e.id & 0x80000000)) return e.id
        const at = base + (e.id & 0x7fffffff)
        if (at < 0 || at + 2 > b.length) throw Error('PE resource name bounds')
        const n = b.readUInt16LE(at)
        if (at + 2 + n * 2 > b.length) throw Error('PE resource name truncated')
        return b.toString('utf16le', at + 2, at + 2 + n * 2)
      },
      matches = (e, wanted) => resourceName(e) === wanted,
      types = entries(base),
      t = types.find((e) => matches(e, type))
    if (!t) return []
    const items = child(t).filter((e) => id === null || matches(e, id)),
      out = []
    for (const item of items)
      for (const leaf of child(item)) {
        if (leaf.ptr & 0x80000000) throw Error('PE resource depth')
        const p = base + leaf.ptr
        if (p < 0 || p + 16 > b.length) throw Error('PE leaf bounds')
        const payloadRva = b.readUInt32LE(p),
          n = b.readUInt32LE(p + 4)
        let bytes
        if (payloadRva >= sec.va && payloadRva + n <= sec.va + sec.raw)
          bytes = b.subarray(payloadRva - sec.va, payloadRva - sec.va + n)
        else {
          let payloadAt = null
          for (let i = 0; i < table.length; i += 40) {
            const va = table.readUInt32LE(i + 12),
              raw = table.readUInt32LE(i + 16)
            if (payloadRva >= va && payloadRva + n <= va + raw) payloadAt = table.readUInt32LE(i + 20) + payloadRva - va
          }
          if (payloadAt === null) throw Error('PE payload bounds')
          bytes = await read(payloadAt, n)
        }
        out.push({ language: leaf.id, bytes, ...(id === null ? { name: resourceName(item) } : {}) })
      }
    return out
  } finally {
    await f.close()
  }
}
