// Read ECMA-335 user-string literals as data. Does not load/execute CLR code.
export function managedUserStrings(data) {
  const bounds = (p, n) => {
    if (!Number.isSafeInteger(p) || p < 0 || p + n > data.length) throw Error('Managed literal metadata bounds')
  }
  bounds(0, 64)
  if (data.toString('ascii', 0, 2) !== 'MZ') throw Error('Managed literal source is not PE')
  const pe = data.readUInt32LE(60)
  bounds(pe, 24)
  if (data.readUInt32LE(pe) !== 0x4550) throw Error('Managed literal PE signature')
  const count = data.readUInt16LE(pe + 6),
    optionalBytes = data.readUInt16LE(pe + 20),
    optional = pe + 24
  bounds(optional, optionalBytes)
  const magic = data.readUInt16LE(optional),
    directories = optional + (magic === 0x10b ? 96 : magic === 0x20b ? 112 : -1)
  if (![0x10b, 0x20b].includes(magic) || directories + 120 > optional + optionalBytes || count > 128)
    throw Error('Managed literal PE layout')
  const sections = optional + optionalBytes
  bounds(sections, count * 40)
  const offset = (rva) => {
    for (let i = 0; i < count; i++) {
      const p = sections + i * 40,
        va = data.readUInt32LE(p + 12),
        size = data.readUInt32LE(p + 16)
      if (rva >= va && rva - va < size) {
        const pos = data.readUInt32LE(p + 20) + rva - va
        bounds(pos, 1)
        return pos
      }
    }
    throw Error('Managed literal RVA outside sections')
  }
  const cli = offset(data.readUInt32LE(directories + 14 * 8))
  bounds(cli, 16)
  const meta = offset(data.readUInt32LE(cli + 8)),
    metaSize = data.readUInt32LE(cli + 12)
  bounds(meta, metaSize)
  if (data.toString('ascii', meta, meta + 4) !== 'BSJB') throw Error('Managed literal metadata signature')
  bounds(meta, 16)
  let p = meta + 16 + data.readUInt32LE(meta + 12)
  p = (p + 3) & ~3
  bounds(p, 4)
  const streams = data.readUInt16LE(p + 2)
  p += 4
  if (streams > 32) throw Error('Managed literal stream count')
  let start = -1,
    end = -1
  for (let i = 0; i < streams; i++) {
    bounds(p, 9)
    const off = data.readUInt32LE(p),
      size = data.readUInt32LE(p + 4)
    let n = p + 8
    while (n < Math.min(data.length, p + 40) && data[n]) n++
    if (n >= p + 40 || n >= data.length) throw Error('Managed literal stream name')
    if (off + size > metaSize) throw Error('Managed literal stream outside metadata')
    if (data.toString('ascii', p + 8, n) === '#US') {
      start = meta + off
      end = start + size
    }
    p = (n + 4) & ~3
  }
  if (start < 0) return []
  const out = new Set()
  p = start + 1
  while (p < end) {
    const first = data[p++]
    let size
    if (!(first & 128)) size = first
    else if ((first & 192) === 128) {
      bounds(p, 1)
      size = ((first & 63) << 8) | data[p++]
    } else if ((first & 224) === 192) {
      bounds(p, 3)
      size = (first & 31) * 0x1000000 + (data[p] << 16) + (data[p + 1] << 8) + data[p + 2]
      p += 3
    } else throw Error('Managed literal length prefix')
    if (p + size > end) throw Error('Managed literal truncated')
    if (size && (size - 1) % 2) throw Error('Managed literal UTF16 alignment')
    if (size) out.add(data.toString('utf16le', p, p + size - 1))
    p += size
    if (out.size > 100000) throw Error('Managed literal count bound')
  }
  return [...out]
}
