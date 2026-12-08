import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { prepare, parse } from '../../web/library/gal/adapters/bgi-bs.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp'),
  base = '.cache/sprite-20261208',
  audit = JSON.parse(await readFile(base + '/native-check.json')),
  h = createGalHandler({
    dataDir: audit.work,
    safeSegment: String,
    pathExists: async (p) => existsSync(p),
    getConfig: () => ({}),
  }),
  cases = [],
  checks = []
for (const row of audit.report) {
  const game = row.gid,
    root = base + '/fixture/' + game,
    context = JSON.parse(await readFile(root + '/arc/native.json')),
    covered = new Set()
  for (const round of ['detail', 'media']) {
    const m = JSON.parse(await readFile(base + '/' + round + '/extracted/' + game + '/__sprite/index.json'))
    for (const e of m.files) if (e.kind.startsWith('media:')) covered.add(e.kind.slice(6).toLowerCase())
  }
  const can = (name, seen = []) => {
    name = name.toLowerCase()
    if (covered.has(name)) return true
    if (seen.includes(name)) return false
    const r = context.recipes[name] || (name.includes('+') ? name.split('+').map((name) => ({ name })) : null)
    return r?.every((r) => can(r.name, [...seen, name])) || false
  }
  const source = (src) => src?.replace(/^(?:arc\/res\/)?(?:Composites\/)?/, '').replace(/\.(png|ogg)$/i, '')
  const ctx = prepare({
      toResourcePath: (r) => r.replace(/^arc\/res\//, ''),
      options: { nativeDir: 'arc' },
      files: [...new Set(Object.values(context.media))],
      texts: { 'arc/native.json': JSON.stringify(context) },
    }),
    assets = [],
    add = async (src) => {
      if (assets.some((a) => a.src === src)) return
      assert.ok(can(source(src)), game + ' uncollected source ' + src)
      const r = await h.getResource(row.itemId, src),
        data = await readFile(r.file),
        file = base + '/verified-' + game + '-' + assets.length + (src.endsWith('.png') ? '.png' : '.ogg')
      await writeFile(file, data)
      assets.push({ src, file, bytes: data.length, contentType: r.contentType })
      if (src.endsWith('.png')) {
        const meta = await sharp(data).metadata(),
          stats = await sharp(data).stats()
        assert.ok(meta.width && meta.height)
        assert.ok(
          stats.channels.some((c) => c.stdev > 2),
          src + ' visible pixels',
        )
      } else assert.equal(data.toString('ascii', 0, 4), 'OggS')
    }
  let matched = 0
  for (const s of context.scenes.filter((s) => !s.special).concat(context.scenes.filter((s) => s.special))) {
    const d = JSON.parse(await readFile(root + '/' + s.script)),
      scene = parse(JSON.stringify(d), ctx)
    for (let i = 0; i < Math.min(scene.steps.length, 60); i++) {
      const voice = scene.steps[i].commands.find((c) => c.op === 'voice'),
        st = stateAt(scene, i),
        images = [st.bg?.src, ...(st.stand?.parts || []).map((p) => p.src), ...st.overlays.map((p) => p.src)].filter(
          Boolean,
        )
      if (!voice || !images.length || !can(source(voice.src)) || !images.every((src) => can(source(src)))) continue
      for (const src of images) await add(src)
      await add(voice.src)
      const commands = [
        ...(st.bg ? [{ op: 'bg', ...st.bg }] : []),
        ...(st.stand ? [{ op: 'stand', ...st.stand }] : []),
        ...st.overlays.map((o) => ({ op: 'overlay', ...o })),
        ...scene.steps[i].commands.filter((c) => ['speaker', 'text', 'voice'].includes(c.op)),
      ]
      cases.push({
        game,
        id: game + '-checkpoint-' + matched,
        script: s.id,
        target: i,
        adapter: 'bgi::bs',
        scene: { steps: [{ index: 0, commands }], stats: scene.stats },
        assets: [...assets],
      })
      checks.push({ game, script: s.id, step: i, images, voice: voice.src })
      matched++
      break
    }
    if (matched >= 2) break
  }
  assert.ok(matched >= 1, game + ' actual scene checkpoint with complete original assets')
  // Independently exercise a native virtual CG with all original component payloads collected.
  const recipe = Object.entries(context.recipes).find(([n, r]) => r.length > 1 && can(n) && context.media[n])
  assert.ok(recipe, game + ' complete virtual CG sample')
  await add(context.media[recipe[0]].replace(/^arc\/res\//, ''))
  console.log('PASS real image/voice/virtual-CG resources', game, 'checkpoints', matched, 'recipe', recipe[0])
}
await writeFile(base + '/media-check.json', JSON.stringify({ cases, checks }, null, 2))
console.log('PASS native media checkpoints', cases.length)
