// Native ExHIBIT v3 memory cipher and typed RLD records. No external key finder.
// The original engine derives ordinary-script keys from an EXE bitmap and INI bytes.
import { peResources } from './pe-resources.mjs'
export function exhibitTextDecoder(encoding = 'shift_jis') {
  const decoder = new TextDecoder(encoding || 'shift_jis', { fatal: true })
  if (!['shift_jis', 'gbk', 'gb18030', 'utf-8', 'big5'].includes(decoder.encoding)) throw Error('Unsupported ExHIBIT text encoding: ' + encoding)
  return decoder
}
export function exhibitKey(seed) {
  const a = new Uint32Array(624)
  let s = seed >>> 0
  for (let i = 0; i < 624; i++) {
    const hi = s & 0xffff0000
    s = (Math.imul(s, 69069) + 1) >>> 0
    a[i] = (hi | (s >>> 16)) >>> 0
    s = (Math.imul(s, 69069) + 1) >>> 0
  }
  for (let i = 0; i < 624; i++) {
    const y = (a[i] & 0x80000000) | (a[(i + 1) % 624] & 0x7fffffff)
    a[i] = (a[(i + 397) % 624] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0)) >>> 0
  }
  return Array.from(a.subarray(0, 256), (y) => {
    y ^= y >>> 11
    y ^= (y << 7) & 0x9d2c5680
    y ^= (y << 15) & 0xefc60000
    y ^= y >>> 18
    return (y ^ seed) >>> 0
  })
}
export function decryptRld(input, seed) {
  const b = Buffer.from(input)
  if (b.length < 0x114 || b.readUInt32LE() !== 0x524c4400 || b.readUInt32LE(4) !== 3 || b.readUInt32LE(8) !== 0x110)
    throw Error('ExHIBIT RLD v3 header unsupported')
  if (seed) {
    const key = exhibitKey(seed)
    for (let i = 0; i < Math.min((b.length - 16) >>> 2, 0x3ff0); i++)
      b.writeUInt32LE((b.readUInt32LE(16 + i * 4) ^ key[i & 255]) >>> 0, 16 + i * 4)
  }
  return b
}
export function rldRecords(b, encoding = 'shift_jis') {
  const decoder = exhibitTextDecoder(encoding)
  if (b.length < 0x114 || b.readUInt32LE(16) > 1) throw Error('ExHIBIT decrypted header invalid')
  const count = b.readUInt32LE(12)
  if (count > 200000) throw Error('ExHIBIT RLD count')
  const records = []
  let p = 0x114
  for (let i = 0; i < count; i++) {
    const offset = p
    if (p + 4 > b.length) throw Error('ExHIBIT RLD truncated command @' + p)
    const header = b.readUInt32LE(p)
    p += 4
    const n = (header >>> 16) & 255,
      m = (header >>> 24) & 15,
      ints = [],
      strings = []
    if (p + n * 4 > b.length) throw Error('ExHIBIT RLD integer bounds @' + offset)
    for (let j = 0; j < n; j++) {
      ints.push(b.readInt32LE(p))
      p += 4
    }
    for (let j = 0; j < m; j++) {
      const q = b.indexOf(0, p)
      if (q < 0 || q - p > 1024 * 1024) throw Error('ExHIBIT RLD string bounds @' + offset)
      try { strings.push(decoder.decode(b.subarray(p, q))) }
      catch (e) { throw Error(`ExHIBIT text decoding failed (${decoder.encoding}) at record ${i}, byte ${p}`, { cause: e }) }
      p = q + 1
    }
    records.push({ offset, op: header & 65535, flags: header >>> 28, ints, strings })
  }
  if (p !== b.length) throw Error('ExHIBIT RLD trailing bytes: ' + (b.length - p))
  return records
}
function iniValues(raw) {
  const out = {}
  let section = ''
  for (const line of Buffer.from(raw).toString('latin1').split(/\r?\n/)) {
    const s = line.trim()
    if (s.startsWith(';')) continue
    const m = /^\[([^\]]+)\]$/.exec(s)
    if (m) {
      section = m[1].toLowerCase()
      continue
    }
    if (section !== 'setting') continue
    const at = s.indexOf('=')
    if (at >= 0) out[s.slice(0, at).trim().toUpperCase()] = Buffer.from(s.slice(at + 1).trim(), 'latin1')
  }
  return out
}
export async function deriveExhibitSeeds(exe, ini) {
  const values = iniValues(ini),
    flags = Number(values.FLAGS?.toString() || 0),
    fields = [
      'CLASS',
      'TITLE',
      'W_VIEW',
      'H_VIEW',
      'N_REG',
      'N_STRREG',
      'N_SYSREG',
      'N_LOCREG',
      'N_USAVE',
      'N_ASAVE',
      'N_QSAVE',
      'N_CG',
      'N_MESSAGE',
      'N_SCENE',
      'N_SOUND',
    ],
    seeds = new Set()
  if (flags & 4) fields.push('FLAGS', 'GUID', 'SVDATA')
  for (const resource of await peResources(exe, 2, 152)) {
    const b = resource.bytes
    if (b.length < 40 || b.readUInt32LE() !== 40 || b.readUInt16LE(14) !== 24 || b.readUInt32LE(16) !== 0) continue
    const w = b.readInt32LE(4),
      h = b.readInt32LE(8),
      stride = (w * 3 + 3) & ~3
    if (w < 32 || h < 32 || w * h > 4000000 || 40 + stride * h > b.length) continue
    let value = 0
    for (let y = h - 32; y < h; y++) value = ((value << 1) | (b[40 + y * stride + 31 * 3] & 1)) >>> 0
    if (!value) continue
    for (const title of [false, true]) {
      const text = Buffer.concat(fields.filter((k) => title || k !== 'TITLE').map((k) => values[k] || Buffer.alloc(0))),
        acc = [0, 0, 0, 0]
      for (let i = 0; i < text.length; i++) acc[i & 3] = (acc[i & 3] + text[i]) & 255
      const sum = (acc[0] | (acc[1] << 8) | (acc[2] << 16) | (acc[3] << 24)) >>> 0
      seeds.add((value ^ sum) >>> 0)
    }
  }
  if (!seeds.size) throw Error('ExHIBIT native key bitmap absent/unsupported')
  return [...seeds]
}
export function decodeExhibit(input, seeds, encoding = 'shift_jis') {
  exhibitTextDecoder(encoding)
  const errors = []
  for (const seed of seeds)
    try {
      return { seed, records: rldRecords(decryptRld(input, seed), encoding) }
    } catch (e) {
      errors.push('seed 0x' + (seed >>> 0).toString(16) + ': ' + e.message)
    }
  throw Error('ExHIBIT RLD key/record validation failed: ' + errors.join('; '))
}
