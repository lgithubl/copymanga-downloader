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
const base = path.resolve(process.env.GAL_MONAKO_FIXTURE || '.cache/monako-20261206'),
  work = await mkdtemp(path.join(os.tmpdir(), 'monako-native-')),
  browser = [],
  report = []
for (const [game, scripts, replays] of [
  ['g02', 116, 51],
  ['g03', 96, 42],
  ['g04', 91, 41],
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
  const metadata = JSON.parse(await readFile(root + '/' + cfg.containers.dir + '/res/ysbin/native-catalog.json'))
  assert.equal(metadata.programs.length, scripts)
  assert.equal(metadata.replay.length, replays)
  const files = JSON.parse(await readFile(base + '/' + game + '-analysis.json')).resources.flatMap((a) =>
      a.names.map((n) => 'arc/res/' + n),
    ),
    ctx = await prepare({
      texts: { 'native-catalog.json': JSON.stringify(metadata) },
      files,
      options: cfg.adapterOptions['yuris::ystb'],
    })
  const special = ctx.catalogTree.children.find((c) => c.id === 'special')
  assert.ok(special.children.length >= 3)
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
  for (const r of metadata.replay) {
    const p = metadata.programs.find((p) => p.id === r.target.script),
      d = JSON.parse(await readFile(path.join(root, p.rel)))
    const scene = parse(JSON.stringify(d), ctx, { scene: r.label })
    assert.ok(scene.stats.messages > 0, r.label)
  }
  const home = await h.getReaderContent(item.itemId, 'main'),
    section = home.node.items.find((c) => c.title === '特殊场景')
  assert.ok(section)
  const groups = (await h.getReaderContent(item.itemId, 'main', { sectionId: section.node })).node.items
  assert.equal(groups.length, special.children.length)
  assert.ok(groups[0].thumb)
  const cards = (await h.getReaderContent(item.itemId, 'main', { sectionId: groups[0].node })).node.items,
    card = cards.find((c) => c.type === 'script')
  assert.ok(card)
  const reader = await h.getReaderContent(item.itemId, 'main', { sectionId: card.node })
  assert.ok(reader.scene.steps.length > 10)
  const cases = JSON.parse(await readFile(base + '/media-cases.json')).find((c) => c.game === game)
  for (const selected of cases.selected) {
    const p = metadata.programs.find((p) => p.id === selected.id),
      d = JSON.parse(await readFile(path.join(root, p.rel))),
      scene = parse(JSON.stringify(d), ctx, { scene: selected.label }),
      st = stateAt(scene, selected.step),
      voice = scene.steps[selected.step].commands.find((c) => c.op === 'voice'),
      commands = [
        ...(st.bg ? [{ op: 'bg', ...st.bg }] : []),
        ...st.overlays.map((s) => ({ op: 'overlay', ...s })),
        ...(voice ? [voice] : []),
        ...scene.steps[selected.step].commands.filter((c) => ['text', 'speaker'].includes(c.op)),
      ]
    assert.ok(voice, game + ' selected original sample must have voice')
    browser.push({
      name: game + '-' + selected.type,
      source: root,
      config: cfg,
      originalScript: d.name,
      originalStep: selected.step,
      scene: JSON.parse(JSON.stringify({ ...scene, steps: [{ index: 0, commands }] }).replaceAll('arc/res/', '')),
    })
  }
  console.log('PASS real import/layout/catalog/full corpus', game, scripts, replays, words)
}
await mkdir(base + '/browser', { recursive: true })
await writeFile(base + '/browser/fixtures.json', JSON.stringify(browser))
console.log('Saved original-media browser fixtures:', browser.length)
