import { inflateSync } from 'node:zlib'
import { Psb, decryptPsbHeader } from './psb.mjs'
import { adler32 } from './krkr-hxv4.mjs'
const MAX = 256 * 1024 * 1024
export function readCatPsz(data, { specs = ['common'], maxDepth = 64 } = {}) {
  if (data.length < 16 || data.toString('latin1', 0, 4) !== 'PSZ\0') throw Error('CatSystem PSZ signature')
  const packed = data.readUInt32LE(4),
    size = data.readUInt32LE(8)
  if (packed !== data.length - 16 || size > MAX || data.readUInt32LE(12) !== 0)
    throw Error('CatSystem PSZ frame bounds')
  let raw = inflateSync(data.subarray(16), { maxOutputLength: size + 1 })
  if (raw.length !== size || raw.toString('latin1', 0, 4) !== 'PSB\0') throw Error('CatSystem PSZ length/PSB mismatch')
  if (raw.readUInt16LE(6)) {
    // xorshift128's first output is invertible. Recover the per-model header
    // seed from the format-defined header length, then validate the full tree.
    const headerLength = raw.readUInt16LE(4) === 4 ? 56 : raw.readUInt16LE(4) === 3 ? 44 : 40
    const t = (123456789 ^ (123456789 << 11)) >>> 0,
      v = (raw.readUInt32LE(8) ^ headerLength ^ t ^ (t >>> 8)) >>> 0
    raw = decryptPsbHeader(raw, (v ^ (v >>> 19)) >>> 0)
    if (raw.readUInt32LE(8) !== headerLength || raw.readUInt32LE(12) !== headerLength)
      throw Error('CatSystem PSB header validation failed')
  }
  const psb = new Psb(raw, { maxDepth }),
    root = psb.root()
  if (!root.source || !root.object || !specs.includes(root.spec)) throw Error('CatSystem PSB model layout unsupported')
  return { raw, psb, root }
}
const width = (n) => (n <= 255 ? 1 : n <= 65535 ? 2 : n <= 0xffffff ? 3 : 4)
function integerArray(values) {
  const countBytes = width(values.length),
    valueBytes = width(values.reduce((a, b) => Math.max(a, b), 0)),
    out = Buffer.alloc(2 + countBytes + values.length * valueBytes)
  out[0] = 12 + countBytes
  out.writeUIntLE(values.length, 1, countBytes)
  out[1 + countBytes] = 12 + valueBytes
  for (let i = 0; i < values.length; i++) out.writeUIntLE(values[i], 2 + countBytes + i * valueBytes, valueBytes)
  return out
}
// Rebuild the original PSB tree with external RGBA texture bytes embedded as
// resources. Original name/string tables remain unchanged; no CLR runtime.
export function embedCatPsb(model, textures) {
  const { psb, raw } = model,
    root = structuredClone(model.root),
    resources = [...psb.resources()],
    extras = psb.extras(),
    names = new Map(psb.names.map((n, i) => [n, i])),
    strings = new Map(psb.strings.map((n, i) => [n, i]))
  let textureIndex = 0
  for (const source of Object.values(root.source)) {
    const texture = source.texture
    if (!texture) continue
    if (
      texture.type !== 'RGBA8' ||
      texture.pixel != null ||
      !textures[textureIndex] ||
      textures[textureIndex].length !== texture.width * texture.height * 4
    )
      throw Error('CatSystem PSB external texture mismatch')
    texture.pixel = { resource: resources.length }
    resources.push(textures[textureIndex++])
  }
  if (textureIndex !== textures.length) throw Error('CatSystem PSB texture count mismatch')
  let nodes = 0
  const ref = (tag, value) => {
    const w = width(value),
      out = Buffer.alloc(1 + w)
    out[0] = tag + w - 1
    out.writeUIntLE(value, 1, w)
    return out
  }
  const sequence = (values, depth) => {
    const parts = values.map((v) => value(v, depth + 1)),
      offsets = []
    let n = 0
    for (const p of parts) {
      offsets.push(n)
      n += p.length
    }
    return Buffer.concat([integerArray(offsets), ...parts])
  }
  const value = (v, depth = 0) => {
    if (++nodes > 1000000 || depth > 64) throw Error('CatSystem PSB tree bounds')
    if (v == null) return Buffer.from([1])
    if (typeof v === 'boolean') return Buffer.from([v ? 3 : 2])
    if (typeof v === 'string') {
      if (!strings.has(v)) throw Error('CatSystem PSB unknown original string')
      return ref(21, strings.get(v))
    }
    if (typeof v === 'number' && Number.isSafeInteger(v)) {
      if (v === 0) return Buffer.from([4])
      const w =
        v >= -128 && v <= 127
          ? 1
          : v >= -32768 && v <= 32767
            ? 2
            : v >= -8388608 && v <= 8388607
              ? 3
              : v >= -2147483648 && v <= 2147483647
                ? 4
                : 6
      const out = Buffer.alloc(1 + w)
      out[0] = 4 + w
      out.writeIntLE(v, 1, w)
      return out
    }
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw Error('CatSystem PSB nonfinite number')
      const out = Buffer.alloc(9)
      out[0] = 31
      out.writeDoubleLE(v, 1)
      return out
    }
    if (Array.isArray(v)) return Buffer.concat([Buffer.from([32]), sequence(v, depth)])
    const keys = Object.keys(v)
    if (keys.length === 1 && keys[0] === 'resource') return ref(25, v.resource)
    if (keys.length === 1 && keys[0] === 'extra') return ref(34, v.extra)
    if (keys.some((k) => !names.has(k))) throw Error('CatSystem PSB unknown original name')
    keys.sort((a, b) => names.get(a) - names.get(b))
    return Buffer.concat([
      Buffer.from([33]),
      integerArray(keys.map((k) => names.get(k))),
      sequence(
        keys.map((k) => v[k]),
        depth,
      ),
    ])
  }
  let end = psb.oNames
  for (let i = 0; i < 3; i++) end = psb.uintArray(end)[1]
  const nameData = raw.subarray(psb.oNames, end),
    [stringOffsets, tableEnd] = psb.uintArray(psb.oStrings),
    stringTable = raw.subarray(psb.oStrings, tableEnd)
  const stringEnd = Math.max(0, ...stringOffsets.map((off, i) => off + Buffer.byteLength(psb.strings[i]) + 1)),
    stringData = raw.subarray(psb.oStringData, psb.oStringData + stringEnd)
  const entries = value(root),
    header = Buffer.alloc(56),
    pieces = [header]
  let size = header.length
  header.write('PSB\0', 0, 'latin1')
  header.writeUInt16LE(4, 4)
  header.writeUInt32LE(56, 8)
  const put = (field, data) => {
    header.writeUInt32LE(size, field)
    pieces.push(data)
    size += data.length
    if (size > MAX) throw Error('CatSystem embedded PSB size bound')
  }
  put(12, nameData)
  put(16, stringTable)
  put(20, stringData)
  put(36, entries)
  const blocks = (items, field) => {
    let n = 0
    const offsets = items.map((b) => {
      const off = n
      n += b.length
      return off
    })
    put(field, integerArray(offsets))
    put(field + 4, integerArray(items.map((b) => b.length)))
    put(field + 8, Buffer.concat(items))
  }
  blocks(resources, 24)
  blocks(extras, 44)
  header.writeUInt32LE(adler32(Buffer.concat([header.subarray(8, 40), header.subarray(44, 56)])), 40)
  return Buffer.concat(pieces)
}
