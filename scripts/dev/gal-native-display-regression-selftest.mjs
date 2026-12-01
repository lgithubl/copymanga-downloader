// Native draw-list sequence from Miyuki_rp11 and E-ris STEXEC from RP_012.
import assert from 'node:assert/strict'
import * as bishop from '../../web/library/gal/adapters/bishop-bsx.mjs'
import * as yuris from '../../web/library/gal/adapters/yuris-ystb.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const files = ['base', 'face0', 'face4', 'patchA', 'patchB', 'nextBase', 'nextPatch'].map(
  (n) => 'arc/res/' + n + '.png',
)
const ctx = await bishop.prepare({
  files,
  texts: Object.fromEntries(
    files.map((p, i) => [
      p + '.pos.json',
      JSON.stringify({ width: i ? 80 : 1024, height: i ? 60 : 768, x: i ? 400 : 0, y: i ? 110 : 0 }),
    ]),
  ),
  toResourcePath: (r) => r.replace(/^arc\/res\//, ''),
})
const records = [],
  strings = []
let at = 0
const push = (r) => {
  records.push({ at, next: at + 1, ...r })
  at++
}
const reg = (n, v) => push({ op: 18, a: [260, n], b: typeof v === 'string' ? [257, strings.push(v) - 1] : [256, v] })
const load = (f, mode) => {
  reg(1, f)
  reg(2, mode)
  push({ op: 30 })
}
const line = (t) => push({ op: 29, text: t })
load('base', 1)
load('face0', 2)
load('patchA', 16)
load('patchB', 16)
line('Initial composed CG')
reg(1, 1)
reg(2, 'face4')
push({ op: 33 })
line('Only the expression changes')
load('nextBase', 1)
load('nextPatch', 16)
line('New CG clears old composition')
reg(1, 1)
reg(2, -1)
push({ op: 34 })
line('Remove above base')
push({ op: 10 })
const scene = bishop.parse(
  JSON.stringify({
    format: 'bishop-bsx/1',
    name: 'fixture',
    functions: [{ name: 'opening', at: 0 }],
    strings,
    records,
  }),
  ctx,
)
assert.deepEqual(
  stateAt(scene, 0)
    .overlays.toSorted((a, b) => a.z - b.z)
    .map((x) => x.src),
  ['base.png', 'face0.png', 'patchA.png', 'patchB.png'],
)
assert.deepEqual(
  stateAt(scene, 1)
    .overlays.toSorted((a, b) => a.z - b.z)
    .map((x) => x.src),
  ['base.png', 'face4.png', 'patchA.png', 'patchB.png'],
)
assert.deepEqual(
  stateAt(scene, 2)
    .overlays.toSorted((a, b) => a.z - b.z)
    .map((x) => x.src),
  ['nextBase.png', 'nextPatch.png'],
)
assert.deepEqual(
  stateAt(scene, 3)
    .overlays.toSorted((a, b) => a.z - b.z)
    .map((x) => x.src),
  ['nextBase.png'],
)
console.log('PASS BISHOP ordered base/expression/additive patches, indexed replacement and range removal')
const expr = (v) => {
  if (typeof v === 'number') {
    const b = Buffer.alloc(7)
    b[0] = 0x49
    b.writeUInt16LE(4, 1)
    b.writeInt32LE(v, 3)
    return b.toString('hex')
  }
  const b = Buffer.from('"' + v + '"')
  return Buffer.concat([Buffer.from([0x4d, b.length, 0]), b]).toString('hex')
}
const call = (label, ...vals) => ({
  name: 'GOSUB',
  args: [
    { name: '#', hex: expr(label) },
    ...vals.map((v, i) => ({ name: (typeof v === 'number' ? 'PINT' : 'PSTR') + (i ? i + 1 : ''), hex: expr(v) })),
  ],
})
const text = (t) => ({ name: 'WORD', args: [{ name: 'TEXT', hex: Buffer.from(t).toString('hex') }] })
const commands = [
  call('es.STEXEC', 'char1', 'han_pose', 0, -300),
  call('es.STEXEC', 'char2', 'man_pose', 250, 240, 30),
  call('es.SP.Y.SET', 5, -30),
  call('es.SP.SET.SET', 'char2', '', 0, 0),
  text('Before expression change'),
  call('es.STEXEC', 'char2', 'man_face', 250),
  text('Expression keeps placement'),
  call('es.STEXEC', 'char1', 'han_face', 250),
  text('Other character also stays placed'),
  { name: 'RETURN', args: [] },
]
const y = yuris.parse(JSON.stringify({ format: 'yuris-ystb/1', commands }), { opts: yuris.DEFAULT_OPTIONS })
const poses = (i) => stateAt(y, i).overlays.map((p) => [p.slot, p.src, p.x, p.y])
assert.deepEqual(poses(0), [
  ['yuris:char1', 'han_pose', -300, 0],
  ['yuris:char2', 'man_pose', 240, -30],
])
assert.deepEqual(poses(1), [
  ['yuris:char1', 'han_pose', -300, 0],
  ['yuris:char2', 'man_face', 240, -30],
])
assert.deepEqual(poses(2), [
  ['yuris:char1', 'han_face', -300, 0],
  ['yuris:char2', 'man_face', 240, -30],
])
console.log('PASS E-ris explicit STEXEC positions and persistent transforms on expression/pose changes')
// Body candidates come from the native declarations; a matching filename alone
// must not cause an unrelated image to be prepended.
const parts = yuris.parse(
  JSON.stringify({
    format: 'yuris-ystb/1',
    commands: [
      ...commands.slice(0, -1),
      call('es.SP.DEL.SET', 'char2'),
      text('Character removed'),
      { name: 'RETURN', args: [] },
    ],
  }),
  {
    opts: yuris.DEFAULT_OPTIONS,
    imageAliases: { han: 'han', man: 'man' },
    imageOrigins: { han: [400, 350], man: [640, 435] },
  },
)
const sorted = (i) => stateAt(parts, i).overlays.toSorted((a, b) => a.z - b.z)
assert.deepEqual(
  sorted(0).map((p) => p.src),
  ['han', 'han_pose', 'man', 'man_pose'],
)
assert.deepEqual(
  sorted(1).map((p) => p.src),
  ['han', 'han_pose', 'man', 'man_face'],
)
assert.ok(
  sorted(1)
    .filter((p) => p.src.startsWith('man'))
    .every((p) => p.x === 240 && p.y === -30),
)
assert.deepEqual(
  sorted(3).map((p) => p.src),
  ['han', 'han_face'],
)
assert.deepEqual(sorted(1).find((p) => p.src === 'man').origin, [640, 435])
console.log('PASS declared E-ris body + expression composition, synchronized placement and complete character removal')
const transaction = yuris.parse(
  JSON.stringify({
    format: 'yuris-ystb/1',
    commands: [
      call('es.STEXEC', 'char2', 'man_pose', 0, 240, -30),
      call('es.STEXEC', 'char1', 'han_pose', 0, -300),
      call('es.SP.A.SET', 256, 0, 250),
      call('es.SP.Y.SET', 5, 30, 250),
      text('Property transaction not yet committed'),
      call('es.SP.SET.SET', 'char2', '', 0, 0),
      text('Only character two fades'),
      { name: 'RETURN', args: [] },
    ],
  }),
  { opts: yuris.DEFAULT_OPTIONS, imageAliases: { han: 'han', man: 'man' } },
)
assert.ok(stateAt(transaction, 0).overlays.every((p) => p.alpha !== 0))
assert.ok(
  stateAt(transaction, 1)
    .overlays.filter((p) => p.slot.startsWith('yuris:char2'))
    .every((p) => p.alpha === 0 && p.y === 30),
)
assert.ok(
  stateAt(transaction, 1)
    .overlays.filter((p) => p.slot.startsWith('yuris:char1'))
    .every((p) => p.alpha !== 0 && p.y === 0),
)
console.log('PASS E-ris property transaction commits to SET.SET target, not previous speaker/portrait')
