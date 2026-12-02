import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fpkIndex, readFpkEntry } from '../../web/library/gal/systemc-fpk.mjs'
const work = await mkdtemp(path.join(os.tmpdir(), 'systemc-fpk-compat-'))
const u = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b }
function archive(style, names) {
  const v2 = style === 'v2', encrypted = style.startsWith('encrypted'), width = style === 'encryptedLong' ? 260 : style === 'plain16' ? 16 : 24
  const stride = width + (encrypted ? 12 : 8), count = names.length, start = v2 ? 32 : 4
  const contents = names.map((name, i) => Buffer.from('original payload ' + i))
  let off = encrypted ? 4 : start + stride * count
  const entries = names.map((name, i) => {
    const record = Buffer.alloc(stride); record.writeUInt32LE(off); record.writeUInt32LE(contents[i].length, 4); record.write(name, 8, width, 'ascii'); off += contents[i].length; return record
  })
  const table = Buffer.concat(entries)
  if (v2) return Buffer.concat([Buffer.from('FPK 2.00'), Buffer.alloc(20), u(count), table, ...contents])
  if (encrypted) {
    const key = Buffer.from('KEY!'), cipher = Buffer.from(table)
    for (let i = 0; i < cipher.length; i++) cipher[i] ^= key[i % 4]
    return Buffer.concat([u((style === 'encryptedLong' ? 0xa0000000 : 0x80000000) | count), ...contents, cipher, key, u(off)])
  }
  return Buffer.concat([u(count), table, ...contents])
}
for (const [style, names] of [
  ['v2', ['ACT_A.TXT', 'cvdiv.txt']],
  ['plain16', ['ACT_A.TXT', 'cvdiv.txt']],
  ['plain24', ['a-long-resource-name.txt']],
  ['encrypted', ['ACT_A.TXT', 'cvdiv.txt']],
  ['encryptedLong', ['long-'.repeat(40) + 'resource.txt', 'ACT_A.TXT']],
]) {
  const file = path.join(work, style + '.fpk'); await writeFile(file, archive(style, names))
  const entries = await fpkIndex(file)
  assert.deepEqual(entries.map(e => e.name), names, style)
  for (const [i, entry] of entries.entries()) assert.equal((await readFpkEntry(entry)).toString(), 'original payload ' + i)
}
const movie = path.join(work, 'movie.fpk'); await writeFile(movie, Buffer.concat([u(0x75b22630), Buffer.alloc(30)])); assert.equal(await fpkIndex(movie), null)
const bad = archive('v2', ['ACT_A.TXT']); bad.writeUInt32LE(8, 32)
const corrupt = path.join(work, 'bad.fpk'); await writeFile(corrupt, bad); await assert.rejects(fpkIndex(corrupt), /entry|bounds/i)
console.log('PASS FPK v2, encrypted/plain v1, one-entry 24-byte names, exact payloads and invalid bounds:', work)

const { systemcCharacterRows, systemcAudioIndex, systemcVoice } = await import('../../web/library/gal/systemc-audio.mjs')
const characters = systemcCharacterRows('\uFEFF\r\nReimi 0\r\nYuka 0\r\n')
assert.deepEqual(characters.slice(0,3), ['', 'Reimi', 'Yuka'])
const context = { characters, audioIndex: systemcAudioIndex({
  'cv01/0727.ogg': 'wrong-part', 'cv01_2/0727.ogg': 'Reimi727',
  'cv02_2/0644.ogg': 'Yuka644', 'cv01_2/644.ogg': 'Reimi644',
  'cv01_2/0730.wav': 'wav730', 'cv01_2/0730.ogg': 'ogg730',
}, '1:295,500,1000,2000\r\n2:232,500,1000,2000') }
assert.equal(systemcVoice(context,'Reimi','０７２７').src,'Reimi727')
assert.equal(systemcVoice(context,'Yuka','0644').src,'Yuka644')
assert.equal(systemcVoice(context,'Reimi','0644').src,'Reimi644')
assert.equal(systemcVoice(context,'Reimi','0730').src,'ogg730')
assert.equal(systemcVoice(context,'Reimi','0000').status,'silent')
assert.equal(systemcVoice(context,'unknown','0727').status,'speaker-missing')
assert.equal(systemcVoice(context,'Reimi','9999').status,'missing')
const legacy = {characters:systemcCharacterRows('Protagonist 0\nHeroine 0'),audioIndex:systemcAudioIndex({'cv01_1/00500.wav':'original-wav'},'1:500')}
assert.equal(systemcVoice(legacy,'Heroine','500').src,'original-wav')
const ambiguous = {characters:['','A'],audioIndex:systemcAudioIndex({'cv01_1/0005.ogg':'a','cv01_2/0005.ogg':'b'})}
assert.equal(systemcVoice(ambiguous,'A','5').status,'ambiguous')
assert.throws(()=>systemcAudioIndex({},'1:500,200'),/boundaries/)
console.log('PASS native character slots, CV partitions, legacy explicit row zero, actual filename/encoding, silence and ambiguity')
