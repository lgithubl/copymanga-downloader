import assert from 'node:assert/strict'
import { mkdtemp, open, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  musicaCrc,
  musicaRc4,
  musicaLogicalRead,
  musicaSafe,
  musicaLowerBytes,
} from '../../web/library/gal/musica-paz.mjs'
import { musicaStage, musicaRun, musicaExpand, musicaToken } from '../../web/library/gal/musica-script.mjs'
import { musicaAni, musicaPixels, musicaSqz } from '../../web/library/gal/musica-image.mjs'
assert.equal(musicaCrc(Buffer.from('123456789')), 0xcbf43926)
assert.equal(musicaRc4(Buffer.from('Plaintext'), Buffer.from('Key')).toString('hex'), 'bbf316e8d940af0ad3')
assert.equal(musicaRc4(Buffer.from('pedia'), Buffer.from('Wiki')).toString('hex'), '1021bf0420')
for (const p of ['../file', '/file', 'C:/file', 'a\\..\\x', 'a/./x', 'x\0']) assert.equal(musicaSafe(p), false)
const work = await mkdtemp(path.join(os.tmpdir(), 'musica-format-')),
  large = path.join(work, 'large.paz'),
  next = path.join(work, 'large.pazA'),
  edge = 2 ** 32 + 8,
  f = await open(large, 'w')
await f.truncate(edge)
await f.write(Buffer.from('ABCD'), 0, 4, edge - 4)
await f.close()
await writeFile(next, 'EFGH')
assert.equal(
  (
    await musicaLogicalRead(
      [
        { file: large, size: edge },
        { file: next, size: 4 },
      ],
      edge - 4,
      8,
    )
  ).toString(),
  'ABCDEFGH',
)
await assert.rejects(() => musicaLogicalRead([{ file: large, size: edge }], edge - 4, 8), /volume/)
assert.deepEqual(musicaToken('100  A text'), ['100', '', 'A', 'text'])
const st = musicaStage(musicaToken('[noblink:2]front.png+add.png back.png 0 0 stand.png 640,150'))
assert.equal(st.length, 4)
assert.equal(st[1].x, 640)
assert.equal(st[1].y, 150)
assert.equal(st[2].name, 'front.png')
assert.equal(st[3].name, 'add.png')
const programs = {
    'main.sc':
      '.set bits = 0\n#include recall.inc\n.label A\n.set bits = bits | 1\n.if bits == 1 B\n.message 1   WRONG\n.label B\n.message 2 voice-A Alice text\n.chain end.sc',
    'recall.inc':
      '.stage * back.png 0 0\n.char load -10 face.png\n.char pos -10 640 0\n.char keep 10\n.stage * next.png 0 0',
    'end.sc': '.message 3   end\n.end',
  },
  messages = [],
  images = [],
  raw = []
const run = musicaRun(
  { source: 'main.sc' },
  { programs, options: { maxCommands: 500, maxVisits: 4, maxWait: 3, followChain: true } },
  {},
  { message: (m) => messages.push(m), stage: (s) => images.push(s), raw: (c, r) => raw.push({ c, r }) },
)
assert.deepEqual(
  messages.map((m) => m.text),
  ['text', 'end'],
)
assert.equal(messages[0].voice, 'voice-A')
assert.equal(messages[0].speaker, 'Alice')
assert.equal(messages[1].voice, '')
assert.ok(images.at(-1).some((l) => l.name === 'face.png'))
assert.equal(run.ended, true)
assert.deepEqual(raw, [])
assert.throws(() => musicaExpand({ 'a.sc': '#include a.sc' }, 'a.sc'), /recursion/)
assert.throws(() => musicaAni(Buffer.alloc(8)), /signature/)
assert.throws(() => musicaSqz(Buffer.alloc(20)), /signature/)
assert.deepEqual([...musicaPixels(Buffer.from([1, 2, 3, 4]), 32)], [3, 2, 1, 4])
console.log(
  'PASS Musica known RC4/CRC vectors, 64-bit cross-volume reads, hostile bounds, empty voice fields, native include/label/chain/bitmask state and layer retention:',
  work,
)

const midImages = []
musicaRun(
  { source: 'mid.sc', label: 'B' },
  {
    programs: {
      'mid.sc':
        '@define actor 100 200 -30\n.end\n.label B\n@load actor face.png\n@stage * bg.png 0 0\n.message 1   mid\n@define actor 200 999 999\n.end',
    },
    options: { maxCommands: 50, maxVisits: 4, maxWait: 3 },
  },
  {},
  { stage: (l) => midImages.push(l) },
)
assert.ok(
  midImages.at(-1).some((l) => l.name === 'face.png' && l.id === '100' && l.x === 200),
  'native replay labels preserve lexical macro bindings, without taking later redefinitions',
)
console.log('PASS Musica replay label macro bindings')

assert.deepEqual([...musicaLowerBytes(Buffer.from([0x81, 0x41, 0x41]))], [0x81, 0x41, 0x61])
