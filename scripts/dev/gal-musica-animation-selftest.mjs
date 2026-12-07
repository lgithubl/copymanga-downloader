// Real PAZ SQZ frames and event AVI conversion, limited to explicitly collected ranges.
import assert from 'node:assert/strict'
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { musicaPaz } from '../../web/library/gal/musica-paz.mjs'
import { musicaSqz } from '../../web/library/gal/musica-image.mjs'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { parse, prepare } from '../../web/library/gal/adapters/musica-sc.mjs'
import { nativeVideoMp4 } from '../../web/library/gal/native-video.mjs'
const base = '.cache/minori-20261207',
  sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp'),
  audit = JSON.parse(await readFile(base + '/native-check.json')),
  report = []
for (let i = 1; i <= 7; i++) {
  const game = 'g0' + i,
    root = base + '/fixture/' + game,
    m = JSON.parse(await readFile(base + '/animation/extracted/' + game + '/__musica-media/index.json')),
    ex = m.examples.find((e) => e.kind === 'sqz'),
    full = m.files.some((e) => e.entry === ex.entry.toLowerCase() && e.bytes > 24)
  const last = JSON.parse(await readFile(base + '/final-media/extracted/' + game + '/__musica-media/index.json'))
  const complete = full || last.files.some((e) => e.entry === ex.entry.toLowerCase() && e.bytes > 24)
  if (!complete) {
    console.log('NOT SAMPLED full SQZ', game, ex.entry)
    continue
  }
  const a = await musicaPaz(root, ex.role + '.paz', await readdir(root)),
    entry = a.entries.find((e) => e.name === ex.entry),
    bytes = await a.read(entry),
    sqz = musicaSqz(bytes),
    hashes = []
  for (const n of [0, 1, Math.floor(sqz.frames.length / 2)])
    hashes.push(createHash('sha256').update(sqz.frames[n]()).digest('hex'))
  assert.ok(new Set(hashes).size > 1, game + ' actual distinct animation pixels')
  const idx = await classicNativeIndex(root, { dir: 'arc', scan: ['.'], format: 'musica', nativeOptions: {} }),
    ctx = prepare({ texts: { 'arc/native.json': JSON.stringify(idx.context) }, options: { animation: true } }),
    png = ex.entry.replace(/\.sqz$/i, '.png'),
    source =
      '@define fixture 100 640 0\n@load fixture ' +
      png +
      '\n@stage * BLACK.png 0 0\n.message 1   Native animation\n.end'
  ctx.programs['sample.sc'] = source
  const scene = parse(JSON.stringify({ format: 'musica-scene/1', id: 'native-animation', source: 'sample.sc' }), ctx),
    overlay = scene.steps.flatMap((s) => s.commands).find((c) => c.op === 'overlay' && c.animation)
  assert.ok(overlay, game + ' parser must emit real frame manifest')
  assert.equal(overlay.animation.frames.length, sqz.frames.length)
  const assets = []
  for (const n of [0, 1, Math.floor(sqz.frames.length / 2)]) {
    const src = overlay.animation.frames[n].src,
      hit = idx.dynamic(src.toLowerCase())
    assert.ok(hit)
    const data = await hit.readNative(),
      meta = await sharp(data).metadata()
    assert.equal(meta.width, 1280)
    assert.equal(meta.height, 720)
    const file = base + '/verified-' + game + '-animation-' + n + '.webp'
    await writeFile(file, data)
    assets.push({ src, file, bytes: data.length, contentType: 'image/webp' })
  }
  const selected = [0, 1, Math.floor(sqz.frames.length / 2)]
  const browserScene = {
    format: 'gal-scene/1',
    steps: [
      {
        index: 0,
        commands: [
          {
            ...overlay,
            fade: 0,
            animation: {
              ...overlay.animation,
              frames: selected.map((n) => ({ ...overlay.animation.frames[n], seconds: 0.15 })),
            },
          },
          { op: 'text', segments: [{ text: 'Native SQZ ' + game }] },
        ],
      },
    ],
  }
  audit.cases.push({ game, id: game + '-animation', target: 0, scene: browserScene, assets, animation: true })
  report.push({ game, entry: ex.entry, frames: sqz.frames.length, seconds: 2 / sqz.frames.length, hashes })
  console.log('PASS real SQZ and parser frame manifest', game, ex.entry, sqz.frames.length)
}
for (const game of ['g02', 'g05', 'g06', 'g07']) {
  const root = base + '/fixture/' + game,
    names = await readdir(root),
    m = JSON.parse(await readFile(base + '/animation/extracted/' + game + '/__musica-media/index.json')),
    v = m.examples.find((e) => e.kind === 'video')
  if (!v) continue
  const a = await musicaPaz(root, 'mov.paz', names),
    e = a.entries.find((e) => e.name === v.entry),
    bytes = await a.read(e)
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
  assert.equal(bytes.toString('ascii', 8, 12), 'AVI ')
  const mp4 = await nativeVideoMp4(bytes)
  assert.equal(mp4.toString('ascii', 4, 8), 'ftyp')
  const file = base + '/verified-' + game + '-movie.mp4'
  await writeFile(file, mp4)
  const idx = await classicNativeIndex(root, { dir: 'arc', scan: ['.'], format: 'musica', nativeOptions: {} }),
    ctx = prepare({ texts: { 'arc/native.json': JSON.stringify(idx.context) }, options: { animation: false } })
  ctx.programs['video-check.sc'] =
    '@define ev 100 640 0\n.char movie @@ev ' +
    v.entry +
    '\n.char pos @@ev 640 0\n@stage * BLACK.png 0 0\n.message 1   Native movie slot\n.end'
  const parsed = parse(JSON.stringify({ format: 'musica-scene/1', id: 'video-check', source: 'video-check.sc' }), ctx),
    assets = []
  for (const c of parsed.steps.flatMap((s) => s.commands).filter((c) => c.src)) {
    const hit = idx.map.get(c.src.toLowerCase()) || idx.dynamic(c.src.toLowerCase())
    assert.ok(hit, c.src)
    const body = await hit.readNative(),
      file = base + '/verified-' + game + '-slot-' + assets.length + (c.video ? '.mp4' : '.webp')
    await writeFile(file, body)
    assets.push({ src: c.src, file, contentType: c.video ? 'video/mp4' : 'image/webp', bytes: body.length })
  }
  assert.ok(
    parsed.steps.some((s) => s.commands.some((c) => c.video)),
    'native char movie becomes a positioned video overlay',
  )
  audit.cases.push({ game, id: game + '-movie', target: 0, scene: parsed, assets, movie: true })
  report.push({ game, movie: v.entry, originalBytes: bytes.length, mp4Bytes: mp4.length })
  console.log('PASS real event AVI -> existing ffmpeg MP4', game, v.entry)
}
await writeFile(base + '/animation-check.json', JSON.stringify(report, null, 2))
await writeFile(base + '/native-check-with-animation.json', JSON.stringify(audit, null, 2))
