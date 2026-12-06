import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { cielIndex, cielRead, cielMovie, cielBitmapPng, cielAnimation } from '../../web/library/gal/ciel-assets.mjs'
import { cielProgram } from '../../web/library/gal/ciel-script.mjs'
const work = await mkdtemp(path.join(os.tmpdir(), 'ciel-format-'))
for (const [width, key] of [
  [32, 'FaultSA'],
  [24, 'while'],
]) {
  const text = Buffer.from('[top]\r\n<Voice 1,line.ogg>\r\nhello<KW>'),
    packed = []
  for (let i = 0; i < text.length; i += 8) packed.push(Buffer.from([255]), text.subarray(i, i + 8))
  const body = Buffer.concat(packed),
    header = Buffer.alloc(8),
    table = Buffer.alloc(width + 12)
  header.writeUInt32LE(1)
  header.writeUInt32LE(1, 4)
  table.write('main.txt')
  table.writeUInt32LE(text.length, width)
  table.writeUInt32LE(body.length, width + 4)
  table.writeUInt32LE(8 + table.length, width + 8)
  const encrypted = Buffer.from(table.map((v, i) => (v - key.charCodeAt(i % key.length)) & 255)),
    file = path.join(work, key + '.arc')
  await writeFile(file, Buffer.concat([header, encrypted, body]))
  const entries = await cielIndex(file)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].name, 'main.txt')
  assert.deepEqual(await cielRead(entries[0]), text)
  assert.deepEqual(await readFile(file), Buffer.concat([header, encrypted, body]), 'source remains unchanged')
}
const ani = Buffer.alloc(1392)
;[0, 0, 512, 56, 0, 0, 120, 0, 56, 512, 56, 0, 0, 2].forEach((v, i) => ani.writeInt32LE(v, i * 4))
ani.write('declared_texture.bmp', 1129)
const animation = cielAnimation(ani)
assert.equal(animation.texture, 'declared_texture.bmp')
assert.equal(animation.frames[0].seconds, 2)
assert.deepEqual(animation.frames[1].placement.crop, [0, 56, 512, 56])
assert.throws(() => cielAnimation(ani.subarray(0, 100)), /layout/)
const script = cielProgram(
  '[top]\n<If finish,(flag>=2)><WinRubi word,ruby>hello<KW>\n</WinFontSize>\n<ImageMovieStop',
  'fixture.txt',
)
assert.equal(script.labels.top, 0)
assert.deepEqual(script.rows.find((r) => r.op === 'if').args, ['finish', '(flag>=2)'])
assert.equal(script.rows.at(-1).recovered, 'missing >')
assert.throws(() => cielProgram('<If bad,(flag>2>', 'bad.txt'), /not closed/)
assert.throws(() => cielProgram('[a]\n[a]'), /duplicate label/)
const root = path.resolve(process.env.GAL_CIEL_EVIDENCE || '.cache/fault-20261206/complete')
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp')
if (existsSync(root)) {
  let count = 0
  for (const game of ['g01', 'g02'])
    for (const name of await readdir(path.join(root, game, 'msg.arc'))) {
      cielProgram(
        new TextDecoder('shift_jis', { fatal: true }).decode(await readFile(path.join(root, game, 'msg.arc', name))),
        name,
      )
      count++
    }
  assert.equal(count, 317)
  for (const [game, name] of [
    ['g01', 'CGH25_MV.bmp'],
    ['g02', 'FS_CGH31_02_MV.bmp'],
  ]) {
    const b = await readFile(path.join(root, game, 'Movie', name)),
      avi = cielMovie(b)
    assert.equal(avi.toString('ascii', 0, 4), 'RIFF')
    assert.equal(avi.readUInt32LE(4) + 8, avi.length)
    assert.throws(() => cielMovie(b.subarray(0, 1024)))
  }
  const image = await sharp(cielBitmapPng(await readFile(path.join(root, 'g02/bg.arc/BG49n.bmp')))).metadata()
  assert.equal(image.width, 1024)
  assert.equal(image.height, 768)
  console.log('PASS 317 real Ciel scripts, both real movie wrappers and native BMP decoding')
}
console.log(
  'PASS both RPM schemes/layouts, LZSS, source immutability, conditional token boundaries and malformed source diagnostics:',
  work,
)
