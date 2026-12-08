// Needs bounded original sprite samples in .cache/sprite-20261208/fixture.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { prepare, catalog } from '../../web/library/gal/adapters/bgi-bs.mjs'
const base = '.cache/sprite-20261208', audit = JSON.parse(await readFile(base + '/native-check.json'))
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp')
const h = createGalHandler({ dataDir: audit.work, safeSegment: String, pathExists: async p => existsSync(p), getConfig: () => ({}) })
const report = []
for (const row of audit.report) {
  const context = await readFile(base + '/fixture/' + row.gid + '/arc/native.json', 'utf8')
  const ctx = prepare({ options: { nativeDir: 'arc' }, texts: { 'arc/native.json': context }, files: [], toResourcePath: p => p.replace(/^arc\/res\//, '') })
  const tree = catalog(ctx), special = tree.children.find(c => c.id === 'special'), images = []
  const seen = new Set()
  async function check(node) {
    if (node.thumb && !seen.has(node.thumb)) {
      seen.add(node.thumb)
      assert.ok(!node.thumb.startsWith('arc/res/'), node.id)
      const got = await h.getResource(row.itemId, node.thumb, { width: 320 })
      const bytes = await readFile(got.file), metadata = await sharp(bytes).metadata(), stats = await sharp(bytes).stats()
      assert.ok(metadata.width > 0 && metadata.width <= 320 && metadata.height > 0, node.id)
      assert.ok(stats.channels.some(c => c.stdev > 2), node.id + ': visible non-solid pixels')
      images.push({ path: node.thumb, file: got.file, contentType: got.contentType, width: metadata.width, height: metadata.height })
    }
    if (node.script) assert.ok(node.thumb, node.id + ': replay thumbnail exists')
    for (const child of node.children || []) await check(child)
  }
  await check(special)
  const home = await h.getReaderContent(row.itemId, 'main', {})
  const groups = await h.getReaderContent(row.itemId, 'main', { sectionId: home.node.items.find(x => x.title === '特殊场景').node })
  const cards = await h.getReaderContent(row.itemId, 'main', { sectionId: groups.node.items[0].node })
  assert.ok(groups.node.items.every(x => images.some(i => i.path === x.thumb)), 'actual role cards use fetched resources')
  assert.ok(cards.node.items.every(x => images.some(i => i.path === x.thumb)), 'actual scene cards use fetched resources')
  report.push({ gid: row.gid, itemId: row.itemId, images, groups, cards })
  console.log('PASS original replay and role thumbnails', row.gid, images.length)
}
assert.equal(report.reduce((n, g) => n + g.images.length, 0), 43)
await writeFile(base + '/thumbnail-check.json', JSON.stringify(report, null, 2))
console.log('PASS all 43 actual replay thumbnails: resource handler, decode, pixels, role and scene reader paths')
