// Reported NAS state: explicit CatSystem2 adapter, game:null, no containers/context.
// Exercise real import -> layout -> first browse. Do not manually expand archives.
import assert from 'node:assert/strict'
import { readFile, readdir, mkdir, mkdtemp, link } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
const work = await mkdtemp(path.resolve('.cache/pcm-context-auto-')),
  root = path.join(work, 'アマカノ+'),
  fixture = path.resolve('.cache/pcm-20261206/fixture/g01')
await mkdir(root)
for (const e of await readdir(fixture, { withFileTypes: true }))
  if (e.isFile()) await link(path.join(fixture, e.name), path.join(root, e.name))
const h = createGalHandler({
  dataDir: path.join(work, 'app'),
  safeSegment: String,
  pathExists: async (p) => existsSync(p),
  getConfig: () => ({}),
})
const before = { game: null, scriptRoots: [{ id: '', dir: '', label: '' }], resourceRoots: [''] }
const item = (
  await h.importFromSource({ sourcePath: root, options: { adapters: ['catsystem2::cst'], config: before } })
).items[0]
const broken = await h.getReaderContent(item.itemId, 'main', {})
assert.ok(
  broken.node.problems.some((p) => String(p.message).includes('CatSystem context missing')),
  'reproduce the reported missing-context UI error',
)
const run = await generateTags({ item, script: { version: '2.107.1', options: {} } }),
  cfg = run.itemPatch?.gal?.config
assert.equal(
  cfg?.containers?.format,
  'catsystem2',
  'selected CatSystem2 adapter without game.id must receive its native container layout',
)
assert.equal(cfg.adapterOptions['catsystem2::cst'].dir, 'arc')
assert.match(cfg.game.id, /^catsystem2::.+/, 'Japanese game directory gets a nonempty family id')
cfg.thumbRender = { ...(cfg.thumbRender || {}), enabled: false }
await h.patchItemMetadata(item.itemId, { ...run.itemPatch, gal: { ...run.itemPatch.gal, config: cfg } })
const home = await h.getReaderContent(item.itemId, 'main', {}),
  special = home.node.items.find((n) => n.title === '特殊场景')
assert.ok(special, JSON.stringify(home.node.problems))
assert.ok(!(home.node.problems || []).some((p) => String(p.message).includes('context missing')))
const groups = await h.getReaderContent(item.itemId, 'main', { sectionId: special.node }),
  cards = await h.getReaderContent(item.itemId, 'main', { sectionId: groups.node.items[0].node }),
  reader = await h.getReaderContent(item.itemId, 'main', { sectionId: cards.node.items[0].node })
assert.ok(
  reader.scene.stats.messages > 0 && reader.scene.stats.voices > 0,
  'real native replay must produce text and voice through first browse',
)
const native = JSON.parse(await readFile(path.join(root, 'arc/native.json'), 'utf8'))
assert.equal(native.format, 'catsystem-context/1')
assert.equal(native.family, 'catsystem2')
const wrong = await generateTags({
  item: { ...item, adapters: ['wadv::table'] },
  script: { version: '2.107.1', options: {} },
})
assert.notEqual(
  wrong.itemPatch?.gal?.config?.containers?.format,
  'catsystem2',
  'do not claim this family for another selected adapter',
)
const declared = await generateTags({
  item: { ...item, config: { game: { id: 'custom::unchanged' } } },
  script: { version: '2.107.1', options: {} },
})
assert.ok(!declared.itemPatch?.gal?.config, 'declared unknown game id stays untouched')
console.log(
  'PASS missing-context reproduction -> selected-adapter auto layout -> first native browse/replay; Japanese ids, other adapters and declared ids:',
  work,
)
