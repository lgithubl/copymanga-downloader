import assert from 'node:assert/strict'
import { readFile, mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { ensureContainers, virtualEntry, virtualFiles } from '../../web/library/gal/containers.mjs'
import { prepare, parse, neko1Program } from '../../web/library/gal/adapters/nekopack-text.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
import { neko1Hash } from '../../web/library/gal/nekopack1.mjs'
const root = path.resolve(process.env.GAL_NEKO1_FIXTURE || '.cache/monako-20261206/fixture/g01'),
  sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp'),
  work = await mkdtemp(path.join(os.tmpdir(), 'neko1-import-')),
  h = createGalHandler({
    dataDir: work,
    safeSegment: String,
    pathExists: async (p) => existsSync(p),
    getConfig: () => ({ mediaImportProfiles: { 'gal-import': { rootDir: root } } }),
  }),
  item = (
    await h.importFromSource({
      sourcePath: root,
      options: {
        adapters: ['nekopack::text'],
        config: { game: { id: 'nekopack::custom', title: 'User chosen title' } },
      },
    })
  ).items[0],
  layout = await generateTags({ item, script: { version: 'neko1-test', options: {} } })
assert.ok(layout.itemPatch?.gal?.config, layout.logs.join('\n'))
const normalized = normalizeGalConfigWithWarnings(layout.itemPatch.gal.config),
  cfg = normalized.config
assert.deepEqual(normalized.warnings, [])
assert.equal(cfg.game.title, 'User chosen title')
assert.equal(cfg.containers.format, 'nekopack1')
cfg.thumbRender.enabled = false
await h.patchItemMetadata(item.itemId, { ...layout.itemPatch, gal: { ...layout.itemPatch.gal, config: cfg } })
const expanded = await ensureContainers({ mediaDir: root, config: cfg })
console.log(JSON.stringify(expanded).slice(0, 700))
assert.ok(!Object.values(expanded.arcs).some((a) => a.error || a.bad?.length), JSON.stringify(expanded))
const catalogs = {}
for (const stem of ['script', 'system', 'image', 'voice', 'sound', 'patch101', 'patch200']) {
  const rel = cfg.containers.dir + '/res/' + stem + '/native-catalog.json'
  if (existsSync(path.join(root, rel))) catalogs[rel] = await readFile(path.join(root, rel), 'utf8')
}
const { files } = await virtualFiles({ mediaDir: root, config: cfg }),
  ctx = await prepare({ options: cfg.adapterOptions['nekopack::text'], files, texts: catalogs }),
  special = ctx.catalogTree.children.find((c) => c.id === 'special')
console.log(
  'programs',
  ctx.programs.size,
  'stories',
  ctx.catalogTree.children[1].children.length,
  'replays',
  special.children.map((g) => [g.title, g.children.length]),
)
assert.equal(Object.keys(ctx.roles).length, 4)
assert.equal(special.children.length, 4)
let messages = 0
const raw = {}
for (const p of ctx.catalogTree.children[1].children) {
  const d = [...ctx.programs.values()].find((d) => d.rel === p.script),
    scene = parse(JSON.stringify(d), ctx)
  assert.ok(scene.stats.messages > 0, p.title)
  assert.ok(!Object.keys(scene.stats.raw).some((k) => k.includes('instruction-limit')), p.title)
  messages += scene.stats.messages
  for (const [k, v] of Object.entries(scene.stats.raw)) raw[k] = (raw[k] || 0) + v
}
for (const g of special.children)
  for (const r of g.children) {
    const [rel, label] = r.script.split('::'),
      d = [...ctx.programs.values()].find((p) => p.rel === rel),
      scene = parse(JSON.stringify(d), ctx, { scene: label })
    assert.ok(scene.stats.messages > 0, r.title)
  }
assert.equal(ctx.catalogTree.children[1].children.length, 69)
assert.equal(special.children.flatMap((g) => g.children).length, 40)
assert.ok([...ctx.programs.values()].some((p) => p.rel.includes('/patch200/')))
const home = await h.getReaderContent(item.itemId, 'main'),
  section = home.node.items.find((c) => c.title === '特殊场景')
assert.ok(section)
const roleCards = (await h.getReaderContent(item.itemId, 'main', { sectionId: section.node })).node.items
assert.equal(roleCards.length, 4)
const cards = (await h.getReaderContent(item.itemId, 'main', { sectionId: roleCards[0].node })).node.items,
  card = cards.find((c) => c.type === 'script')
assert.ok(card?.thumb)
const actual = await h.getReaderContent(item.itemId, 'main', { sectionId: card.node })
assert.ok(actual.scene.stats.messages > 0)
for (const group of special.children)
  for (const card of group.children) {
    const e = await virtualEntry({ mediaDir: root, config: cfg, rels: [card.thumb] })
    assert.ok(e, card.title)
    const png = await e.read()
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.ok((await sharp(png).ensureAlpha().stats()).channels[3].max > 0, card.title + ' empty thumbnail')
  }
const browser = []
for (const [name, sceneKind] of [
  ['M01_C_10', 'stand'],
  ['M01_K_01', 'replay'],
]) {
  const d = ctx.programs.get(
    neko1Hash(ctx.seed, name + '.txt')
      .toString(16)
      .padStart(8, '0'),
  )
  assert.ok(d, name)
  const scene = parse(JSON.stringify(d), ctx, { scene: sceneKind === 'replay' ? 'シーン回想開始' : undefined })
  let selected = -1
  for (let i = 0; i < scene.steps.length; i++) {
    const state = stateAt(scene, i),
      voice = scene.steps[i].commands.find((c) => c.op === 'voice'),
      stand = state.overlays.find((o) => o.kind === 'stand')
    if (sceneKind === 'stand' && voice?.src && stand?.src.includes('/15eb7400.') && state.bg?.src) {
      selected = i
      break
    }
    if (
      sceneKind === 'replay' &&
      voice?.src.endsWith('/' + neko1Hash(ctx.seed, 'M01_K_01H_KOK_044.ogg').toString(16).padStart(8, '0') + '.ogg') &&
      state.overlays.some((o) => o.src.includes('/767e9389.'))
    ) {
      selected = i
      break
    }
  }
  assert.ok(selected >= 0, name + ' sample missing')
  const state = stateAt(scene, selected),
    commands = [
      ...(state.bg ? [{ op: 'bg', ...state.bg }] : []),
      ...state.overlays.map((s) => ({ op: 'overlay', ...s })),
      ...scene.steps[selected].commands.filter((c) => ['speaker', 'text', 'voice'].includes(c.op)),
    ]
  for (const src of commands.map((c) => c.src).filter(Boolean)) {
    const entry = await virtualEntry({ mediaDir: root, config: cfg, rels: [src] })
    assert.ok(entry, src)
    const bytes = await entry.read()
    assert.ok(bytes.length > 16, src)
    if (src.endsWith('.png')) {
      const channels = (await sharp(bytes).stats()).channels
      assert.ok(channels.length === 3 || channels[3]?.max > 0, src + ' transparent CG')
    }
  }
  browser.push({
    name: 'g01-' + sceneKind,
    source: root,
    config: cfg,
    originalScript: name,
    originalStep: selected,
    scene: JSON.parse(JSON.stringify({ steps: [{ index: 0, commands }] }).replaceAll('arc/res/', '')),
  })
}
for (const [source, image, y] of [
  ['2af8d45e', 'CHIEV01', 1010],
  ['de3cc480', 'CHIEV02', 1570],
]) {
  const scene = parse(JSON.stringify(ctx.programs.get(source)), ctx),
    hash = neko1Hash(ctx.seed, image + '.mng')
      .toString(16)
      .padStart(8, '0'),
    before = scene.steps.findIndex((_, i) => stateAt(scene, i).overlays.some((o) => o.src?.includes('/' + hash + '.'))),
    after = scene.steps.findIndex(
      (_, i) => i > before && stateAt(scene, i).overlays.some((o) => o.motion?.to?.[1] === y),
    )
  assert.ok(before >= 0 && after > before, image + ' native pan')
  const snapshots = [before, after].map((index, i) => {
    const state = stateAt(scene, index)
    return {
      index: i,
      commands: [
        ...state.overlays.map((o) => ({ op: 'overlay', ...o })),
        ...scene.steps[index].commands.filter((c) => ['speaker', 'text'].includes(c.op)),
      ],
    }
  })
  browser.push({
    name: 'g01-' + image,
    source: root,
    config: cfg,
    originalScript: ctx.names.get(source) || source,
    originalStep: before,
    portraitOnly: true,
    advanceOverlayPan: [0, y],
    scene: JSON.parse(JSON.stringify({ steps: snapshots }).replaceAll('arc/res/', '')),
  })
}
const out = path.resolve('.cache/monako-20261206/neko-browser')
await mkdir(out, { recursive: true })
await writeFile(out + '/fixtures.json', JSON.stringify(browser))
assert.ok(messages > 15000 && messages < 30000, messages)
console.log(
  'PASS native import, merged patches, full narratives and replay labels',
  messages,
  'messages; diagnostics',
  Object.keys(raw).slice(0, 15),
)
