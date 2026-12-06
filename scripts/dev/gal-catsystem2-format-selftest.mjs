// Real archive/reference checks plus malformed inputs; never mutate original fixtures.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { kifExeKey, kifIndex, kifEntry, catSceneRecords } from '../../web/library/gal/catsystem2-assets.mjs'
import { hg3Frames, hg3Png } from '../../web/library/gal/catsystem2-hg3.mjs'
import { readCatPsz } from '../../web/library/gal/catsystem-psb.mjs'
import { convertEmotePsb } from '../../web/library/gal/emote-psb.mjs'
import { Psb } from '../../web/library/gal/psb.mjs'
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp'),
  base = path.resolve('.cache/pcm-20261206'),
  audit = JSON.parse(await readFile(base + '/analysis.json')),
  work = await mkdtemp(path.join(os.tmpdir(), 'catsystem2-formats-'))
let archives = 0,
  records = 0,
  images = 0,
  models = 0
for (const g of audit) {
  const root = base + '/fixture/' + g.game,
    exe = g.executables.find((e) => e.resourceNames.some((n) => n.startsWith('V_CODE2/'))).source,
    key = await kifExeKey(root + '/' + exe),
    map = new Map()
  for (const a of g.archives) {
    const rows = await kifIndex(root + '/' + a.source, key)
    archives++
    assert.deepEqual(
      rows.map((e) => ({ name: e.name, offset: e.offset, bytes: e.size })),
      a.entries,
    )
    for (const e of rows) map.set(a.source + ':' + e.offset, e)
  }
  const manifest = JSON.parse(
    await readFile(base + '/media/extracted/' + g.game + '/__catsystem2-media/index.json'),
  )
  for (const f of manifest.files) {
    const e = map.get(f.source + ':' + f.offset)
    assert.ok(e)
    const packed = await readFile(base + '/media/extracted/' + g.game + '/' + f.name)
    assert.equal(createHash('sha256').update(packed).digest('hex'), f.sha256)
    const data = await kifEntry(e)
    if (e.name.endsWith('.hg3')) {
      const frames = hg3Frames(data)
      for (const frame of frames) {
        const b = await hg3Png(data, frame.id),
          info = await sharp(b).metadata()
        assert.equal(info.width, frame.canvasWidth)
        assert.equal(info.height, frame.canvasHeight)
        images++
      }
    } else if (e.name.endsWith('.psz')) {
      const native = readCatPsz(data, { specs: ['common', 'win'], maxDepth: 128 }),
        psb = convertEmotePsb(native.raw, { maxDepth: 128 }),
        p = new Psb(psb, { maxDepth: 128 })
      assert.equal(p.root().spec, 'common')
      assert.equal(p.resources().length, native.psb.resources().length)
      assert.deepEqual(p.names, native.psb.names)
      assert.equal(p.root().object.length, native.root.object.length)
      models++
    } else if (e.name.endsWith('.cst')) {
      records += catSceneRecords(data, e.name).length
    }
  }
  const first = (await kifIndex(root + '/scene.int', key))[0],
    data = await kifEntry(first)
  catSceneRecords(data, first.name)
  assert.throws(() => catSceneRecords(data.subarray(0, data.length - 1)), /frame bounds/)
  console.log('PASS verified original indexes and sampled images/models', g.game)
}
const truncated = work + '/bad.int'
await writeFile(truncated, Buffer.from('4b494600ffffffff', 'hex'))
await assert.rejects(kifIndex(truncated, 0), /bounds/)
assert.throws(() => hg3Frames(Buffer.alloc(80)), /header/)
console.log(
  'PASS',
  archives,
  'native KIF indexes;',
  images,
  'real HG3 frames;',
  models,
  'real win/common PSB conversions;',
  records,
  'patch CST records; truncation and malformed headers rejected. Artifacts:',
  work,
)
