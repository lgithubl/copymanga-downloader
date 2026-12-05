import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { buildExe } from './make-pe-fixture.mjs'
import { peResources } from '../../web/library/gal/pe-resources.mjs'
import { nativeExpression, nativeAssignment } from '../../web/library/gal/native-expression.mjs'
import { astTokens, parse as ast } from '../../web/library/gal/adapters/ast-adv.mjs'
import { parse as qlie } from '../../web/library/gal/adapters/qlie-scene.mjs'
import { fvpProgram, runFvp } from '../../web/library/gal/fvp-bytecode.mjs'
import { stateAt, activeCommandsAt } from '../../web/static/gal-engine.js'
const ctx = {
  media: { 'image/a.png': 'arc/res/a.png', 'image/b.png': 'arc/res/b.png', 'voice/line.ogg': 'arc/res/line.ogg' },
  sources: {},
  stage: [800, 600],
  scenes: [],
}
assert.equal(nativeExpression('(2+3)*4>=20 && !0'), true)
assert.throws(() => nativeExpression('process.exit()'), /Unsupported|trailing/)
const vars = { '１０１前': 2 }
nativeAssignment('１０１前++', vars)
assert.equal(vars['１０１前'], 3)
assert.equal(nativeExpression('１０１前==3', vars), true)
assert.equal(nativeExpression('.2'), 0.2)
assert.equal(astTokens('; <IMG SRC="bad.png">\n<WINDOW>hello').filter((t) => t.op === 'IMG').length, 0)
const source =
    '<SELECT TEXT="A"><EXP EXP="flag=1"><WINDOW>甲<JUMP LABEL="join"><END><SELECT TEXT="B"><EXP EXP="flag=2"><WINDOW>乙<JUMP LABEL="join"><END><LABEL LABEL="join"><IF COND="flag==1"><WINDOW>赤<END><IF COND="flag==2"><WINDOW>青<END>',
  p = ast(JSON.stringify({ format: 'ast-adv/1', id: 'adv/a.adv', text: source }), {
    ...ctx,
    sources: { 'adv/a.adv': source },
  }),
  choice = p.steps.flatMap((s) => s.commands).find((c) => c.op === 'choice')
for (const [value, expected] of [
  [0, ['甲', '赤']],
  [1, ['乙', '青']],
]) {
  const lines = p.steps.flatMap((s, i) =>
    activeCommandsAt(p, i, { [choice.id]: value })
      .filter((c) => c.op === 'text')
      .map((c) => c.segments.map((s) => s.text).join('')),
  )
  assert.deepEqual(lines, expected)
}
const text =
    '\\if,ResultStr[0]!=""\\then\n\\ret\n\\end\n^select,A,B^selectlabel,"@@a","@@b"\n\\jmp,Avg_SelectCurLabel\n@@a\n甲\n\\jmp,@@end\n@@b\n乙\n@@end\n共通',
  q = qlie(JSON.stringify({ format: 'qlie-scene/1', id: 'a.s', text }), ctx),
  qc = q.steps.flatMap((s) => s.commands).find((c) => c.op === 'choice')
for (const [value, expected] of [
  [1, ['甲', '共通']],
  [2, ['乙', '共通']],
]) {
  const lines = q.steps.flatMap((s, i) =>
    activeCommandsAt(q, i, { [qc.id]: value })
      .filter((c) => c.op === 'text')
      .map((c) => c.segments.map((s) => s.text).join('')),
  )
  assert.deepEqual(lines, expected)
}
const indexedText =
    '^select,A,B\n\\jmp,"@@route"+ResultBtnInt[0]\n@@route0\n甲\n\\jmp,@@join\n@@route1\n乙\n@@join\n共通',
  indexed = qlie(JSON.stringify({ format: 'qlie-scene/1', id: 'indexed.s', text: indexedText }), ctx),
  indexedChoice = indexed.steps.flatMap((s) => s.commands).find((c) => c.op === 'choice')
for (const [value, expected] of [
  [1, ['甲', '共通']],
  [2, ['乙', '共通']],
])
  assert.deepEqual(
    indexed.steps.flatMap((s, i) =>
      activeCommandsAt(indexed, i, { [indexedChoice.id]: value })
        .filter((c) => c.op === 'text')
        .map((c) => c.segments.map((s) => s.text).join('')),
    ),
    expected,
  )
const replaySource = '回想本文\n\\scp,sys\t\\?sr\n\\if,ResultStr[0]!=""\\then\n\\ret\n\\end\n本編の続き'
const replayResult = qlie(JSON.stringify({ format: 'qlie-scene/1', id: 'scene_replay01.s', text: replaySource }), ctx)
assert.deepEqual(
  replayResult.steps
    .flatMap((s) => s.commands)
    .filter((c) => c.op === 'text')
    .map((c) => c.segments[0].text),
  ['回想本文'],
)
const hidden = qlie(
  JSON.stringify({
    format: 'qlie-scene/1',
    id: 'hidden.s',
    text: '^bg01,file:a,show:false\n準備\n^bg01,show:true\n％line\n表示',
  }),
  ctx,
)
assert.equal(stateAt(hidden, 0).overlays.length, 0)
assert.equal(stateAt(hidden, 1).overlays[0].src, 'arc/res/a.png')
assert.ok(hidden.steps[1].commands.some((c) => c.op === 'voice' && c.src === 'arc/res/line.ogg'))
const body = Buffer.from([1, 0, 0, 12, 3, 12, 7, 26, 5]),
  h = Buffer.alloc(4),
  sys = Buffer.alloc(10)
h.writeUInt32LE(4 + body.length)
sys.writeUInt32LE(4)
sys[8] = 1
const program = fvpProgram(Buffer.concat([h, body, sys, Buffer.from([2, 65, 0, 0, 0])]))
assert.equal(runFvp(program).result, 10)
const work = await mkdtemp(path.join(os.tmpdir(), 'omega-pe-')),
  bytes = Buffer.from('original resource payload'),
  pe = buildExe({ icons: [{ w: 1, h: 1, png: bytes }] }),
  file = path.join(work, 'numeric.exe'),
  embedded = path.join(work, 'embedded.exe')
await writeFile(file, pe)
await writeFile(embedded, Buffer.concat([Buffer.alloc(128), pe]))
assert.deepEqual((await peResources(file, 3, 1))[0].bytes, bytes)
assert.deepEqual((await peResources(embedded, 3, 1, { fileOffset: 128 }))[0].bytes, bytes)
await assert.rejects(() => peResources(file, 3, 1, { fileOffset: -1 }), /offset bounds/)
console.log(
  'PASS: native expressions, commented tags, branch/IF state, hidden image restoration, voice markers, HCB arithmetic, numeric and embedded PE resources',
)
