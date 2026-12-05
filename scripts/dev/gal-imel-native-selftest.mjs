// Real captured script corpus; resources are tested separately in the browser.
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { ensureContainers, virtualEntry } from '../../web/library/gal/containers.mjs'
import { galAdapter } from '../../web/library/gal/adapters/index.mjs'
import { lua51Tables, imelScenario } from '../../web/library/gal/imel-data.mjs'
const base = path.resolve(process.env.GAL_IMEL_FIXTURE || '.cache/gal-jitaku-next-20261205/fixture')
assert.throws(() => lua51Tables(Buffer.from('not-lua')), /unsupported/)
const plain = normalizeGalConfigWithWarnings({
  adapterOptions: { 'artemis::ast': { _imel: 'imel-lua-v1' } },
  containers: { format: 'pf8' },
}).config
assert.equal(plain.adapterOptions['artemis::ast']._imel, undefined)
assert.equal(plain.containers.format, 'pf8')
const tagged = imelScenario('[name Alice voice_id]\nhello', 'example', 'imel-text-v1')
assert.equal(tagged[0].tags[0]['1'], 'voice_id')
const out = []
for (const [game, profile, count, replays] of [
  ['naderevo', 'imel-text-v1', 203, 23],
  ['h3', 'imel-lua-v1', 302, 59],
]) {
  const root = path.join(base, game),
    r = await generateTags({
      item: {
        source: { path: root },
        adapters: ['artemis::ast'],
        config: { game: { id: 'artemis::arbitrary', title: 'User title' }, compatibility: { artemis: profile } },
      },
      script: { version: 'test', options: {} },
    }),
    { config, warnings } = normalizeGalConfigWithWarnings(r.itemPatch.gal.config)
  assert.deepEqual(warnings, [])
  assert.equal(config.game.title, 'User title')
  assert.equal(config.containers.format, 'imel')
  assert.equal(config.scriptCount, count)
  assert.equal((await ensureContainers({ mediaDir: root, config })).arcs.native.scripts, count)
  const index = await classicNativeIndex(root, {
      ...config.containers,
      nativeOptions: config.adapterOptions['artemis::ast'],
    }),
    adapter = galAdapter('artemis::ast'),
    ctx = adapter.prepare({
      options: config.adapterOptions['artemis::ast'],
      texts: { 'arc/native.json': JSON.stringify(index.context) },
    })
  assert.equal(ctx.special.length, replays)
  let messages = 0,
    choices = 0,
    videos = 0
  const raw = {},
    missing = {},
    scenes = []
  for (const s of index.scripts) {
    assert.ok(adapter.sniff(JSON.stringify(s.data)))
    const scene = adapter.parse(JSON.stringify(s.data), ctx)
    messages += scene.stats.messages
    choices += scene.stats.choices || 0
    videos += scene.stats.videos || 0
    for(const command of scene.steps.flatMap(step=>step.commands).filter(c=>c.op==='overlay'&&(c.video||c.slot==='imel:ev'||c.slot==='imel:bg'))) {
      assert.equal(command.crossfade,true,'Native CG must opt into replacement crossfades')
      assert.ok(command.fade>0)
    }
    for (const [k, v] of Object.entries(scene.stats.raw)) raw[k] = (raw[k] || 0) + v
    for (const [k, v] of Object.entries(scene.stats.unresolved)) missing[k] = (missing[k] || 0) + v
    if (scene.stats.videos)
      scenes.push({
        id: s.data.id,
        firstStep: scene.steps.findIndex((s) => s.commands.some((c) => c.video)) + 1,
        titles: ctx.special
          .filter((x) => x.script.split('::')[0] === ctx.dir + '/script/' + s.name)
          .map((x) => x.title),
      })
  }
  assert.ok(messages > 30000)
  assert.ok(choices > 0)
  for (const replay of ctx.special) {
    const [rel, label] = replay.script.split('::'),
      s = index.scripts.find((s) => rel.endsWith('/' + s.name))
    assert.ok(s)
    assert.ok(adapter.parse(JSON.stringify(s.data), ctx, { scene: label }).stats.messages > 0, replay.script)
  }
  const first = index.scripts.find((s) => s.data.id === (game === 'h3' ? '01_k_06h' : '01共通/scene1')),
    scene = adapter.parse(JSON.stringify(first.data), ctx),
    src = scene.steps[0].commands.find((c) => c.op === 'overlay' && c.slot === 'imel:ev').src,
    hit = await virtualEntry({ mediaDir: root, config, rels: [src] }),
    png = await hit.read()
  assert.ok(
    index.dynamic(src.toLowerCase(), src).version.includes('imel-render-v1') &&
      index.dynamic(src.toLowerCase(), src).version.includes(index.sig),
    'Composed resource cache must follow source archive signature',
  )
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a')
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1280, 720])
  const audit = { game, count, replays, messages, choices, videos, raw, missing, scenes }
  await writeFile(path.join(root, 'imel-audit.json'), JSON.stringify(audit, null, 2))
  out.push({ game, count, replays, messages, choices, videos, missingKinds: Object.keys(missing).length })
}
console.log('PASS native profiles, isolated defaults, real layout/corpus/replays and composed resources', out)
