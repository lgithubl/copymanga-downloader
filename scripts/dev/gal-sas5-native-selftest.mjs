// Real collected SEC5 + sparse read-only archive fixtures. No game executable.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { ensureContainers } from '../../web/library/gal/containers.mjs'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { parse } from '../../web/library/gal/adapters/sas5-sec5.mjs'
const fixture = path.resolve(process.env.GAL_SAS5_FIXTURE || '.cache/erondo-20261206/fixtures'),
  work = await mkdtemp(path.join(os.tmpdir(), 'sas5-native-')),
  report = []
for (const [gid, replays, count] of [
  ['g01', 49, 146],
  ['g02', 60, 112],
  ['g03', 94, 123],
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
          adapters: ['sas5::sec5'],
          config: { game: { id: 'sas5::custom', title: 'Chosen ' + gid } },
        },
      })
    ).items[0]
  assert.ok(item)
  const layout = await generateTags({ item, script: { version: 'sas5-test', options: {} } })
  assert.ok(layout.itemPatch?.gal?.config, layout.logs.join('\n'))
  const normalized = normalizeGalConfigWithWarnings(layout.itemPatch.gal.config),
    cfg = normalized.config
  assert.equal(cfg.containers.format, 'sas5')
  assert.equal(cfg.game.title, 'Chosen ' + gid)
  assert.deepEqual(normalized.warnings, [])
  cfg.thumbRender.enabled = false
  cfg.pageSize = 10
  await h.patchItemMetadata(item.itemId, {
    ...layout.itemPatch,
    gal: { ...layout.itemPatch.gal, config: cfg },
  })
  const expanded = await ensureContainers({ mediaDir: root, config: cfg })
  assert.equal(expanded.arcs.native?.error, undefined, JSON.stringify(expanded))
  const idx = await classicNativeIndex(root, {
      ...cfg.containers,
      nativeOptions: cfg.adapterOptions['sas5::sec5'],
      encoding: cfg.encoding || 'shift_jis',
    }),
    ctx = { ...idx.context, opts: cfg.adapterOptions['sas5::sec5'] }
  assert.equal(ctx.special.length, replays)
  assert.equal(ctx.scenes.length, count)
  if (gid === 'g03') {
    assert.equal(ctx.appliedPatch, 'erondo02_007.sec5')
    const dlc = ctx.scenes.filter((s) => /DLC_add/.test(s.id))
    assert.equal(dlc.length, 12)
    for (const entry of dlc) {
      const script = idx.scripts.find((s) => cfg.containers.dir + '/script/' + s.name === entry.script)
      const rendered = parse(JSON.stringify(script.data), ctx)
      assert.ok(!rendered.stats.partial, entry.id + ': ' + JSON.stringify(rendered.stats.warnings))
      assert.ok(rendered.stats.messages > 10, entry.id)
      assert.ok(rendered.stats.voices > 0, entry.id + ' voices')
      assert.deepEqual(rendered.stats.unresolved, {}, entry.id)
    }
  }
  const d = idx.scripts[0],
    parsed = parse(JSON.stringify(d.data), ctx)
  assert.ok(parsed.stats.messages > 100)
  assert.ok(parsed.stats.voices > 30)
  assert.ok(parsed.stats.images > 10)
  assert.deepEqual(parsed.stats.unresolved, {})
  const home = await h.getReaderContent(item.itemId, 'main')
  assert.ok(home.node.items.some((c) => c.title === '特殊场景'))
  if (gid === 'g03') {
    assert.equal(ctx.scenes.filter((s) => s.category === 'calendar').length, 21)
    assert.ok(home.node.items.some((c) => c.title === '日历 / DLC'))
  }
  const first = parsed.steps.flatMap((s) => s.commands),
    voice = first.find((c) => c.op === 'voice'),
    image = first.find((c) => c.op === 'overlay'),
    audio = await h.getResource(item.itemId, voice.src),
    pixels = await h.getResource(item.itemId, image.src)
  assert.equal((await readFile(audio.file)).toString('ascii', 0, 4), 'OggS')
  assert.equal((await readFile(pixels.file)).toString('ascii', 1, 4), 'PNG')
  const group = home.node.items.find((c) => c.title === '剧情'),
    listing = await h.getReaderContent(item.itemId, 'main', { sectionId: group.node }),
    card = listing.node.items[0],
    reader = await h.getReaderContent(item.itemId, 'main', { sectionId: card.node })
  assert.ok(reader.scene?.steps.length > 100, 'actual reader scene')
  report.push({
    gid,
    main: ctx.mainScript,
    scenes: count,
    replays,
    first: d.name,
    stats: parsed.stats,
    image: image.src,
    voice: voice.src,
  })
  console.log('PASS real import/layout/list/scene/image/voice', gid, count, replays)
}
await writeFile(path.join(work, 'report.json'), JSON.stringify(report, null, 2))
console.log('Artifacts:', work)
