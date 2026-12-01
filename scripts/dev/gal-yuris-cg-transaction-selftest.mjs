import assert from 'node:assert/strict'
import { parse } from '../../web/library/gal/adapters/yuris-ystb.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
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
const call = (name, ...a) => ({
  name: 'GOSUB',
  args: [
    { name: '#', hex: expr(name) },
    ...a.map((v, i) => ({ name: (typeof v === 'number' ? 'PINT' : 'PSTR') + (i ? i + 1 : ''), hex: expr(v) })),
  ],
})
const text = (t) => ({ name: 'WORD', args: [{ name: 'TEXT', hex: Buffer.from(t).toString('hex') }] })
const commands = [
  call('es.STEXEC', 'char1', 'heroine', 0, -200),
  call('es.SP.CG.SET', 3, 'cg_a', '', 0, 0),
  call('es.SP.X.SET', 172, -136, 3000),
  call('es.SP.Y.SET', -84, 68, 3000),
  text('Image setters do not draw yet'),
  call('es.SP.SET.SET', 'CG2', '', 0, 0),
  text('Prepared CG belongs to CG2'),
  call('MAC.EV', 'cg_a', -1, 500, '', -1, -2, -2, 0),
  text('Normal CG replaces temporary scene surfaces'),
  call('es.SP.CG.SET', 3, 'cg_b'),
  call('es.SP.SET.SET', 'CG2'),
  text('Another CG'),
  call('es.SP.DELALL.SET', 'char1'),
  text('Keep only the named character'),
  { name: 'RETURN', args: [] },
]
const scene = parse(JSON.stringify({ format: 'yuris-ystb/1', commands }))
assert.deepEqual(
  stateAt(scene, 0).overlays.map((o) => o.slot),
  ['yuris:char1'],
)
const staged = stateAt(scene, 1).overlays.find((o) => o.slot === 'yuris:CG2')
assert.ok(staged)
assert.equal(staged.src, 'cg_a')
assert.equal(staged.x, -136)
assert.equal(staged.y, 68)
assert.equal(stateAt(scene, 2).bg.src, 'cg_a')
assert.ok(!stateAt(scene, 2).overlays.some((o) => o.src === 'cg_a'), 'CG has only one current scene surface')
assert.ok(
  stateAt(scene, 2).overlays.some((o) => o.slot === 'yuris:char1'),
  'CG cleanup does not indiscriminately erase unrelated character state',
)
assert.deepEqual(
  stateAt(scene, 4).overlays.map((o) => o.slot),
  ['yuris:char1'],
)
console.log(
  'PASS E-ris image/transform transactions, explicit target binding, CG replacement and native keep-list cleanup',
)

// The wrapper's name is supplied by the game's native label table, not an ID
// allow-list. Parameter four forwards the numeric duration; parameter one the CG.
const { yurisForwarders } = await import('../../web/library/gal/native-vn-catalogs.mjs')
const { intersectYurisKeys } = await import('../../web/library/gal/yuris.mjs')
assert.deepEqual(
  intersectYurisKeys(
    [
      [1, 2, 3, 4],
      [5, 2, 3, 4],
    ],
    [[5, 2, 3, 4]],
  ),
  [[5, 2, 3, 4]],
)
assert.throws(() => intersectYurisKeys([[1, 2, 3, 4]], [[5, 2, 3, 4]]), /key/i)
assert.throws(() => intersectYurisKeys(null, []), /key/i)
const forwardedCall = {
  name: 'GOSUB',
  args: [
    { name: '#', hex: expr('MAC.EV') },
    { name: 'PSTR', hex: '5603002437004201000129010000' },
    { name: 'PFLT2', hex: '5603004035004201000429010000' },
  ],
}
const reset = {
  name: 'LET',
  args: [
    { name: '#0', assign: 0, hex: '48030024c704' },
    { name: '#0', assign: 0, hex: expr('') },
  ],
}
const definitions = [{ id: 42, commands: [forwardedCall, reset, { name: 'RETURN', args: [] }] }]
const forwarders = yurisForwarders(definitions, [{ name: 'SomeGame.Draw', script: 42, pc: 0 }])
assert.ok(forwarders['SomeGame.Draw'])
const forwarded = parse(
  JSON.stringify({
    format: 'yuris-ystb/1',
    commands: [
      call('SomeGame.Draw', 'scene_cg', 'effect', 1, 200),
      text('Wrapper draws CG'),
      { name: 'RETURN', args: [] },
    ],
  }),
  { forwarders },
)
assert.equal(stateAt(forwarded, 0).bg.src, 'scene_cg')
assert.deepEqual(forwarded.stats.raw, {})
assert.deepEqual(
  yurisForwarders(
    [{ id: 42, commands: [forwardedCall, { name: 'IF', args: [] }, { name: 'RETURN', args: [] }] }],
    [{ name: 'Unsafe', script: 42, pc: 0 }],
  ),
  {},
)
assert.equal(stateAt(scene, 0).overlays[0].src, 'heroine', 'Staged CG must not overwrite previous character')
console.log(
  'PASS structural key intersection and native straight-line wrapper parameter forwarding; branching wrappers rejected',
)
