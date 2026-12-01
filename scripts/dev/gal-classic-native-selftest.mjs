import assert from 'node:assert/strict'
import { inflateSync } from 'node:zlib'
import { unpackZlc, kgPng } from '../../web/library/gal/systemc-fpk.mjs'
import { gyuPng } from '../../web/library/gal/exhibit-gyu.mjs'
import { exhibitKey, decryptRld, rldRecords } from '../../web/library/gal/exhibit-rld.mjs'
import { exhibitGrpIndex } from '../../web/library/gal/exhibit-grp.mjs'
import { systemcScenes, systemcSpt } from '../../web/library/gal/systemc-source.mjs'
const u = (n) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n >>> 0)
  return b
}
// Repeated copy exercises overlapped output; malformed copies must fail, not silently pad.
assert.equal(
  unpackZlc(Buffer.concat([Buffer.from('ZLC2'), u(6), Buffer.from([0x10, 65, 66, 67, 3, 0])])).toString(),
  'ABCABC',
)
assert.throws(() => unpackZlc(Buffer.concat([Buffer.from('ZLC2'), u(3), Buffer.from([0x80, 1, 0])])), /bounds/)
const pngPixels = (b) => {
  const data = []
  for (let p = 8; p < b.length; ) {
    const n = b.readUInt32BE(p)
    if (b.toString('ascii', p + 4, p + 8) === 'IDAT') data.push(b.subarray(p + 8, p + 8 + n))
    p += n + 12
  }
  return inflateSync(Buffer.concat(data))
}
const kg = Buffer.alloc(21)
kg.write('GCGK')
kg.writeUInt16LE(1, 4)
kg.writeUInt16LE(1, 6)
kg.writeUInt32LE(5, 8)
kg.set([127, 1, 12, 34, 56], 16)
assert.deepEqual([...pngPixels(kgPng(kg))], [0, 12, 34, 56, 127])
kg[17] = 2
assert.throws(() => kgPng(kg), /overflow/)
// Raw 24-bit, bottom-up GYU must become top-down RGBA; no dependency/runtime download.
const gyu = Buffer.alloc(44)
gyu.write('GYU\x1a')
gyu.writeUInt16LE(0x100, 6)
gyu.writeUInt32LE(0xffffffff, 8)
gyu.writeUInt32LE(24, 12)
gyu.writeUInt32LE(1, 16)
gyu.writeUInt32LE(2, 20)
gyu.writeUInt32LE(8, 24)
gyu.set([30, 20, 10, 0, 60, 50, 40, 0], 36)
assert.deepEqual([...pngPixels(gyuPng(gyu))], [0, 40, 50, 60, 255, 0, 10, 20, 30, 255])
// Multiple typed strings and integer args: treating these as a single CString loses instructions.
const rld = Buffer.concat([
  Buffer.alloc(0x114),
  u((2 << 24) | (2 << 16) | 28),
  u(3),
  u(17),
  Buffer.from('name\0text\0'),
])
rld.writeUInt32LE(0x524c4400)
rld.writeUInt32LE(3, 4)
rld.writeUInt32LE(0x110, 8)
rld.writeUInt32LE(1, 12)
const seed = 0xae85a916,
  encrypted = decryptRld(rld, seed)
assert.deepEqual(rldRecords(decryptRld(encrypted, seed)), [
  { offset: 0x114, op: 28, flags: 0, ints: [3, 17], strings: ['name', 'text'] },
])
assert.throws(() => rldRecords(encrypted), /header/)
assert.equal(exhibitKey(seed).length, 256)
const toc = Buffer.concat([
  Buffer.from('AiFS'),
  Buffer.alloc(8),
  u(1),
  u(0x1000000),
  u(1),
  u(7),
  u(0),
  u(2),
  u(12),
  u(20),
  u(0),
  u(0),
])
assert.deepEqual(exhibitGrpIndex(toc), [{ archive: 1, id: 7, offset: 12, size: 20 }])
assert.throws(() => exhibitGrpIndex(toc.subarray(0, -1)), /bounds/)
const scenes = systemcScenes(
  '***SC_A0100_010_A0100_020 // title\ntext\n\n***SS_A0100_020_02_030_040\nquestion\nchoice1\nchoice2',
  'ACT_A.txt',
)
assert.equal(scenes.length, 2)
assert.equal(scenes[1].kind, 'choice')
assert.equal(scenes[0].lines[0].line, 2)
assert.throws(() => systemcSpt(Buffer.alloc(7)), /bounds/)
console.log('PASS classic native codecs: typed scripts, overlap copies, alpha, orientation and malformed-data bounds')
const { exhibitCharacterPosition, exhibitCharacters } = await import('../../web/library/gal/exhibit-character.mjs')
assert.deepEqual(exhibitCharacterPosition({ correctX: 3, correctY: 4 }, { w: 200, h: 300 }, 0x1010000, [1280, 720]), {
  x: 543,
  y: 424,
})
const poses = exhibitCharacters([
  { op: 48, strings: ['4,0,0,actor'] },
  {
    op: 49,
    flags: 1,
    strings: [
      '4,2,2,-1,3,4,-12345,-12345,1,0,0,NULL,0,0,0,NULL,0,0,0,NULL,2,7,8,0,0,0,NULL,0,0,0,NULL,0,0,0,NULL,0,0,0,NULL',
    ],
  },
])
assert.equal(poses.names['4'], 'actor')
assert.equal(poses.poses['4:2'].faceCount, 2)
assert.equal(poses.poses['4:2'].faceX, 7)
console.log('PASS native character definition / pivot coordinates (body and face keep a shared origin)')
