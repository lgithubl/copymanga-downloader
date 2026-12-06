// NEKOPACK/1. Read-only; distinct from NEKOPACK4A and NekoSDK advscript2.
// Hash/decryption algorithm and ShiftMap adapted from GARbro ArcNEKO.cs.
// Copyright (C) 2015-2016 morkt, MIT license (see licenses/GARbro.txt).
import { open } from 'node:fs/promises'
import { encodeCp932 } from './noncolor-archive.mjs'
const shift = Buffer.from(
  '0000000000000000000000000000000000000000000000000000000000000000382F333C403B2A2E3130264435283E12022206201A1C0F111817422B3A37340C41081D071521051E0A140E1009271F0B23160D0125041B031324192D1229323F3D081D071521051E0A140E1009271F0B23160D0125041B031324192C394336004BA9A7AF5052919F476B96AB87B59BBB99A4BF5CC69CC2C4B64FB8C185A8517E5F8273C7904E45A57A6370B3798360555B5E68BA53A16797AC718159647C9DBD9DBD95A0B2C06F6A54B96D8877485D7249935765BE4A80A25A98A6627F8475BCADB16E768B9E8C61698DB478AAAE8FC358C574B78E7D898A564D86949A4C92B0',
  'hex',
)
export function neko1Hash(seed, name) {
  const text = String(name).replaceAll('\\', '/'),
    bytes = /^[\x00-\x7f]*$/.test(text) ? Buffer.from(text) : encodeCp932(text)
  for (const byte of bytes) seed = Math.imul(81, shift[byte] ^ seed) >>> 0
  return seed >>> 0
}
const add16 = (a, b) => (((a & 65535) + (b & 65535)) & 65535) | ((((a >>> 16) + (b >>> 16)) & 65535) << 16)
export function neko1Decrypt(hash, raw) {
  const out = Buffer.alloc((raw.length + 7) & ~7)
  raw.copy(out)
  if (!hash) return out
  const v2 = (hash ^ ((hash + 1566083941) >>> 0)) >>> 0,
    v3 = (v2 ^ ((hash - 899497514) >>> 0)) >>> 0,
    r = (v3 ^ ((v2 - 1894007588) >>> 0)) >>> 0
  let lo = r,
    hi = (r ^ ((v3 + 1812433253) >>> 0)) >>> 0
  for (let p = 0; p < out.length; p += 8) {
    const a = (out.readUInt32LE(p) ^ lo) >>> 0,
      b = (out.readUInt32LE(p + 4) ^ hi) >>> 0
    out.writeUInt32LE(a, p)
    out.writeUInt32LE(b, p + 4)
    lo = add16(lo, a)
    hi = add16(hi, b)
  }
  return out
}
export function neko1Payload(raw) {
  if (raw.length < 8) throw Error('NEKOPACK/1 payload header truncated')
  const hash = raw.readUInt32LE(0),
    length = raw.readUInt32LE(4)
  if (length > raw.length - 8) throw Error('NEKOPACK/1 payload length outside block')
  return neko1Decrypt(hash, raw.subarray(8)).subarray(0, length)
}
const directories = [
  'image/actor',
  'image/back',
  'image/mask',
  'image/visual',
  'image/actor/big',
  'image/face',
  'image/actor/b',
  'image/actor/bb',
  'image/actor/s',
  'image/actor/ss',
  'sound/bgm',
  'sound/env',
  'sound/se',
  'sound/bgv',
  'voice',
  'script',
  'system',
  'count',
]
export async function readNeko1Index(file) {
  const f = await open(file, 'r')
  try {
    const { size } = await f.stat(),
      head = Buffer.alloc(24)
    if (
      (await f.read(head, 0, 24, 0)).bytesRead !== 24 ||
      head.toString('ascii', 0, 8) !== 'NEKOPACK' ||
      head.toString('ascii', 8, 10) === '4A'
    )
      throw Error('Not NEKOPACK/1')
    const seed = head.readUInt32LE(8),
      hash = head.readUInt32LE(16),
      length = head.readUInt32LE(20)
    if (!length || length > 64 * 1024 * 1024 || length % 8 || length + 24 > size) throw Error('NEKOPACK/1 index bounds')
    const raw = Buffer.alloc(length)
    if ((await f.read(raw, 0, length, 24)).bytesRead !== length) throw Error('NEKOPACK/1 truncated index')
    const bytes = neko1Decrypt(hash, raw),
      names = new Map(directories.map((n) => [neko1Hash(seed, n), n])),
      entries = []
    let p = 0,
      offset = 24 + length
    while (p < bytes.length) {
      if (p + 8 > bytes.length) throw Error('NEKOPACK/1 truncated directory')
      const directoryHash = bytes.readUInt32LE(p),
        count = bytes.readUInt32LE(p + 4),
        directory = names.get(directoryHash) || directoryHash.toString(16).padStart(8, '0')
      p += 8
      if (count > 500000 || entries.length + count > 500000 || p + count * 8 > bytes.length)
        throw Error('NEKOPACK/1 directory count')
      for (let i = 0; i < count; i++, p += 8) {
        const nameHash = bytes.readUInt32LE(p),
          stored = bytes.readUInt32LE(p + 4)
        if (offset + stored + 8 > size) throw Error('NEKOPACK/1 entry bounds')
        entries.push({
          name: directory + '/' + nameHash.toString(16).padStart(8, '0'),
          directory,
          directoryHash,
          nameHash,
          seed,
          offset,
          size: stored + 8,
          compression: 'neko1',
        })
        offset += stored + 8
      }
    }
    if (offset !== size) throw Error('NEKOPACK/1 archive end mismatch')
    return { size, seed, entries }
  } finally {
    await f.close()
  }
}
