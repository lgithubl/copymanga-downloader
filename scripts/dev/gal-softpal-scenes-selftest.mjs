import assert from 'node:assert/strict'
import { softpalScenes } from '../../web/library/gal/softpal-native.mjs'
const row = (pc, op, ...args) => ({ pc, op, args }),
  program = (rows, points = []) => ({
    instructions: new Map(rows.map((r) => [r.pc, r])),
    points,
    names: ['REP_LABEL00', 'REP_LABEL01'],
    text: () => '',
  }),
  catalog = (rows, points = [], labels = ['REP_LABEL00']) => softpalScenes(program(rows, points), labels)
for (const id of [0x20002, 0x2000f, 0x20010, 0x20011, 0x20012, 0x20013]) {
  const r = catalog([row(0, 32), row(4, 23, id), row(8, 23, id), row(12, 31, 0), row(16, 23, 0x12000d)])
  assert.equal(r.special[0]?.entry, 0, 'same dialogue family: ' + id.toString(16))
}
const wrapped = catalog(
  [
    row(0, 32),
    row(4, 11, 1),
    row(8, 31, 0),
    row(12, 23, 0x12000d),
    row(100, 32),
    row(104, 11, 2),
    row(200, 32),
    row(204, 23, 0x20002),
    row(208, 23, 0x20002),
  ],
  [100, 200],
)
assert.equal(wrapped.special[0]?.entry, 100, 'retain the called wrapper and its native setup')
const reset = catalog([row(0, 32), row(4, 31, 0), row(8, 23, 0x12000d)])
assert.equal(reset.special.length, 0, 'unlock/reset is not a scene')
assert.deepEqual(
  reset.unresolvedReplays.map((r) => r.id),
  ['REP_LABEL00'],
  'report gaps without blocking valid scripts',
)
const cyclic = catalog(
  [row(0, 32), row(4, 11, 1), row(8, 31, 0), row(12, 23, 0x12000d), row(100, 32), row(104, 11, 1)],
  [100],
)
assert.equal(cyclic.special.length, 0, 'recursive wrapper without dialogue is not narrative')
assert.equal(cyclic.unresolvedReplays.length, 1)
console.log(
  'PASS Softpal scene discovery: shared text calls, wrapper initialization, reset rejection, cycles and unresolved diagnostics',
)

// Real compiler pattern: MOV label -> register -> second register -> PUSH.
const copied = catalog([
  row(0, 32, 0),
  row(4, 23, 0x20002),
  row(8, 23, 0x20002),
  row(12, 1, 0x40000002, 0),
  row(16, 1, 0x40000000, 0x40000002),
  row(20, 31, 0x40000000),
  row(24, 23, 0x12000d),
])
assert.equal(copied.special[0]?.entry, 0)
// The common label-setting helper receives an argument; retain its caller scene.
const forwarded = catalog(
  [
    row(0, 32, 0),
    row(4, 23, 0x20002),
    row(8, 23, 0x20002),
    row(12, 1, 0x40000001, 0),
    row(16, 31, 0x40000001),
    row(20, 11, 1),
    row(100, 32, 1),
    row(104, 1, 0x40000000, 0x80000001),
    row(108, 31, 0x40000000),
    row(112, 23, 0x12000d),
    row(116, 33, 1),
    row(120, 24),
  ],
  [100],
)
assert.equal(forwarded.special[0]?.entry, 0)
assert.deepEqual(forwarded.unresolvedReplays, [])
const ambiguous = catalog(
  [
    row(0, 32, 0),
    row(4, 23, 0x20002),
    row(8, 23, 0x20002),
    row(12, 1, 0x40000000, 0),
    row(16, 10, 1, 0x20000000),
    row(20, 1, 0x40000000, 1),
    row(24, 31, 0x40000000),
    row(28, 23, 0x12000d),
  ],
  [24],
  ['REP_LABEL00', 'REP_LABEL01'],
)
assert.equal(ambiguous.special.length, 0, 'never guess a name across a branch join')
assert.equal(ambiguous.unresolvedReplays.length, 2)
console.log('PASS real compiler MOV/argument checkpoint patterns and conservative branch joins')
const bulk = catalog([
  row(0,32,0),row(4,23,0x20002),row(8,23,0x20002),row(12,11,1),
  row(100,32,0),row(104,31,0),row(108,23,0x12000d),row(112,31,1),row(116,23,0x12000d),
],[100],['REP_LABEL00','REP_LABEL01'])
assert.equal(bulk.special.length,0,'a bulk-unlock helper must not turn its caller into two replay scenes')
assert.equal(bulk.unresolvedReplays.length,2)
console.log('PASS bulk-unlock helper does not create invented replay bodies')
