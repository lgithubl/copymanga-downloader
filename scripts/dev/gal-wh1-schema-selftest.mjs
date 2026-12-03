import assert from 'node:assert/strict'
import { decodeWadvControllers, validateWadvReferences, WADV_SCHEMA_PROFILES } from '../../web/library/gal/unity-wadv-schema.mjs'
// Native Assembly-CSharp defines a compact-era table without name2 and two
// later title-object fields. A pointer-array tail makes compact consume exactly
// all bytes too, despite shifting the actual UI references.
const schema = {
  ...WADV_SCHEMA_PROFILES.compact,
  WAdvSystem: WADV_SCHEMA_PROFILES.compact.WAdvSystem.filter(([n])=>!['bgTitlebackObject','bgTitleReCollectionObject'].includes(n)),
  BustupMasterTable: WADV_SCHEMA_PROFILES.compact.BustupMasterTable.filter(([n])=>n!=='name2'),
}
const u=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n);return b}
function serialize(type){
 const tailIds=[443,509]
 const scalar=(s,name)=>{
  if(s?.list){const count=name==='fukidashBGObject'?2:1;return Buffer.concat([u(count),...Array.from({length:count},()=>scalar(s.list,name))])}
  if(s==='ptr'){const b=Buffer.alloc(12);if(name==='fukidashBGObject')b.writeBigInt64LE(BigInt(tailIds.shift()),4);return b}
  if(s==='str'){const b=Buffer.from(name);return Buffer.concat([u(b.length),b,Buffer.alloc((-b.length)&3)])}
  if(s==='f32'){const b=Buffer.alloc(4);b.writeFloatLE(.5);return b}
  return u(s==='i32'?1:0)
 }
 return{bytes:Buffer.concat([Buffer.alloc(32),...schema[type].map(([name,s])=>scalar(s,name))]),source:'WH1-pattern:'+type}
}
const objects=Object.fromEntries(['WAdvSystem','CGCtrl'].map(type=>[type,serialize(type)]))
const records=[{...serialize('BustupMasterTable'),type:'BustupMasterTable',source:'bustup/bustup1'}]
const bareObjects=Object.fromEntries(Object.entries(objects).map(([type,record])=>[type,{...record}]))
const asset={externals:[],byId:new Map(['443','509'].map(id=>[id,{}]))}
for(const record of Object.values(objects)){record.asset=asset;record.referenceAssets=new Map([[0,asset]])}
const decoded=decodeWadvControllers(objects,records)
assert.equal(decoded.schemas.WAdvSystem.some(([name])=>name==='bgTitlebackObject'),false)
assert.equal(decoded.schemas.BustupMasterTable.some(([name])=>name==='name2'),false)
assert.equal(decoded.controllers.WAdvSystem.fukidashBGObject.length,2)
assert.equal(decoded.tableData[0].head_mes[0],'head_mes')
assert.equal(decoded.tableData[0].type,1)
assert.throws(()=>decodeWadvControllers(bareObjects),/ambiguous/,'byte consumption alone must not decide this layout')
const truncated=[{...records[0],bytes:records[0].bytes.subarray(0,-4)}]
assert.throws(()=>decodeWadvControllers(objects,truncated),/unsupported.*bustup\/bustup1/)
assert.throws(()=>decodeWadvControllers(bareObjects,records),/ambiguous/,'table shape must not override an ambiguous controller without reference evidence')
assert.throws(()=>validateWadvReferences({ui:{m_FileID:0,m_PathID:'999'}},asset),/reference invalid.*ui/)
console.log('PASS WH1 native controller/table field pattern; reject compact false positive, ambiguous layouts and truncated tables')
