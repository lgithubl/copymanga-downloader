import assert from 'node:assert/strict'
import { decodeExhibit, decryptRld } from '../../web/library/gal/exhibit-rld.mjs'
import { cleanGalConfigRawWithWarnings, normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { WADV_SCHEMA_PROFILES, decodeWadvControllers } from '../../web/library/gal/unity-wadv-schema.mjs'

const u = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b }
function rld(text) {
  const b = Buffer.concat([Buffer.alloc(0x114), u((1 << 24) | 28), text, Buffer.alloc(1)])
  b.writeUInt32LE(0x524c4400); b.writeUInt32LE(3, 4); b.writeUInt32LE(0x110, 8); b.writeUInt32LE(1, 12)
  return decryptRld(b, 0xae85a916)
}
const gbk = rld(Buffer.from([0xc4, 0xe3])), japanese = rld(Buffer.from([0x82, 0xa0])), keys = [0x12345678, 0xae85a916]
assert.throws(() => decodeExhibit(gbk, keys), /seed 0x12345678:.*seed 0xae85a916:.*text decoding failed \(shift_jis\)/)
assert.equal(decodeExhibit(gbk, keys, 'gbk').records[0].strings[0], '你')
assert.equal(decodeExhibit(japanese, keys).records[0].strings[0], 'あ')
assert.throws(() => decodeExhibit(gbk, keys, 'not-a-codec'), /encoding/i)
assert.equal(decodeExhibit(japanese, keys).records[0].strings[0], 'あ', 'GBK game must not affect another game')
const cn = normalizeGalConfigWithWarnings({ encoding: 'GBK' }), jp = normalizeGalConfigWithWarnings({})
assert.equal(cn.config.encoding, 'gbk'); assert.equal(cn.warnings.length, 0); assert.equal(jp.config.encoding, '')
assert.equal(cleanGalConfigRawWithWarnings({ encoding: 'gbk' }).clean.encoding, 'gbk')
assert.ok(normalizeGalConfigWithWarnings({ encoding: 'bogus' }).warnings.some(w => w.field === 'encoding'))

// Serialize actual field layouts with nonzero strings/floats: wrong layouts
// must fail rather than interpreting a following float as a string length.
function controller(schema, type) {
  const parts = [Buffer.alloc(28), u(0)]
  const scalar = (s, name) => {
    if (typeof s === 'object' && s.list) return Buffer.concat([u(1), scalar(s.list, name)])
    if (s === 'ptr') return Buffer.alloc(12)
    if (s === 'str') { const b = Buffer.from(name); return Buffer.concat([u(b.length), b, Buffer.alloc((-b.length) & 3)]) }
    if (s === 'bool') return Buffer.alloc(4)
    if (s === 'f32') { const b = Buffer.alloc(4); b.writeFloatLE(0.5); return b }
    if (s === 'i32') return u(1)
    throw Error('Test serializer missing ' + s)
  }
  for (const [name, s] of schema[type]) parts.push(scalar(s, name))
  return { bytes: Buffer.concat(parts), source: 'fixture:' + type }
}
for (const [profile, schema] of Object.entries(WADV_SCHEMA_PROFILES)) {
  const pair = Object.fromEntries(['WAdvSystem', 'CGCtrl'].map(type => [type, controller(schema, type)]))
  const decoded = decodeWadvControllers(pair)
  assert.equal(decoded.profile, profile)
  assert.equal(decoded.controllers.WAdvSystem.startScript, 'startScript')
  assert.equal(decoded.controllers.WAdvSystem.messageSpeed, 0.5)
  assert.equal(decoded.controllers.CGCtrl.reCollectionModeExecutionFileName[0], 'reCollectionModeExecutionFileName')
  const bad = structuredClone(pair); bad.WAdvSystem.bytes = pair.WAdvSystem.bytes.subarray(0, -4)
  assert.throws(() => decodeWadvControllers(bad), /layout unsupported.*WAdvSystem/)
}
const mixed = { WAdvSystem: controller(WADV_SCHEMA_PROFILES.compact, 'WAdvSystem'), CGCtrl: controller(WADV_SCHEMA_PROFILES.extended, 'CGCtrl') }
assert.throws(() => decodeWadvControllers(mixed), /layout unsupported/)
console.log('PASS per-game encoding roundtrip/isolation, default Japanese, accurate candidate diagnostics; strict paired WAdv layouts, legacy layout, malformed/mixed rejection')
