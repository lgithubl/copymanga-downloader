// ACV1 / NonColor. Archive names are CRC64(CP932); originals stay read-only.
import { open } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import { decodeTlg } from './tlg.mjs'
import { encodePng } from './bgi.mjs'

const mask = (1n << 64n) - 1n,
  poly = 0x42f0e1eba9ea3693n,
  cp932 = new TextDecoder('shift_jis', { fatal: true })
const table = Array.from({ length: 256 }, (_, i) => {
  let c = BigInt(i) << 56n
  for (let j = 0; j < 8; j++) c = ((c << 1n) ^ (c >> 63n ? poly : 0n)) & mask
  return c
})
export function ncCrc64(raw) {
  let c = mask
  for (const v of raw) c = (table[Number((c >> 56n) ^ BigInt(v)) & 255] ^ (c << 8n)) & mask
  return c ^ mask
}
let encodeTable
export function encodeCp932(text) {
  if (!encodeTable) {
    encodeTable = new Map()
    const add = (b) => {
      try {
        const s = cp932.decode(b)
        if ([...s].length === 1 && !encodeTable.has(s)) encodeTable.set(s, Buffer.from(b))
      } catch {}
    }
    for (let i = 0; i < 256; i++) add(Uint8Array.of(i))
    for (let a = 0x81; a <= 0xfc; a++)
      if (a <= 0x9f || a >= 0xe0) for (let b = 0x40; b <= 0xfc; b++) if (b !== 0x7f) add(Uint8Array.of(a, b))
  }
  return Buffer.concat(
    [...String(text)].map((c) => {
      const b = encodeTable.get(c)
      if (!b) throw Error('CP932 cannot encode ' + c)
      return b
    }),
  )
}
export const ncHash = (name) =>
  ncCrc64(encodeCp932(name.replaceAll('\\', '/')))
    .toString(16)
    .padStart(16, '0')
const limit = 256 * 1024 * 1024
async function range(file, offset, size) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(size) || offset < 0 || size < 0 || size > limit)
    throw Error('ACV range invalid')
  const f = await open(file, 'r')
  try {
    const b = Buffer.alloc(size)
    if ((await f.read(b, 0, size, offset)).bytesRead !== size) throw Error('ACV data truncated')
    return b
  } finally {
    await f.close()
  }
}
export async function readAcvIndex(file) {
  const f = await open(file, 'r')
  try {
    const { size } = await f.stat(),
      head = Buffer.alloc(8)
    await f.read(head, 0, 8, 0)
    if (head.toString('ascii', 0, 4) !== 'ACV1') throw Error('Not an ACV1 archive')
    const count = (head.readUInt32LE(4) ^ 0x8b6a4e5f) >>> 0
    if (!count || count > 200000 || 8 + count * 21 > size) throw Error('ACV index bounds')
    const raw = Buffer.alloc(count * 21)
    if ((await f.read(raw, 0, raw.length, 8)).bytesRead !== raw.length) throw Error('ACV index truncated')
    const entries = []
    for (let i = 0; i < count; i++) {
      const p = i * 21,
        hash = raw.readBigUInt64LE(p),
        key = Number(hash & 0xffffffffn)
      entries.push({
        file,
        archiveSize: size,
        hash: hash.toString(16).padStart(16, '0'),
        flags: raw[p + 8] ^ (key & 255),
        offset: (raw.readUInt32LE(p + 9) ^ key ^ 0x8b6a4e5f) >>> 0,
        size: (raw.readUInt32LE(p + 13) ^ key) >>> 0,
        declaredSize: (raw.readUInt32LE(p + 17) ^ key) >>> 0,
      })
    }
    return entries
  } finally {
    await f.close()
  }
}
export function namedAcvEntry(entry, name) {
  const rawName = encodeCp932(name)
  let { offset, size } = entry
  if (!(entry.flags & 2)) {
    offset = (offset ^ rawName[rawName.length >> 1]) >>> 0
    size = (size ^ rawName[rawName.length >> 2]) >>> 0
  }
  if (offset < 8 || offset + size > entry.archiveSize || size > limit) throw Error('ACV named entry bounds: ' + name)
  return { ...entry, name, rawName, offset, size }
}
export async function readAcvEntry(entry, masterKey = 0) {
  const data = await range(entry.file, entry.offset, entry.size)
  if (entry.flags & 2) {
    const key = (Number.parseInt(entry.hash.slice(-8), 16) ^ masterKey) >>> 0
    for (let p = 0; p + 4 <= data.length; p += 4) data.writeUInt32LE((data.readUInt32LE(p) ^ key) >>> 0, p)
    return inflateSync(data, { maxOutputLength: limit })
  }
  if (entry.flags) {
    if (!entry.rawName) throw Error('ACV filename required for resource decryption')
    const n = entry.rawName,
      block = Math.floor(data.length / n.length)
    for (let i = 0; i < n.length - 1; i++) for (let j = i * block; j < (i + 1) * block; j++) data[j] ^= n[i]
  }
  return data
}
// TLG0 wraps pixels plus binary length-prefixed tags. Tags 1/2/3 are base/X/Y.
export function ncTlgTags(raw) {
  const tags = {}
  if (raw.toString('binary', 0, 11) !== 'TLG0.0\x00sds\x1a') return tags
  let p = 15 + raw.readUInt32LE(11)
  while (p + 8 <= raw.length) {
    const type = raw.toString('ascii', p, p + 4),
      n = raw.readUInt32LE(p + 4)
    p += 8
    if (p + n > raw.length) throw Error('TLG metadata bounds')
    if (type === 'tags') {
      const data = raw.subarray(p, p + n)
      let q = 0
      const field = () => {
        const colon = data.indexOf(58, q)
        if (colon < q || colon - q > 8) throw Error('TLG tag length')
        const len = Number(data.toString('ascii', q, colon))
        q = colon + 1
        if (!Number.isSafeInteger(len) || len < 0 || q + len > data.length) throw Error('TLG tag bounds')
        const v = data.subarray(q, q + len)
        q += len
        return v
      }
      while (q < data.length) {
        const k = field()
        if (data[q++] !== 61) throw Error('TLG tag assignment')
        const v = field()
        tags[k.length === 1 ? k[0] : cp932.decode(k)] = v
        if (data[q] === 44) q++
      }
    }
    p += n
  }
  return tags
}
export async function ncImage(entry, lookup, seen = new Set(), baseOverride = null) {
  if (seen.has(entry.hash) || seen.size >= 16) throw Error('ACV image base cycle/depth')
  seen.add(entry.hash)
  const raw = await readAcvEntry(entry),
    tags = ncTlgTags(raw),
    image = decodeTlg(raw)
  if (tags[1]) {
    const baseName = cp932.decode(tags[1]).replaceAll('\\', '/'),
      dir = entry.name.split('/').slice(0, -1).join('/'),
      base = baseOverride || lookup(baseName.includes('/') ? baseName : dir + '/' + baseName)
    if (!base) throw Error('ACV image base missing: ' + baseName)
    const canvas = await ncImage(base, lookup, seen),
      x = tags[2]?.length >= 2 ? tags[2].readUInt16LE() : 0,
      y = tags[3]?.length >= 2 ? tags[3].readUInt16LE() : 0,
      method = tags[4]?.readUInt32LE() || 1
    for (let dy = 0; dy < image.height; dy++)
      for (let dx = 0; dx < image.width; dx++) {
        if (dx + x < 0 || dy + y < 0 || dx + x >= canvas.width || dy + y >= canvas.height) continue
        const si = (dy * image.width + dx) * image.channels,
          di = ((dy + y) * canvas.width + dx + x) * 4,
          a = image.channels === 4 ? image.data[si + 3] : 255
        if (method === 2) {
          for (let c = 0; c < 4; c++) canvas.data[di + c] ^= image.data[si + c]
          continue
        }
        const sourceAlpha = a / 255,
          destAlpha = canvas.data[di + 3] / 255,
          alpha = sourceAlpha + destAlpha * (1 - sourceAlpha)
        for (let c = 0; c < 3; c++)
          canvas.data[di + c] = alpha
            ? Math.round(
                (image.data[si + c] * sourceAlpha + canvas.data[di + c] * destAlpha * (1 - sourceAlpha)) / alpha,
              )
            : 0
        canvas.data[di + 3] = Math.round(alpha * 255)
      }
    return canvas
  }
  if (image.channels === 4) return image
  const data = Buffer.alloc(image.width * image.height * 4)
  for (let i = 0; i < image.width * image.height; i++) {
    for (let c = 0; c < 3; c++) data[i * 4 + c] = image.data[i * image.channels + c]
    data[i * 4 + 3] = 255
  }
  return { ...image, channels: 4, data }
}
export async function ncImagePng(entry, lookup, base = null) {
  const image = await ncImage(entry, lookup, new Set(), base)
  return encodePng(image.width, image.height, 4, image.data)
}
