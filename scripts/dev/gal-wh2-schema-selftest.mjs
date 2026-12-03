import assert from 'node:assert/strict'
import { decodeWadvControllers, WADV_SCHEMA_PROFILES } from '../../web/library/gal/unity-wadv-schema.mjs'
// Native WH2 assembly: compact controllers/scene/movie, transitional Bustup.
const schemas={...WADV_SCHEMA_PROFILES.compact,BustupMasterTable:WADV_SCHEMA_PROFILES.transitional.BustupMasterTable}
const u=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n);return b}
function object(type,shape=schemas){const scalar=(s,name)=>{
 if(s?.list)return Buffer.concat([u(1),scalar(s.list,name)])
 if(s==='ptr')return Buffer.alloc(12)
 if(s==='str'){const b=Buffer.from(name);return Buffer.concat([u(b.length),b,Buffer.alloc((-b.length)&3)])}
 if(s==='f32'){const b=Buffer.alloc(4);b.writeFloatLE(.5);return b}return u(s==='i32'?1:0)
};return{bytes:Buffer.concat([Buffer.alloc(32),...shape[type].map(([name,s])=>scalar(s,name))]),source:'WH2-pattern:'+type}}
const controllers=Object.fromEntries(['WAdvSystem','CGCtrl'].map(t=>[t,object(t)])),tables=['BustupMasterTable','SceneMasterTable','MovieMasterTable'].map(type=>({...object(type),type}))
const decoded=decodeWadvControllers(controllers,tables)
assert.equal(decoded.profile,'compact')
assert.deepEqual(decoded.schemas.BustupMasterTable,schemas.BustupMasterTable)
assert.equal(decoded.tableData[0].type,1)
assert.equal(decoded.tableData[0].head_mes[0],'head_mes')
assert.equal(decoded.controllers.WAdvSystem.messageSpeed,.5)
assert.throws(()=>decodeWadvControllers(controllers,[{...tables[0],bytes:tables[0].bytes.subarray(0,-4)}]),/layout unsupported.*WH2-pattern:BustupMasterTable/)
assert.throws(()=>decodeWadvControllers(controllers,[tables[0],{...object('BustupMasterTable',WADV_SCHEMA_PROFILES.compact),type:'BustupMasterTable'}]),/table layout unsupported/,'one table type must use one consistent native layout across all its objects')
console.log('PASS independent WAdv controller/table versions, native field retention and truncated-table rejection')
