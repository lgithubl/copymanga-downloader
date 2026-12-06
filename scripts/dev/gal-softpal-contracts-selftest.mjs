import assert from 'node:assert/strict'
import { parse } from '../../web/library/gal/adapters/softpal-src.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const u32 = (n) => {
    const b = Buffer.alloc(4)
    b.writeUInt32LE(n >>> 0)
    return b
  },
  ins = (op, ...args) => Buffer.concat([u32(0x10000 | op), ...args.map(u32)]),
  header = Buffer.alloc(12)
header.write('Sv20')
header.writeUInt32LE(12, 8)
const code = Buffer.concat([
    header,
    ins(32, 0),
    ins(31, 0x90000000),
    ins(2, 0x90000000, 64),
    ins(31, 300),
    ins(31, 1),
    ins(31, 30),
    ins(23, 0x3000d, 0),
    ins(31, 0),
    ins(31, 1),
    ins(31, -1),
    ins(23, 0x40007, 0),
    ins(31, 0),
    ins(31, 0),
    ins(31, -1),
    ins(23, 0x40007, 0),
    ins(31, 0),
    ins(31, 12),
    ins(31, 0xfffffff),
    ins(31, 0xfffffff),
    ins(23, 0x20002, 0),
    ins(30, 0x90000000),
    ins(33, 0),
    ins(24),
  ]),
  point = Buffer.alloc(16)
point.write('_POINT_LIST_')
const ctx = {
    native: Object.fromEntries(
      Object.entries({
        'script.src': code,
        'point.dat': point,
        'file.dat': Buffer.alloc(16),
        'text.dat': Buffer.concat([Buffer.alloc(16), Buffer.from('contract\0')]),
        'mem.dat': Buffer.alloc(0),
      }).map(([k, b]) => [k, b.toString('base64')]),
    ),
    media: {},
    stage: [1280, 720],
    warnings: [],
    opts: { profile: 'registered' },
  },
  scene = parse(JSON.stringify({ format: 'softpal-scene/1', source: 'SCRIPT.SRC', entry: 12 }), ctx)
assert.ok(!scene.stats.incomplete, JSON.stringify(scene.stats))
assert.equal(scene.stats.native.halt, 'return')
assert.deepEqual(
  scene.steps
    .flatMap((s) => s.commands)
    .filter((c) => c.op === 'bgmPause')
    .map((c) => c.paused),
  [true, false],
)
const states = {
  steps: [
    { commands: [{ op: 'bgm', src: 'actual.ogg' }] },
    { commands: [{ op: 'bgmPause', paused: true }] },
    { commands: [{ op: 'bgmPause', paused: false }] },
    { commands: [{ op: 'bgmStop' }] },
  ],
}
assert.equal(stateAt(states, 1).bgm, 'actual.ogg')
assert.equal(stateAt(states, 1).bgmPaused, true)
assert.equal(stateAt(states, 2).bgmPaused, false)
assert.equal(stateAt(states, 3).bgm, '')
assert.equal(stateAt(states, 3).bgmPaused, false)
console.log(
  'PASS registered 3-operand transition/BGM-pause contracts preserve the native frame and pause/resume state',
)
