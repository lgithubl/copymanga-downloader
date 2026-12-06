import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { readNativeIndex, readNativeEntry } from '../../web/library/gal/native-vn-archives.mjs'
const oldSwaps = [
    [3, 72],
    [17, 25],
    [46, 50],
    [6, 53],
    [9, 11],
    [12, 16],
    [13, 19],
    [21, 27],
    [28, 30],
    [32, 35],
    [38, 41],
    [44, 47],
  ],
  swaps500 = [
    [3, 10],
    [17, 24],
    [20, 46],
    [6, 53],
    [9, 11],
    [12, 16],
    [13, 19],
    [21, 27],
    [28, 30],
    [32, 35],
    [38, 41],
    [44, 47],
  ],
  work = await mkdtemp(path.join(os.tmpdir(), 'gal-ypf500-'))
for (const version of [466, 500]) {
  const names = [10, 17, 20, 24, 25, 46, 50]
      .map((n) => 'cg/' + 'x'.repeat(n - 7) + '.png')
      .concat(['cg/endroll/card.webp']),
    width = version >= 473 ? 22 : 18,
    size = 32 + names.reduce((n, s) => n + 5 + Buffer.byteLength(s) + width, 0),
    data = Buffer.alloc(size + names.length * 8),
    swap = Array.from({ length: 256 }, (_, i) => i)
  for (const [a, b] of version === 500 ? swaps500 : oldSwaps) [swap[a], swap[b]] = [swap[b], swap[a]]
  data.write('YPF\0')
  data.writeUInt32LE(version, 4)
  data.writeUInt32LE(names.length, 8)
  data.writeUInt32LE(size, 12)
  let p = 32
  for (const [i, name] of names.entries()) {
    const b = Buffer.from(name)
    data[p + 4] = swap[b.length] ^ 255
    p += 5
    for (const x of b) data[p++] = x ^ 201
    data[p] = name.endsWith('webp') ? 10 : 2
    data.writeUInt32LE(8, p + 2)
    data.writeUInt32LE(8, p + 6)
    data.writeUInt32LE(size + i * 8, p + 10)
    p += width
    data.writeBigUInt64LE(BigInt(i + 1), size + i * 8)
  }
  const file = path.join(work, version + '.ypf')
  await writeFile(file, data)
  const idx = await readNativeIndex(file, 'ypf')
  assert.deepEqual(
    idx.entries.map((e) => e.name),
    names,
  )
  for (const [i, e] of idx.entries.entries())
    assert.equal((await readNativeEntry(file, e)).readBigUInt64LE(), BigInt(i + 1))
  if (version === 500) {
    const invalid = Buffer.from(data)
    invalid.writeUInt32LE(501, 4)
    const f = path.join(work, '501.ypf')
    await writeFile(f, invalid)
    await assert.rejects(readNativeIndex(f, 'ypf'), /not yet verified/)
  }
  console.log(
    'PASS real archive reader and payload bounds: YPF',
    version,
    'name lengths',
    names.map((s) => s.length),
  )
}

// Exercise the complete YCG virtual-resource path, not just the header parser.
import { deflateSync } from 'node:zlib'
import { createRequire } from 'node:module'
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp')
import { ycgPng } from '../../web/library/gal/yuris-graphics.mjs'
import { readNativeVirtual } from '../../web/library/gal/native-vn-containers.mjs'
const pixels = Buffer.from([10, 20, 30, 255, 70, 80, 90, 128]),
  a = deflateSync(pixels.subarray(0, 4)),
  b = deflateSync(pixels.subarray(4)),
  head = Buffer.alloc(56)
head.write('YCG\0')
head.writeUInt32LE(2, 4)
head.writeUInt32LE(1, 8)
head.writeUInt32LE(32, 12)
head.writeUInt32LE(1, 16)
head.writeUInt32LE(4, 32)
head.writeUInt32LE(a.length, 36)
head.writeUInt32LE(4, 48)
head.writeUInt32LE(b.length, 52)
const ycg = Buffer.concat([head, a, b]),
  ycgFile = path.join(work, 'ycg-payload.bin')
await writeFile(ycgFile, ycg)
const png = await readNativeVirtual({
  file: ycgFile,
  entry: { name: 'cg/image.png', offset: 0, size: ycg.length },
  nativeFormat: 'ypf',
})
assert.deepEqual(await sharp(png).raw().toBuffer(), Buffer.from([30, 20, 10, 255, 90, 80, 70, 128]))
assert.throws(() => ycgPng(ycg.subarray(0, -1)), /bounds/)
const huge = Buffer.from(ycg)
huge.writeUInt32LE(0xffffffff, 4)
assert.throws(() => ycgPng(huge), /bounds/)
console.log('PASS YCG BGRA/alpha, bounded streams and virtual PNG conversion')

import { parse } from '../../web/library/gal/adapters/yuris-ystb.mjs'
import { yurisReplayRows } from '../../web/library/gal/native-vn-catalogs.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const expr = (v) => {
    if (typeof v === 'string') {
      const b = Buffer.from('"' + v + '"')
      return Buffer.concat([Buffer.from([0x4d, b.length, 0]), b]).toString('hex')
    }
    const b = Buffer.alloc(7)
    b[0] = 0x49
    b.writeUInt16LE(4, 1)
    b.writeInt32LE(v, 3)
    return b.toString('hex')
  },
  call = (name, ...v) => ({
    name: 'GOSUB',
    args: [
      { name: '#', hex: expr(name) },
      ...v.map((value, i) => ({
        name: (typeof value === 'string' ? 'PSTR' : 'PINT') + (i ? i + 1 : ''),
        hex: expr(value),
      })),
    ],
  }),
  text = { name: 'WORD', args: [{ name: 'TEXT', hex: Buffer.from('XYZ state').toString('hex') }] },
  scene = parse(
    JSON.stringify({
      format: 'yuris-ystb/1',
      commands: [
        call('es.SP.CG.SET', 3, 'native_cg'),
        call('es.SP.XYZ.SET', 1, 2, 3, 101, 202, 303, 4000, 1, 1),
        call('es.SP.SET.SET', 'CG2'),
        text,
      ],
    }),
  ),
  spec = stateAt(scene, 0).overlays[0]
assert.equal(spec.motion.channels.x.from, 1)
assert.equal(spec.motion.channels.x.to, 101)
assert.equal(spec.motion.channels.y.to, 202)
assert.equal(spec.motion.channels.depth.to, 303)
assert.equal(spec.motion.channels.depth.seconds, 4)
const ref = '480300400100',
  labelRef = { name: 'PINT2', hex: ref },
  assign = (value, op = 0) => ({ name: 'LET', args: [{ hex: ref, assign: op }, { hex: expr(value) }] }),
  register = (label) => {
    const c = call('es.RPMODE.DEF.SET', 1, 0)
    c.args[2] = labelRef
    return [call('es.RPMODE.LABEL.SET', label), c]
  },
  replays = yurisReplayRows(
    [{ commands: [assign(1), ...register('first'), assign(1, 1), ...register('second')] }],
    [
      { name: 'first', script: 1, pc: 0 },
      { name: 'second', script: 2, pc: 0 },
    ],
  )
assert.deepEqual(
  replays.map((r) => [r.label, r.id, r.group]),
  [
    ['first', 1, 1],
    ['second', 1, 2],
  ],
)
console.log('PASS XYZ coordinate/depth transaction and native replay counter registrations')

const { prepare: prepareYuris } = await import('../../web/library/gal/adapters/yuris-ystb.mjs')
const face = {
    directory: 'cg/face/',
    x: 12,
    y: 34,
    z: 15,
    fadeRight: [40, 60],
    rules: [{ prefix: 'ROLE_', directory: 'r/', x: 2, y: 3 }],
  },
  faceCatalog = JSON.stringify({ format: 'yuris-catalog/1', programs: [], replay: [], face }),
  faceCtx = await prepareYuris({
    texts: { 'native-catalog.json': faceCatalog },
    files: ['arc/res/cg/face/r/ROLE_01.png'],
  }),
  faceScene = parse(
    JSON.stringify({
      format: 'yuris-ystb/1',
      stage: [1600, 900],
      commands: [call('es.FACE', 'ROLE_01'), text, call('es.FACE', ''), text],
    }),
    faceCtx,
  ),
  faceSpec = stateAt(faceScene, 0).overlays[0]
assert.equal(faceSpec.src, 'arc/res/cg/face/r/ROLE_01.png')
assert.equal(faceSpec.x, 14 - 800)
assert.equal(faceSpec.y, 37 - 450)
assert.deepEqual(faceSpec.fadeRight, [40, 60])
assert.equal(stateAt(faceScene, 1).overlays.length, 0)
const missingFaceCtx = await prepareYuris({
    texts: { 'native-catalog.json': faceCatalog },
    files: ['arc/res/cg/stand/r/ROLE_01.png'],
  }),
  missingFace = parse(
    JSON.stringify({ format: 'yuris-ystb/1', commands: [call('es.FACE', 'ROLE_01'), text] }),
    missingFaceCtx,
  )
assert.equal(stateAt(missingFace, 0).overlays.length, 0)
assert.equal(missingFace.stats.nativeMissing.face, 1)
assert.equal(missingFace.stats.unresolved['cg/face/r/ROLE_01'], 1)
console.log('PASS native FACE directory/prefix/geometry, empty removal and no unrelated stand substitution')
