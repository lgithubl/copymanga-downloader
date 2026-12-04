import { inflateRawSync } from 'node:zlib'
// BinaryPack framing used by CatSystem's managed implementation. CSTX carries
// counted groups of counted UTF-8 strings (BinaryWriter seven-bit lengths).
export function catBinary(data, signature, limit = 64 * 1024 * 1024) {
  if (data.length < 16 || data.toString('latin1', 0, 4) !== signature)
    throw Error('CatSystem ' + signature + ' signature')
  const size = data.readUInt32LE(4),
    packed = data.readUInt32LE(8),
    mode = data.readUInt32LE(12),
    tail = data.length - 16 - packed
  if (tail < 0 || size > limit || size + tail > limit || ![0, 1].includes(mode))
    throw Error('CatSystem ' + signature + ' frame bounds')
  const raw = data.subarray(16, 16 + packed),
    body = mode ? inflateRawSync(raw, { maxOutputLength: size + 1 }) : raw
  if (body.length !== size) throw Error('CatSystem ' + signature + ' decompressed length mismatch')
  return tail ? Buffer.concat([body, data.subarray(16 + packed)]) : body
}
export function decodeCstx(data, { encoding = 'utf-8', source = '' } = {}) {
  const body = catBinary(data, 'CSTX'),
    decoder = new TextDecoder(encoding, { fatal: true })
  let p = 0,
    total = 0
  const need = (n) => {
    if (n < 0 || p + n > body.length) throw Error('CatSystem CSTX truncated at ' + p)
  }
  const variable = () => {
    let value = 0,
      mul = 1
    for (let i = 0; i < 5; i++) {
      need(1)
      const n = body[p++]
      value += (n & 127) * mul
      if (!(n & 128)) return value
      mul *= 128
    }
    throw Error('CatSystem CSTX invalid length at ' + p)
  }
  need(4)
  const count = body.readUInt32LE()
  p = 4
  if (count > 1000000) throw Error('CatSystem CSTX group count bound')
  const chunks = []
  for (let i = 0; i < count; i++) {
    const n = variable(),
      rows = []
    if ((total += n) > 1000000) throw Error('CatSystem CSTX instruction count bound')
    for (let j = 0; j < n; j++) {
      const offset = p,
        size = variable()
      need(size)
      rows.push({ offset, text: decoder.decode(body.subarray(p, p + size)) })
      p += size
    }
    chunks.push(rows)
  }
  if (p !== body.length) throw Error('CatSystem CSTX trailing bytes at ' + p)
  return { format: 'catsystem-cstx/1', source, encoding: decoder.encoding, chunks }
}
