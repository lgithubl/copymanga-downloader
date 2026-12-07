// Real imports/layout/list/replay/resource checks against SHA-verified collector evidence.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdtemp, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { ensureContainers } from '../../web/library/gal/containers.mjs'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { prepare, parse } from '../../web/library/gal/adapters/musica-sc.mjs'
import { musicaPaz } from '../../web/library/gal/musica-paz.mjs'
import { musicaStage, musicaToken } from '../../web/library/gal/musica-script.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp'),
  base = path.resolve('.cache/minori-20261207'),
  work = await mkdtemp(path.join(os.tmpdir(), 'musica-native-')),
  report = [],
  cases = []
const h = createGalHandler({
  dataDir: work,
  safeSegment: String,
  pathExists: async (p) => existsSync(p),
  getConfig: () => ({}),
})
for (let i = 1; i <= 8; i++) {
  const game = 'g0' + i,
    root = base + '/fixture/' + game,
    entry = (
      await h.importFromSource({
        sourcePath: root,
        options: { adapters: ['musica::sc'], config: { game: { id: 'musica::' + game, title: 'Chosen ' + game } } },
      })
    ).items[0],
    layout = await generateTags({ item: entry, script: { version: '2.107.0', options: {} } })
  assert.ok(layout.itemPatch?.gal?.config, JSON.stringify(layout.logs))
  const { config: cfg, warnings } = normalizeGalConfigWithWarnings(layout.itemPatch.gal.config)
  assert.deepEqual(warnings, [])
  assert.equal(cfg.game.title, 'Chosen ' + game)
  assert.equal(cfg.containers.format, 'musica')
  cfg.thumbRender.enabled = false
  cfg.adapterOptions['musica::sc'].followChain = false
  await h.patchItemMetadata(entry.itemId, { ...layout.itemPatch, gal: { ...layout.itemPatch.gal, config: cfg } })
  const expanded = await ensureContainers({ mediaDir: root, config: cfg })
  assert.ok(!expanded.arcs.native?.error, JSON.stringify(expanded))
  const idx = await classicNativeIndex(root, { ...cfg.containers, nativeOptions: cfg.adapterOptions['musica::sc'] }),
    ctx = prepare({
      texts: { 'arc/native.json': JSON.stringify(idx.context) },
      options: cfg.adapterOptions['musica::sc'],
    }),
    special = idx.context.scenes.filter((s) => s.special)
  assert.ok(special.length, game + ' special scenes')
  const home = await h.getReaderContent(entry.itemId, 'main', {}),
    specialNode = home.node.items.find((n) => n.title === '特殊场景')
  assert.ok(specialNode)
  const groups = await h.getReaderContent(entry.itemId, 'main', { sectionId: specialNode.node })
  assert.ok(groups.node.items.length)
  const manifest = JSON.parse(await readFile(base + '/media/extracted/' + game + '/__musica-media/index.json')),
    covered = new Set(manifest.files.map((f) => f.role + '/' + f.entry)),
    example = manifest.examples.find((r) => r.kind === 'voice')
  assert.ok(example)
  const scripted = idx.scripts.find((s) => s.data.source === example.script.toLowerCase()),
    parsed = parse(JSON.stringify(scripted.data), ctx),
    target = parsed.steps.findIndex((s) =>
      s.commands.some(
        (c) =>
          c.op === 'voice' &&
          covered.has(
            'voice/' +
              c.src
                .split('/Audio/voice/')[1]
                ?.replace(/\.ogg$/, '')
                .toLowerCase(),
          ),
      ),
    )
  assert.ok(target >= 0, game + ' collected native voice checkpoint')
  const st = stateAt(parsed, target),
    visual = st.overlays.find((o) => o.slot === 'musica:stage'),
    voice = parsed.steps[target].commands.find((c) => c.op === 'voice')
  assert.ok(visual && voice)
  const assets = []
  const add = async (src) => {
    if (assets.some((a) => a.src === src)) return
    const r = await h.getResource(entry.itemId, src),
      data = await readFile(r.file),
      file = base + '/verified-' + game + '-' + assets.length + (src.endsWith('.webp') ? '.webp' : '.ogg')
    await writeFile(file, data)
    assets.push({ src, file, bytes: data.length, contentType: r.contentType })
    if (src.endsWith('.webp')) {
      const meta = await sharp(data).metadata()
      assert.equal(meta.width, 1280)
      assert.equal(meta.height, 720)
      const stats = await sharp(data).stats()
      assert.ok(
        stats.channels.some((c) => c.stdev > 10),
        'nonempty native CG ' + game,
      )
    } else assert.equal(data.toString('ascii', 0, 4), 'OggS')
  }
  const recipe = JSON.parse(Buffer.from(visual.src.split('/Stages/')[1].slice(0, -5), 'hex').toString())
  for (const l of recipe.layers)
    assert.ok(covered.has(l.role + '/' + l.name), game + ' uncollected stage layer ' + l.name)
  await add(visual.src)
  await add(voice.src)
  const nativeReader = await h.getReaderContent(entry.itemId, 'main', {
    sectionId: 's:' + scripted.name,
  })
  assert.ok(nativeReader.scene?.steps.length, 'actual imported scene reader')
  assert.equal(
    stateAt(nativeReader.scene, target).overlays.find((o) => o.slot === 'musica:stage')?.src,
    visual.src,
    'real reader preserves the native stage resource',
  )
  assert.ok(
    nativeReader.scene.steps[target].commands.some((c) => c.op === 'voice' && c.src === voice.src),
    'real reader preserves the source dialogue voice',
  )
  cases.push({
    game,
    id: game + '-cg',
    target: 0,
    scene: {
      ...nativeReader.scene,
      steps: [
        {
          index: 0,
          sourceLine: parsed.steps[target].sourceLine,
          commands: [
            { ...visual, op: 'overlay', fade: 0 },
            ...parsed.steps[target].commands.filter((c) => ['speaker', 'text', 'voice'].includes(c.op)),
          ],
        },
      ],
    },
    assets,
  })
  const pose = manifest.examples.find((r) => r.kind === 'stand')
  if (pose) {
    const layers = musicaStage(musicaToken(pose.stage.slice(7))),
      src =
        'arc/res/Stages/' +
        Buffer.from(JSON.stringify({ stage: [1280, 720], layers, animation: false })).toString('hex') +
        '.webp'
    for (const l of layers) assert.ok(covered.has(l.role + '/' + l.name.toLowerCase()))
    await add(src)
    cases.push({
      game,
      id: game + '-stand',
      target: 0,
      scene: {
        steps: [
          {
            index: 0,
            commands: [
              {
                op: 'overlay',
                slot: 'musica:stage',
                src,
                stage: [1280, 720],
                fit: 'none',
                anchor: [0, 0],
                x: -640,
                y: -360,
                z: 0,
                under: true,
              },
              { op: 'text', segments: [{ text: 'Native ' + pose.script + ' composite' }] },
            ],
          },
        ],
      },
      assets,
    })
  }
  if (game === 'g06') {
    const recipe = {
        stage: [1280, 720],
        layers: [
          { role: 'bg', name: 'a04_bg0130a01_01_100l.png', type: 'base', x: 0, y: 0 },
          { role: 'st', name: 'st_sara04b01b01_01l.png', type: 'character', x: 1271, y: -1453, z: 400, alpha: 1 },
        ],
        animation: false,
      },
      src = 'arc/res/Stages/' + Buffer.from(JSON.stringify(recipe)).toString('hex') + '.webp'
    await add(src)
    cases.push({
      game,
      id: game + '-stand',
      target: 0,
      scene: {
        steps: [
          {
            index: 0,
            commands: [
              {
                op: 'overlay',
                slot: 'musica:stage',
                src,
                stage: [1280, 720],
                fit: 'none',
                anchor: [0, 0],
                x: -640,
                y: -360,
                z: 0,
                under: true,
              },
              { op: 'text', segments: [{ text: 'Native A04.sc character placement' }] },
            ],
          },
        ],
      },
      assets,
    })
  }
  const a = await musicaPaz(root, 'scr.paz', await readdir(root)),
    voices = special.map((s) => {
      const file = idx.scripts.find((f) => 'arc/script/' + f.name === s.script),
        r = parse(JSON.stringify(file.data), ctx)
      assert.ok(r.stats.messages && r.stats.voices, s.id + ' replay body and dialogue')
      return { id: s.id, messages: r.stats.messages, voices: r.stats.voices, raw: r.stats.raw }
    })
  report.push({
    game,
    root,
    itemId: entry.itemId,
    config: cfg,
    scripts: a.entries.length,
    scenes: idx.scripts.length,
    special: special.length,
    summary: voices,
    assets,
  })
  console.log(
    'IMPORTED',
    game,
    'scripts',
    a.entries.length,
    'scenes',
    idx.scripts.length,
    'special',
    special.length,
    'voice+CG+pose',
    assets.length,
  )
}
await writeFile(base + '/native-check.json', JSON.stringify({ work, report, cases }, null, 2))
console.log(
  'PASS real imports, native replay bodies, selected source-covered CG/voice/portrait composites:',
  base + '/native-check.json',
)
