// Requires the SHA-verified omega captures. No sparse, uncollected gap is read
// as proof of a real asset. Original NAS archives remain read-only.
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp')
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { ensureContainers } from '../../web/library/gal/containers.mjs'
import { galAdapter } from '../../web/library/gal/adapters/index.mjs'
const fixture = path.resolve(process.env.GAL_OMEGA_FIXTURE || '.cache/omega-native-20261206/fixture'),
  report = []
const cases = [
  ['g01', 'fvp', 'fvp::hcb', 208, 46],
  ['g02', 'ast', 'ast::adv', 179, 34],
  ['g03', 'ast', 'ast::adv', 360, 55],
  ['g04', 'qlie', 'qlie::scene', 62, 14],
  ['g05', 'qlie', 'qlie::scene', 9, 3],
  ['g06', 'qlie', 'qlie::scene', 9, 15],
  ['g07', 'qlie', 'qlie::scene', 81, 19],
  ['g08', 'qlie', 'qlie::scene', 75, 22],
  ['g09', 'qlie', 'qlie::scene', 57, 17],
  ['g10', 'qlie', 'qlie::scene', 38, 13],
]
for (const [game, family, id, count, replay] of cases.filter(
  (c) => !process.env.GAL_OMEGA_GAMES || process.env.GAL_OMEGA_GAMES.split(',').includes(c[0]),
)) {
  const root = path.join(fixture, game),
    item = {
      source: { path: root },
      title: 'Chosen ' + game,
      adapters: [id],
      config: { game: { id: family + '::custom', title: 'Chosen ' + game } },
    },
    layout = await generateTags({ item, script: { version: 'omega-test', options: {} } })
  assert.ok(layout.itemPatch?.gal?.config, layout.logs.join('\n'))
  const normalized = normalizeGalConfigWithWarnings(layout.itemPatch.gal.config),
    config = normalized.config
  assert.equal(config.containers.format, family)
  assert.equal(config.game.title, item.title)
  assert.deepEqual(normalized.warnings, [])
  const expanded = await ensureContainers({ mediaDir: root, config })
  assert.equal(expanded.arcs.native?.error, undefined, JSON.stringify(expanded))
  const index = await classicNativeIndex(root, { ...config.containers, nativeOptions: config.adapterOptions[id] }),
    adapter = galAdapter(id),
    ctx = adapter.prepare({
      texts: { 'arc/native.json': JSON.stringify(index.context) },
      options: config.adapterOptions[id],
    })
  assert.equal(index.scripts.length, count, game + ' story count')
  assert.equal(ctx.special.length, replay, game + ' replay count')
  if (ctx.special.some((s) => s.script.includes('::')))
    assert.equal(adapter.sceneInPath, true, game + ' catalog scene paths must be declared by the adapter')
  const first =
    family === 'fvp'
      ? index.scripts.find((s) => s.data.entry === 802471)
      : index.scripts.find((s) =>
          s.data.id.includes(
            game === 'g06'
              ? 'kk_op_01'
              : game === 'g07'
                ? 'w00_op_01'
                : game === 'g09'
                  ? 't01_01'
                  : game === 'g10'
                    ? 'y01-01'
                    : game === 'g04'
                      ? 'k00'
                      : 'main.adv',
          ),
        ) ||
        index.scripts.find((s) => 'arc/script/' + s.name === ctx.special[0]?.script.split('::')[0]) ||
        index.scripts[0]
  const parsed = adapter.parse(JSON.stringify(first.data), ctx)
  assert.ok(parsed.stats.messages > 10, game + ' readable scene')
  assert.ok(parsed.stats.images > 0, game + ' visual commands')
  let verifiedReplay = 0
  for (const replay of ctx.special) {
    const [script, label] = replay.script.split('::'),
      source = index.scripts.find((s) => script === 'arc/script/' + s.name)
    assert.ok(source, replay.script)
    const scene = adapter.parse(JSON.stringify(source.data), ctx, { scene: label })
    assert.ok(scene.stats.messages > 0, game + ' replay ' + replay.script)
    assert.ok(
      !Object.keys(scene.stats.raw).some((k) => k.startsWith('fvp:execution:')),
      game + ' replay VM must finish ' + replay.script,
    )
    for (const choice of scene.steps.flatMap((s) => s.commands).filter((c) => c.op === 'choice')) {
      assert.ok(choice.options.length > 0, game + ' native choices have labels')
      assert.ok(
        scene.steps.some((s) => s.commands.some((c) => c.op === 'text' && c.when?.some((w) => w.var === choice.var))),
        game + ' choice has conditional continuation ' + replay.script + ' ' + choice.id,
      )
    }
    verifiedReplay++
    if (verifiedReplay % 10 === 0) console.log(game + ' replay checked ' + verifiedReplay + '/' + ctx.special.length)
  }
  const ranges = JSON.parse(await readFile(root + '/PARTIAL-COLLECTION.json')).ranges
  const byFile = new Map()
  for (const r of ranges) {
    const file = path.join(root, r.source)
    if (!byFile.has(file)) byFile.set(file, [])
    byFile.get(file).push([r.offset, r.offset + r.size])
  }
  for (const [file, list] of byFile) {
    const merged = []
    for (const r of list.sort((a, b) => a[0] - b[0])) {
      const last = merged.at(-1)
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
      else merged.push([...r])
    }
    byFile.set(file, merged)
  }
  const covered = (entry) => {
    const intervals = byFile.get(entry.file) || []
    let lo = 0,
      hi = intervals.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (intervals[mid][0] <= entry.offset) lo = mid + 1
      else hi = mid
    }
    return lo > 0 && intervals[lo - 1][1] >= entry.offset + entry.size
  }
  let images = 0,
    audio = 0
  for (const hit of index.map.values()) {
    if (!covered(hit) || /\.anm\//.test(hit.rel)) continue
    if (images < 2 && /\.png$/i.test(hit.rel)) {
      const raw = await hit.readNative(),
        m = await sharp(raw).metadata()
      assert.ok(m.width && m.height)
      images++
    } else if (audio < 2 && /\.(ogg|wav)$/i.test(hit.rel)) {
      const b = await hit.readNative()
      assert.ok(['OggS', 'RIFF'].includes(b.toString('ascii', 0, 4)))
      audio++
    }
    if (images >= 2 && audio >= 2) break
  }
  assert.ok(images > 0, game + ' real decoded images')
  assert.ok(audio > 0, game + ' real decoded audio')
  const row = {
    game,
    scenes: count,
    replays: verifiedReplay,
    messages: parsed.stats.messages,
    voices: parsed.stats.voices,
    images,
    audio,
    raw: parsed.stats.raw,
    unresolved: parsed.stats.unresolved,
  }
  report.push(row)
  console.log(JSON.stringify(row))
}
await writeFile(path.join(fixture, 'omega-test-report.json'), JSON.stringify(report, null, 2))
console.log('PASS: ' + report.length + ' native imports, layouts, scene/replay entry points, real images/audio')
