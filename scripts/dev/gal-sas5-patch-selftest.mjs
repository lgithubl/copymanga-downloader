// SEP5 data-only patching. No executable loading or game bytecode execution.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { sasCrypt, sasDelta, sasApplyPatch } from '../../web/library/gal/sas5-patch.mjs'
import { sasSections, sasProgram } from '../../web/library/gal/sas5-data.mjs'
import { sasUnpack } from '../../web/library/gal/sas5-archive.mjs'
const u32 = (n) => {
    const b = Buffer.alloc(4)
    b.writeUInt32LE(n)
    return b
  },
  container = (magic, sections) =>
    Buffer.concat([
      Buffer.from(magic),
      u32(110000),
      ...Object.entries(sections).flatMap(([k, b]) => [Buffer.from(k), u32(b.length), b]),
    ]),
  plain = Buffer.from('abc'),
  control = Buffer.alloc(12)
control.writeInt32LE(3)
control.writeInt32LE(1, 4)
const delta = Buffer.concat([
  Buffer.from([0]),
  ...[12, 3, 1, 12, 3, 1, 4].map(u32),
  control,
  Buffer.from([0, 1, 0]),
  Buffer.from('!'),
])
assert.equal(sasDelta(plain, delta).toString(), 'acc!')
assert.deepEqual(sasCrypt(sasCrypt(plain, true)), plain)
const base = container('SEC5', {
    CODE: sasCrypt(plain, true),
    OPTN: Buffer.from('old'),
    ENDS: Buffer.alloc(0),
  }),
  oldf = Buffer.concat([u32(base.length), Buffer.alloc(16), u32(9), Buffer.from('game.sec5')]),
  patch = container('SEP5', {
    OLDF: oldf,
    CODE: Buffer.concat([Buffer.from([2]), sasCrypt(delta, true)]),
    OPTN: Buffer.concat([Buffer.from([1]), Buffer.from('new')]),
    ENDS: Buffer.alloc(0),
  }),
  out = sasApplyPatch(base, patch, 'game.sec5'),
  sections = sasSections(out.data).sections
assert.equal(sasCrypt(sections.CODE).toString(), 'acc!')
assert.equal(sections.OPTN.toString(), 'new')
assert.throws(() => sasApplyPatch(base, patch, 'other.sec5'), /identity/)
assert.throws(() => sasApplyPatch(Buffer.concat([base, Buffer.alloc(1)]), patch, 'game.sec5'), /termination/)
assert.throws(() => sasDelta(plain, delta.subarray(0, -1)), /truncated/)
const bad = Buffer.from(delta)
bad.writeInt32LE(-1, 29)
assert.throws(() => sasDelta(plain, bad), /span bounds/)
assert.throws(() => sasDelta(plain, Buffer.concat([delta, Buffer.alloc(1)])), /trailing/)
assert.deepEqual([...sasUnpack(Buffer.from([7, 0, 1, 2, 3, 255]), 3, true)], [1, 2, 3])
assert.throws(() => sasUnpack(Buffer.from([7, 0, 1, 2, 3, 255, 0]), 3, true), /terminator/)
console.log('PASS SEP5 synthetic sections / CODE encryption / delta / malformed bounds / LZ terminator')
if (process.env.GAL_SAS5_PATCH_FIXTURE) {
  const root = process.env.GAL_SAS5_PATCH_FIXTURE,
    idx = JSON.parse(await readFile(root + '/__erondo/index.json')),
    get = async (name) => readFile(root + '/' + idx.files.find((r) => r.source === name).name),
    base = await get('erondo02.sec5')
  let previous = new Set()
  for (const row of idx.files
    .filter((r) => /^erondo02_\d+\.sec5$/.test(r.source))
    .sort((a, b) => a.source.localeCompare(b.source))) {
    const p = sasProgram(sasApplyPatch(base, await get(row.source), 'erondo02.sec5').data),
      names = new Set(p.sources.map((s) => s.name))
    for (const n of previous) assert.ok(names.has(n), 'cumulative source missing: ' + n)
    previous = names
    console.log('PASS actual cumulative patch', row.source, p.sources.length, p.resources.length)
  }
  assert.equal([...previous].filter((n) => /DLC_add/.test(n)).length, 12)
}
