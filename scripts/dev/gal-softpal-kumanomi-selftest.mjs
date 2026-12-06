// Real collected native scripts, exercised through import/layout/list/reader.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { writeFile, mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { parse } from '../../web/library/gal/adapters/softpal-src.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
const fixture = path.resolve(process.env.GAL_SOFTPAL_FIXTURE || '.cache/kumanomi-20261206/fixture'),
  work = await mkdtemp(path.join(os.tmpdir(), 'softpal-kumanomi-')),
  report = []
for (const [gid, count] of [
  ['g01', 18],
  ['g02', 13],
]) {
  const root = path.join(fixture, gid),
    h = createGalHandler({
      dataDir: path.join(work, gid),
      safeSegment: String,
      pathExists: async (p) => existsSync(p),
      getConfig: () => ({ mediaImportProfiles: { 'gal-import': { rootDir: root } } }),
    }),
    item = (
      await h.importFromSource({
        sourcePath: root,
        options: {
          adapters: ['softpal::src'],
          config: { game: { id: 'softpal::custom', title: 'Chosen ' + gid } },
        },
      })
    ).items[0]
  assert.ok(item)
  const layout = await generateTags({ item, script: { version: 'softpal-kumanomi-test', options: {} } })
  assert.equal(layout.itemPatch.gal.config.game.title, 'Chosen ' + gid)
  layout.itemPatch.gal.config.thumbRender.enabled = false
  await h.patchItemMetadata(item.itemId, layout.itemPatch)
  const cfg = layout.itemPatch.gal.config,
    index = await classicNativeIndex(root, {
      ...cfg.containers,
      nativeOptions: cfg.adapterOptions['softpal::src'],
      encoding: 'shift_jis',
    }),
    ctx = { ...index.context, opts: cfg.adapterOptions['softpal::src'] }
  assert.equal(ctx.special.length, count)
  assert.deepEqual(ctx.unresolvedReplays, [])
  for (const source of index.scripts) {
    const scene = parse(JSON.stringify(source.data), ctx)
    assert.ok(scene.stats.messages > 0, source.name + ' empty scene')
    assert.ok(!scene.stats.incomplete, source.name + ': ' + JSON.stringify(scene.stats.warnings))
    assert.deepEqual(scene.stats.unresolved, {}, source.name + ' missing resource mapping')
    report.push({ gid, script: source.name, entry: source.data.entry, stats: scene.stats })
  }
  const home = await h.getReaderContent(item.itemId, 'main'),
    special = home.node.items.find((c) => c.title === '特殊场景')
  assert.ok(special)
  const groups = (await h.getReaderContent(item.itemId, 'main', { sectionId: special.node })).node.items
  let card
  for (const group of groups) {
    card = (await h.getReaderContent(item.itemId, 'main', { sectionId: group.node })).node.items.find((c) =>
      c.title.includes('REP_LABEL00'),
    )
    if (card) break
  }
  assert.ok(card, gid + ' replay card')
  const reader = await h.getReaderContent(item.itemId, 'main', { sectionId: card.node })
  assert.ok(reader.scene?.steps.some((s) => s.commands.some((c) => c.op === 'text')))
  console.log(
    'PASS real import/layout/catalog/all scripts/reader',
    gid,
    ctx.scenes.length,
    'story',
    count,
    'replays',
  )
}
await writeFile(path.join(work, 'report.json'), JSON.stringify(report, null, 2))
console.log('Artifacts:', work)
