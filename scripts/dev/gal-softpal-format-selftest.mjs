import assert from 'node:assert/strict'
import { softpalProgram, softpalRun } from '../../web/library/gal/softpal-vm.mjs'
const table = (magic) => {
    const b = Buffer.alloc(16)
    b.write(magic)
    return b
  },
  file = table('$FILE_LIST__'),
  text = table('$TEXT_LIST__'),
  memory = table('$MEM_LIST___')
function fixture(marker = '$', values = [0], jump = 0) {
  const code = Buffer.alloc(jump ? 24 : 16)
  code.write('Sv20')
  code.writeUInt32LE(12, 8)
  if (jump) {
    code.writeUInt32LE(0x10009, 12)
    code.writeUInt32LE(jump, 16)
    code.writeUInt32LE(0x10015, 20)
  } else code.writeUInt32LE(0x10015, 12)
  const points = Buffer.alloc(16 + values.length * 4)
  points.write(marker + 'POINT_LIST_****')
  values.toReversed().forEach((n, i) => points.writeInt32LE(n, 16 + i * 4))
  return [code, points, file, text, memory]
}
for (const marker of ['$', '_']) {
  const data = fixture(marker),
    before = data.map((b) => Buffer.from(b)),
    p = softpalProgram(...data)
  assert.equal(softpalRun(p).halt, 'end')
  data.forEach((b, i) => assert.deepEqual(b, before[i], 'source is read-only'))
}
for (const marker of ['$', '_']) {
  const p = softpalProgram(...fixture(marker, [0, -1, 0]))
  assert.deepEqual(p.points, [12, null, 12], 'unused slot keeps its label number')
  assert.equal(softpalRun(p).halt, 'end')
}
assert.throws(() => softpalRun(softpalProgram(...fixture('$', [0, -1, 8], 2))), /unused point 2/)
assert.throws(() => softpalProgram(...fixture('$', [0, -2])), /POINT target outside code/)
assert.throws(() => softpalProgram(...fixture('$', [1])), /POINT target outside code/)
assert.throws(() => softpalProgram(...fixture('!')), /table signature/)
console.log(
  'PASS encrypted/plain POINT markers, stable unused slots, strict used-target validation, source immutability',
)
