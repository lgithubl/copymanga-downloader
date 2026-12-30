// ExHIBIT: a retail package may ship one unencrypted RLD (SR少女たち2 rld/title_trial.rld). The candidate list ends
// with 0 (= no decryption), and encrypted RLDs still need their derived seed.
import assert from 'node:assert/strict'
import { decodeExhibit, decryptRld } from '../../web/library/gal/exhibit-rld.mjs'
const plain = Buffer.alloc(0x114 + 4)
plain.writeUInt32LE(0x524c4400, 0); plain.writeUInt32LE(3, 4); plain.writeUInt32LE(0x110, 8); plain.writeUInt32LE(1, 12); plain.writeUInt32LE(0, 16)
plain.writeUInt32LE(0x00000001, 0x114)   // one command, no ints / strings
const seed = 0xe815464b
const encrypted = decryptRld(plain, seed)   // XOR is symmetric
assert.equal(decodeExhibit(plain, [seed, 0xae85a916, 0]).seed, 0, 'plain RLD decodes through the no-decryption candidate')
assert.equal(decodeExhibit(encrypted, [seed, 0xae85a916, 0]).seed, seed, 'encrypted RLD still uses its derived seed')
assert.throws(() => decodeExhibit(encrypted, [0x1234, 0]), /validation failed/)
console.log('PASS ExHIBIT plain RLD candidate and seed precedence')
