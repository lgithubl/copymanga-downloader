import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { sasValue, sasInstruction, sasProgram } from '../../web/library/gal/sas5-data.mjs'
import { sasArchive, sasImage, sasRgba, sasAudioBytes, sasUnpack } from '../../web/library/gal/sas5-archive.mjs'
const op = (op, value = null) => ({ op, value }),
  work = await mkdtemp(path.join(os.tmpdir(), 'sas5-format-'))
// One executor can have repeated argument IDs: the native replay table does.
const u16 = (n) => {
    const b = Buffer.alloc(2)
    b.writeUInt16LE(n)
    return b
  },
  arg = (id, n) => Buffer.concat([Buffer.from([id]), u16(3), Buffer.from([19, n, 255])]),
  code = Buffer.concat([Buffer.from([27, 16, 0]), arg(0, 1), arg(1, 2), arg(0, 0), arg(1, 3), Buffer.from([255])]),
  ins = sasInstruction({ code, types: [], encoding: 'shift_jis' }, 0)
assert.equal(ins.arguments.length, 4)
assert.deepEqual(
  ins.arguments.map((a) => a.id),
  [0, 1, 0, 1],
)
assert.equal(ins.next, code.length)
// Actual call-frame convention: caller owns the return slot and cleans arguments.
const fn = [op(86), op(88, 254), op(19, 1), op(128), op(89, 253), op(87), op(17)],
  expr = [op(84), op(19, 12), op(14, 100), op(82), op(255)]
assert.equal(sasValue(expr, [], {}, null, { 100: fn }), 13)
const types = [{ name: 'Global', type: { fields: [{ name: 'value' }] } }],
  variables = { 0: { __type: 0, value: 6 } },
  increment = [op(42, 0), op(84), op(36), op(80), op(50), op(81), op(80), op(50), op(19, 1), op(128), op(62), op(255)]
assert.equal(sasValue(increment, types, variables), 6)
assert.equal(variables[0].value, 7)
assert.throws(() => sasValue([op(14, 42)], []), /function absent/)
assert.throws(() => sasProgram(Buffer.from('SEC5' + String.fromCharCode(0, 0, 0, 0))), /version/)
const image = (flags, w, h, stride, data, x = 0, y = 0) => {
  const b = Buffer.alloc(72)
  b.writeUInt16LE(flags)
  b.writeUInt32LE(data.length, 8)
  b.writeUInt32LE(data.length, 16)
  b.writeInt32LE(x, 24)
  b.writeInt32LE(y, 28)
  b.writeUInt32LE(w, 32)
  b.writeUInt32LE(h, 36)
  b.writeInt32LE(stride, 40)
  return Buffer.concat([b, data])
}
const base = image(0x1c, 2, 1, 8, Buffer.from([0, 0, 255, 0, 255, 0, 0, 0])),
  diff = Buffer.alloc(21)
diff.writeUInt32LE(0)
diff.writeUInt32LE(0, 4)
diff.writeUInt32LE(1, 8)
diff.writeUInt16LE(1, 12)
diff.writeUInt16LE(1, 14)
diff.writeUInt16LE(1, 16)
diff.set([255, 0, 0], 18)
const changed = image(0x81c, 2, 1, 8, diff),
  layers = Buffer.from([0, 0, 0, 0, 0]),
  combined = image(0x103c, 2, 1, 0, layers),
  head = Buffer.alloc(32 + 3 * 8)
head.write('iar ')
head.writeUInt16LE(4, 4)
head.writeUInt32LE(3, 24)
head.writeUInt32LE(3, 28)
let at = head.length
for (const [i, b] of [base, changed, combined].entries()) {
  head.writeBigUInt64LE(BigInt(at), 32 + i * 8)
  at += b.length
}
const file = path.join(work, 'test.iar')
await writeFile(file, Buffer.concat([head, base, changed, combined]))
const entries = await sasArchive(file)
assert.deepEqual([...sasRgba(await sasImage(entries, 0))], [255, 0, 0, 255, 0, 255, 0, 255])
assert.deepEqual([...sasRgba(await sasImage(entries, 1))], [255, 0, 0, 255, 0, 0, 255, 255])
assert.deepEqual([...sasRgba(await sasImage(entries, 2))], [255, 0, 0, 255, 0, 255, 0, 255])
assert.deepEqual([...sasUnpack(Buffer.from([255, 255, 1, 2, 3]), 3)], [1, 2, 3])
assert.throws(() => sasUnpack(Buffer.from([0, 0, 0]), 2), /bounds/)
const ogg = Buffer.from('OggS-sample'),
  war2 = Buffer.concat([Buffer.from([0x42]), Buffer.alloc(12), ogg])
assert.deepEqual(sasAudioBytes(war2, 'war2'), ogg)
assert.deepEqual(sasAudioBytes(ogg, 'war ', 2), ogg)
const wav = Buffer.alloc(8 + 16 + 4)
wav.writeUInt32LE(16)
wav.writeUInt32LE(4, 4)
wav.writeUInt16LE(1, 8)
wav.writeUInt16LE(1, 10)
wav.writeUInt32LE(44100, 12)
wav.writeUInt32LE(88200, 16)
wav.writeUInt16LE(2, 20)
wav.writeUInt16LE(16, 22)
const converted = sasAudioBytes(wav, 'war ', 0)
assert.equal(converted.toString('ascii', 0, 4), 'RIFF')
assert.equal(converted.readUInt32LE(40), 4)
console.log(
  'PASS SAS5 repeated arguments, call frames, variable mutation, bounded IAR pixels/diffs/composites, WAR/WAR2 wrappers:',
  work,
)
