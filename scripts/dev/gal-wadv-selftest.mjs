import assert from 'node:assert/strict'
import { parse, prepare } from '../../web/library/gal/adapters/wadv-table.mjs'
import { stateAt, initialState, applyCommand, condMet } from '../../web/static/gal-engine.js'
const table = {
    message: ['before', 'actor', 'after'],
    name_text: ['', '', ''],
    f_bg: ['room', '', ''],
    f_bg_effect: ['feed_in', '', ''],
    f_voice: ['v1', '', 'v2'],
    f_bustup: ['', 'actor', ''],
    f_bustup_face: ['', 'idle', 'smile'],
    b_bg_effect: ['feed_out', '', ''],
    f_label: ['', '', 'later'],
  },
  model = { skel: 'a.skel', atlas: 'a.atlas', textureMap: {}, animations: [{ name: 'idle' }, { name: 'smile' }] },
  scene = { id: 'opening', script: 'arc/script/opening.wadv' },
  context = {
    format: 'wadv-context/1',
    sourceTables: { opening: table },
    stage: [1600, 900],
    recall: [],
    media: { 'bg/room': 'room.png', 'voice/v1': '1.ogg', 'voice/v2': '2.ogg' },
    prefabs: {
      actor: [
        [{ model: 'a', animation: 'idle', timeScale: 1, place: { x: 0, y: 0, scale: 1 }, stage: [1600, 900] }],
        [],
        [],
      ],
    },
    models: { a: model },
    scenes: [scene],
    touch: {},
  },
  ctx = prepare({ texts: { 'arc/native.json': JSON.stringify(context) } }),
  input = JSON.stringify({ format: 'wadv-table/1', id: 'opening', table })
const all = parse(input, ctx)
assert.equal(stateAt(all, 0).black, false)
assert.equal(stateAt(all, 1).black, true)
assert.equal(stateAt(all, 2).spines['wadv:actor:1:0'].anim, 'smile')
const middle = parse(input, ctx, { scene: 'later' })
assert.equal(middle.steps.filter((s) => s.commands.some((c) => c.op === 'text')).length, 1)
assert.deepEqual(
  middle.steps
    .flatMap((s) => s.commands)
    .filter((c) => c.op === 'voice')
    .map((c) => c.src),
  ['2.ogg'],
)
assert.equal(stateAt(middle, 0).spines['wadv:actor:1:0'].anim, 'smile')
assert.throws(() => parse(input, ctx, { scene: 'row-99' }), /label missing/)
// A fade-in after a previous fade-out must release the held black screen.
const restored = structuredClone(table)
restored.f_bg[2] = 'room'
const result = parse(JSON.stringify({ format: 'wadv-table/1', id: 'opening', table: restored }), ctx)
assert.equal(stateAt(result, 2).black, false)
// Native touch replies advance in order; a threshold destination fires only on its native count.
context.touch.test = {
  name: 'character',
  type: 1,
  bust_mes: ['one', 'two'],
  bust_voice: ['v1', 'v2'],
  bust_count: [2],
  bust_scene: ['opening:later'],
}
context.sourceTables.opening.f_bustup[1] = 'actor:test'
const interactiveCtx = prepare({ texts: { 'arc/native.json': JSON.stringify(context) } }),
  interaction = parse(
    JSON.stringify({
      format: 'wadv-table/1',
      kind: 'interaction',
      id: 'touch',
      sourceId: 'opening',
      row: 1,
      slot: 1,
      touchId: 'test',
    }),
    interactiveCtx,
  ),
  role = interaction.interaction.roles[0],
  area = role.tools[0].areas[0],
  state = initialState()
for (const c of role.model.initialCommands) applyCommand(state, c)
const fired = []
for (let run = 0; run < 3; run++) {
  const row = []
  for (const c of area.commands) {
    if (!condMet(c.when, state.vars)) continue
    if (c.op === 'interactionNavigate') row.push(c.node)
    else {
      applyCommand(state, c)
      if (c.op === 'text') row.push(c.segments[0].text)
    }
  }
  fired.push(row)
}
assert.deepEqual(fired, [['one'], ['two', 's:opening.wadv::later'], []])
console.log('PASS WAdvSystem: held fades, mid-scene reconstruction, actor expressions and native touch thresholds')

// Native route flags are not loaded: do not turn an unresolved save-dependent opcode into an unconditional jump.
const flagged=structuredClone(table);flagged.f_extra=['extraJump2:opening:later','',''];const diagnosed=parse(JSON.stringify({format:'wadv-table/1',id:'opening',table:flagged}),ctx);assert.ok(diagnosed.stats.warnings.some(w=>w.value==='extraJump2:opening:later'));assert.equal(diagnosed.steps.flatMap(s=>s.commands).filter(c=>c.op==='goto').length,0)

// Native older builds have no type field: touching another part must preserve
// the first part's progress. Modern type=1 still resets the other counters.
for (const [type, expectedOther] of [[undefined, 1], [1, 0]]) {
  const native = structuredClone(context)
  if (type === undefined) delete native.touch.test.type
  native.touch.test.head_mes = ['head reply']
  const legacyCtx = prepare({ texts: { 'arc/native.json': JSON.stringify(native) } })
  const parsed = parse(JSON.stringify({ format: 'wadv-table/1', kind: 'interaction', id: 'touch', sourceId: 'opening', row: 1, slot: 1, touchId: 'test' }), legacyCtx)
  const r = parsed.interaction.roles[0], tools = r.tools[0].areas, current = initialState()
  for (const c of r.model.initialCommands) applyCommand(current, c)
  for (const name of ['bust', 'head']) for (const c of tools.find(a => a.id === name).commands) if (condMet(c.when, current.vars)) applyCommand(current, c)
  assert.equal(current.vars['wadv-touch:touch:bust'], expectedOther)
  assert.equal(current.vars['wadv-touch:touch:head'], 1)
}
console.log('PASS native legacy independent touch counters and modern type=1 counter resets')
