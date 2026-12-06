import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, mkdtemp, writeFile, mkdir, readdir, link } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { ensureContainers } from '../../web/library/gal/containers.mjs'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { galAdapter } from '../../web/library/gal/adapters/index.mjs'
import { generateTags, LAYOUTS } from '../tag-scripts/gal-layout/main.js'
const fixture = path.resolve(process.env.GAL_CIEL_FIXTURE || '.cache/faultsa-20261206/fixture'),
  work = await mkdtemp(path.join(os.tmpdir(), 'ciel-native-')),
  report = []
const sharedRule = new RegExp(LAYOUTS.ciel.sharedRules[0].path, 'i')
for (const name of ['FaultSA', 'フォルト！！ＳＡ', 'フォルト!!SA'])
  assert.ok(sharedRule.test('/Ciel/' + name))
for (const name of ['FaultA', 'FaultS', 'FaultSA-extra', 'フォルト！！Ａ', 'フォルト！！Ｓ'])
  assert.ok(!sharedRule.test('/Ciel/' + name), name + ' must not enable cross-game sharing')
for (const [game, replays] of [['FaultSA', 60]]) {
  let root = path.join(fixture, game)
  if (process.env.GAL_CIEL_JAPANESE === '1') {
    // Real directory name, not a root symlink canonicalized back to FaultSA.
    const localized = path.join(work, 'Ciel', 'フォルト！！ＳＡ')
    await mkdir(localized, { recursive: true })
    for (const name of (await readdir(root)).filter((n) => /\.exe$/i.test(n)))
      await link(path.join(root, name), path.join(localized, name))
    for (const profile of ['フォルト！！Ａ', 'フォルト！！Ｓ']) {
      const copyLinks = async (from, to) => {
        await mkdir(to, { recursive: true })
        for (const entry of await readdir(from, { withFileTypes: true })) {
          if (entry.isDirectory() && entry.name.toLowerCase() === 'movie')
            await copyLinks(path.join(from, entry.name), path.join(to, entry.name))
          else if (entry.isFile() && /\.(?:arc|bmp)$/i.test(entry.name))
            await link(path.join(from, entry.name), path.join(to, entry.name))
        }
      }
      await copyLinks(path.join(root, profile), path.join(localized, profile))
    }
    root = localized
  }
  const h = createGalHandler({
      dataDir: path.join(work, game),
      safeSegment: String,
      pathExists: async (p) => existsSync(p),
      getConfig: () => ({ mediaImportProfiles: { 'gal-import': { rootDir: root } } }),
    }),
    item = (
      await h.importFromSource({
        sourcePath: root,
        options: {
          adapters: ['ciel::txt'],
          config: { game: { id: 'ciel::custom', title: 'Chosen ' + game } },
        },
      })
    ).items[0],
    layout = await generateTags({ item, script: { version: 'ciel-test', options: {} } })
  assert.ok(layout.itemPatch?.gal?.config, layout.logs.join('\n'))
  const stale = structuredClone(layout.itemPatch.gal.config)
  stale.adapterOptions['ciel::txt'].sharedResources = {}
  stale.thumbRender.enabled = false
  const rerun = await generateTags({
    item: { ...item, gal: { ...item.gal, config: stale } },
    script: {
      version: 'ciel-rerun-test',
      options: { overrides: [{ path: '*', config: { thumbRender: { enabled: false } } }] },
    },
  })
  assert.deepEqual(
    rerun.itemPatch?.gal?.config?.adapterOptions['ciel::txt'].sharedResources,
    layout.itemPatch.gal.config.adapterOptions['ciel::txt'].sharedResources,
    'rerunning layout repairs an already-saved empty sharing map',
  )
  assert.equal(
    rerun.itemPatch.gal.config.thumbRender.enabled,
    false,
    'keep the configured automatic rendering switch off',
  )
  const normalized = normalizeGalConfigWithWarnings(layout.itemPatch.gal.config),
    cfg = normalized.config
  assert.equal(cfg.containers.format, 'ciel')
  assert.equal(cfg.game.title, 'Chosen ' + game)
  assert.deepEqual(normalized.warnings, [])
  assert.deepEqual(
    cfg.adapterOptions['ciel::txt'].sharedResources,
    {
      'フォルト！！Ａ': [{ dir: 'フォルト！！Ｓ' }],
      'フォルト！！Ｓ': [{ dir: 'フォルト！！Ａ', prefix: 'FA_' }],
    },
    'FaultSA sharing follows the directory alias, independently of game.id',
  )
  cfg.thumbRender.enabled = false
  await h.patchItemMetadata(item.itemId, {
    ...layout.itemPatch,
    gal: { ...layout.itemPatch.gal, config: cfg },
  })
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
  const d240Story = ctx.scenes.find((s) => /story_d240b_h$/i.test(s.id)),
    d240Replay = ctx.special.find((s) => /replay_d240b_h$/i.test(s.id))
  assert.ok(d240Story?.thumbnail, 'ordinary D240 story has an explicit cover even with thumbRender disabled')
  assert.equal(d240Story.thumbnail, d240Replay.thumbnail)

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
  const cards = (await h.getReaderContent(item.itemId, 'main', { sectionId: special.node })).node.items
  assert.equal(cards.length, 60)
  assert.ok(
    cards.every((c) => c.type === 'script'),
    'category directly contains scenes without A/S subgroups',
  )
  assert.ok(special.thumb)
  const storyGroup = home.node.items.find((c) => c.title === '剧情'),
    storyCards = (await h.getReaderContent(item.itemId, 'main', { sectionId: storyGroup.node })).node.items
  assert.ok(
    storyCards.some((c) => c.thumb),
    'ordinary catalog exposes explicit covers without auto-rendering',
  )
  assert.equal(new Set(cards.map((c) => c.node)).size, cards.length, 'scene namespaces remain distinct')
  const card = cards.find((c) => /_H/i.test(c.title))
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
