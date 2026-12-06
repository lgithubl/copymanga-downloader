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
import { softpalProgram } from '../../web/library/gal/softpal-vm.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
const compat = process.env.GAL_SOFTPAL_COMPAT === '1'
const fixture = path.resolve(process.env.GAL_SOFTPAL_FIXTURE || '.cache/amuse-20261206/followup/fixture'),
  work = await mkdtemp(path.join(os.tmpdir(), 'softpal-native-')),
  report = []
for (const [game, replays] of compat
  ? [
      ['g01', 22],
      ['g02', 12],
      ['g03', 17],
      ['g04', 18],
    ]
  : [
      ['g01', 20],
      ['g02', 14],
    ]) {
  if (process.env.GAL_SOFTPAL_GAME && process.env.GAL_SOFTPAL_GAME !== game) continue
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
        options: { adapters: ['softpal::src'], config: { game: { id: 'softpal::custom', title: 'Chosen ' + game } } },
      })
    ).items[0],
    layout = await generateTags({ item, script: { version: 'softpal-test', options: {} } })
  assert.ok(layout.itemPatch?.gal?.config, layout.logs.join('\n'))
  const normalized = normalizeGalConfigWithWarnings(layout.itemPatch.gal.config),
    cfg = normalized.config
  assert.equal(cfg.containers.format, 'softpal')
  assert.equal(cfg.game.title, 'Chosen ' + game)
  assert.deepEqual(normalized.warnings, [])
  cfg.thumbRender.enabled = false
  await h.patchItemMetadata(item.itemId, { ...layout.itemPatch, gal: { ...layout.itemPatch.gal, config: cfg } })
  const expanded = await ensureContainers({ mediaDir: root, config: cfg })
  assert.equal(expanded.arcs.native?.error, undefined, JSON.stringify(expanded))
  const index = await classicNativeIndex(root, {
      ...cfg.containers,
      nativeOptions: cfg.adapterOptions['softpal::src'],
      encoding: cfg.encoding || 'shift_jis',
    }),
    adapter = galAdapter('softpal::src'),
    ctx = adapter.prepare({
      texts: { 'arc/native.json': JSON.stringify(index.context) },
      options: cfg.adapterOptions['softpal::src'],
    })
  assert.equal(ctx.special.length, replays)
  const failures = [],
    dialoguePcs = new Set()
  for (const scene of index.scripts) {
    const result = adapter.parse(JSON.stringify(scene.data), ctx)
    for (const step of result.steps) if (step.commands.some((c) => c.op === 'text')) dialoguePcs.add(step.sourceLine)
    if (result.stats.incomplete)
      failures.push([scene.name, result.stats.warnings, Object.keys(result.stats.raw).at(-1)])
    assert.ok(result.steps.length > 0)
    assert.deepEqual(result.stats.unresolved, {}, game + ' ' + scene.name + ' unresolved native resource')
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
  if (!compat && game === 'g02') {
    const p = softpalProgram(
        ...['script.src', 'point.dat', 'file.dat', 'text.dat', 'mem.dat'].map((n) =>
          Buffer.from(ctx.native[n], 'base64'),
        ),
      ),
      all = [...p.instructions.values()].filter(
        (r) => r.op === 23 && [0x20002, 0x2000f, 0x20010, 0x20011, 0x20012, 0x20013].includes(r.args[0]),
      )
    assert.equal(all.length, 3597)
    assert.deepEqual(
      all.filter((r) => !dialoguePcs.has(r.pc)),
      [],
      'Every original Youkashi dialogue site is reachable in catalog scenes',
    )
    console.log('PASS 養花師 all 3597 native dialogue sites covered; REP.CSV has 14 replays')
  }
  if (compat && game === 'g01') {
    const story = index.scripts.find((s) => s.data.entry === 0xe4e3c)
    assert.ok(story)
    const scene = adapter.parse(JSON.stringify(story.data), ctx),
      at = scene.steps.findIndex((s) => s.commands.some((c) => c.op === 'choice')),
      choice = scene.steps[at].commands.find((c) => c.op === 'choice'),
      before = stateAt(scene, at)
    assert.equal(choice.options.length, 2)
    for (const [i, option] of choice.options.entries()) {
      const picture = before.overlays.find((s) => s.slot === option.pictureSlot)
      assert.ok(picture, 'clickable option has a rendered image')
      assert.deepEqual(picture.crop, [0, 0, 576, 324], 'native button cell excludes hover/pressed frames')
      assert.equal(picture.x + 640, [44, 660][i], 'native button position')
      const branch = scene.steps.filter((s) =>
        s.commands.some((c) => c.when?.some((w) => w.var === choice.var && w.value === i)),
      )
      assert.ok(branch.length > 0, 'both callbacks have reachable continuation')
    }
    assert.ok(!scene.stats.incomplete)
    assert.equal(before.overlays.filter((s) => s.slot.startsWith('softpal:111')).length, 2)
    console.log('PASS native picture buttons: correct cells/coordinates, both callback branches resume')
  }
  if (compat && game === 'g04') {
    const first = ctx.special.find((s) => s.id === 'REP_LABEL00'),
      native = adapter.parse(JSON.stringify(index.scripts.find((s) => s.data.entry === first.entry).data), ctx),
      voiced = native.steps.findIndex((s) => s.commands.some((c) => c.op === 'voice')),
      visible = stateAt(native, voiced).overlays
    assert.ok(
      visible.some((s) => s.src.includes('/ev/ev001a.pgd.png') && s.alpha > 0),
      'composite helper must resolve actual CG, not only transparent EV_CELL',
    )
    console.log('PASS native byte substring / case-insensitive search resolves actual composite CG')
  }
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
    card = cards.find((c) => c.type === 'script')
  assert.ok(card)
  const reader = await h.getReaderContent(item.itemId, 'main', { sectionId: card.node })
  assert.equal(reader.scene.adapter, 'softpal::src')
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
console.log('Softpal report:', work)
