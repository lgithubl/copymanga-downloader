import { deflateSync } from 'node:zlib'
import { expandNative } from '../../web/library/gal/native-vn-containers.mjs'
import { nativeVoiceCommands } from '../../web/library/gal/native-vn-scene.mjs'
// Portable regressions for native record boundaries, scene control flow and image composition.
// No original game files, network access or external runtime dependencies.
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { decodeNekoScript } from '../../web/library/gal/nekosdk.mjs'
import * as neko from '../../web/library/gal/adapters/nekosdk-advscript2.mjs'
import * as bishop from '../../web/library/gal/adapters/bishop-bsx.mjs'
import * as yuris from '../../web/library/gal/adapters/yuris-ystb.mjs'
import { decodeYurisScript, yurisExpr } from '../../web/library/gal/yuris.mjs'
import { readNativeIndex, decodeNativePayload } from '../../web/library/gal/native-vn-archives.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const work = await mkdtemp(path.join(os.tmpdir(), 'gal-native-vn-'))
const u32 = (n) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n >>> 0)
  return b
}
// Physical record order differs from the graph. Never concatenate the physical table.
const node = (id, next, body) => {
  const b = Buffer.alloc(212)
  b.writeInt32LE(id, 0)
  b.writeInt32LE(5, 12)
  b.writeInt32LE(next, 144)
  const strings = Array.from({ length: 33 }, (_, i) => Buffer.from(i === 2 ? body : ''))
  return Buffer.concat([b, ...strings.flatMap((s) => [u32(s.length), s])])
}
const bytes = Buffer.concat([Buffer.from('NEKOSDK_ADVSCRIPT2\0'), u32(2), node(2, 0, 'second'), node(1, 2, 'first')])
const decoded = decodeNekoScript(bytes)
const ns = neko.parse(JSON.stringify(decoded))
assert.deepEqual(
  ns.steps
    .filter((s) => s.commands.some((c) => c.op === 'text'))
    .map((s) => s.commands.find((c) => c.op === 'text').segments[0].text),
  ['first', 'second'],
)
assert.throws(() => decodeNekoScript(bytes.subarray(0, -1)))
console.log('PASS Neko exact node boundaries and native graph order')
// IF branch descriptors carry instruction positions, not expression byte ranges.
const condition = Buffer.from('42010000', 'hex'),
  word = Buffer.from('reachable'),
  commands = Buffer.from([0, 3, 0, 0, 1, 1, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0]),
  args = Buffer.alloc(48)
args[2] = 1
args.writeUInt32LE(4, 4)
args.writeUInt32LE(0xffffffff, 16)
args.writeUInt32LE(2, 28)
args.writeUInt32LE(word.length, 40)
args.writeUInt32LE(4, 44)
const h = Buffer.alloc(32)
h.write('YSTB')
h.writeUInt32LE(494, 4)
h.writeUInt32LE(4, 8)
h.writeUInt32LE(16, 12)
h.writeUInt32LE(args.length, 16)
h.writeUInt32LE(condition.length + word.length, 20)
h.writeUInt32LE(16, 24)
const ys = decodeYurisScript(
  Buffer.concat([h, commands, args, condition, word, Buffer.alloc(16)]),
  [
    { name: 'IF', params: ['#0'] },
    { name: 'WORD', params: ['TEXT'] },
    { name: 'IFEND', params: [] },
    { name: 'END', params: [] },
  ],
  { key: [0, 0, 0, 0] },
)
assert.equal(ys.commands[0].args[1].hex, '')
assert.equal(ys.commands[1].args[0].hex, word.toString('hex'))
assert.equal(yurisExpr('480300400100420100003d0000', { '64:1': 0 }), 1)
assert.equal(yurisExpr('480300400100', {}, { reference: true }), '64:1')
console.log('PASS YSTB control descriptors never consume unrelated expression bytes')
const number = (n) => '420100' + n.toString(16).padStart(2, '0'),
  text = (t) => ({ name: 'WORD', args: [{ name: 'TEXT', hex: Buffer.from(t).toString('hex') }] }),
  stmt = (name, args = []) => ({ name, args }),
  arg = (hex, size = 0) => ({ hex, size })
const yc = [
  stmt('IF', [arg(number(0)), arg('', 2), arg('', 4)]),
  text('wrong'),
  stmt('ELSE'),
  text('right'),
  stmt('IFEND'),
  stmt('END'),
]
const yscene = yuris.parse(JSON.stringify({ format: 'yuris-ystb/1', commands: yc }))
assert.equal(yscene.stats.messages, 1)
assert.equal(yscene.steps.flatMap((s) => s.commands).find((c) => c.op === 'text').segments[0].text, 'right')
console.log('PASS false IF follows native else target without appending both branches')
// Replay registration must not truncate the dialogue immediately after it.
const files = ['arc/res/body/bu02f0032a.png', 'arc/res/face/bu02f0001a04.png'],
  info = { width: 100, height: 200, x: 20, y: 30 }
const ctx = await bishop.prepare({
  files: [...files, ...files.map((f) => f + '.pos.json')],
  texts: Object.fromEntries(files.map((f) => [f + '.pos.json', JSON.stringify(info)])),
  toResourcePath: (r) => r.replace(/^arc\/res\//, ''),
})
const bs = {
  format: 'bishop-bsx/1',
  name: 'fixture',
  functions: [{ name: 'opening', at: 0 }],
  strings: ['bu02f0032a04'],
  records: [
    { at: 0, next: 5, op: 0x36, target: 0 },
    { at: 5, next: 23, op: 18, a: [260, 1], b: [257, 0] },
    { at: 23, next: 41, op: 18, a: [260, 2], b: [256, 3] },
    { at: 41, next: 42, op: 30 },
    { at: 42, next: 43, op: 29, text: 'dialogue' },
    { at: 43, next: 44, op: 10 },
  ],
}
const bscene = bishop.parse(JSON.stringify(bs), ctx)
assert.equal(bscene.stats.messages, 1)
const images = stateAt(bscene, 0).overlays
assert.equal(images.length, 2)
assert.ok(images[0].src.includes('bu02f0032a.png'))
assert.ok(images[1].src.includes('bu02f0001a04.png'))
assert.equal(images[0].x, 20 - 512)
assert.equal(Object.keys(bscene.stats.unresolved).length, 0)
assert.throws(() => bishop.parse(JSON.stringify(bs), ctx, { scene: 'missing' }), /function missing/)
console.log('PASS Bishop replay registration, body/expression composition, native origins and missing-label guard')
const bad = path.join(work, 'bad.bsa')
await writeFile(bad, Buffer.from('BSArc\0'.padEnd(32, '\0')))
await assert.rejects(readNativeIndex(bad, 'bsa'))
assert.throws(() => decodeNativePayload(Buffer.alloc(4), { compression: 'neko' }))
console.log('PASS malformed containers fail before resource extraction; artifacts:', work)

const parallel = nativeVoiceCommands(
  [
    { op: 'voice', src: 'a.ogg' },
    { op: 'voice', src: 'b.ogg' },
  ],
  'line:',
  0,
)
assert.equal(parallel.filter((c) => c.op === 'bgvoice' && c.loop === false).length, 2)
assert.equal(new Set(parallel.filter((c) => c.slot).map((c) => c.slot)).size, 2)
assert.equal(nativeVoiceCommands([{ op: 'text', segments: [] }], 'line:', 1)[0].op, 'bgvoiceOff')
console.log('PASS simultaneous native speakers use separate one-shot slots, cleared on the following line')

// Family routing depends on the native header, not this game's ep_* filenames.
const packed = Buffer.concat([deflateSync(bytes), u32(bytes.length)])
let cipher = (packed.length / 8 + 0x22) | 0
for (let i = 0; i < 4; i++) {
  packed[i] ^= cipher & 255
  cipher <<= 3
}
const filename = Buffer.from('scene_first.txt\0'),
  nameKey = [...filename].reduce((a, b) => a + b, 0),
  indexLength = 4 + filename.length + 8 + 4,
  offset = 14 + indexLength,
  index = Buffer.concat([u32(filename.length), filename, u32(offset ^ nameKey), u32(packed.length ^ nameKey), u32(0)]),
  archive = path.join(work, 'stories.pak')
await writeFile(archive, Buffer.concat([Buffer.from('NEKOPACK4A'), u32(indexLength), index, packed]))
const expanded = await expandNative({
  file: archive,
  arcName: 'stories.pak',
  rule: { include: [], exclude: [], kinds: new Set(['script', 'res']) },
  cfg: { format: 'nekopack', dir: 'arc', maxEntries: 100 },
  outRoot: path.join(work, 'expanded'),
  budget: { bytes: 0, limit: 1 << 20 },
})
assert.equal(expanded.scripts, 1)
assert.equal(
  JSON.parse(await readFile(path.join(work, 'expanded/res/stories/native-catalog.json'))).format,
  'nekosdk-catalog/1',
)
console.log('PASS Neko family discovery accepts native scripts without game-specific filename prefixes')

// Public virtual-resource keys feed the disk cache. Different entries in one
// archive, and an image versus its origin metadata, must never share a key.
const { virtualEntry } = await import('../../web/library/gal/containers.mjs')
const { normalizeGalConfig } = await import('../../web/library/gal/config.mjs')
function rawBsg(color) {
  const b = Buffer.alloc(68)
  b.write('BSS-Graphics')
  b.writeUInt32LE(4, 18)
  b.writeUInt16LE(1, 22)
  b.writeUInt16LE(1, 24)
  b.writeUInt32LE(64, 50)
  b.writeUInt32LE(4, 54)
  Buffer.from(color).copy(b, 64)
  return b
}
const resourceBodies = [rawBsg([0, 0, 255, 255]), rawBsg([255, 0, 0, 255])],
  resourceNames = [Buffer.from('first.bsg\0'), Buffer.from('second.bsg\0')],
  bsaHeader = Buffer.alloc(16),
  bsaIndex = Buffer.alloc(24)
bsaHeader.write('BSArc\0')
bsaHeader.writeUInt16LE(3, 8)
bsaHeader.writeUInt16LE(2, 10)
bsaHeader.writeUInt32LE(152, 12)
for (let i = 0; i < 2; i++) {
  bsaIndex.writeUInt32LE(i ? resourceNames[0].length : 0, i * 12)
  bsaIndex.writeUInt32LE(16 + i * 68, i * 12 + 4)
  bsaIndex.writeUInt32LE(68, i * 12 + 8)
}
await writeFile(
  path.join(work, 'resources.bsa'),
  Buffer.concat([bsaHeader, ...resourceBodies, bsaIndex, ...resourceNames]),
)
const resourceConfig = normalizeGalConfig({
  containers: {
    enabled: true,
    format: 'bishop',
    mode: 'hybrid',
    dir: 'arc',
    scan: ['.'],
    rules: [{ match: '^resources\\.bsa$', kinds: ['res'] }],
  },
})
const resourceEntries = await Promise.all(
  ['first.png', 'second.png', 'first.png.pos.json'].map((rel) =>
    virtualEntry({ mediaDir: work, config: resourceConfig, rels: ['arc/res/' + rel] }),
  ),
)
assert.ok(resourceEntries.every(Boolean))
assert.equal(new Set(resourceEntries.map((e) => e.key)).size, 3)
assert.notDeepEqual(await resourceEntries[0].read(), await resourceEntries[1].read())
assert.equal(JSON.parse(await resourceEntries[2].read()).width, 1)
console.log('PASS public cache identities distinguish sibling BSA images and image-position JSON')
