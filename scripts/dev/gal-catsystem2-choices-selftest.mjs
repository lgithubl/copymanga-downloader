import assert from 'node:assert/strict'
import { prepare as prepareCat } from '../../web/library/gal/adapters/catsystem-cstx.mjs'
import { parse } from '../../web/library/gal/adapters/catsystem2-cst.mjs'
import { activePath, stateAt, segmentsText } from '../../web/static/gal-engine.js'
const command = text => ({ type: 48, text }), message = text => [{ type: 32, text }, { type: 2, text: '' }]
const programs = {
  main: [command('bg 0 base'), ...message('question'), command('fselect'), command('0 branch_a keep'), command('1 branch_b change')],
  branch_a: [command('#129 = 0'), command('pcm a'), ...message('A only'), command('next join')],
  branch_b: [command('#129 = 1'), command('cg 0 alternate'), command('pcm b'), ...message('B only'), command('next join')],
  join: [command('if (#129 == 0) pcm after_a'), command('if (#129 == 1) pcm after_b'), ...message('after'), command('end_of_kaisou 1'), ...message('outside replay')],
}
for (const [source, rows] of Object.entries(programs)) rows.forEach((r, offset) => Object.assign(r, { source: source + '.cst', offset }))
const ctx = prepareCat({ texts: { 'arc/native.json': JSON.stringify({ format: 'catsystem-context/1', media: { 'a.ogg': 'a.ogg', 'b.ogg': 'b.ogg', 'after_a.ogg': 'after_a.ogg', 'after_b.ogg': 'after_b.ogg' }, profiles: {}, scenes: [], stage: [1024, 768] }) } })
Object.assign(ctx, { native: true, sceneIds: new Set(), initialStrings: {}, imageRecipe: parts => parts[0] + '.png', program: n => programs[n.toLowerCase()], hasProgram: n => Object.hasOwn(programs, n.toLowerCase()), options: { ...ctx.options, initialVariables: {}, initialStrings: {}, maxVisits: 10, maxCommands: 10000 } })
const entry = { format: 'catsystem2-scene/1', id: 'replay', source: 'main', replay: true }
const scene = parse(JSON.stringify(entry), ctx), choice = scene.steps.flatMap(s => s.commands).find(c => c.op === 'choice')
assert.ok(choice, 'fselect must produce an actual player choice, not truncate after its introduction')
assert.deepEqual(choice.options.map(o => segmentsText(o.segments)), ['keep', 'change'])
const texts = choices => activePath(scene, choices).map(i => segmentsText(stateAt(scene, i, choices).text)).filter(Boolean)
assert.deepEqual(texts({}), ['question'])
assert.deepEqual(texts({ [choice.id]: 1 }), ['question', 'A only', 'after'])
assert.deepEqual(texts({ [choice.id]: 2 }), ['question', 'B only', 'after'])
for (const value of [1, 2]) {
  const choices = { [choice.id]: value }, path = activePath(scene, choices), last = stateAt(scene, path.at(-1), choices)
  assert.equal(last.overlays.some(o => o.src === 'alternate.png'), value === 2, 'branch image state stays isolated')
  assert.ok(!JSON.stringify(path.map(i => scene.steps[i])).includes('outside replay'))
}
assert.ok(!scene.steps.flatMap(s => s.commands).some(c => c.op === 'raw' && /fselect|^catsystem2:[01]$/.test(c.cmd)))
console.log('PASS CatSystem2 fselect choices, complete continuations, branch/register/image isolation and native replay boundary')

const lines = (scene, choices) => activePath(scene, choices).flatMap(i => scene.steps[i].commands.filter(c => c.op === 'text' && c.segments?.length).map(c => segmentsText(c.segments))).filter(Boolean)
// A visual change without a paragraph before the choice must not consume the
// first branch paragraph or leak the other branch's image state.
programs.main.splice(3, 0, command('cg 0 pending'))
let extra = parse(JSON.stringify(entry), ctx), outer = extra.steps.flatMap(s => s.commands).find(c => c.op === 'choice')
assert.deepEqual(lines(extra, { [outer.id]: 1 }), ['question', 'A only', 'after'])
assert.deepEqual(lines(extra, { [outer.id]: 2 }), ['question', 'B only', 'after'])
assert.equal(stateAt(extra, activePath(extra, { [outer.id]: 1 }).at(-1), { [outer.id]: 1 }).overlays.at(-1).src, 'pending.png')
programs.main.splice(3, 1)

const originalA = programs.branch_a
programs.branch_a = [command('fselect'), command('0 a1 first'), command('1 a2 second')]
programs.a1 = [...message('nested A1'), command('next join')]
programs.a2 = [...message('nested A2'), command('next join')]
for (const source of ['branch_a', 'a1', 'a2']) programs[source].forEach((r, offset) => Object.assign(r, { source: source + '.cst', offset }))
extra = parse(JSON.stringify(entry), ctx)
const choices = extra.steps.flatMap(s => s.commands).filter(c => c.op === 'choice')
assert.equal(choices.length, 2)
assert.deepEqual(lines(extra, { [choices[0].id]: 1, [choices[1].id]: 2 }), ['question', 'nested A2', 'after'])
assert.deepEqual(lines(extra, { [choices[0].id]: 2 }), ['question', 'B only', 'after'])
assert.equal(activePath(extra, { [choices[0].id]: 2 }).filter(i => extra.steps[i].commands.some(c => c.id === choices[1].id)).length, 0)
programs.branch_a = originalA

const originalMain = programs.main
programs.main = [command('fselect'), command('0 missing source missing')]
extra = parse(JSON.stringify(entry), ctx)
assert.ok(extra.steps.some(s => s.commands.some(c => c.op === 'raw' && c.args?.detail?.includes('script missing'))), 'missing branch is explicit, not silently omitted')
programs.main = [command('fselect'), command('0 main loop'), command('1 main loop')]
extra = parse(JSON.stringify(entry), { ...ctx, options: { ...ctx.options, maxCommands: 20, maxVisits: 10 } })
assert.ok(extra.steps.length < 1000)
assert.ok(extra.steps.some(s => s.commands.some(c => c.op === 'raw' && /limit/.test(c.cmd + ' ' + c.args?.detail))))
programs.main = originalMain
assert.deepEqual(ctx.options.initialVariables, {}, 'native VM variables never leak back into the shared context')
console.log('PASS pending visual boundary, consecutive/nested choices, missing-target diagnostics and bounded cyclic choices')
