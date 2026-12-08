// Original, bounded collected programs; no media downloads or game execution.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { prepare, parse } from '../../web/library/gal/adapters/catsystem2-cst.mjs'
import { activePath } from '../../web/static/gal-engine.js'
const base = '.cache/pcm-20261206', out = '.cache/catsystem2-fselect-20261209'
const audit = JSON.parse(await readFile(base + '/native-check.json')), report = []
let unchanged = 0, menus = 0
for (const game of audit.report) {
  const ctx = prepare({ texts: { 'arc/native.json': await readFile(game.root + '/arc/native.json', 'utf8') }, options: { dir: 'arc' } })
  for (const name of Object.keys(ctx.programs)) {
    const rows = ctx.program(name)
    for (let i = 0; i < rows.length; i++) if (rows[i].type === 48 && /^fselect\s*$/i.test(rows[i].text.trim())) {
      menus++
      let options = 0
      for (let j = i + 1; j < rows.length && rows[j].type === 48; j++) {
        const m = /^\s*(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(rows[j].text)
        if (!m) break
        assert.ok(ctx.hasProgram(m[2]), name + ' option target ' + m[2]); options++
      }
      assert.ok(options > 0, name + ' has native choice targets')
    }
  }
  const cases = []
  for (const s of ctx.scenes.filter(s => s.special)) {
    const entry = JSON.parse(await readFile(game.root + '/' + s.script)), result = parse(JSON.stringify(entry), ctx)
    const issues = result.steps.flatMap(s => s.commands).filter(c => c.op === 'raw' && /fselect|choice-expansion-limit|loop-or-call-limit|execution-limit/.test(c.cmd + ' ' + c.args?.detail))
    assert.deepEqual(issues, [], game.game + ' ' + s.source)
    assert.ok(result.stats.messages && result.stats.voices, s.source)
    if (s.source === 'ruik1_07_03h_replay') {
      assert.deepEqual(result.stats.unresolved, {}, 'both complete routes resolve their image/audio indexes')
      const choice = result.steps.flatMap(s => s.commands).find(c => c.op === 'choice')
      assert.equal(choice.options.length, 2)
      for (const [value, expected] of [[1, 405], [2, 402]]) {
        const path = activePath(result, { [choice.id]: value })
        const messages = path.filter(i => result.steps[i].commands.some(c => c.op === 'text' && c.segments?.some(s => s.text))).length
        assert.equal(messages, expected)
      }
    } else {
      const before = game.summary.find(r => r.source === s.source)
      assert.equal(result.stats.messages, before.messages, s.source + ' unchanged messages')
      assert.equal(result.stats.voices, before.voices, s.source + ' unchanged voice references')
      unchanged++
    }
    cases.push({ source: s.source, messages: result.stats.messages, voices: result.stats.voices, choices: result.stats.choices, paths: result.stats.native.choicePaths })
  }
  report.push({ gid: game.game, cases })
}
assert.equal(unchanged, 141)
assert.equal(menus, 23)
await mkdir(out, { recursive: true }); await writeFile(out + '/real-regression.json', JSON.stringify(report, null, 2))
console.log('PASS all 23 native choice sites and 142 original replays; replay_22 routes contain 405/402 messages; 141 other replay message/voice counts unchanged; no choice or execution-limit errors')
