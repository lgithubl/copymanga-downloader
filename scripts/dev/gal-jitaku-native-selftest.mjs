// Real captured ranges only. Rebuild partial archives with gal-jitaku-fixture.py.
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { ensureContainers, virtualEntry, virtualFiles } from '../../web/library/gal/containers.mjs'
import { galAdapter } from '../../web/library/gal/adapters/index.mjs'
import { ncCrc64, encodeCp932, ncTlgTags } from '../../web/library/gal/noncolor-archive.mjs'
import { parseKagData } from '../../web/library/gal/kag-data.mjs'

const fixture = path.resolve(process.env.GAL_JITAKU_FIXTURE || '.cache/gal-jitaku-two-20261205/native-fixture'),
  out = []
assert.equal(ncCrc64(encodeCp932('Honey＊Honey＊Honey！')) & 0xffffffffn, 0x230872a9n)
assert.equal(ncCrc64(Buffer.from('123456789')), 0x62ec59e3f1a4f00an)
assert.throws(() => parseKagData('%[x:process.exit()]'), /trailing|separator|unsupported/)
for (const [game, family, id, count, special] of [
  ['honey', 'noncolor', 'noncolor::script', 37, 18],
  ['reaero', 'kag', 'kag::ks', 229, 52],
]) {
  const root = path.join(fixture, game),
    original = await readFile(path.join(root, 'PARTIAL-COLLECTION.json')),
    sourceHash = createHash('sha256').update(original).digest('hex')
  const layout = await generateTags({
    item: {
      source: { path: root },
      title: 'My chosen title',
      adapters: [id],
      config: { game: { id: family + '::custom', title: 'My chosen title' } },
    },
    script: { version: 'test', options: {} },
  })
  assert.ok(layout.itemPatch?.gal?.config, layout.logs.join('\n'))
  const normalized = normalizeGalConfigWithWarnings(layout.itemPatch.gal.config),
    config = normalized.config
  assert.equal(config.containers.format, family)
  assert.equal(config.game.title, 'My chosen title')
  assert.deepEqual(normalized.warnings, [])
  const report = await ensureContainers({ mediaDir: root, config })
  assert.equal(report.arcs.native.error, undefined, JSON.stringify(report))
  assert.equal(report.arcs.native.scripts, count)
  const index = await classicNativeIndex(root, { ...config.containers, nativeOptions: config.adapterOptions[id] }),
    adapter = galAdapter(id),
    ctx = adapter.prepare({
      texts: { [config.containers.dir + '/native.json']: JSON.stringify(index.context) },
      options: config.adapterOptions[id],
    })
  assert.equal(ctx.special.length, special)
  assert.equal(adapter.catalog(ctx).children[0].id, 'special')
  let messages = 0,
    voices = 0,
    images = 0,
    choices = 0
  const raw = {},
    unresolved = {},
    scenes = []
  for (const script of index.scripts) {
    const scene = adapter.parse(JSON.stringify(script.data), ctx)
    assert.ok(scene.steps.length, script.name)
    messages += scene.stats.messages
    voices += scene.stats.voices
    images += scene.stats.images
    for (const [k, v] of Object.entries(scene.stats.raw)) raw[k] = (raw[k] || 0) + v
    for (const [k, v] of Object.entries(scene.stats.unresolved)) unresolved[k] = (unresolved[k] || 0) + v
    choices += scene.steps.flatMap((s) => s.commands).filter((c) => c.op === 'choice').length
    scenes.push({
      id: script.data.id,
      steps: scene.steps.length,
      messages: scene.stats.messages,
      raw: scene.stats.raw,
      unresolved: scene.stats.unresolved,
    })
  }
  assert.ok(messages > 10000)
  assert.ok(voices > 5000)
  assert.ok(images > 1000)
  for (const entry of ctx.special) {
    const [rel, label] = entry.script.split('::'),
      script = index.scripts.find((s) => rel.endsWith('/' + s.name))
    assert.ok(script, entry.script)
    const parsed = adapter.parse(JSON.stringify(script.data), ctx, { scene: label })
    assert.ok(parsed.stats.messages > 0, entry.script)
  }
  const virtual = await virtualFiles({ mediaDir: root, config })
  assert.ok(virtual.files.length > 7000)
  // These resources were collected in full; no zero-filled gaps are read.
  const sample = family === 'noncolor' ? 'arc/res/bg/BG_121_00_0.tlg.png' : 'arc/res/ev21a_2c.png',
    hit = await virtualEntry({ mediaDir: root, config, rels: [sample] })
  assert.ok(hit, sample)
  const bytes = await hit.read()
  assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a')
  if (family === 'noncolor') {
    const base = await virtualEntry({ mediaDir: root, config, rels: ['arc/res/ev/EV_003_24_1A.tlg.png'] }),
      patch = await virtualEntry({ mediaDir: root, config, rels: ['arc/res/ev/EV_003_24_1B.tlg.png'] })
    assert.ok(base && patch)
    const [a, b] = await Promise.all([base.read(), patch.read()])
    assert.deepEqual([a.readUInt32BE(16), a.readUInt32BE(20)], [1920, 1080])
    assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [1920, 1080])
    assert.notDeepEqual(a, b, 'CG patch must change its declared base')
    await writeFile(path.join(root, 'verified-cg.png'), b)
  }
  assert.equal(
    createHash('sha256')
      .update(await readFile(path.join(root, 'PARTIAL-COLLECTION.json')))
      .digest('hex'),
    sourceHash,
  )
  const summary = { game, count, special, messages, voices, images, choices, raw, unresolved, scenes }
  await writeFile(path.join(root, 'integration-audit.json'), JSON.stringify(summary, null, 2))
  out.push({ game, count, special, messages, voices, images, choices, unresolved: Object.keys(unresolved).length })
}
console.log('PASS layout -> native extraction -> registered adapter -> replay -> lazy image:', out)
