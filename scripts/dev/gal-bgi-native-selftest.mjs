import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { prepare, parse, catalog } from '../../web/library/gal/adapters/bgi-bs.mjs'
import { virtualEntry } from '../../web/library/gal/containers.mjs'
import { executeBgiNative } from '../../web/library/gal/bgi-native-script.mjs'
const work = await mkdtemp(path.resolve('.cache/sprite-native-test-')),
  report = []
const h = createGalHandler({
  dataDir: work,
  safeSegment: String,
  pathExists: async (p) => existsSync(p),
  getConfig: () => ({}),
})
for (const gid of (process.env.GAL_SPRITE_GAMES || 'g01,g02,g03,g04,g05').split(',')) {
  const root = path.resolve('.cache/sprite-20261208/fixture/' + gid),
    entry = (
      await h.importFromSource({
        sourcePath: root,
        options: { adapters: ['bgi::bs'], config: { game: { id: 'bgi::' + gid, title: 'Chosen ' + gid } } },
      })
    ).items[0]
  const r = await generateTags({ item: entry, script: { version: '2.108.0', options: {} } })
  const { config, warnings } = normalizeGalConfigWithWarnings(r.itemPatch?.gal?.config)
  assert.deepEqual(warnings, [])
  assert.equal(config.containers.scriptDecoder, 'bgi-native', JSON.stringify(r.logs))
  assert.equal(config.game.title, 'Chosen ' + gid)
  config.thumbRender.enabled = false
  await h.patchItemMetadata(entry.itemId, { ...r.itemPatch, gal: { ...r.itemPatch.gal, config } })
  const home = await h.getReaderContent(entry.itemId, 'main', {}),
    special = home.node.items.find((x) => x.title === '特殊场景')
  assert.ok(special, JSON.stringify(home.node.problems))
  const groups = await h.getReaderContent(entry.itemId, 'main', { sectionId: special.node }),
    cards = await h.getReaderContent(entry.itemId, 'main', { sectionId: groups.node.items[0].node }),
    scene = await h.getReaderContent(entry.itemId, 'main', { sectionId: cards.node.items[0].node })
  assert.ok(scene.scene.stats.messages > 10, JSON.stringify(scene.scene.stats))
  const ctx = JSON.parse(await readFile(root + '/arc/native.json', 'utf8')),
    checks = []
  const parserCtx = prepare({
    options: config.adapterOptions['bgi::bs'],
    files: [...new Set(Object.values(ctx.media))],
    texts: { 'arc/native.json': JSON.stringify(ctx) },
    toResourcePath: p => p.replace(/^arc\/res\//, ''),
  })
  for (const s of ctx.scenes.filter((s) => s.special)) {
    const run = executeBgiNative(s, ctx),
      messages = run.events.filter((e) => e[0] === 'k' && e[1] === 0x140).length,
      voices = run.events.filter((e) => e[0] === 'c' && e[1] === '_PlayVoice').length
    checks.push({ id: s.id, messages, voices, diagnostics: run.diagnostics })
    assert.ok(messages > 10, s.id + ' ' + JSON.stringify(run.diagnostics))
    assert.ok(voices > 0, s.id)
    assert.deepEqual(run.diagnostics, [], s.id)
    const rendered = parse(await readFile(root + '/' + s.script, 'utf8'), parserCtx)
    assert.deepEqual(rendered.stats.unresolved, {}, s.id + ' all image and audio references resolve')
  }
  assert.ok(
    ctx.scenes.filter((s) => s.special).every((s) => s.thumbnail),
    'all replay cards have native CG thumbnails',
  )
  const checkThumbs = node => {
    if (node.thumb) assert.ok(!node.thumb.startsWith('arc/res/'), node.id + ': thumbnail uses resource-relative paths')
    for (const child of node.children || []) checkThumbs(child)
  }
  checkThumbs(catalog(parserCtx))
  assert.ok(!cards.node.items[0].thumb.startsWith('arc/res/'), 'actual reader card uses the resource namespace')
  const performances = ctx.scenes.filter((s) => s.performance)
  assert.equal(
    performances.length,
    Object.keys(ctx.programs).filter((n) => /^rpfc_/i.test(n)).length,
    'performance replays remain accessible separately',
  )
  for (const s of performances.slice(0, 3)) assert.ok(executeBgiNative(s, ctx).events.length, s.id)
  const story = ctx.scenes.find((s) => !s.special && !s.performance),
    storyReader = await h.getReaderContent(entry.itemId, 'main', {
      sectionId: 's:' + story.script.replace(/^arc\/script\//, ''),
    })
  if (storyReader.scene.next)
    assert.ok(storyReader.scene.next.node, 'native story continuation resolves to a reader node')
  const virtualNames = Object.keys(ctx.recipes).filter((n) => ctx.media[n] && ctx.recipes[n].length > 1),
    byBase = new Map()
  let pair
  for (const name of virtualNames) {
    const base = ctx.recipes[name][0].name.toLowerCase()
    if (byBase.has(base)) {
      pair = [byBase.get(base), name]
      break
    }
    byBase.set(base, name)
  }
  assert.ok(pair, 'two virtual CG variants share one original base')
  const hits = await Promise.all(pair.map((n) => virtualEntry({ mediaDir: root, config, rels: [ctx.media[n]] })))
  assert.ok(hits.every(Boolean))
  assert.notEqual(hits[0].key, hits[1].key, 'different CG expressions never share a resource cache key')
  const row = {
    gid,
    itemId: entry.itemId,
    groups: groups.node.items.map((g) => g.title),
    scripts: ctx.scenes.length,
    special: checks.length,
    performance: performances.length,
    firstScene: scene.scene.stats,
    checks,
  }
  report.push(row)
  console.log(
    'PASS native import/layout/catalog/replay',
    gid,
    'special',
    checks.length,
    'messages',
    checks.reduce((n, x) => n + x.messages, 0),
  )
}
await writeFile('.cache/sprite-20261208/native-check.json', JSON.stringify({ work, report }, null, 2))
console.log('PASS real native BGI import and replay:', work)
