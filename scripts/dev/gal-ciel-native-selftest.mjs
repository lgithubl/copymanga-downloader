import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, mkdtemp, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { ensureContainers } from '../../web/library/gal/containers.mjs'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { galAdapter } from '../../web/library/gal/adapters/index.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
const fixture = path.resolve(process.env.GAL_CIEL_FIXTURE || '.cache/faultsa-20261206/fixture'),
  work = await mkdtemp(path.join(os.tmpdir(), 'ciel-native-')),
  report = []
for (const [game, replays] of [['FaultSA', 60]]) {
  const root = path.join(fixture, game),
    h = createGalHandler({
      dataDir: path.join(work, game),
      safeSegment: String,
      pathExists: async (p) => existsSync(p),
      getConfig: () => ({ mediaImportProfiles: { 'gal-import': { rootDir: root } } }),
    }),
    item = (
      await h.importFromSource({
        sourcePath: root,
        options: { adapters: ['ciel::txt'], config: { game: { id: 'ciel::custom', title: 'Chosen ' + game } } },
      })
    ).items[0],
    layout = await generateTags({ item, script: { version: 'ciel-test', options: {} } })
  assert.ok(layout.itemPatch?.gal?.config, layout.logs.join('\n'))
  const normalized = normalizeGalConfigWithWarnings(layout.itemPatch.gal.config),
    cfg = normalized.config
  assert.equal(cfg.containers.format, 'ciel')
  assert.equal(cfg.game.title, 'Chosen ' + game)
  assert.deepEqual(normalized.warnings, [])
  cfg.thumbRender.enabled = false
  await h.patchItemMetadata(item.itemId, { ...layout.itemPatch, gal: { ...layout.itemPatch.gal, config: cfg } })
  const expanded = await ensureContainers({ mediaDir: root, config: cfg })
  assert.equal(expanded.arcs.native?.error, undefined, JSON.stringify(expanded))
  const index = await classicNativeIndex(root, {
      ...cfg.containers,
      nativeOptions: cfg.adapterOptions['ciel::txt'],
      encoding: cfg.encoding || 'shift_jis',
    }),
    adapter = galAdapter('ciel::txt'),
    ctx = adapter.prepare({
      texts: { 'arc/native.json': JSON.stringify(index.context) },
      options: cfg.adapterOptions['ciel::txt'],
    })
  assert.equal(ctx.special.length, replays)
  const failures = []
  for (const scene of index.scripts) {
    const result = adapter.parse(JSON.stringify(scene.data), ctx)
    if (result.stats.incomplete)
      failures.push([scene.name, result.stats.warnings, Object.keys(result.stats.raw).at(-1)])
    assert.ok(result.steps.length > 0, scene.name)
    const originalMissing = new Set([
      'p1/ri07_tw.bmp',
      'p1/cgh15_1.bmp',
      'p1/cgh18_1.bmp',
      'p1/cgh2_02.bmp',
      'p1/cgh047_mvi.bmp',
      'p2/fa_ed.bmp',
    ])
    for (const name of Object.keys(result.stats.unresolved))
      assert.ok(originalMissing.has(name), scene.name + ' unexpected missing ' + name)
    report.push({
      game,
      scene: scene.name,
      steps: result.steps.length,
      native: result.stats.native,
      raw: result.stats.raw,
      unresolved: result.stats.unresolved,
    })
  }
  assert.deepEqual(failures, [])
  assert.deepEqual(ctx.warnings, [])
  assert.deepEqual(
    ctx.profiles.map((p) => ctx.special.filter((s) => s.profile === p.id).length),
    [48, 12],
  )
  assert.equal(ctx.media['p1/bg25d.bmp'], ctx.media['p2/bg25d.bmp'])
  const home = await h.getReaderContent(item.itemId, 'main'),
    special = home.node.items.find((c) => c.title === '特殊场景')
  assert.ok(special)
  const groups = (await h.getReaderContent(item.itemId, 'main', { sectionId: special.node })).node.items
  assert.ok(groups.length)
  assert.ok(
    groups[0].thumb,
    JSON.stringify({ groups, special: ctx.special.map((s) => [s.id, s.thumbnail]), warnings: ctx.warnings }),
  )
  const cards = (await h.getReaderContent(item.itemId, 'main', { sectionId: groups[0].node })).node.items,
    card = cards.find((c) => c.type === 'script' && /_H/i.test(c.title))
  assert.ok(card)
  const reader = await h.getReaderContent(item.itemId, 'main', { sectionId: card.node })
  assert.equal(reader.scene.adapter, 'ciel::txt')
  assert.ok(reader.scene.steps.length > 10)
  console.log(
    'PASS imported layout/catalog/reader',
    game,
    index.scripts.length,
    'scripts',
    ctx.special.length,
    'replays',
    reader.scene.steps.length,
    'steps',
  )
}
await writeFile(path.join(work, 'report.json'), JSON.stringify(report, null, 2))
console.log('Ciel report:', work)
