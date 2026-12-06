import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, writeFile, mkdir, mkdtemp } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { ensureContainers } from '../../web/library/gal/containers.mjs'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { prepare, parse } from '../../web/library/gal/adapters/yuris-ystb.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const base = path.resolve(process.env.GAL_CASKET_FIXTURE || '.cache/casket-20261206'),
  work = await mkdtemp(path.join(os.tmpdir(), 'casket-native-')),
  browser = [],
  report = []
for (const [game, scripts, replays] of [
  ['g01', 188, 63],
  ['g02', 189, 58],
  ['g03', 183, 59],
]) {
  const root = path.join(base, 'fixture', game),
    h = createGalHandler({
      dataDir: path.join(work, game),
      safeSegment: String,
      pathExists: async (p) => existsSync(p),
      getConfig: () => ({ mediaImportProfiles: { 'gal-import': { rootDir: root } } }),
    }),
    item = (
      await h.importFromSource({
        sourcePath: root,
        options: { adapters: ['yuris::ystb'], config: { game: { id: 'yuris::custom', title: 'Chosen ' + game } } },
      })
    ).items[0],
    layout = await generateTags({ item, script: { version: 'casket-test', options: {} } })
  assert.ok(layout.itemPatch?.gal?.config, layout.logs.join('\n'))
  const normalized = normalizeGalConfigWithWarnings(layout.itemPatch.gal.config),
    cfg = normalized.config
  assert.deepEqual(normalized.warnings, [])
  assert.equal(cfg.game.title, 'Chosen ' + game)
  assert.equal(cfg.containers.format, 'ypf')
  cfg.thumbRender.enabled = false
  await h.patchItemMetadata(item.itemId, { ...layout.itemPatch, gal: { ...layout.itemPatch.gal, config: cfg } })
  const expanded = await ensureContainers({ mediaDir: root, config: cfg })
  assert.ok(!Object.values(expanded.arcs).some((a) => a.error), JSON.stringify(expanded))
  const metadata = JSON.parse(await readFile(root + '/arc/res/ysbin/native-catalog.json'))
  assert.equal(metadata.programs.length, scripts)
  assert.equal(metadata.replay.length, replays)
  const files = JSON.parse(await readFile(base + '/' + game + '-analysis.json')).archives.flatMap((a) =>
      a.names.map((n) => 'arc/res/' + n),
    ),
    ctx = await prepare({
      texts: { 'native-catalog.json': JSON.stringify(metadata) },
      files,
      options: cfg.adapterOptions['yuris::ystb'],
    })
  const special = ctx.catalogTree.children.find((c) => c.id === 'special')
  assert.equal(special.children.length, 3)
  assert.equal(special.children.flatMap((g) => g.children).length, replays)
  assert.ok(special.children.every((g) => g.thumb && g.children.every((c) => c.thumb)))
  const scenes = new Map()
  let words = 0
  for (const p of metadata.programs) {
    const d = JSON.parse(await readFile(path.join(root, p.rel))),
      scene = parse(JSON.stringify(d), ctx)
    assert.ok(scene.steps.length, p.name)
    assert.ok(!Object.keys(scene.stats.raw).some((k) => k.startsWith('assignment:') || k === 'unmatched-else'), p.name)
    words += scene.stats.messages
    scenes.set(p.id, { d, scene })
  }
  const home = await h.getReaderContent(item.itemId, 'main'),
    section = home.node.items.find((c) => c.title === '特殊场景')
  assert.ok(section)
  const groups = (await h.getReaderContent(item.itemId, 'main', { sectionId: section.node })).node.items
  assert.equal(groups.length, 3)
  assert.ok(groups[0].thumb)
  const cards = (await h.getReaderContent(item.itemId, 'main', { sectionId: groups[0].node })).node.items,
    card = cards.find((c) => c.type === 'script')
  assert.ok(card)
  const reader = await h.getReaderContent(item.itemId, 'main', { sectionId: card.node })
  assert.ok(reader.scene.steps.length > 10)
  const cases = JSON.parse(await readFile(base + '/media-cases.json')).find((c) => c.game === game)
  for (const [kind, id, label] of [
    ['story', cases.id, null],
    ['replay', cases.replayId, cases.replay],
  ]) {
    const d = scenes.get(id).d,
      scene = label ? parse(JSON.stringify(d), ctx, { scene: label }) : scenes.get(id).scene
    const selected = []
    for (let i = 0; i < scene.steps.length; i++) {
      const st = stateAt(scene, i),
        voice = scene.steps[i].commands.find((c) => c.op === 'voice'),
        stand = st.overlays.filter((s) => s.kind === 'stand')
      if ((kind === 'story' && !voice) || (!stand.length && !st.bg?.src)) continue
      // Only sample ranges requested in media-plan are available locally.
      const collected = JSON.parse(await readFile(base + '/media-plan.json'))
      const gameLabel = {
          g01: 'あやかし遊郭 ～花魁道中～',
          g02: '家神女房',
          g03: '彼女が異種族（ミュー）だった場合 ～Complete Case～',
        }[game],
        names = new Set((collected[gameLabel] || []).map((x) => x.resource))
      const needed = [kind === 'story' && voice?.src, st.bg?.src, ...st.overlays.map((s) => s.src)].filter(Boolean)
      if (!needed.every((n) => names.has(n.replace(/^arc\/res\//, '')))) continue
      const commands = [
        ...(st.bg ? [{ op: 'bg', ...st.bg }] : []),
        ...st.overlays.map((s) => ({ op: 'overlay', ...s })),
        ...(kind === 'story' ? [voice] : []),
        ...scene.steps[i].commands.filter((c) => ['speaker', 'text'].includes(c.op)),
      ]
      browser.push({
        name: game + '-' + kind + '-' + i,
        originalScript: d.name,
        originalStep: i,
        source: root,
        config: cfg,
        portraitOnly: kind === 'replay',
        scene: JSON.parse(JSON.stringify({ ...scene, steps: [{ index: 0, commands }] }).replaceAll('arc/res/', '')),
      })
      selected.push(i)
      if (selected.length === 2) break
    }
    assert.ok(selected.length, game + ' ' + kind + ' original-media sample unavailable')
  }
  report.push({ game, scripts, replays, words, groups: groups.length })
  console.log('PASS real import/layout/catalog/full corpus', game, scripts, replays, words)
}
await mkdir(base + '/browser', { recursive: true })
await writeFile(base + '/browser/fixtures.json', JSON.stringify(browser))
await writeFile(base + '/verification.json', JSON.stringify(report, null, 2))
console.log('Browser fixtures', browser.length, 'report', base + '/verification.json')
