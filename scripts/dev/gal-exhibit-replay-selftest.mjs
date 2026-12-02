import assert from 'node:assert/strict'
import { parse } from '../../web/library/gal/adapters/exhibit-rld.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const record = (op, ints = [], strings = []) => ({ op, ints, strings, offset: 0, flags: strings.length ? 1 : 0 })
const id = 'native-recall',
  ctx = {
    options: { stage: [1920, 1080], maxCommands: 1000 },
    gallery: [{ scene: id }],
    replayState: { R1020: 1 },
    media: {
      'res/g/ev/32/3200.gyu': 'cg.png',
      'res/g/ev/sonota/autosave00.gyu': 'autosave.png',
      'res/g/ev/32/3232.gyu': 'patch.png',
    },
    audio: {},
    characters: { names: {}, poses: {} },
    images: {},
    library: [],
    byId: { [id]: { script: 'arc/script/' + id + '.exhibit' } },
  }
const csv = (kind, id, cg, name = '*', color = 0) =>
  [kind, id, cg, color, 0, 0, 1920, 1080, 300, 9, 16, 0, -2, 0, 0, 0, 0, -1, 0, 0, name].join(',')
const d = {
  format: 'exhibit-rld/1',
  id,
  source: id + '.rld',
  records: [
    record(20, [5], ['R1020＝1']),
    record(94, [], [csv(2, 300, 0, 'res\\g\\ev\\sonota\\autosave00.gyu')]),
    record(5, [], ['5,33554480,-1,*,0,0,*']),
    record(74, [3200]),
    record(28, [0, 0], ['*', 'CG must be visible']),
    record(94, [], [csv(0, 301, 3232)]),
    record(28, [0, 0], ['*', 'Numbered CG patch']),
    record(94, [], [csv(1, 650, 0, '*', 16777215)]),
    record(28, [0, 0], ['*', 'Native white flash']),
    record(95, [], ['650,80']),
  ],
}
const scene = parse(JSON.stringify(d), ctx)
assert.equal(stateAt(scene, 0).bg.src, 'cg.png')
assert.ok(
  !stateAt(scene, 0).overlays.some((o) => o.src === 'autosave.png'),
  'native recall branch must skip autosave mask',
)
assert.ok(
  stateAt(scene, 1).overlays.some((o) => o.src === 'patch.png'),
  'numbered CG billboard resolves through same native CG path',
)
assert.ok(
  stateAt(scene, 2).overlays.some((o) => o.color === '#ffffff'),
  'native solid color comes from color parameter, not option flags',
)
assert.equal(scene.stats.raw['20:jump-label-missing:5'], undefined)
console.log('PASS ExHIBIT original recall jump, skipped autosave masks, numbered CG patch and solid color')

// State must be backed by the original menu assignment, scene exit guard and reset.
const { exhibitReplayState, exhibitLabels } = await import('../../web/library/gal/exhibit-control.mjs')
const nativeMenu = { id: 'replay', records: [record(6, [], ['0,1440,0,7,*,0'])] },
  nativeExit = { id: 'exitReplay', records: [record(6, [], ['0,1440,0,0,*,0'])] },
  nativeScene = { id: 'another-game', records: [record(17, [], ['exitReplay,R1440＝7,0,*'])] }
assert.deepEqual(exhibitReplayState([nativeMenu, nativeExit, nativeScene], [{ scene: 'another-game' }]), { R1440: 7 })
assert.deepEqual(exhibitReplayState([nativeMenu, nativeScene], [{ scene: 'another-game' }]), {})
assert.deepEqual(exhibitReplayState([nativeMenu, nativeExit, nativeScene], []), {})
const labels = exhibitLabels([
  record(5, [], ['5,*']),
  record(5, [], ['-1,*']),
  record(47, [10070]),
  record(5, [], ['-1,*']),
])
assert.deepEqual(
  [...labels.targets],
  [
    [5, 0],
    [6, 1],
    [10070, 2],
    [7, 3],
  ],
)
const ctxUnrelated = { ...ctx, gallery: [] }
const story = parse(JSON.stringify(d), ctxUnrelated)
assert.ok(
  stateAt(story, 0).overlays.some((o) => o.src === 'autosave.png'),
  'ordinary scripts do not inherit gallery replay state',
)
console.log('PASS data-derived replay state uses matching source evidence and remains scoped to native recalls')
const ended = parse(JSON.stringify({ ...d, records: [...d.records, record(17, [], ['exitReplay,R1020＝1,0,*'])] }), {
  ...ctx,
  byId: { ...ctx.byId, exitreplay: { script: 'arc/script/exitReplay.exhibit' } },
})
assert.ok(
  !ended.steps.some((s) => s.commands.some((c) => c.op === 'goto' && c.script.includes('exitReplay'))),
  'a finished browser recall stops without entering the native menu script',
)
const sought = parse(JSON.stringify(d), ctx, { scene: 'label-5' })
assert.ok(
  !sought.steps.some((s) => s.commands.some((c) => c.src === 'autosave.png')),
  'label reconstruction must not replay commands skipped by the native condition',
)
console.log('PASS recall finish and mid-scene reconstruction retain the selected native branch')
