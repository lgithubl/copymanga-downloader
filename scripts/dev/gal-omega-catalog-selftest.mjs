// Exercise real import/layout/catalog/reader routes, not a direct adapter.parse.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
const fixture = path.resolve(process.env.GAL_OMEGA_FIXTURE || '.cache/omega-native-20261206/fixture'),
  work = await mkdtemp(path.join(os.tmpdir(), 'omega-catalog-')),
  failures = []
for (const [game, adapter] of [
  ['g04', 'qlie::scene'],
  ['g02', 'ast::adv'],
  ['g03', 'ast::adv'],
]) {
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
        options: { adapters: [adapter], config: { game: { id: adapter.split('::')[0] + '::custom' } } },
      })
    ).items[0],
    layout = await generateTags({ item, script: { version: 'omega-catalog', options: {} } })
  layout.itemPatch.gal.config.thumbRender.enabled = false
  layout.itemPatch.gal.config.sceneMarkers = []
  await h.patchItemMetadata(item.itemId, layout.itemPatch)
  const home = await h.getReaderContent(item.itemId, 'main'),
    special = home.node.items.find((c) => c.title === '特殊场景'),
    groups = (await h.getReaderContent(item.itemId, 'main', { sectionId: special.node })).node.items
  assert.ok(groups.length)
  if (adapter === 'ast::adv') {
    const missing = groups.filter((c) => !c.thumb)
    if (missing.length)
      failures.push(game + ' character cards without native gallery covers: ' + missing.map((c) => c.title).join(','))
    else console.log('PASS native character gallery covers', game, groups.length)
  }
  if (adapter === 'qlie::scene') {
    const scenes = (await h.getReaderContent(item.itemId, 'main', { sectionId: groups[0].node })).node.items,
      card = scenes.find((c) => c.type === 'script' && c.id.includes('::'))
    assert.ok(card, 'native replay uses file::label')
    try {
      const reader = await h.getReaderContent(item.itemId, 'main', { sectionId: card.node })
      assert.ok(reader.scene.steps.some((s) => s.commands.some((c) => c.op === 'text')))
      assert.equal(reader.scene.adapter, adapter)
      console.log('PASS replay opened through actual catalog path', card.id)
    } catch (e) {
      failures.push(game + ' ' + card.id + ': ' + e.message)
    }
  }
}
assert.deepEqual(failures, [])
console.log('PASS native replay path capability and AST character cover routes')
