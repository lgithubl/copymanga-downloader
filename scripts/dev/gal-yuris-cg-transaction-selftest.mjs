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
  call('es.STEXEC', 'char2', 'next_character', 0),
  call('es.SP.CG.SET', 3, 'cg_b'),
  call('es.SP.SET.SET', 'CG2'),
  text('Another CG'),
  call('es.SP.DELALL.SET', 'char2'),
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
  !stateAt(scene, 2).overlays.some((o) => o.slot.startsWith('yuris:char1')),
  'Native MAC.EV DELALL removes previous portraits, including bodies',
)
assert.deepEqual(
  stateAt(scene, 4).overlays.map((o) => o.slot),
  ['yuris:char2'],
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

const departing = parse(
  JSON.stringify({
    format: 'yuris-ystb/1',
    commands: [
      call('MAC.BG', 'room'),
      call('es.STEXEC', 'char1', 'portrait'),
      text('Before departure'),
      call('es.STEXEC', 'char1', ''),
      text('After departure'),
      call('es.SP.DEL.SET', 'BG', 1),
      text('Background removed'),
    ],
  }),
)
assert.equal(stateAt(departing, 1).overlays.length, 0, 'STEXEC with empty image removes portrait')
assert.equal(stateAt(departing, 2).bg, null, 'DEL BG addresses the primary background surface')
console.log('PASS native scene change cleanup, empty STEXEC departure and canonical BG deletion')

const opening = parse(
  JSON.stringify({
    format: 'yuris-ystb/1',
    commands: [
      call('es.SP.CG.SET', 3, 'opening'),
      call('es.SP.X.SET', 172, -136, 3000, 1, 1),
      call('es.SP.Y.SET', -84, 68, 3000, 1, 1),
      call('es.SP.Z.SET', 150, 160, 3000, 1, 1),
      call('es.SP.SET.SET', 'CG2'),
      text('Moving opening'),
    ],
  }),
)
const moving = stateAt(opening, 0).overlays[0]
assert.ok(moving.motion, 'Original timed sprite transaction produces motion')
assert.equal(moving.motion.seconds, 3)
const { transformPose } = await import('../../web/static/gal-overlay-animation.js')
const a = transformPose(moving.motion, 0),
  mid = transformPose(moving.motion, 1.5),
  z = transformPose(moving.motion, 3)
assert.ok(Math.abs(a.scaleX - Math.SQRT2) < 1e-10, 'ERIS depth150 projects to sqrt(2), not 150% or render priority')
assert.ok(Math.abs(z.scaleX - 4 * 2 ** -1.6) < 1e-10)
assert.ok(mid.x < a.x && mid.x > z.x)
assert.equal(z.moving, false)
assert.ok(moving.z < 10, 'Depth does not alter overlay priority')
console.log('PASS original 3-second ERIS XYZ transaction, depth projection and finite easing')

const { scaleCommandTime } = await import('../../web/static/gal-engine.js')
assert.equal(scaleCommandTime(moving, 2).motion.channels.depth.seconds, 1.5)
assert.equal(moving.motion.channels.depth.seconds, 3)
console.log('PASS depth channel speed follows player speed without mutating cached scene')
const replacement = parse(
  JSON.stringify({
    format: 'yuris-ystb/1',
    commands: [
      call('es.STEXEC', 'char1', 'closeup_face'),
      call('es.SP.BX.SET', 100, 150, 0, 1, 1),
      call('es.SP.SET.SET', 'char1'),
      text('Close-up before room change'),
      call('MAC.BG', 'room'),
      call('es.STEXEC', 'char3', 'new_face'),
      text('RP007 room shot'),
      call('MAC.EV', 'next_cg'),
      text('RP007 new CG'),
    ],
  }),
  { imageAliases: { closeup: 'closeup_body' } },
)
assert.ok(stateAt(replacement, 0).overlays.some((o) => o.slot === 'yuris:char1:body'))
assert.deepEqual(
  stateAt(replacement, 1).overlays.map((o) => o.slot),
  ['yuris:char3'],
)
assert.deepEqual(stateAt(replacement, 2).overlays, [])
assert.equal(stateAt(replacement, 2).bg.src, 'next_cg')
console.log('PASS RP007 close-up -> room portrait -> new CG lifecycle including body removal')
