// BSXScript 3.x table/record layout, cross-checked with BSXScript_Tool and BaeSenX.
// Decode exact records, never search arbitrary bytes for apparent dialogue.
function text(b, p, end = b.length) {
  if (p < 0 || p > end) throw Error('BSX string offset')
  let q = p
  while (q + 2 <= end && b.readUInt16LE(q) !== 0) q += 2
  if (q + 2 > end) throw Error('BSX unterminated UTF16')
  return b.toString('utf16le', p, q)
}
export function decodeBsx(b, { name = 'bsxx' } = {}) {
  if (!/^BSXScript\s*3\.[0-3]\0/.test(b.toString('ascii', 0, 16))) throw Error('Only BSXScript 3.0–3.3 supported')
  const u = (o) => b.readUInt32LE(o),
    i = (o) => b.readInt32LE(o),
    tables = []
  for (const h of [0x38, 0x48, 0x58, 0x68, 0x78, 0x88, 0x98]) {
    const off = u(h),
      size = u(h + 4),
      base = u(h + 8),
      len = u(h + 12),
      stride = h === 0x38 ? 8 : 4
    if (off + size > b.length || base + len > b.length || size % stride) throw Error('BSX table outside file')
    const rows = []
    for (let p = off; p < off + size; p += stride)
      rows.push(
        h === 0x38
          ? { at: u(p), name: text(b, base + u(p + 4) * 2, base + len) }
          : text(b, base + u(p) * 2, base + len),
      )
    tables.push(rows)
  }
  const base = u(0x2c),
    length = u(0x30)
  if (base + length > b.length) throw Error('BSX code outside file')
  const code = b.subarray(base, base + length),
    records = []
  let p = 0
  while (p < code.length) {
    const at = p,
      op = code[p]
    let n = 1
    const r = { at, op }
    if ([3, 4, 5, 6, 7, 8, 9, 0x34, 0x36, 0x38].includes(op)) {
      n = 5
      if (p + n > code.length) throw Error('BSX target truncated')
      r.target = code.readInt32LE(p + 1)
    } else if ((op >= 0xc && op <= 0x19) || (op >= 0x3a && op <= 0x3c)) {
      n = 18
      if (p + n > code.length) throw Error('BSX operands truncated')
      r.dest = code.readInt32LE(p + 2)
      r.a = [code.readUInt16LE(p + 6), code.readInt32LE(p + 8)]
      r.b = [code.readUInt16LE(p + 12), code.readInt32LE(p + 14)]
    } else if ([0x1a, 0x1b, 0x1c, 0x3d].includes(op)) {
      n = 12
      if (p + n > code.length) throw Error('BSX unary truncated')
      r.a = [code.readUInt16LE(p + 6), code.readInt32LE(p + 8)]
    } else if (op === 0x1d) {
      if (p + 6 > code.length) throw Error('BSX message truncated')
      const type = code[p + 1],
        id = code.readUInt32LE(p + 2)
      r.text = tables[6][id]
      if (r.text === undefined) throw Error('BSX message id outside table')
      n = type === 0 ? 6 : 10
      if (type > 0) {
        r.speaker = tables[5][code.readUInt32LE(p + 6)] ?? ''
      }
      if (type === 2 || type === 3) {
        const count = code.readUInt32LE(p + 10)
        if (count > 16 || p + 14 + count * 4 > code.length) throw Error('BSX voice list invalid')
        r.voices = Array.from({ length: count }, (_, j) => tables[1][code.readUInt32LE(p + 14 + j * 4)])
        n = 14 + count * 4
      } else if (type > 3) throw Error('BSX unknown message type')
    } else if (op === 0x33) {
      n = 13
      r.target = code.readInt32LE(p + 1)
      r.option = code.readInt32LE(p + 5)
      r.text = tables[6][code.readUInt32LE(p + 9)]
    } else if (op === 0x3e) {
      if (p + 5 > code.length) throw Error('BSX vector truncated')
      const count = code.readUInt32LE(p + 1)
      n = 5 + count * 4
      if (count > 4096 || p + n > code.length) throw Error('BSX vector size')
      r.values = Array.from({ length: count }, (_, j) => code.readInt32LE(p + 5 + j * 4))
    } else if (op > 0x41) throw Error(`BSX unknown opcode 0x${op.toString(16)} @${at}`)
    if (p + n > code.length) throw Error(`BSX truncated record @${at}`)
    r.next = p + n
    records.push(r)
    p += n
  }
  return {
    format: 'bishop-bsx/1',
    name,
    functions: tables[0],
    strings: tables[1],
    variables: tables.slice(2, 5),
    records,
  }
}
