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
