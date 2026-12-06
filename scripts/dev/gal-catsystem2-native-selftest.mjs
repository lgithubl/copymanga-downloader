import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, mkdtemp } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp')
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { ensureContainers } from '../../web/library/gal/containers.mjs'
import { prepare, parse, catalog } from '../../web/library/gal/adapters/catsystem2-cst.mjs'
import { hg3Frames, hg3Png } from '../../web/library/gal/catsystem2-hg3.mjs'
import { kifIndex, kifEntry, kifExeKey, catSceneRecords } from '../../web/library/gal/catsystem2-assets.mjs'
import { Psb } from '../../web/library/gal/psb.mjs'
const base = path.resolve('.cache/pcm-20261206'),
  work = await mkdtemp(path.join(os.tmpdir(), 'catsystem2-native-')),
  analysis = JSON.parse(await readFile(base + '/analysis.json')),
  report = []
const h = createGalHandler({
  dataDir: work,
  safeSegment: String,
  pathExists: async (p) => existsSync(p),
  getConfig: () => ({}),
})
for (const g of analysis) {
  const root = base + '/fixture/' + g.game,
    entry = (
      await h.importFromSource({
        sourcePath: root,
        options: {
          adapters: ['catsystem2::cst'],
          config: { game: { id: 'catsystem2::' + g.game, title: 'Chosen ' + g.game } },
        },
      })
    ).items[0]
  const layout = await generateTags({ item: entry, script: { version: 'native-test', options: {} } })
  assert.ok(layout.itemPatch?.gal?.config, JSON.stringify(layout.logs))
  const { config: cfg, warnings } = normalizeGalConfigWithWarnings(layout.itemPatch.gal.config)
  assert.deepEqual(warnings, [])
  assert.equal(cfg.containers.format, 'catsystem2')
  assert.equal(cfg.game.title, 'Chosen ' + g.game)
  cfg.thumbRender.enabled = false
  await h.patchItemMetadata(entry.itemId, {
    ...layout.itemPatch,
    gal: { ...layout.itemPatch.gal, config: cfg },
  })
  const expanded = await ensureContainers({ mediaDir: root, config: cfg })
  assert.ok(!expanded.arcs.native?.error, JSON.stringify(expanded))
  const nativeCfg = { ...cfg.containers, nativeOptions: cfg.adapterOptions['catsystem2::cst'] },
    idx = await classicNativeIndex(root, nativeCfg),
    ctx = prepare({
      texts: { [cfg.containers.dir + '/native.json']: JSON.stringify(idx.context) },
      options: cfg.adapterOptions['catsystem2::cst'],
    })
  const special = idx.context.scenes.filter((s) => s.special)
  assert.ok(special.length >= 17)
  assert.ok(idx.context.stage.every((n) => n > 0))
  assert.ok(Buffer.byteLength(JSON.stringify(idx.context)) < 32 * 1024 * 1024)
  const errors = [],
    summary = []
  for (const s of special) {
    const file = idx.scripts.find((f) => cfg.containers.dir + '/script/' + f.name === s.script)
    const scene = parse(JSON.stringify(file.data), ctx)
    if (
      !scene.stats.messages ||
      !scene.stats.voices ||
      scene.steps.some((s) =>
        s.commands.some(
          (c) => c.op === 'raw' && /execution-limit|loop-or-call-limit/.test(c.args?.detail || ''),
        ),
      )
    )
      errors.push({ source: s.source, stats: scene.stats })
    summary.push({
      source: s.source,
      messages: scene.stats.messages,
      voices: scene.stats.voices,
      unresolved: scene.stats.unresolved,
      raw: scene.stats.raw,
      thumbnail: s.thumbnail,
    })
  }
  const home = await h.getReaderContent(entry.itemId, 'main', {})
  assert.ok(
    home.node.items.some((n) => n.title === '特殊场景'),
    JSON.stringify(home.node),
  )
  const specialNode = home.node.items.find((n) => n.title === '特殊场景'),
    groups = await h.getReaderContent(entry.itemId, 'main', { sectionId: specialNode.node })
  assert.ok(groups.node.items.length)
  const first = idx.scripts.find((s) => s.name === 'replay_1.catsystem2'),
    parsed = parse(JSON.stringify(first.data), ctx)
  const mediaReport = JSON.parse(
      await readFile(base + '/media/extracted/' + g.game + '/__catsystem2-media/index.json'),
    ),
    covered = new Map(mediaReport.files.map((f) => [f.source + ':' + f.offset, f]))
  const checked = []
  for (const command of parsed.steps
    .flatMap((s) => s.commands)
    .filter((c) => c.src && ['voice', 'overlay'].includes(c.op))) {
    const resource =
      idx.map.get(command.src.toLowerCase()) || (idx.context && idx.dynamic?.(command.src.toLowerCase()))
    if (!resource) continue
    const rel = path.relative(root, resource.file),
      evidence = covered.get(rel + ':' + resource.offset)
    if (!evidence) continue
    if (checked.some((c) => c.src === command.src)) continue
    const bytes = await resource.readNative()
    assert.ok(bytes.length)
    if (command.op === 'overlay') {
      const info = await sharp(bytes).metadata()
      assert.ok(info.width > 0 && info.height > 0)
    } else assert.equal(bytes.toString('ascii', 0, 4), 'OggS')
    checked.push({ src: command.src, bytes: bytes.length, op: command.op })
    if (checked.filter((c) => c.op === 'overlay').length >= 2 && checked.some((c) => c.op === 'voice')) break
  }
  assert.ok(
    checked.some((c) => c.op === 'voice'),
    g.game + ' real voice payload',
  )
  report.push({
    game: g.game,
    itemId: entry.itemId,
    root,
    config: cfg,
    stage: idx.context.stage,
    keySource: idx.context.keySource,
    scripts: idx.scripts.length,
    special: special.length,
    errors,
    summary,
    checked,
  })
  console.log(
    'IMPORTED',
    g.game,
    'scripts',
    idx.scripts.length,
    'replays',
    special.length,
    'stage',
    idx.context.stage,
    'empty/errors',
    errors.length,
    'real media',
    checked.length,
    JSON.stringify(summary[0]),
  )
}
await writeFile(base + '/native-check.json', JSON.stringify({ work, report }, null, 2))
console.log('REPORT', base + '/native-check.json')
assert.ok(
  report.every((r) => !r.errors.length),
  'all real replay entries must produce dialogue and voice',
)
