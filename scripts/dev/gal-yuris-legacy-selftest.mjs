import { yurisStorySource } from '../../web/library/gal/native-vn-containers.mjs'
import assert from 'node:assert/strict'
import { yurisImageDefinitions } from '../../web/library/gal/native-vn-catalogs.mjs'
import { yurisExpr } from '../../web/library/gal/yuris.mjs'
import { prepare, parse } from '../../web/library/gal/adapters/yuris-ystb.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
assert.equal(
  yurisExpr('560300248604480300408704290000', { '64:1159': 0 }, { reference: true }),
  '36:1158[0]',
  'array assignment evaluates variable indices as values',
)
const expr = (v) => {
    if (typeof v === 'string') {
      const b = Buffer.from('"' + v + '"')
      return Buffer.concat([Buffer.from([0x4d, b.length, 0]), b]).toString('hex')
    }
    const b = Buffer.alloc(11)
    b[0] = 0x46
    b.writeUInt16LE(8, 1)
    b.writeDoubleLE(v, 3)
    return b.toString('hex')
  },
  call = (label, ...values) => ({
    name: 'GOSUB',
    args: [
      { name: '#', hex: expr(label) },
      ...values.map((v, i) => ({ name: (typeof v === 'string' ? 'PSTR' : 'PFLT') + (i ? i + 1 : ''), hex: expr(v) })),
    ],
  }),
  text = (t) => ({ name: 'WORD', args: [{ name: 'TEXT', hex: Buffer.from(t).toString('hex') }] }),
  ctx = await prepare({
    files: ['arc/res/cg/body_a.png', 'arc/res/cg/body_b.png', 'arc/res/cg/face_a.png', 'arc/res/cg/face_b.png'],
    options: {},
  }),
  commands = [
    call('es.SP.XZ.SET', -999999999996, -999999999996, -150, 200, 0, 1, 1),
    call('es.SP.BXY.SET', 100, 100, 100, 100, 0, 1, 1),
    call('es.STEXEC', 'hero', 'body_a>face_a', 250, -999999999, -999999999, -999999999),
    text('First pose'),
    call('es.STEXEC', 'hero', 'body_b>face_b', 250, -999999999, -999999999, -999999999),
    text('Next expression and body'),
    call('es.SP.ST.SET', 5, '', 250),
    call('es.SP.SET.SET', 'hero'),
    text('Cleared'),
  ],
  scene = parse(JSON.stringify({ format: 'yuris-ystb/1', commands }), ctx)
for (const i of [0, 1]) {
  const sprites = stateAt(scene, i).overlays
  assert.equal(sprites.length, 2)
  assert.ok(sprites.every((s) => s.x === -150 && s.y === 0 && s.scaleX === 1 && s.scaleY === 1))
  assert.equal(sprites.find((s) => s.slot === 'yuris:hero:body').src, 'arc/res/cg/body_' + (i ? 'b' : 'a') + '.png')
  assert.equal(sprites.find((s) => s.slot === 'yuris:hero').src, 'arc/res/cg/face_' + (i ? 'b' : 'a') + '.png')
}
assert.equal(stateAt(scene, 2).overlays.length, 0)
assert.deepEqual(scene.stats.unresolved, {})
const control = parse(
  JSON.stringify({
    format: 'yuris-ystb/1',
    commands: [
      { name: 'IF', args: [{ hex: expr(0) }, { size: 3 }, { size: 8 }] },
      text('Wrong first'),
      { name: 'IFBLEND', args: [] },
      { name: 'ELSE', args: [{ hex: expr(0) }, { size: 6 }] },
      text('Wrong second'),
      { name: 'IFBLEND', args: [] },
      { name: 'ELSE', args: [] },
      text('Correct fallback'),
      { name: 'IFEND', args: [] },
    ],
  }),
)
assert.deepEqual(
  control.steps
    .flatMap((s) => s.commands)
    .filter((c) => c.op === 'text')
    .map((c) => c.segments[0].text),
  ['Correct fallback'],
)
console.log(
  'PASS native array assignments, paired transforms, composite body/face lifecycle, preserved coordinates, ELSEIF and IFBLEND',
)

const indexed = await prepare({
  files: ['arc/res/cg/ev/role_a/CG01_01.png', 'arc/res/cg/ev/role_b/CG01_01.png'],
  options: {},
})
const compositeCg = parse(
  JSON.stringify({ format: 'yuris-ystb/1', commands: [call('MAC.EV', 'role_b/CG01_01'), text('Correct role')] }),
  indexed,
)
assert.equal(stateAt(compositeCg, 0).bg.src, 'arc/res/cg/ev/role_b/CG01_01.png')
const missingCg = parse(
  JSON.stringify({ format: 'yuris-ystb/1', commands: [call('MAC.EV', 'missing/CG01_01'), text('Missing')] }),
  indexed,
)
assert.ok(!stateAt(missingCg, 0).bg?.src)
assert.equal(missingCg.stats.unresolved['missing/CG01_01'], 1)
const interpolation = parse(
  JSON.stringify({
    format: 'yuris-ystb/1',
    commands: [
      text('Hello '),
      { name: '_', args: [{ hex: expr('name') }] },
      text('!'),
      { name: 'RETURNCODE', args: [] },
    ],
  }),
)
assert.equal(interpolation.steps.length, 1)
assert.equal(stateAt(interpolation, 0).text[0].text, 'Hello name!')
console.log(
  'PASS qualified same-name CG isolation, missing-directory diagnostics and native inline text page boundaries',
)

const centerCall = call('es.CGCXY.DEF.SET', 'BODY_A', 410, 300, 0)
for (const a of centerCall.args) a.name = a.name.replace('PFLT', 'PINT')
const legacyDefinitions = yurisImageDefinitions([{ commands: [centerCall] }])
assert.deepEqual(legacyDefinitions.origins.BODY_A, [410, 300])
const anchored = await prepare({
  files: ['arc/res/body_a.png', 'arc/res/face_a.png'],
  texts: {
    'native-catalog.json': JSON.stringify({
      format: 'yuris-catalog/1',
      programs: [],
      replay: [],
      ...legacyDefinitions,
    }),
  },
})
const anchoredScene = parse(
  JSON.stringify({ format: 'yuris-ystb/1', commands: [call('es.STEXEC', 'hero', 'body_a>face_a'), text('Anchored')] }),
  anchored,
)
assert.ok(stateAt(anchoredScene, 0).overlays.every((s) => JSON.stringify(s.origin) === '[410,300]'))
console.log('PASS older native CGCXY signature, case-insensitive body anchor shared with face, and deferred ST removal')

for (const name of [
  'data/script/userscript/flat.txt',
  'data/script/userscript/story/chapter.txt',
  'userscript/flat.txt',
])
  assert.ok(yurisStorySource(name))
for (const name of [
  'data/script/eris/engine.yst',
  'data/script/userdefine/list.txt',
  'userscript/macro/helper.txt',
  'data/script/userscript/system/menu.txt',
])
  assert.ok(!yurisStorySource(name))
console.log('PASS flat and nested native narrative discovery excludes macros, definitions and engine UI')
