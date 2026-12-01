// Portable BISHOP composition/timeline, Neko motion and Artemis strip regressions.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { bssFrames, bishopTimeline } from '../../web/library/gal/bishop-animation.mjs'
import { nekoMotion } from '../../web/library/gal/nekosdk-animation.mjs'
import { artemisStripAnimation } from '../../web/library/gal/artemis-animation.mjs'
import { animationFrame, cyclePose } from '../../web/static/gal-overlay-animation.js'
import { virtualEntry, virtualFiles } from '../../web/library/gal/containers.mjs'
import { normalizeGalConfig } from '../../web/library/gal/config.mjs'
import * as bishop from '../../web/library/gal/adapters/bishop-bsx.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const work = await fs.mkdtemp(path.join(os.tmpdir(), 'gal-native-animations-'))
function frame(i) {
  const w = 96,
    h = 96,
    b = Buffer.alloc(64 + w * h * 4)
  b.write('BSS-Graphics')
  b.writeUInt32LE(w * h * 4, 18)
  b.writeUInt16LE(w, 22)
  b.writeUInt16LE(h, 24)
  b.writeInt16LE(112 + i * 2, 32)
  b.writeInt16LE(72, 34)
  b.writeUInt32LE(64, 50)
  b.writeUInt32LE(w * h * 4, 54)
  for (let n = 64; n < b.length; n += 4) {
    b[n + i] = 255
    b[n + 3] = 255
  }
  return b
}
const frames = [0, 1, 2].map(frame),
  header = Buffer.alloc(32)
header.write('BSS-Composition')
header[17] = 3
const compound = Buffer.concat([header, ...frames]),
  xml =
    '<layer fps="50" begin="0" end="2" continue="true" count="0"><frame no="0" layer="0"/><frame no="1" layer="1"/><frame no="2" layer="2"/></layer>',
  names = [Buffer.from('anim/sample_anim.bsg\0'), Buffer.from('sample_anim_sc.txt\0')],
  bsa = Buffer.alloc(16),
  index = Buffer.alloc(24)
bsa.write('BSArc\0')
bsa.writeUInt16LE(3, 8)
bsa.writeUInt16LE(2, 10)
const indexOffset = 16 + compound.length + Buffer.byteLength(xml)
bsa.writeUInt32LE(indexOffset, 12)
index.writeUInt32LE(16, 4)
index.writeUInt32LE(compound.length, 8)
index.writeUInt32LE(names[0].length, 12)
index.writeUInt32LE(16 + compound.length, 16)
index.writeUInt32LE(Buffer.byteLength(xml), 20)
const archive = path.join(work, 'fixture.bsa')
await fs.writeFile(archive, Buffer.concat([bsa, compound, Buffer.from(xml), index, ...names]))
const f = await fs.open(archive, 'r')
let entries
try {
  entries = await bssFrames(f, { offset: 16, size: compound.length })
  assert.equal(entries.length, 3)
  assert.equal(entries[1].offset, 32 + frames[0].length)
  await assert.rejects(bssFrames(f, { offset: 16, size: compound.length - 1 }), /outside/)
} finally {
  await f.close()
}
console.log('PASS BSS independent frame offsets/origins and entry bounds')
const config = normalizeGalConfig({
    resourceRoots: ['arc/res'],
    containers: {
      enabled: true,
      dir: 'arc',
      format: 'bishop',
      mode: 'hybrid',
      scan: ['.'],
      rules: [{ match: '^fixture\\.bsa$', kinds: ['res'] }],
    },
    adapterOptions: { 'bishop::bsx': { stage: [320, 240] } },
  }),
  files = (await virtualFiles({ mediaDir: work, config })).files,
  texts = {}
for (const rel of files.filter((p) => /\.pos\.json$|\.txt$/.test(p))) {
  const e = await virtualEntry({ mediaDir: work, config, rels: [rel] })
  texts[rel] = (await e.read()).toString('utf8')
}
const context = await bishop.prepare({
    files,
    texts,
    options: config.adapterOptions['bishop::bsx'],
    toResourcePath: (r) => r.replace(/^arc\/res\//, ''),
  }),
  records = []
let at = 0
const push = (r) => {
    const next = at + 1
    records.push({ at, next, ...r })
    at = next
  },
  assign = (n, b) => push({ op: 18, a: [260, n], b })
assign(1, [257, 0])
assign(2, [256, 2])
push({ op: 30 })
assign(1, [256, 1])
assign(2, [257, 1])
push({ op: 63 })
push({ op: 29, text: 'Native animated CG' })
assign(1, [256, 0])
assign(2, [256, -1])
push({ op: 34 })
push({ op: 29, text: 'Animation removed' })
push({ op: 10 })
const scene = bishop.parse(
  JSON.stringify({
    format: 'bishop-bsx/1',
    name: 'portable',
    functions: [{ name: 'opening', at: 0 }],
    strings: ['sample_anim', 'sample_anim_sc'],
    records,
  }),
  context,
)
const active = stateAt(scene, 0).overlays[0]
assert.equal(active.animation.frames.length, 3)
assert.equal(active.animation.frames[0].seconds, 0.02)
assert.equal(active.animation.frames[1].placement.x, 114 - 160)
assert.equal(stateAt(scene, 1).overlays.length, 0)
const media = await Promise.all(
  active.animation.frames.map(async (f) =>
    (await virtualEntry({ mediaDir: work, config, rels: ['arc/res/' + f.src] })).read(),
  ),
)
assert.notDeepEqual(media[0], media[1])
assert.equal(new Set(media.map((b) => b.toString('base64'))).size, 3)
assert.equal(animationFrame(active.animation, 0.025).index, 1)
assert.equal(animationFrame(active.animation, 0.065).index, 0)
assert.throws(() => bishopTimeline(xml.replace('layer="2"', 'layer="99"'), entries), /invalid/)
console.log('PASS native animation start, 50fps references, distinct virtual PNG frames, loop and image removal')
const motion = nekoMotion(
  'relative_pos_x,-10,0,200,liner\nrelative_pos_x,10,200,200,liner\nscale,2.01,center,center,0,200,linear\nscale,2,center,center,200,200,linear',
  { scaleX: 2, scaleY: 2 },
  { loop: true, key: 'native' },
)
assert.equal(cyclePose(motion.cycle, 0.1).x, -5)
assert.ok(Math.abs(cyclePose(motion.cycle, 0.4).scaleX - 1) < 1e-9)
assert.equal(nekoMotion('bright,128,0,20,linear').unsupported.length, 1)
assert.equal(cyclePose({ ...motion.cycle, loop: false }, 0.5).x, 0)
console.log('PASS native CSV relative movement, absolute scale, loop/finish and unknown-property reporting')
const strip = artemisStripAnimation({ width: 4, height: 14, animation: { width: 4, height: 4, frames: 3 } }, 'eyes.png')
assert.deepEqual(
  strip.frames.map((f) => f.placement.crop[1]),
  [0, 5, 10, 5],
)
assert.equal(strip.frames[0].seconds, 3)
assert.throws(
  () => artemisStripAnimation({ width: 4, height: 10, animation: { width: 4, height: 4, frames: 3 } }, 'bad.png'),
  /outside/,
)
console.log('PASS Artemis strip gap, ping-pong ordering, interval and invalid crop guard')
await fs.writeFile(path.join(work, 'fixture.json'), JSON.stringify({ source: work, config, scene }, null, 2))
console.log('Browser fixture:', path.join(work, 'fixture.json'))

const { encodePng } = await import('../../web/library/gal/bgi.mjs'),
  { readArtemisPngInfo } = await import('../../web/library/gal/artemis-png.mjs'),
  artemis = await import('../../web/library/gal/adapters/artemis-ast.mjs'),
  { astOf } = await import('./make-artemis-fixture.mjs')
const w = 32,
  h = 98,
  pixels = Buffer.alloc(w * h * 4)
for (let cell = 0; cell < 3; cell++)
  for (let y = cell * 33; y < cell * 33 + 32; y++)
    for (let x = 0; x < w; x++) {
      const at = (y * w + x) * 4
      pixels[at + cell] = 255
      pixels[at + 3] = 255
    }
const rawPng = encodePng(w, h, 4, pixels),
  comment = Buffer.from('comment\0pos,112,72,32,32,3,ani'),
  chunk = Buffer.alloc(comment.length + 12)
chunk.writeUInt32BE(comment.length)
chunk.write('tEXt', 4)
comment.copy(chunk, 8)
let crc = 0xffffffff
for (const byte of chunk.subarray(4, -4)) {
  crc ^= byte
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
}
chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunk.length - 4)
const png = Buffer.concat([rawPng.subarray(0, -12), chunk, rawPng.subarray(-12)]),
  rel = 'image/fg/test/eyes.png',
  pngFile = path.join(work, 'arc/res', rel)
await fs.mkdir(path.dirname(pngFile), { recursive: true })
await fs.writeFile(pngFile, png)
const info = await readArtemisPngInfo({ file: pngFile, offset: 0, size: png.length })
assert.equal(info.animation.frames, 3)
assert.equal(info.animation.mode, 'ani')
const artemisCtx = artemis.prepare({
    files: ['arc/res/' + rel, 'arc/res/' + rel + '.pos.json'],
    texts: { ['arc/res/' + rel + '.pos.json']: JSON.stringify(info) },
    toResourcePath: (r) => r.replace(/^arc\/res\//, ''),
    options: { stage: [320, 240], nativePortraitAnimation: { interval: 0.1, frameSeconds: 0.05 } },
  }),
  artemisScene = artemis.parse(
    astOf([
      {
        cmds: [['fg', { mode: 3, ch: 'native', path: ':fg/test/', file: 'eyes' }]],
        text: { lines: ['Native strip animation'] },
      },
    ]),
    artemisCtx,
  )
assert.equal(stateAt(artemisScene, 0).overlays[0].animation.frames.length, 4)
await fs.writeFile(path.join(work, 'strip-fixture.json'), JSON.stringify({ source: work, config, scene: artemisScene }))
console.log(
  'PASS PNG comment -> native layered portrait -> crop animation; strip browser fixture:',
  path.join(work, 'strip-fixture.json'),
)

assert.equal(animationFrame({ ...active.animation, iterations: 2 }, 0.13).finished, true)
assert.equal(animationFrame({ ...active.animation, iterations: 2 }, 0.08).finished, false)
assert.equal(
  animationFrame({ ...active.animation, frames: active.animation.frames.map((f) => ({ ...f, seconds: 0.005 })) }, 0.007)
    .index,
  1,
)
console.log('PASS finite repeat count and native high-fps timing preserve elapsed time')
