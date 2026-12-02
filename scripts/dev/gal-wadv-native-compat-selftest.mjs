// Original-data integration test. Use local fixture COPIES: exports are written
// to their normal arc cache; original game assets remain read-only.
// GAL_WADV_FIXTURES_ROOT=/path/to/copies node scripts/dev/gal-wadv-native-compat-selftest.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { ensureContainers, virtualIndex } from '../../web/library/gal/containers.mjs'
import { galAdapter } from '../../web/library/gal/adapters/index.mjs'
import { loadAdapterContext } from '../../web/library/gal/context.mjs'
import { buildScene } from '../../web/library/gal/scene.mjs'

const fixtures = process.env.GAL_WADV_FIXTURES_ROOT
if (!fixtures) { console.log('SKIP original WAdv copies: set GAL_WADV_FIXTURES_ROOT'); process.exit(0) }
for (const [game, expected] of [['KKC1', [24, 45, 18]], ['KKC3', [8, 15, 6]], ['DA2', [8, 17, 8]]]) {
  const root = path.resolve(fixtures, game)
  const layout = await generateTags({
    item: { itemId: 'compat-' + game, title: game, source: { path: root }, config: { game: { id: 'wadv::' + game, title: game }, adapters: ['wadv::table'] } },
    script: { id: 'gal-layout', version: 'test', options: {} },
  })
  const raw = layout.itemPatch?.gal?.config
  assert.ok(raw, JSON.stringify(layout))
  const { config, warnings } = normalizeGalConfigWithWarnings(raw)
  assert.deepEqual(warnings, [])
  await ensureContainers({ mediaDir: root, config })
  const index = await virtualIndex({ mediaDir: root, config })
  const adapter = galAdapter('wadv::table'), ctx = await loadAdapterContext({ adapter, mediaDir: root, config })
  const catalog = await adapter.catalog(ctx)
  assert.deepEqual(catalog.children.map(c => c.children.length), expected, game + ' native recall/story/interaction counts')
  assert.ok(Object.keys(index.context.models).length > 0, game + ' native skeletons')
  let steps = 0, voiced = 0
  for (const script of index.scripts) {
    const text = await fs.readFile(path.join(root, config.containers.dir, 'script', script.name), 'utf8')
    const scene = buildScene('wadv::table', text, ctx, { config })
    steps += scene.steps.length
    assert.deepEqual(scene.stats?.unresolved || {}, {}, game + '/' + script.name + ' unresolved media')
    assert.deepEqual((scene.stats?.warnings || []).filter(w => ['prefab', 'animation', 'resource', 'jump'].includes(w.field)), [], game + '/' + script.name + ' missing presentation')
    const commands = scene.interaction
      ? scene.interaction.roles.flatMap(r => r.tools.flatMap(t => t.areas.flatMap(a => [...(a.commands || []), ...(a.replies || []).flatMap(r => r.commands || [])])))
      : scene.steps.flatMap(s => s.commands)
    for (const c of commands) if (c.op === 'voice') {
      assert.ok(index.map.has(c.src.toLowerCase()), game + '/' + script.name + ' native voice reference')
      voiced++
    }
  }
  assert.ok(steps > 1000 && voiced > 0)
  console.log('PASS original layout/export/context/catalog/all scenes:', game, JSON.stringify({ groups: expected, scripts: index.scripts.length, steps, voices: voiced, models: Object.keys(index.context.models).length }))
}
