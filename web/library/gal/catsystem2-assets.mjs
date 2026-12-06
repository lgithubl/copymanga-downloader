// Native CatSystem2 KIF archives and CatScene records. Original packages remain read-only.
import { open } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import { NativeBlowfish, kifRand, kifPasswordKey } from './catsystem2-crypto.mjs'
import { peResources } from './pe-resources.mjs'
const MAX = 64 * 1024 * 1024
export async function kifRead(file, offset, size) {
  const f = await open(file, 'r')
  try {
    if (
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(size) ||
      offset < 0 ||
      size < 0 ||
      size > MAX ||
      offset + size > (await f.stat()).size
    )
      throw Error('CatSystem2 resource range bounds')
    const b = Buffer.alloc(size)
    let q = 0
    while (q < size) {
      const r = await f.read(b, q, size - q, offset + q)
      if (!r.bytesRead) throw Error('CatSystem2 resource truncated')
      q += r.bytesRead
    }
    return b
  } finally {
    await f.close()
  }
}
export async function kifExeKey(file) {
  const codes = await peResources(file, 'V_CODE2', 'DATA')
  if (!codes.length) return null
  const keys = await peResources(file, 'KEY_CODE', 'KEY'),
    key = keys[0] ? Buffer.from(keys[0].bytes) : Buffer.from('windmill')
  if (keys[0]) for (let i = 0; i < key.length; i++) key[i] ^= 0xcd
  const plain = new NativeBlowfish(key).decrypt(codes[0].bytes),
    end = plain.indexOf(0)
  return kifPasswordKey(end < 0 ? plain : plain.subarray(0, end))
}
export async function kifIndex(file, key, encoding = 'shift_jis') {
  const f = await open(file, 'r')
  let size
  try {
    size = (await f.stat()).size
  } finally {
    await f.close()
  }
  const head = await kifRead(file, 0, 8)
  if (head.toString('latin1', 0, 4) !== 'KIF\0') throw Error('CatSystem2 KIF signature: ' + file)
  const count = head.readUInt32LE(4)
  if (!count || count > 200000 || 8 + count * 72 > Math.min(MAX, size))
    throw Error('CatSystem2 KIF directory bounds')
  const b = await kifRead(file, 0, 8 + count * 72),
    encrypted = b.toString('latin1', 8, 20) === '__key__.dat\0',
    decoder = new TextDecoder(encoding, { fatal: true }),
    rows = []
  let cipher = null
  if (encrypted) {
    if (!Number.isInteger(key)) throw Error('CatSystem2 archive key missing')
    const k = Buffer.alloc(4)
    k.writeUInt32LE(kifRand(b.readUInt32LE(76)))
    cipher = new NativeBlowfish(k)
  }
  const alphabet = 'zyxwvutsrqponmlkjihgfedcbaZYXWVUTSRQPONMLKJIHGFEDCBA'
  const random = new Map()
  for (let i = encrypted ? 1 : 0; i < count; i++) {
    const p = 8 + i * 72,
      name = Buffer.from(b.subarray(p, p + 64))
    let offset = b.readUInt32LE(p + 64),
      bytes = b.readUInt32LE(p + 68)
    if (cipher) {
      ;[offset, bytes] = cipher.pair((offset + i) >>> 0, bytes)
      const seed = (key + i) >>> 0
      if (!random.has(seed)) random.set(seed, kifRand(seed))
      const v = random.get(seed)
      let k = ((v >>> 24) + ((v >>> 16) & 255) + ((v >>> 8) & 255) + (v & 255)) & 255
      for (let n = 0; n < 64 && name[n]; n++, k++) {
        const j = alphabet.indexOf(String.fromCharCode(name[n]))
        if (j >= 0) name[n] = alphabet.charCodeAt(51 - ((j - (k % 52) + 52) % 52))
      }
    }
    const end = name.indexOf(0),
      text = decoder.decode(end < 0 ? name : name.subarray(0, end))
    if (
      !text ||
      /[\x00-\x1f\\/]/.test(text) ||
      text === '..' ||
      offset < 8 + count * 72 ||
      offset + bytes > size
    )
      throw Error('CatSystem2 decrypted entry invalid: ' + file + ' #' + i)
    rows.push({ name: text, file, offset, size: bytes, cipher })
  }
  return rows
}
export async function kifEntry(e) {
  const b = await kifRead(e.file, e.offset, e.size)
  return e.cipher ? e.cipher.decrypt(b) : b
}
export function catSceneRecords(b, source = '', encoding = 'shift_jis') {
  if (
    b.length < 16 ||
    b.toString('latin1', 0, 8) !== 'CatScene' ||
    b.readUInt32LE(8) !== b.length - 16 ||
    b.readUInt32LE(12) > MAX
  )
    throw Error('CatSystem2 CatScene frame bounds: ' + source)
  const d = inflateSync(b.subarray(16), { maxOutputLength: MAX }),
    size = b.readUInt32LE(12)
  if (d.length !== size || size < 16 || d.readUInt32LE() + 16 !== size)
    throw Error('CatSystem2 CatScene decompressed size')
  const pages = d.readUInt32LE(4),
    table = d.readUInt32LE(8),
    start = d.readUInt32LE(12)
  if (pages > 200000 || pages * 8 !== table || start < table || (start - table) % 4 || start + 16 > size)
    throw Error('CatSystem2 CatScene table bounds')
  const rows = [],
    decoder = new TextDecoder(encoding, { fatal: true })
  for (let p = 16 + table; p < 16 + start; p += 4) {
    const q = 16 + start + d.readUInt32LE(p),
      end = d.indexOf(0, q)
    if (q < 16 + start || end < q + 2 || end - q > 1024 * 1024 || d[q] !== 1)
      throw Error('CatSystem2 CatScene record bounds: ' + source + ' @' + p)
    rows.push({ type: d[q + 1], text: decoder.decode(d.subarray(q + 2, end)), offset: q, source })
  }
  return rows
}
export function catFesText(b, encoding = 'shift_jis') {
  if (
    b.length < 16 ||
    b.toString('latin1', 0, 4) !== 'FES\0' ||
    b.readUInt32LE(4) !== b.length - 16 ||
    b.readUInt32LE(8) > MAX
  )
    throw Error('CatSystem2 FES frame bounds')
  const d = inflateSync(b.subarray(16), { maxOutputLength: MAX })
  if (d.length !== b.readUInt32LE(8)) throw Error('CatSystem2 FES decompressed size')
  return new TextDecoder(encoding, { fatal: true }).decode(d)
}
