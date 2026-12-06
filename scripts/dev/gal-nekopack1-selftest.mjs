import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { neko1Hash, neko1Decrypt, neko1Payload } from '../../web/library/gal/nekopack1.mjs'
import { readNativeIndex, readNativeEntry } from '../../web/library/gal/native-vn-archives.mjs'
// Fixed reference vector from an independent packed-16-bit lane implementation.
assert.deepEqual(
  neko1Decrypt(0x12345678, Buffer.from('6adaf9ae3ee7caa762d5f7bb32eadca862f415af5ee1f6a19aef03d44214e8d2', 'hex')),
  Buffer.from(Array.from({ length: 32 }, (_, i) => i)),
)
assert.equal(neko1Hash(0xf617ff53, 'start.txt'), 0x2563d80a)
assert.equal(neko1Hash(0xf617ff53, 'START.TXT'), 0x2563d80a)
const dir = await mkdtemp(path.join(os.tmpdir(), 'neko1-')),
  file = path.join(dir, 'script.dat'),
  raw = Buffer.alloc(57)
raw.write('NEKOPACK')
raw.writeUInt32LE(0xf617ff53, 8)
raw.writeUInt32LE(16, 20)
raw.writeUInt32LE(neko1Hash(0xf617ff53, 'script'), 24)
raw.writeUInt32LE(1, 28)
raw.writeUInt32LE(0x2563d80a, 32)
raw.writeUInt32LE(9, 36)
raw.writeUInt32LE(9, 44)
raw.write('plaintext', 48)
await writeFile(file, raw)
const index = await readNativeIndex(file, 'nekopack1')
assert.equal(index.entries.length, 1)
assert.equal(index.entries[0].directory, 'script')
assert.equal((await readNativeEntry(file, index.entries[0])).toString(), 'plaintext')
assert.throws(() => neko1Payload(Buffer.from([0, 0, 0, 0, 255, 255, 255, 255])), /length/)
await writeFile(path.join(dir, 'broken.dat'), raw.subarray(0, -1))
await assert.rejects(readNativeIndex(path.join(dir, 'broken.dat'), 'nekopack1'), /bounds/)
console.log('PASS NEKOPACK/1 independent vector, native name hashes, unaligned plain entries and corrupt bounds')

import { nekoMng, nekoMngPng } from '../../web/library/gal/nekopack1-mng.mjs'
import { encodePng } from '../../web/library/gal/bgi.mjs'
import {
  neko1Program,
  parse as parseText,
  prepare as prepareText,
} from '../../web/library/gal/adapters/nekopack-text.mjs'
import { createRequire } from 'node:module'
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp')
const chunk = (type, data = Buffer.alloc(0)) => {
    const body = Buffer.concat([Buffer.from(type), data]),
      b = Buffer.alloc(body.length + 8)
    b.writeUInt32BE(data.length)
    body.copy(b, 4)
    let crc = 0xffffffff
    for (const x of body) {
      crc ^= x
      for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
    b.writeUInt32BE((crc ^ 0xffffffff) >>> 0, b.length - 4)
    return b
  },
  header = Buffer.alloc(28)
header.writeUInt32BE(2)
header.writeUInt32BE(1, 4)
const layer = (name, color, width, x) => {
    const png = encodePng(width, 1, 4, Buffer.from(Array.from({ length: width }, () => color).flat())),
      off = Buffer.alloc(9)
    off.writeInt32BE(x)
    return Buffer.concat([
      png.subarray(8, 33),
      chunk('oFFs', off),
      chunk('tEXt', Buffer.from('Title\0' + name)),
      chunk('tEXt', Buffer.from('Visible\u00001')),
      png.subarray(33),
    ])
  },
  mng = Buffer.concat([
    Buffer.from('8a4d4e470d0a1a0a', 'hex'),
    chunk('MHDR', header),
    layer('body', [255, 0, 0, 255], 2, 0),
    layer('face', [0, 255, 0, 255], 1, 1),
    layer('wrong', [0, 0, 255, 255], 1, 1),
    chunk('MEND'),
  ])
assert.equal(nekoMng(mng).layers.length, 3)
assert.deepEqual(
  await sharp(await nekoMngPng(mng, { layers: ['body', 'face'] }))
    .raw()
    .toBuffer(),
  Buffer.from([255, 0, 0, 255, 0, 255, 0, 255]),
)
assert.deepEqual(
  await sharp(await nekoMngPng(mng, { layers: ['face'], trim: true }))
    .raw()
    .toBuffer(),
  Buffer.from([0, 255, 0, 255]),
)
await assert.rejects(nekoMngPng(mng, { layers: ['absent'] }), /missing/)
assert.throws(() => nekoMng(mng.subarray(0, -1)), /incomplete/)
const timed = Buffer.from(mng)
timed.writeUInt32BE(60, 24)
assert.throws(() => nekoMng(timed), /Timed MNG/)
console.log('PASS named MNG body/expression selection, native offsets, trimmed thumbnails and bounded chunks')
const term = Buffer.alloc(10)
term[0] = 3
term.writeUInt32BE(9999, 6)
const deltas = Buffer.concat([
  Buffer.from('8a4d4e470d0a1a0a', 'hex'),
  chunk('MHDR', header),
  chunk('TERM', term),
  layer('base', [250, 20, 80, 255], 2, 0),
  layer('first', [10, 255, 7, 0], 2, 0),
  layer('second', [20, 5, 240, 0], 2, 0),
  chunk('MEND'),
])
assert.equal(nekoMng(deltas).delta, true)
assert.deepEqual(
  await sharp(await nekoMngPng(deltas, { layers: ['second'] }))
    .raw()
    .toBuffer(),
  Buffer.from([14, 25, 64, 255, 14, 25, 64, 255]),
)
const ordinary = Buffer.from(deltas)
// TERM is an explicit native format marker, never infer it from alpha values.
ordinary.writeUInt32BE(0, 8 + 40 + 8 + 6)
assert.equal(nekoMng(ordinary).delta, false)
assert.equal((await sharp(await nekoMngPng(ordinary, { layers: ['second'] })).stats()).channels[3].max, 0)
console.log(
  'PASS native TERM=9999 byte deltas add frame zero with wraparound; unflagged transparent layers stay transparent',
)
const ctx = await prepareText({
  files: ['arc/res/image/actor/' + neko1Hash(1, 'A1.mng').toString(16).padStart(8, '0') + '.png'],
  texts: {
    'native-catalog.json': JSON.stringify({
      format: 'nekopack1-catalog/1',
      archive: 'script.dat',
      seed: 1,
      programs: [],
      tables: { 'voicemap.txt': 'A\tName' },
    }),
  },
})
const program = {
    format: 'nekopack1-text/1',
    source: 'test',
    text: '@A 1 c1 00\n:Speaker::\nFirst.\n\n.load start\n:Wrong::\nMust not append another game run.',
  },
  result = parseText(JSON.stringify(program), ctx)
assert.equal(result.stats.messages, 1)
assert.equal(result.stats.nativeReturn, 'start')
assert.ok(result.steps.flatMap((s) => s.commands).some((c) => c.op === 'overlay'))
const labels = neko1Program('#entry\n:Name:clip:A\nOne paragraph\ncontinued\n\n:Other::\nSecond.')
assert.equal(labels.labels.entry, 0)
assert.equal(labels.commands.length, 2)
assert.equal(labels.commands[0].voice, 'clip')
assert.equal(labels.commands[1].voice, '')
console.log('PASS native paragraph/header voice boundaries and stopping chapter loads at the menu boundary')

const cgHash = neko1Hash(1, 'EV.mng').toString(16).padStart(8, '0'),
  panCtx = await prepareText({
    files: ['arc/res/image/visual/' + cgHash + '.png'],
    texts: {
      'native-catalog.json': JSON.stringify({
        format: 'nekopack1-catalog/1',
        archive: 'script.dat',
        seed: 1,
        programs: [],
        tables: {},
      }),
    },
  }),
  panned = parseText(
    JSON.stringify({
      format: 'nekopack1-text/1',
      source: 'pan',
      text: '.img #EV&0\n:Name::\nBefore.\n\n@pan 0 -560 1700\n:Name::\nAfter.\n\n@pan\n:Name::\nReset.',
    }),
    panCtx,
  ),
  { stateAt: nekoState } = await import('../../web/static/gal-engine.js')
assert.equal(nekoState(panned, 0).overlays[0].fit, 'none')
assert.deepEqual(nekoState(panned, 0).overlays[0].anchor, [0.5, 1])
assert.equal(nekoState(panned, 0).overlays[0].y, 450)
assert.deepEqual(nekoState(panned, 1).overlays[0].motion.to, [0, 1010])
assert.equal(nekoState(panned, 1).overlays[0].motion.seconds, 1.7)
assert.deepEqual(nekoState(panned, 2).overlays[0].motion.to, [0, 450])
console.log('PASS native tall CG bottom anchor and timed camera pan/reset in source pixel units')
