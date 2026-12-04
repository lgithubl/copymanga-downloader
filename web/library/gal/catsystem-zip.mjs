// CatSystem Unity DAT archives: bounded ZIP directory reads and traditional ZIP
// encryption. Original files stay read-only; every payload checks size and CRC.
import { open } from 'node:fs/promises'
import { inflateRawSync } from 'node:zlib'
const MAX_INDEX = 32 * 1024 * 1024,
  MAX_ENTRY = 512 * 1024 * 1024
const table = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let n = 0; n < 8; n++) i = i & 1 ? (i >>> 1) ^ 0xedb88320 : i >>> 1
  return i >>> 0
})
const crcByte = (crc, byte) => (table[(crc ^ byte) & 255] ^ (crc >>> 8)) >>> 0
export function catCrc32(data) {
  let crc = 0xffffffff
  for (const byte of data) crc = crcByte(crc, byte)
  return (crc ^ 0xffffffff) >>> 0
}
async function range(handle, offset, size) {
  if (!Number.isSafeInteger(offset) || offset < 0 || size < 0 || size > MAX_ENTRY)
    throw Error('CatSystem ZIP range invalid')
  const data = Buffer.alloc(size)
  let n = 0
  while (n < size) {
    const r = await handle.read(data, n, size - n, offset + n)
    if (!r.bytesRead) throw Error('CatSystem ZIP range truncated')
    n += r.bytesRead
  }
  return data
}
export async function catArchiveIndex(file) {
  const handle = await open(file, 'r')
  try {
    const { size } = await handle.stat(),
      tail = await range(handle, Math.max(0, size - 65557), Math.min(size, 65557))
    let at = -1
    for (let p = tail.length - 22; p >= 0; p--)
      if (tail.readUInt32LE(p) === 0x06054b50 && p + 22 + tail.readUInt16LE(p + 20) === tail.length) {
        at = p
        break
      }
    if (at < 0) throw Error('CatSystem ZIP directory end missing')
    const count = tail.readUInt16LE(at + 10),
      length = tail.readUInt32LE(at + 12),
      offset = tail.readUInt32LE(at + 16)
    if (
      tail.readUInt32LE(at + 4) !== 0 ||
      tail.readUInt16LE(at + 8) !== count ||
      count === 65535 ||
      length > MAX_INDEX ||
      offset + length > size - 22
    )
      throw Error('CatSystem ZIP directory bounds or unsupported ZIP64')
    const data = await range(handle, offset, length),
      entries = [],
      seen = new Set()
    let p = 0
    for (let i = 0; i < count; i++) {
      if (p + 46 > data.length || data.readUInt32LE(p) !== 0x02014b50)
        throw Error('CatSystem ZIP directory record truncated')
      const flags = data.readUInt16LE(p + 8),
        method = data.readUInt16LE(p + 10),
        crc = data.readUInt32LE(p + 16),
        packed = data.readUInt32LE(p + 20),
        bytes = data.readUInt32LE(p + 24)
      const n = data.readUInt16LE(p + 28),
        x = data.readUInt16LE(p + 30),
        c = data.readUInt16LE(p + 32),
        local = data.readUInt32LE(p + 42)
      if (
        !n ||
        p + 46 + n + x + c > data.length ||
        local + 30 + packed > offset ||
        bytes > MAX_ENTRY ||
        packed > MAX_ENTRY ||
        ![0, 8].includes(method) ||
        flags & 0x40
      )
        throw Error('CatSystem ZIP entry bounds or unsupported encryption/compression')
      const rawName = data.subarray(p + 46, p + 46 + n)
      let name
      try {
        name = new TextDecoder('utf-8', { fatal: true }).decode(rawName)
      } catch (error) {
        if (flags & 2048) throw error
        name = new TextDecoder('shift_jis', { fatal: true }).decode(rawName)
      }
      name = name.replaceAll('\\', '/')
      if (
        /^(?:\/|[A-Za-z]:)/.test(name) ||
        name.split('/').includes('..') ||
        name.includes('\0') ||
        seen.has(name.toLowerCase())
      )
        throw Error('CatSystem ZIP unsafe or duplicate name')
      seen.add(name.toLowerCase())
      if (!name.endsWith('/'))
        entries.push({ file, name, flags, method, crc, packed, bytes, offset: local, directoryOffset: offset })
      p += 46 + n + x + c
    }
    if (p !== data.length) throw Error('CatSystem ZIP directory trailing bytes')
    return { file, size, entries }
  } finally {
    await handle.close()
  }
}
export function catZipDecrypt(data, password) {
  const keys = [0x12345678, 0x23456789, 0x34567890]
  const update = (byte) => {
    keys[0] = crcByte(keys[0], byte)
    keys[1] = (Math.imul((keys[1] + (keys[0] & 255)) >>> 0, 134775813) + 1) >>> 0
    keys[2] = crcByte(keys[2], keys[1] >>> 24)
  }
  for (const byte of Buffer.isBuffer(password) ? password : Buffer.from(password || '', 'utf8')) update(byte)
  const out = Buffer.alloc(data.length)
  for (let i = 0; i < data.length; i++) {
    const temp = keys[2] | 2,
      byte = data[i] ^ ((Math.imul(temp, temp ^ 1) >>> 8) & 255)
    out[i] = byte
    update(byte)
  }
  return out
}
export async function readCatEntry(entry, password) {
  const handle = await open(entry.file, 'r')
  try {
    const header = await range(handle, entry.offset, 30)
    if (
      header.readUInt32LE() !== 0x04034b50 ||
      header.readUInt16LE(6) !== entry.flags ||
      header.readUInt16LE(8) !== entry.method
    )
      throw Error('CatSystem ZIP local header mismatch: ' + entry.name)
    const start = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
    if (start + entry.packed > Math.min(entry.directoryOffset ?? Infinity, (await handle.stat()).size))
      throw Error('CatSystem ZIP payload outside source')
    let raw = await range(handle, start, entry.packed)
    if (entry.flags & 1) {
      if (raw.length < 12 || password == null) throw Error('CatSystem archive key missing')
      raw = catZipDecrypt(raw, password)
      const check = entry.flags & 8 ? header[11] : entry.crc >>> 24
      if (raw[11] !== check) throw Error('CatSystem archive key validation failed')
      raw = raw.subarray(12)
    }
    const data = entry.method === 8 ? inflateRawSync(raw, { maxOutputLength: entry.bytes + 1 }) : raw
    if (data.length !== entry.bytes || catCrc32(data) !== entry.crc)
      throw Error('CatSystem ZIP payload size/CRC mismatch: ' + entry.name)
    return data
  } finally {
    await handle.close()
  }
}
