// NEKOSDK_ADVSCRIPT2 node records (format reference: adsf0427/nekosdk_tools).
// Keep numeric fields and source offsets: unsupported behavior remains diagnosable.
const sjis = new TextDecoder('shift-jis')
export function decodeNekoScript(b, { name = '', arc = '' } = {}) {
  if (b.subarray(0, 19).toString('ascii') !== 'NEKOSDK_ADVSCRIPT2\0') throw Error('Not NEKOSDK_ADVSCRIPT2')
  let p = 23
  const count = b.readUInt32LE(19)
  if (count > 100000) throw Error('Neko node count exceeds limit')
  const nodes = [],
    ids = new Set()
  for (let i = 0; i < count; i++) {
    const at = p
    if (p + 212 > b.length) throw Error(`Neko node truncated at ${p}`)
    const fields = Array.from({ length: 53 }, (_, j) => b.readInt32LE(p + j * 4))
    p += 212
    const strings = []
    for (let j = 0; j < 33; j++) {
      if (p + 4 > b.length) throw Error('Neko string header truncated')
      const n = b.readUInt32LE(p)
      p += 4
      if (n > 4 * 1024 * 1024 || p + n > b.length) throw Error('Neko string outside node')
      strings.push(sjis.decode(b.subarray(p, p + n)).replace(/\0+$/, ''))
      p += n
    }
    if (ids.has(fields[0])) throw Error('Duplicate Neko node id')
    ids.add(fields[0])
    nodes.push({ id: fields[0], type: fields[1], op: fields[3], next: fields[36], at, fields, strings })
  }
  if (p !== b.length) throw Error('Neko trailing bytes not understood')
  return { format: 'nekosdk-advscript2/1', name, arc, nodes }
}
