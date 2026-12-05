// QLIE/FVP/AST native formats. GARbro format/crypto reference (MIT), morkt 2015-2017;
// see THIRD_PARTY_NOTICES.md. No game code is executed and no external tools are fetched.
import { open, readFile } from 'node:fs/promises'
import path from 'node:path'
import { peResources } from './pe-resources.mjs'
const MAX = 128 * 1024 * 1024,
  MASK = 0xffffffffffffffffn
export const omegaName = (n) => String(n).replaceAll('\\', '/').replace(/^\.\//, '')
const safe = (n) => n && !n.startsWith('/') && !n.split('/').some((s) => s === '..' || s.includes('\0'))
export async function omegaRead(file, offset, size, limit = MAX) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(size) || offset < 0 || size < 0 || size > limit)
    throw Error('Native range bounds: ' + file)
  const f = await open(file, 'r')
  try {
    if (offset + size > (await f.stat()).size) throw Error('Native range exceeds source: ' + file)
    const b = Buffer.alloc(size)
    let at = 0
    while (at < size) {
      const r = await f.read(b, at, size - at, offset + at)
      if (!r.bytesRead) throw Error('Native source truncated: ' + file)
      at += r.bytesRead
    }
    return b
  } finally {
    await f.close()
  }
}
function padd(a, b, bits) {
  const n = BigInt(bits),
    m = bits === 8 ? 0x00ff00ff00ff00ffn : bits === 16 ? 0x0000ffff0000ffffn : 0xffffffffn
  return (((a & m) + (b & m)) & m) | (((((a >> n) & m) + ((b >> n) & m)) & m) << n)
}
const shld = (a, n) => ((a << BigInt(n)) & 0xffffffffn) | ((((a >> 32n) << BigInt(n)) & 0xffffffffn) << 32n)
export function qlieArcKey(b, version) {
  let h = 0n,
    k = 0n
  for (let p = 0; p + 8 <= b.length; p += 8) {
    h = padd(h, version === '3.1' ? 0xa35793a7a35793a7n : 0x0307030703070307n, 16)
    k = padd(k, b.readBigUInt64LE(p) ^ h, 16)
    if (version === '3.1') k = shld(k, 3) | (((k & 0xffffffffn) >> 29n) | (((k >> 32n) >> 29n) << 32n))
  }
  if (version === '3.1') {
    const w = Array.from({ length: 4 }, (_, i) => Number(BigInt.asIntN(16, k >> BigInt(i * 16))))
    return (w[0] * w[2] + w[1] * w[3]) & 0xfffffff
  }
  return Number((k ^ (k >> 32n)) & 0xfffffffn)
}
export function qlieName(raw, version, key, encoding = 'shift_jis', asBytes = false) {
  const b = Buffer.from(raw)
  if (version === '3.1') {
    const n = b.length / 2,
      h = ((n * n) ^ n ^ 0x3e13 ^ (key >>> 16) ^ key) & 65535
    let k = h
    for (let i = 0; i < n; i++) {
      k = (h + i + 8 * k) & 65535
      b.writeUInt16LE(b.readUInt16LE(i * 2) ^ k, i * 2)
    }
    return asBytes ? b : b.toString('utf16le')
  }
  const k = b.length + (key ^ 0x3e)
  for (let i = 0; i < b.length; i++) b[i] ^= (((i + 1) ^ k) + i + 1) & 255
  return asBytes ? b : new TextDecoder(encoding, { fatal: true }).decode(b)
}
export async function qlieIndex(file, { encoding = 'shift_jis' } = {}) {
  const f = await open(file, 'r')
  const size = (await f.stat()).size
  await f.close()
  if (size < 0x41c) throw Error('QLIE archive too short')
  const tail = await omegaRead(file, size - 28, 28),
    version = tail.toString('ascii', 11, 14)
  if (!tail.subarray(0, 11).equals(Buffer.from('FilePackVer')) || !['3.0', '3.1'].includes(version))
    throw Error('QLIE archive version unsupported: ' + file)
  const count = tail.readUInt32LE(16),
    at = Number(tail.readBigUInt64LE(20))
  if (count > 200000 || at >= size - 28 || size - at > 32 * 1024 * 1024) throw Error('QLIE index bounds')
  const key = qlieArcKey(await omegaRead(file, size - 0x41c, 256), version),
    b = await omegaRead(file, at, size - 28 - at),
    entries = []
  let p = 0
  for (let i = 0; i < count; i++) {
    const chars = b.readUInt16LE(p)
    p += 2
    const len = chars * (version === '3.1' ? 2 : 1)
    if (!chars || chars > 256 || p + len + 28 > b.length) throw Error('QLIE index name bounds')
    const cipherName = qlieName(b.subarray(p, p + len), version, key, encoding),
      rawName = qlieName(b.subarray(p, p + len), version, key, encoding, true),
      name = omegaName(cipherName)
    p += len
    const offset = Number(b.readBigUInt64LE(p)),
      length = b.readUInt32LE(p + 8),
      originalSize = b.readUInt32LE(p + 12),
      packed = b.readInt32LE(p + 16) !== 0,
      encryption = b.readInt32LE(p + 20),
      hash = b.readUInt32LE(p + 24)
    p += 28
    if (!safe(name) || !Number.isSafeInteger(offset) || offset + length > at) throw Error('QLIE entry bounds: ' + name)
    entries.push({ name, cipherName, rawName, offset, size: length, originalSize, packed, encryption, hash, file })
  }
  return { file, size, version, key, entries }
}
class QlieMt {
  constructor(seed, key, game) {
    this.s = new Uint32Array(64)
    this.s[0] = seed
    for (let i = 1; i < 64; i++) this.s[i] = (Math.imul(0x6611bc19, this.s[i - 1] ^ (this.s[i - 1] >>> 30)) + i) >>> 0
    for (const b of [key, game])
      if (b) for (let i = 0; i < Math.min(64, b.length >>> 2); i++) this.s[i] ^= b.readUInt32LE(i * 4)
    this.at = 64
  }
  rand() {
    if (this.at >= 64) {
      for (let i = 0; i < 63; i++) {
        const y = (this.s[i] & 0x80000000) | ((this.s[i + 1] & 0x7fffffff) >>> 1)
        this.s[i] = (this.s[(i + 39) % 64] ^ y ^ (this.s[i + 1] & 1 ? 0x9908b0df : 0)) >>> 0
      }
      const y = (this.s[63] & 0x80000000) | ((this.s[0] & 0x7fffffff) >>> 1)
      this.s[63] = (this.s[38] ^ y ^ (this.s[62] & 1 ? 0x9908b0df : 0)) >>> 0
      this.at = 0
    }
    let y = this.s[this.at++]
    y ^= y >>> 11
    y ^= (y << 7) & 0x9c4f88e3
    y ^= (y << 15) & 0xe7f70000
    y ^= y >>> 18
    return y >>> 0
  }
  rand64() {
    const a = this.rand()
    return BigInt(a) | (BigInt(this.rand()) << 32n)
  }
}
function keyTable(seed, key = 0x8df21431) {
  return Array.from({ length: 32 }, () => {
    const x = BigInt(key) * BigInt((seed ^ key) >>> 0)
    seed = Number(((x >> 32n) + x) & 0xffffffffn)
    return seed
  })
}
function extraKey(file) {
  const b = Buffer.alloc(1024)
  for (let i = 0; i < 256; i++) b.writeInt32LE(i % 3 ? (i + 7) * -(i + 3) : (i + 7) * (i + 3), i * 4)
  if (file?.length >= 128) {
    let k = (file[49] % 73) + 128,
      l = (file[79] % 7) + 7
    for (let i = 0; i < b.length; i++) {
      k = (k + l) % file.length
      b[i] ^= file[k]
    }
  }
  return b
}
export function qlieDecrypt(input, entry, archive, { keyFile = null, gameKey = null } = {}) {
  const b = Buffer.from(input),
    length = b.length
  if (!entry.encryption || length < 8) return b
  if (archive.version === '3.0' && !keyFile) {
    let h = 0xa73c5f9da73c5f9dn,
      x = BigInt(((length + archive.key) ^ 0xfec9753e) >>> 0)
    x |= x << 32n
    for (let p = 0; p + 8 <= length; p += 8) {
      h = padd(h, 0xce24f523ce24f523n, 32) ^ x
      x = b.readBigUInt64LE(p) ^ h
      b.writeBigUInt64LE(x & MASK, p)
    }
    return b
  }
  let hash = archive.version === '3.1' && entry.encryption !== 1 ? 0x86f7e2 : 0x85f532,
    seed = archive.version === '3.1' && entry.encryption !== 1 ? 0x4437f1 : 0x33f641
  const unicode = archive.version === '3.1',
    factor = unicode && entry.encryption !== 1 ? 13 : 7,
    xor = unicode && entry.encryption !== 1 ? 0x56e213 : 0x8f32dc
  // Raw decrypted CP932 name bytes are needed by the 3.0 keyed cipher.
  const name = unicode ? (entry.cipherName ?? entry.name) : entry.rawName
  if (!unicode && !Buffer.isBuffer(name)) throw Error('QLIE keyed name bytes missing: ' + entry.name)
  for (let i = 0; i < name.length; i++) {
    hash = (hash + (unicode ? name.charCodeAt(i) << (i & 7) : (i & 255) * name[i])) >>> 0
    seed ^= hash
  }
  seed = (seed + (archive.key ^ (factor * (length & 0xffffff) + length + hash + (hash ^ length ^ xor)))) >>> 0
  seed = Math.imul(unicode && entry.encryption !== 1 ? 13 : 9, seed & 0xffffff) >>> 0
  let table,
    h,
    k,
    keyData = null
  if (!unicode) {
    if (gameKey) seed ^= 0x453a
    const mt = new QlieMt(seed, keyFile, gameKey)
    table = Array.from({ length: 16 }, () => mt.rand64())
    for (let i = 0; i < 9; i++) mt.rand()
    h = mt.rand64()
    k = mt.rand() & 15
  } else {
    const t = keyTable(seed, entry.encryption === 1 ? 0x8df21431 : 0x8a77f473)
    table = Array.from({ length: 16 }, (_, i) => BigInt(t[i * 2]) | (BigInt(t[i * 2 + 1]) << 32n))
    h = BigInt(t[6]) | (BigInt(t[7]) << 32n)
    k = entry.encryption === 1 ? t[13] & 15 : (8 * (t[8] & 13)) & 127
    if (entry.encryption !== 1) keyData = extraKey(keyFile)
  }
  // MMX paddb/paddw/paddd operate on independent lanes. Use exact
  // 32-bit lanes in the hot loop; BigInt per pixel made large CG/video slow.
  const lo = table.map((t) => Number(t & 0xffffffffn)),
    hi = table.map((t) => Number(t >> 32n)),
    add8 = (x, y) =>
      (((x & 0x00ff00ff) + (y & 0x00ff00ff)) & 0x00ff00ff) |
      (((((x >>> 8) & 0x00ff00ff) + ((y >>> 8) & 0x00ff00ff)) & 0x00ff00ff) << 8),
    add16 = (x, y) => (((x & 65535) + (y & 65535)) & 65535) | ((((x >>> 16) + (y >>> 16)) & 65535) << 16)
  let h0 = Number(h & 0xffffffffn),
    h1 = Number(h >> 32n)
  for (let p = 0; p + 8 <= length; p += 8) {
    const t0 = lo[k & 15] ^ (keyData ? keyData.readUInt32LE(8 * k) : 0),
      t1 = hi[k & 15] ^ (keyData ? keyData.readUInt32LE(8 * k + 4) : 0)
    h0 = ((h0 ^ t0) + t0) >>> 0
    h1 = ((h1 ^ t1) + t1) >>> 0
    const d0 = (b.readUInt32LE(p) ^ h0) >>> 0,
      d1 = (b.readUInt32LE(p + 4) ^ h1) >>> 0
    b.writeUInt32LE(d0, p)
    b.writeUInt32LE(d1, p + 4)
    h0 = add8(h0, d0) ^ d0
    h1 = add8(h1, d1) ^ d1
    h0 = add16(h0 << 1, d0)
    h1 = add16(h1 << 1, d1)
    k = (k + 1) & (keyData ? 127 : 15)
  }
  return b
}
export function qlieUnpack(input) {
  if (input.length < 12 || input.readUInt32LE(0) !== 0xff435031) return input
  const length = input.readUInt32LE(8)
  if (length > MAX) throw Error('QLIE decompressed size limit')
  const out = Buffer.alloc(length),
    left = new Uint8Array(256),
    right = new Uint8Array(256),
    stack = []
  let p = 12,
    dst = 0
  while (p < input.length && dst < length) {
    for (let i = 0; i < 256; i++) left[i] = i
    for (let i = 0; i < 256; ) {
      let n = input[p++]
      if (n > 127) {
        i += n - 127
        n = 0
      }
      if (i > 255) break
      for (let j = 0; j <= n; j++, i++) {
        left[i] = input[p++]
        if (left[i] !== i) right[i] = input[p++]
      }
    }
    let count = input[4] & 1 ? input.readUInt16LE(p) : input.readUInt32LE(p)
    p += input[4] & 1 ? 2 : 4
    let expanded = 0
    while (count > 0 || stack.length) {
      if (++expanded > MAX * 4 || p > input.length || stack.length > 256) throw Error('QLIE compressed stream invalid')
      let code
      if (stack.length) code = stack.pop()
      else {
        count--
        code = input[p++]
      }
      if (!stack.length && code === undefined) throw Error('QLIE truncated compressed data')
      if (left[code] === code) {
        if (dst >= length) throw Error('QLIE output overflow')
        out[dst++] = code
      } else {
        stack.push(right[code], left[code])
      }
    }
  }
  if (dst !== length) throw Error('QLIE decompressed length mismatch')
  return out
}
export async function fvpIndex(file, { encoding = 'shift_jis' } = {}) {
  const head = await omegaRead(file, 0, 8),
    count = head.readUInt32LE(0),
    names = head.readUInt32LE(4),
    length = 8 + 12 * count + names
  if (!count || count > 200000 || length > 32 * 1024 * 1024) throw Error('FVP index bounds')
  const b = await omegaRead(file, 0, length),
    f = await open(file, 'r'),
    size = (await f.stat()).size
  await f.close()
  const entries = []
  for (let i = 0; i < count; i++) {
    const p = 8 + i * 12,
      n = 8 + 12 * count + b.readUInt32LE(p),
      end = b.indexOf(0, n),
      offset = b.readUInt32LE(p + 4),
      length = b.readUInt32LE(p + 8)
    if (n >= b.length || end < 0 || offset + length > size) throw Error('FVP entry bounds')
    const name = new TextDecoder(encoding, { fatal: true }).decode(b.subarray(n, end))
    if (!safe(omegaName(name))) throw Error('FVP unsafe name')
    entries.push({ name: omegaName(name), offset, size: length, file })
  }
  return { file, entries }
}
export async function astIndex(file, { encoding = 'shift_jis' } = {}) {
  const f = await open(file, 'r'),
    size = (await f.stat()).size
  await f.close()
  const b = await omegaRead(file, 0, Math.min(size, 8 * 1024 * 1024)),
    magic = b.toString('ascii', 0, 4),
    count = b.readUInt32LE(4)
  if (!['ARC1', 'ARC2'].includes(magic) || count > 200000) throw Error('AST archive header')
  const rows = []
  let p = 8
  for (let i = 0; i < count; i++) {
    const offset = b.readUInt32LE(p),
      originalSize = b.readUInt32LE(p + 4),
      n = b[p + 8],
      raw = Buffer.from(b.subarray(p + 9, p + 9 + n))
    p += 9 + n
    if (raw.length !== n) throw Error('AST index truncated')
    if (magic === 'ARC2') for (let j = 0; j < n; j++) raw[j] ^= 255
    const name = omegaName(new TextDecoder(encoding, { fatal: true }).decode(raw))
    if (!safe(name)) throw Error('AST unsafe name')
    rows.push({ name, offset, originalSize, file })
  }
  const entries = rows.filter((e, i) => {
    const next = rows[i + 1]?.offset ?? size
    e.size = next ? next - e.offset : e.originalSize
    if (e.size < 0 || e.offset + e.size > size) throw Error('AST entry bounds')
    return e.offset && e.offset !== size
  })
  return { file, version: magic, entries }
}
export function astUnpack(input, size, version) {
  if (size > MAX) throw Error('AST output size limit')
  if (version !== 'ARC2') return input
  if (input.length === size) {
    if (input.length >= 4 && input.readUInt32LE(0) === 0xb8b1af76) return Buffer.from(input.map((v) => v ^ 255))
    return input
  }
  const frame = Buffer.alloc(4096, 255),
    out = Buffer.alloc(size)
  let r = 0xfee,
    p = 0,
    d = 0,
    flags = 0
  while (p < input.length && d < size) {
    if (((flags >>= 1) & 256) === 0) flags = input[p++] | 0xff00
    if (flags & 1) {
      const v = input[p++]
      frame[r] = v
      r = (r + 1) & 4095
      out[d++] = v ^ 255
    } else {
      const a = input[p++],
        b = input[p++],
        at = a | ((b & 0xf0) << 4),
        n = (b & 15) + 3
      for (let j = 0; j < n && d < size; j++) {
        const v = frame[(at + j) & 4095]
        frame[r] = v
        r = (r + 1) & 4095
        out[d++] = v ^ 255
      }
    }
  }
  if (d !== size) throw Error('AST decompressed size mismatch')
  return out
}
export async function qlieKeys(root, names) {
  let keyFile = null,
    gameKey = null
  const keyName = names.find((n) => /(?:^|\/)key\.fkey$/i.test(n) && n.split('/').length <= 3)
  if (keyName) {
    keyFile = await readFile(path.join(root, keyName))
    if (keyFile.length > 1024 * 1024) throw Error('QLIE key size limit')
  }
  const executables = names.filter(
    (n) =>
      !n.includes('/') &&
      (/\.exe$/i.test(n) || /^mai@kf\.dll$/i.test(n) || /^main\.bin$/i.test(n)) &&
      !/setting|patch|launch|エンジン|filecheck|uninstall/i.test(n),
  )
  for (const name of executables) {
    const file = path.join(root, name),
      f = await open(file, 'r'),
      size = (await f.stat()).size
    await f.close()
    if (size > 48 * 1024 * 1024) continue
    const raw = await omegaRead(file, 0, size),
      offsets = []
    for (let at = raw.indexOf('MZ'); at >= 0 && offsets.length < 16; at = raw.indexOf('MZ', at + 2)) {
      if (at + 64 > raw.length) break
      const pe = at + raw.readUInt32LE(at + 60)
      if (pe + 24 <= raw.length && raw.readUInt32LE(pe) === 0x4550) offsets.push(at)
    }
    for (const fileOffset of offsets) {
      let resources
      try {
        resources = await peResources(file, 10, 'RESKEY', { fileOffset })
      } catch {
        resources = []
      }
      if (!keyFile && resources.length) keyFile = Buffer.from(resources[0].bytes)
      try {
        resources = await peResources(file, 10, 'TFORM1', { fileOffset })
      } catch {
        continue
      }
      for (const { bytes: b } of resources) {
        if (b.toString('ascii', 0, 4) !== 'TPF0') continue
        const icon = b.indexOf(Buffer.from('IconKeyImage'))
        if (icon < 0) continue
        const prop = b.indexOf(Buffer.from('Picture.Data'), icon)
        if (prop < 0 || prop > icon + 1024) continue
        const at = prop + 12
        if (b[at] !== 10 || at + 5 > b.length) continue
        const n = b.readUInt32LE(at + 1),
          start = at + 5
        if (n < 262 || start + n > b.length || b.subarray(start, start + 6).toString('latin1') !== '\x05TIcon') continue
        gameKey = Buffer.from(b.subarray(start + 6, start + 262))
      }
    }
  }
  return { keyFile, gameKey }
}
export async function qlieOpen(file, options = {}) {
  const archive = await qlieIndex(file, options),
    keys = options.keys || {},
    read = async (e) => {
      let b = await omegaRead(file, e.offset, e.size, /\.(?:ogv|mp4|wmv|mpg)$/i.test(e.name) ? 512 * 1024 * 1024 : MAX)
      b = qlieDecrypt(b, e, archive, { ...keys, keyFile: e.keyFile ?? keys.keyFile })
      return e.packed ? qlieUnpack(b) : b
    }
  let keyFile = keys.keyFile
  for (const entry of archive.entries) {
    entry.keyFile = keyFile
    if ((keyFile || archive.version === '3.1') && entry.name.includes('pack_keyfile')) {
      keyFile = await read(entry)
      if (keyFile.length > 1024 * 1024) throw Error('QLIE embedded key size limit')
    }
  }
  return { ...archive, read }
}

export async function omegaHeaders(file, entries) {
  const f = await open(file, 'r'),
    result = new Map()
  try {
    const size = (await f.stat()).size
    let at = 0
    await Promise.all(
      Array.from({ length: 12 }, async () => {
        while (at < entries.length) {
          const e = entries[at++],
            n = Math.min(e.size, 64)
          if (e.offset + n > size) throw Error('Native header bounds')
          const b = Buffer.alloc(n),
            r = await f.read(b, 0, n, e.offset)
          if (r.bytesRead !== n) throw Error('Native header truncated')
          result.set(e.offset, b)
        }
      }),
    )
    return result
  } finally {
    await f.close()
  }
}
