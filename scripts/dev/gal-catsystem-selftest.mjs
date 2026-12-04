import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { mkdtemp, writeFile, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { catCrc32, catArchiveIndex, readCatEntry } from '../../web/library/gal/catsystem-zip.mjs'
import { decodeCstx } from '../../web/library/gal/catsystem-source.mjs'
import { managedUserStrings } from '../../web/library/gal/managed-strings.mjs'
import { catScene } from '../../web/library/gal/catsystem-native.mjs'
import { prepare, parse, catalog } from '../../web/library/gal/adapters/catsystem-cstx.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const work = await mkdtemp(path.join(os.tmpdir(), 'gal-catsystem-'))
const variable = (n) => {
    const p = []
    do {
      const b = n & 127
      n >>>= 7
      p.push(b | (n ? 128 : 0))
    } while (n)
    return Buffer.from(p)
  },
  str = (s) => {
    const b = Buffer.from(s)
    return Buffer.concat([variable(b.length), b])
  }
const groups = [
  ['%macro', '\tignored placeholder'],
  [
    '#scene',
    '\tbg 0 bg01',
    '\tbg 0 pos 80 -30',
    '\tpl 0 scale 120%',
    '\tpl 0 pos',
    '\tpcm voice01',
    '名前',
    '\t「こんにちは」\\@',
  ],
  ['#sceneB', '\t[名前/なまえ]です。', '@cat-page'],
]
const body = Buffer.concat([
    Buffer.from([groups.length, 0, 0, 0]),
    ...groups.flatMap((g) => [variable(g.length), ...g.map(str)]),
  ]),
  packed = deflateRawSync(body),
  header = Buffer.alloc(16)
header.write('CSTX')
header.writeUInt32LE(body.length, 4)
header.writeUInt32LE(packed.length, 8)
header.writeUInt32LE(1, 12)
const data = Buffer.concat([header, packed]),
  decoded = decodeCstx(data, { source: 'scene/scene.cstx' }),
  scene = catScene(decoded, 'scene/scene.cstx')
assert.equal(
  catScene({ ...decoded, chunks: [[{ text: '#12_03_01', offset: 0 }]] }, 'scene/12_03_01a.cstx').entry,
  '12_03_01',
)
assert.equal(scene.entry, 'scene')
assert.ok(!scene.rows.some((r) => r.text.includes('placeholder')))
assert.throws(() => decodeCstx(data.subarray(0, data.length - 1)), /bounds/)
assert.throws(() => managedUserStrings(Buffer.alloc(128)), /PE/)
const context = {
  format: 'catsystem-context/1',
  stage: [1920, 1080],
  media: { 'image/bg/bg01.atx': 'bg.png', 'sound/voice01.ogg': 'voice.ogg' },
  profiles: {},
  scenes: [{ id: 'scenex', script: 'arc/script/scenex.catsystem' }],
}
const ctx = prepare({ texts: { 'arc/native.json': JSON.stringify(context) } }),
  parsed = parse(JSON.stringify(scene), ctx),
  state = stateAt(parsed, 0)
assert.equal(parsed.stats.messages, 2)
assert.equal(parsed.stats.voices, 1)
assert.equal(state.text[0].text, '「こんにちは」')
assert.equal(state.overlays[0].src, 'bg.png')
assert.equal(state.overlays[0].x, 96, 'image pan survives plane pos reset and scales with its plane')
assert.equal(state.overlays[0].y, -36)
assert.equal(state.overlays[0].under, true)
assert.equal(parse(JSON.stringify(scene), ctx, { scene: 'sceneB' }).stats.messages, 1)
const bad = parse(
  JSON.stringify({
    ...scene,
    rows: [
      { text: '\tunknown_render 42', offset: 123 },
      { text: '\t台詞', offset: 130 },
      { text: '@cat-page', offset: 140 },
    ],
  }),
  ctx,
)
assert.equal(bad.steps[0].commands[0].args.offset, 123)
assert.equal(bad.steps[0].commands[0].args.script, 'scene/scene.cstx')
assert.equal(catalog(ctx).children[1].children.length, 1)
// Stored ZIP fixture plus original payload CRC: corrupt bytes must never become resources.
const name = Buffer.from('日本語.txt'),
  payload = Buffer.from('payload'),
  local = Buffer.alloc(30),
  central = Buffer.alloc(46),
  end = Buffer.alloc(22),
  crc = catCrc32(payload)
local.writeUInt32LE(0x04034b50)
local.writeUInt32LE(crc, 14)
local.writeUInt32LE(payload.length, 18)
local.writeUInt32LE(payload.length, 22)
local.writeUInt16LE(name.length, 26)
central.writeUInt32LE(0x02014b50)
central.writeUInt32LE(crc, 16)
central.writeUInt32LE(payload.length, 20)
central.writeUInt32LE(payload.length, 24)
central.writeUInt16LE(name.length, 28)
const directory = Buffer.concat([central, name]),
  before = Buffer.concat([local, name, payload])
end.writeUInt32LE(0x06054b50)
end.writeUInt16LE(1, 8)
end.writeUInt16LE(1, 10)
end.writeUInt32LE(directory.length, 12)
end.writeUInt32LE(before.length, 16)
const file = path.join(work, 'data.dat'),
  zip = Buffer.concat([before, directory, end])
await writeFile(file, zip)
const idx = await catArchiveIndex(file)
assert.equal(idx.entries[0].name, '日本語.txt', 'unflagged UTF8 follows original CatSystem archives')
assert.deepEqual(await readCatEntry(idx.entries[0]), payload)
zip[local.length + name.length] ^= 1
await writeFile(file, zip)
await assert.rejects(readCatEntry(idx.entries[0]), /CRC/)
console.log(
  'PASS CatSystem CSTX framing/UTF8, entry labels, macro exclusion, image/plane transforms, dialogue/ruby/voice, cross-label starts, diagnostics and ZIP CRC rejection; fixtures retained at ' +
    work,
)

const cleared = parse(
  JSON.stringify({
    ...scene,
    rows: [
      { text: '\tbg 0 bg01', offset: 0 },
      { text: '\t最初', offset: 1 },
      { text: '@cat-page', offset: 2 },
      { text: '\tpl 0', offset: 3 },
      { text: '\t次', offset: 4 },
      { text: '@cat-page', offset: 5 },
    ],
  }),
  ctx,
)
assert.equal(stateAt(cleared, 1).overlays.length, 0)
