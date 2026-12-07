// Musica v2 PAZ. Read-only logical volumes; no native program or external decoder.
// Format references: GARbro Musica (MIT), ShinkiEMU Musica (MIT/Apache-2.0).
import { open, stat } from 'node:fs/promises'
import path from 'node:path'
import { inflateSync } from 'node:zlib'
import { NativeBlowfish } from './catsystem2-crypto.mjs'
import { MUSICA_PROFILES } from './musica-profiles.mjs'
const MAX = 512 * 1024 * 1024
export const musicaName = (n) => String(n).replaceAll('\\', '/').toLowerCase()
export function musicaSafe(n) {
  return (
    typeof n === 'string' &&
    n.length > 0 &&
    n.length <= 512 &&
    !/^[\/\\]|^[a-z]:|[\x00-\x1f]/i.test(n) &&
    !n.split(/[\\/]/).some((s) => !s || s === '.' || s === '..')
  )
}
export async function musicaRead(file, offset, size) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(size) || offset < 0 || size < 0 || size > MAX)
    throw Error('Musica read bounds')
  const f = await open(file, 'r')
  try {
    if (offset + size > (await f.stat()).size) throw Error('Musica source range bounds')
    const b = Buffer.alloc(size)
    let p = 0
    while (p < size) {
      const r = await f.read(b, p, size - p, offset + p)
      if (!r.bytesRead) throw Error('Musica source truncated')
      p += r.bytesRead
    }
    return b
  } finally {
    await f.close()
  }
}
export async function musicaLogicalRead(volumes, offset, size) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(size) || offset < 0 || size < 0 || size > MAX)
    throw Error('Musica logical bounds')
  const out = Buffer.alloc(size)
  let base = 0,
    p = 0
  for (const v of volumes) {
    if (offset >= base && offset < base + v.size) {
      const n = Math.min(size - p, base + v.size - offset)
      ;(await musicaRead(v.file, offset - base, n)).copy(out, p)
      offset += n
      p += n
    }
    base += v.size
    if (p === size) break
  }
  if (p !== size) throw Error('Musica logical volume missing/truncated')
  return out
}
export function musicaRc4(bytes, key, skip = 0) {
  if (!key?.length) throw Error('Musica RC4 key absent')
  const s = Uint8Array.from({ length: 256 }, (_, i) => i)
  let j = 0
  for (let i = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255
    ;[s[i], s[j]] = [s[j], s[i]]
  }
  const out = Buffer.alloc(bytes.length)
  let i = 0
  j = 0
  for (let p = -skip; p < bytes.length; p++) {
    i = (i + 1) & 255
    j = (j + s[i]) & 255
    ;[s[i], s[j]] = [s[j], s[i]]
    const k = s[(s[i] + s[j]) & 255]
    if (p >= 0) out[p] = bytes[p] ^ k
  }
  return out
}
// A CP932 trail byte can itself be ASCII A-Z; never case-fold that byte.
export function musicaLowerBytes(input) {
  const out = Buffer.from(input)
  for (let i = 0; i < out.length; i++) {
    const b = out[i]
    if ((b >= 0x81 && b <= 0x9f) || (b >= 0xe0 && b <= 0xfc)) {
      i++
      continue
    }
    if (b >= 65 && b <= 90) out[i] = b + 32
  }
  return out
}
export function musicaCrc(bytes) {
  let c = 0xffffffff
  for (const b of bytes) {
    c ^= b
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
  }
  return (c ^ 0xffffffff) >>> 0
}
const xor = (b, k) => {
  const out = Buffer.from(b)
  if (k) for (let i = 0; i < out.length; i++) out[i] ^= k
  return out
}
export async function musicaPaz(root, name, names, options = {}) {
  const namesLower = new Map(names.map((n) => [n.toLowerCase(), n])),
    volumes = []
  for (const suffix of ['', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']) {
    const rel = namesLower.get((name + suffix).toLowerCase())
    if (!rel) {
      if (!suffix) throw Error('Musica primary archive absent: ' + name)
      break
    }
    const file = path.join(root, rel)
    volumes.push({ file, size: (await stat(file)).size, name: rel })
  }
  const head = await musicaRead(volumes[0].file, 0, 36),
    mask = head[35],
    indexSize = (head.readUInt32LE(32) ^ (mask * 0x01010101)) >>> 0,
    signature = xor(head.subarray(0, 32), mask).toString('ascii').split('\0')[0],
    role = path.basename(name, '.paz').toLowerCase(),
    profile = options.profile || MUSICA_PROFILES[signature]
  if (!profile || profile.version !== 2 || !profile.keys?.[role]?.index)
    throw Error('Musica verified v2 profile absent: ' + signature + '/' + role + '; set profile for this G')
  if (indexSize < 8 || indexSize > 8 * 1024 * 1024 || indexSize % 8 || indexSize + 36 > volumes[0].size)
    throw Error('Musica PAZ index bounds')
  const decode = (key) => {
      if (!/^[\da-f]{64}$/i.test(key || '')) throw Error('Musica key must be 32 bytes')
      return new NativeBlowfish(Buffer.from(key, 'hex'))
    },
    index = decode(profile.keys[role].index).decrypt(xor(await musicaRead(volumes[0].file, 36, indexSize), mask)),
    count = index.readUInt32LE(0),
    total = volumes.reduce((n, v) => n + v.size, 0),
    entries = []
  if (!count || count > 200000) throw Error('Musica PAZ entry count')
  const movie = role === 'mov',
    videoKey = movie ? index.subarray(4, 260) : null
  let p = movie ? 260 : 4
  for (let i = 0; i < count; i++) {
    const end = index.indexOf(0, p)
    if (end < 0 || end - p > 512 || end + 25 > index.length) throw Error('Musica PAZ name bounds')
    const nameBytes = Buffer.from(index.subarray(p, end)),
      entryName = new TextDecoder(options.encoding || 'shift_jis', { fatal: true }).decode(nameBytes)
    p = end + 1
    const offset = Number(index.readBigUInt64LE(p)),
      size = index.readUInt32LE(p + 8),
      packed = index.readUInt32LE(p + 12),
      aligned = index.readUInt32LE(p + 16),
      flag = index.readUInt32LE(p + 20)
    p += 24
    if (
      !musicaSafe(entryName) ||
      !Number.isSafeInteger(offset) ||
      offset < 36 + indexSize ||
      offset + aligned > total ||
      packed > aligned ||
      flag > 1 ||
      (!movie && aligned % 8) ||
      (!flag && size !== packed)
    )
      throw Error('Musica PAZ entry invalid: ' + entryName)
    entries.push({ name: entryName, nameBytes, offset, size, packed, aligned, flag })
  }
  let cipher = null
  const read = async (e) => {
    if (e.size > MAX || e.aligned > MAX) throw Error('Musica decoded asset limit: ' + e.name)
    let data = xor(await musicaLogicalRead(volumes, e.offset, e.aligned), mask)
    const ext = path.extname(e.name).slice(1).toLowerCase(),
      type = ['voice', 'bgm', 'se'].includes(role)
        ? 'ogg'
        : role === 'scr'
          ? 'sc'
          : ext === 'png'
            ? 'png'
            : /^(avi|mpg|mpeg)$/.test(ext)
              ? 'avi'
              : '',
      password = e.flag ? '' : profile.passwords?.[type] || '',
      key = Buffer.concat([
        musicaLowerBytes(e.nameBytes),
        Buffer.from(' ' + e.size.toString(16).toUpperCase().padStart(8, '0') + ' ' + password, 'ascii'),
      ])
    if (movie) {
      const vk = Buffer.from(videoKey)
      for (let i = 0; i < 256; i++) vk[i] ^= key[i % key.length]
      const stream = musicaRc4(Buffer.alloc(Math.min(65536, data.length)), vk)
      for (let i = 0; i < data.length; i++) data[i] ^= stream[i % stream.length]
    } else {
      cipher ??= decode(profile.keys[role].data)
      data = cipher.decrypt(data)
      if (password) data = musicaRc4(data, key, (musicaCrc(key) >>> 12) & 255)
    }
    data = data.subarray(0, e.packed)
    if (e.flag) data = inflateSync(data, { maxOutputLength: Math.min(MAX, e.size + 16) })
    if (e.flag && ext === 'ani' && data.length === e.size + 8 && data.subarray(e.size).every((v) => v === 0))
      data = data.subarray(0, e.size)
    if (data.length !== e.size) throw Error('Musica decoded size mismatch: ' + e.name)
    return data
  }
  const peekSqz = async (e) => {
    if (e.flag || !/\.sqz$/i.test(e.name) || e.aligned < 24) throw Error('Musica SQZ header storage unsupported')
    cipher ??= decode(profile.keys[role].data)
    return cipher.decrypt(xor(await musicaLogicalRead(volumes, e.offset, 24), mask))
  }
  return { signature, role, volumes, entries, read, peekSqz, profile, indexSize: indexSize + 36 }
}
