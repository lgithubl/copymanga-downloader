import assert from 'node:assert/strict'
import { executeCatScene } from '../../web/library/gal/catsystem2-script.mjs'
const rows = ['bg 0 bg_test', 'cg 0 e_test', 'eg 0 $00ffffff', 'pl 1 alpha 0', 'pl 0 alpha 128'].map(
  (text, offset) => ({ type: 48, text, offset }),
)
const ctx = {
  options: { initialVariables: {}, initialStrings: {}, maxCommands: 100, maxVisits: 10 },
  imagePlanes: { 'bg:0': 0, 'cg:0': 1, 'eg:0': 0 },
  program: () => rows,
  sceneIds: new Set(),
}
const output = executeCatScene({ source: 'test' }, ctx).map((r) => r.text)
assert.deepEqual(output, [
  'bg 0 bg_test',
  'cg 1000 e_test',
  'eg 30000 $00ffffff',
  'pl 1000 alpha 0',
  'pl 0 alpha 128',
  'pl 30000 alpha 128',
])
const nested = {
  ...ctx,
  program: () => [
    { type: 48, text: '#10=2', offset: 0 },
    { type: 48, text: 'if (#10==2)', offset: 1 },
    { type: 48, text: 'if (#10==3) (#10=5)', offset: 2 },
    { type: 32, text: '正文', offset: 3 },
    { type: 48, text: 'endif', offset: 4 },
    { type: 2, text: '', offset: 5 },
  ],
}
assert.equal(executeCatScene({ source: 'test' }, nested).filter((r) => r.type === 32).length, 1)
console.log('PASS distinct native image banks, parent-plane targeting and nested conditions')
const { prepare, parse } = await import('../../web/library/gal/adapters/catsystem-cstx.mjs')
const { stateAt } = await import('../../web/static/gal-engine.js')
const renderCtx = prepare({
  texts: {
    'arc/native.json': JSON.stringify({
      format: 'catsystem-context/1',
      media: {},
      profiles: {},
      scenes: [],
      stage: [1024, 768],
    }),
  },
})
renderCtx.native = true
renderCtx.imageRecipe = () => 'test.png'
const rendered = parse(
  JSON.stringify({
    format: 'catsystem-scene/1',
    source: 'native.cst',
    rows: [
      { type: 48, text: 'cg 1000 test 35 -15 24 2', offset: 10 },
      { type: 32, text: 'body', offset: 20 },
      { type: 2, text: '', offset: 30 },
    ],
  }),
  renderCtx,
)
assert.equal(stateAt(rendered, 0).overlays[0].x, 35 - 512)
assert.equal(stateAt(rendered, 0).overlays[0].y, -15 - 384)
const diagnostic = parse(
  JSON.stringify({
    format: 'catsystem-scene/1',
    source: 'native.cst',
    rows: [
      { type: 48, text: 'cg 1000 arc 48 180 360 0 4', offset: 40 },
      { type: 32, text: 'body', offset: 50 },
      { type: 2, text: '', offset: 60 },
    ],
  }),
  renderCtx,
)
assert.deepEqual(diagnostic.stats.unresolved, {})
assert.equal(diagnostic.stats.raw['pl:arc'], 1)
assert.equal(diagnostic.steps[0].commands.find((c) => c.op === 'raw').args.offset, 40)
console.log(
  'PASS native draw coordinates with transition arguments and unsupported movement source diagnostics',
)

assert.deepEqual(stateAt(rendered, 0).overlays[0].anchor, [0, 0])
renderCtx.modelDefaults = { 2: [800, 450] }
renderCtx.profileFiles = { demo: 'demo.pfl' }
renderCtx.profiles = {
  'demo.pfl': { charaname: ['a body test'], motname: ['a 0 timeline demo.dif'] },
  'demo.dif': { position: ['-794 212'] },
}
renderCtx.media['test.psz'] = 'test.psb'
const pose = parse(
  JSON.stringify({
    format: 'catsystem-scene/1',
    source: 'native.cst',
    rows: [
      { type: 48, text: 'mpl 2 scale 70% 70%', offset: 10 },
      { type: 48, text: 'mpl 2 pos @ @-270', offset: 20 },
      { type: 48, text: 'mpl 2 demo,a', offset: 30 },
      { type: 32, text: 'body', offset: 40 },
      { type: 2, text: '', offset: 50 },
    ],
  }),
  renderCtx,
)
const native = stateAt(pose, 0).stands[0].parts[0].emote.native
assert.equal(native.x, 800)
assert.equal(native.y, 180)
assert.equal(native.scale, 0.7)
assert.deepEqual(native.origin, [-794, 212])
console.log('PASS native configured model origin survives scale/position before loading the model')

const prePriority = {
  ...ctx,
  media: { 'large_background.hg3': 'background.png' },
  program: () =>
    ['pl 7 pri 5200', 'eg 2 large_background -858 -576 7'].map((text, offset) => ({
      type: 48,
      text,
      offset,
    })),
}
assert.deepEqual(
  executeCatScene({ source: 'test' }, prePriority).map((r) => r.text),
  ['pl 30002 pri 5200', 'eg 30002 large_background -858 -576 7'],
)
console.log('PASS explicit image parent and priority set before the image bank is loaded')

const moveRows = [
  { type: 48, text: 'mpl 2 demo,a', offset: 1 },
  { type: 48, text: 'mpl 2 amove3 48 @+30', offset: 2 },
  { type: 32, text: 'body', offset: 3 },
  { type: 2, text: '', offset: 4 },
]
const moved = stateAt(
  parse(JSON.stringify({ format: 'catsystem-scene/1', source: 'native.cst', rows: moveRows }), renderCtx),
  0,
).stands[0].parts[0].emote.native
assert.equal(moved.x, 830)
assert.equal(moved.y, 450)
console.log('PASS one-axis native motion keeps the other coordinate; frame count is not a position')

const loaded = stateAt(
  parse(
    JSON.stringify({
      format: 'catsystem-scene/1',
      source: 'native.cst',
      rows: [
        { type: 48, text: 'mpl 2 demo,a 600 320', offset: 1 },
        { type: 32, text: 'body', offset: 2 },
        { type: 2, text: '', offset: 3 },
      ],
    }),
    renderCtx,
  ),
  0,
).stands[0].parts[0].emote.native
assert.equal(loaded.x, 600)
assert.equal(loaded.y, 320)
console.log('PASS model load coordinates do not get concatenated into expression selectors')

const unknownScene = parse(
  JSON.stringify({
    format: 'catsystem-scene/1',
    source: 'native.cst',
    rows: [
      { type: 48, text: 'mpl 2 demo,a #571', offset: 1 },
      { type: 32, text: 'body', offset: 2 },
      { type: 2, text: '', offset: 3 },
    ],
  }),
  renderCtx,
)
const unknown = stateAt(unknownScene, 0)
assert.equal(unknown.stands[0].parts[0].emote.native.x, 800)
assert.equal(unknownScene.stats.raw['uninitialized-register'], 1)
console.log('PASS unknown native position registers retain configured position and report source diagnostics')

assert.deepEqual(stateAt(rendered, 0).overlays[0].rect, [0, 0, 1024, 768])
