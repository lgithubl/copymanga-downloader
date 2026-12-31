// Plain bytecode format regressions; no executable, resource or cipher fixtures.
import assert from 'node:assert/strict'
import { decodeSce, crowdInferTable, crowdStringCoverage } from '../../web/library/gal/crowd-assets.mjs'
import { crowdStoryMatch } from '../../web/static/gal-crowd-labels.js'

const BASE = {Label:10,Goto:11,Gosub:12,Return:13,FlagSet:30,FlagRand:38,CgFull:99,MapLoad:100,OsawariLoad:101,Wait:102,StackCommand:182,StackCommandSingle:183,StackCommandLoopCount:185,TextSet:220,TextEnd:221,VideoEnd:3}
const u32 = v => {const b=Buffer.alloc(4);b.writeUInt32LE(v>>>0);return b}
const u8 = v => Buffer.from([v])
function fixture(table, {valueTypeBase=0x40,opaqueLabels=false,stackLayout,widePool=false}={}) {
  const pool=['model.psb','background','expression','dialogue','cover'],parts=[],labels={};let at=8
  if(widePool)pool[3]='中文对白と台詞'
  const put=b=>{parts.push(b);at+=b.length}
  const val=v=>Buffer.concat([u8(valueTypeBase+3),u32(v)])
  const label=name=>{labels[name]=at;put(Buffer.concat([u8(table.Label),Buffer.from(name+'\0')]))}
  label('Mem01')
  put(Buffer.concat([u8(table.FlagSet),u8(valueTypeBase),Buffer.from([0,0]),val(4)]))
  put(Buffer.concat([u8(table.CgFull),u32(4)]))
  put(Buffer.concat([u8(table.OsawariLoad),u32(0),u32(1),u32(2)]))
  put(Buffer.concat([u8(table.Wait),u32(12)]))
  if(stackLayout){
    pool.push('stack-only-expression')
    const union=stackLayout==='union',subBase=table.StackCommandLoopCount+1
    put(Buffer.concat([u8(table.StackCommandSingle),val(1),val(0),u8(subBase+(union?3:2)),val(1),u32(5),u32(0),val(10),u8(subBase+(union?7:6)),u8(valueTypeBase),Buffer.from([3,0]),val(5),u8(subBase+(union?9:8)),Buffer.from([0,0])]))
  }
  put(Buffer.concat([u8(table.TextSet-1),u32(3),u32(0)]))
  put(u8(table.VideoEnd))
  label('End')
  put(u8(table.Return))
  const codeEnd=at
  const names=opaqueLabels?Buffer.from([8,106,241,2,24,106,241,2,8,0,0,0]):Buffer.concat(Object.entries(labels).map(([n,a])=>Buffer.concat([Buffer.from(n+'\0'),u32(a)])))
  return {plain:Buffer.concat([u32(codeEnd),u32(codeEnd+names.length),...parts,names,Buffer.from(pool.join('\0')+'\0\0',widePool?'utf16le':'utf8')]),labels}
}

for(const valueTypeBase of [0x40,0x3f])for(const opaqueLabels of [false,true]) {
  const f=fixture(BASE,{valueTypeBase,opaqueLabels}),r=decodeSce(f.plain,BASE,{valueTypeBase})
  assert.deepEqual(r.labels,f.labels)
  assert.deepEqual(r.ops.find(o=>o[1]==='FlagSet')[2],[['v','S',0],4])
  assert.deepEqual(r.ops.find(o=>o[1]==='OsawariLoad')[2],[0,1,2])
  assert.equal(crowdStringCoverage(r).unreferenced,0)
  assert.equal(r.labelFormat,opaqueLabels?'inline':undefined)
}
console.log('PASS modern/early value tags and named/opaque label tables; OsawariLoad consumes three indexed strings')

for(const stackLayout of ['classic','union']){
  const f=fixture(BASE,{stackLayout}),r=decodeSce(f.plain,BASE,{stackLayout})
  assert.equal(crowdStringCoverage(r).unreferenced,0)
  assert.equal(r.ops.find(o=>o[1]==='Stack')[2][1][0][1],stackLayout==='union'?'CEUEMT':'EMT')
  assert.equal(r.ops.find(o=>o[1]==='Stack')[2][1][1][1],'FlagSet')
}
assert.equal(crowdStoryMatch('scene_2-03')[1],'2')
assert.equal(crowdStoryMatch('TouchSetPos03'),null)
console.log('PASS Stack union insertion, string coverage, and scene_N-NN catalog labels')
{
  const f=fixture(BASE,{widePool:true}),p=decodeSce(f.plain,BASE)
  assert.equal(p.textEncoding,'utf-16le');assert.equal(p.strings[3],'中文对白と台詞');assert.equal(p.strings.length,5)
  assert.equal(crowdStringCoverage(p).unreferenced,0)
  const matched=crowdInferTable(f.plain,[{id:'unicode-pool',table:BASE}],{rounds:0})
  assert.deepEqual(matched.program.strings,p.strings)
  console.log('PASS UTF-16 dialogue/resource pool retains all indices and text while labels stay narrow')
}

const actual=Object.fromEntries(Object.entries(BASE).filter(([k])=>k!=='MapLoad').map(([k,n])=>[k,n>=101?n-1:n]))
const f=fixture(actual)
assert.throws(()=>decodeSce(f.plain,BASE))
const recovered=crowdInferTable(f.plain,[{id:'before-command-removal',table:BASE}],{budgetMs:4000})
for(const k of ['OsawariLoad','Wait','TextSet'])assert.equal(recovered.table[k],actual[k],k)
assert.equal(recovered.table.MapLoad,undefined,'removed enum entry must not collide with the shifted command')
assert.equal(crowdStringCoverage(recovered.program).unreferenced,0)
assert.deepEqual(recovered.program.ops,decodeSce(f.plain,actual).ops,'incremental retry must not duplicate the previous instruction')
console.log('PASS command removal and retry preserve a complete, structurally validated program')

const bad=fixture(BASE),corrupt=Buffer.from(bad.plain),load=decodeSce(bad.plain,BASE).ops.find(o=>o[1]==='OsawariLoad')[0]
corrupt.writeUInt32LE(0xffffffff,load+1)
assert.throws(()=>decodeSce(corrupt,BASE),new RegExp('outside pool @'+(load+1)))
const badLabel=Buffer.from(bad.plain),labelTable=badLabel.readUInt32LE(0)
badLabel.writeUInt32LE(9,labelTable+Buffer.byteLength('Mem01\0'))
assert.throws(()=>decodeSce(badLabel,BASE),/label target|differs from header/)
console.log('PASS invalid string and label offsets fail with source locations')
