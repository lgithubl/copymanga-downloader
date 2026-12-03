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
    if (s === 'ptr') { const b=Buffer.alloc(12); b.writeBigInt64LE(42n,4); return b }
    if (s === 'str') { const b = Buffer.from(name); return Buffer.concat([u(b.length), b, Buffer.alloc((-b.length) & 3)]) }
    if (s === 'bool') return Buffer.alloc(4)
    if (s === 'f32') { const b = Buffer.alloc(4); b.writeFloatLE(0.5); return b }
    if (s === 'i32') return u(1)
    throw Error('Test serializer missing ' + s)
  }
  for (const [name, s] of schema[type]) parts.push(scalar(s, name))
  const asset={externals:[],byId:new Map([['42',{}]])}
  return { bytes: Buffer.concat(parts), source: 'fixture:' + type, asset, referenceAssets:new Map([[0,asset]]) }
}
for (const [profile, schema] of Object.entries(WADV_SCHEMA_PROFILES)) {
  const pair = Object.fromEntries(['WAdvSystem', 'CGCtrl'].map(type => [type, controller(schema, type)]))
  const tables = ['BustupMasterTable', 'SceneMasterTable', 'MovieMasterTable'].map(type => ({ ...controller(schema, type), type }))
  const decoded = decodeWadvControllers(pair, tables)
  assert.equal(decoded.profile, profile)
  assert.equal(decoded.controllers.WAdvSystem.startScript, 'startScript')
  assert.equal(decoded.controllers.WAdvSystem.messageSpeed, 0.5)
  const recallField = schema.CGCtrl.some(([name]) => name === 'reCollectionModeExecutionFileName') ? 'reCollectionModeExecutionFileName' : 'reCollectionModeCheckFileName'
  assert.equal(decoded.controllers.CGCtrl[recallField][0], recallField)
  const bad = structuredClone(pair); bad.WAdvSystem.bytes = pair.WAdvSystem.bytes.subarray(0, -4)
  assert.throws(() => decodeWadvControllers(bad), /layout unsupported.*WAdvSystem/)
}
const mixed = { WAdvSystem: controller(WADV_SCHEMA_PROFILES.compact, 'WAdvSystem'), CGCtrl: controller(WADV_SCHEMA_PROFILES.extended, 'CGCtrl') }
assert.throws(() => decodeWadvControllers(mixed), /layout unsupported/)
console.log('PASS per-game encoding roundtrip/isolation, default Japanese, accurate candidate diagnostics; strict paired WAdv layouts, legacy layout, malformed/mixed rejection')

const { readNativeSpineAtlas } = await import('../../web/library/gal/unity-spine-atlas.mjs')
const ptr = id => { const b = Buffer.alloc(12); b.writeBigInt64LE(BigInt(id), 4); return b }
const atlasBody = Buffer.concat([ptr(7), u(2), ptr(9), ptr(10)])
for (const [layout, prefix] of [['direct', Buffer.alloc(0)], ['loader', Buffer.alloc(16)]]) {
  const raw = Buffer.concat([Buffer.alloc(32), prefix, atlasBody])
  const decoded = readNativeSpineAtlas(raw)
  assert.equal(decoded.layout, layout)
  assert.equal(decoded.atlasFile.m_PathID, '7')
  assert.deepEqual(decoded.materials.map(p => p.m_PathID), ['9', '10'])
  assert.throws(() => readNativeSpineAtlas(raw.subarray(0, -4)), /layout unsupported/)
}
console.log('PASS direct and loader Spine atlas records with complete-object bounds')

const { wadvSkeletonSettings } = await import('../../web/library/gal/unity-wadv-spine.mjs')
const str = text => { const b = Buffer.from(text); return Buffer.concat([u(b.length), b, Buffer.alloc((-b.length) & 3)]) }
for (const version of ['4.1.17', '4.2.27']) {
  const base = Buffer.alloc(100), speed = Buffer.alloc(4); speed.writeFloatLE(0.5)
  const raw = Buffer.concat([base, Buffer.alloc(36), ...(version.startsWith('4.2') ? [Buffer.alloc(16)] : []), str('default'), u(1), u(0), str('idle'), u(1), speed])
  const model = { version, skins: ['default'], animations: [{ name: 'idle' }] }
  assert.deepEqual(wadvSkeletonSettings(raw, model), { skin: 'default', flipX: true, flipY: false, animation: 'idle', loop: true, timeScale: 0.5 })
  assert.throws(() => wadvSkeletonSettings(raw, { ...model, animations: [] }), /animation absent/)
}
console.log('PASS native Spine 4.1 and 4.2 graphic skin/animation/flip fields')
