import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import * as ws2 from '../../web/library/gal/adapters/advhd-ws2-decode.mjs'
import { SCRIPT_DECODERS, ensureContainers, containerReport } from '../../web/library/gal/containers.mjs'
import { normalizeGalConfig } from '../../web/library/gal/config.mjs'
import { resolveLayout } from '../tag-scripts/gal-layout/main.js'
import { arcBuild, ws2Encode } from './make-advhd-fixture.mjs'
const special = new RegExp(resolveLayout('advhd', {}, []).config.views[0].match)
assert.ok(['03-04_H1','04-02_H2','HM_e008_H'].every(name=>special.test(name)))
assert.ok(!special.test('HM_e001'))
const hello=Buffer.from([0x82,0xb1,0x82,0xf1,0x82,0xc9,0x82,0xbf,0x82,0xcd]), str=s=>Buffer.concat([Buffer.from(s),Buffer.from([0])]), rol=b=>Buffer.from(b.map(x=>(x<<2|x>>6)&255))
const legacyPlain=Buffer.concat([Buffer.from([0x14]),Buffer.alloc(4),str('charNRS'),hello,Buffer.from([0,0,0xff]),Buffer.alloc(8)])
const raw=rol(legacyPlain), decoder=SCRIPT_DECODERS['advhd-ws2']
const decoded=JSON.parse(decoder.decode(raw,{arc:'Rio1',name:'01_H'}))
assert.equal(decoded.ins.find(i=>i[1]==='DisplayMessage')?.[2][2],'こんにちは')
assert.equal(decoded.encoding,'shift_jis');assert.equal(decoded.truncated,undefined)
const unicode=ws2Encode([['DisplayMessage',[0,'charNRS','こんにちは',0]],['FileEnd',[]]])
const modern=JSON.parse(decoder.decode(unicode,{arc:'Rio1',name:'modern'}));assert.equal(modern.encoding,'utf-16le');assert.equal(modern.ins[0][2][2],'こんにちは')
const badTail=Buffer.concat([ws2.ror2(unicode),Buffer.alloc(20)])
assert.throws(()=>ws2.decodeWs2Auto(badTail),/完整|结束|encoding|tail/)
assert.ok(ws2.decodeWs2Auto(badTail,{encoding:'utf-16le',tolerant:true}).truncated)
assert.equal(ws2.decodeWs2Auto(Buffer.concat([Buffer.from([255]),Buffer.alloc(8)])).length,1,'no-string helper is safe in either encoding')
assert.throws(()=>ws2.decodeWs2Auto(legacyPlain,{encoding:'not-a-codec'}),/encoding|编码|label/)
const gbkPlain=Buffer.concat([Buffer.from([0x14]),Buffer.alloc(4),str('charCN'),Buffer.from([0xc4,0xe3,0xba,0xc3,0,0,0xff]),Buffer.alloc(8)])
assert.equal(ws2.decodeWs2Auto(gbkPlain,{encoding:'gbk'})[0].args[2],'你好')
// Infer the GAME encoding from its native layer-order anchor, even when the
// target story contains an unknown opcode. Preserve its explicit truncation.
const anchor=rol(Buffer.concat([Buffer.from([0x3f,3]),str('bg01'),str('ev01'),str('st01'),Buffer.from([255]),Buffer.alloc(8)]))
const unknown=Buffer.concat([legacyPlain.subarray(0,-9),Buffer.from([0x03]),Buffer.alloc(8)])
const root=await mkdtemp(path.join(os.tmpdir(),'gal-ws2-encoding-'));await mkdir(path.join(root,'game'))
await writeFile(path.join(root,'game/Rio.arc'),arcBuild([{name:'LAYER_ORDER.ws2',data:anchor}]))
await writeFile(path.join(root,'game/Rio1.arc'),arcBuild([{name:'01_H.ws2',data:raw},{name:'unknown.ws2',data:rol(unknown)}]))
const config=normalizeGalConfig({containers:{enabled:true,dir:'arc',scan:['game'],scriptDecoder:'advhd-ws2',scriptExt:'advhd',mode:'hybrid',rules:[{match:'\\.arc$'}]}})
await ensureContainers({mediaDir:root,config});const before=JSON.parse(await readFile(path.join(root,'arc/script/Rio1/01_H.advhd'),'utf8')),partial=JSON.parse(await readFile(path.join(root,'arc/script/Rio1/unknown.advhd'),'utf8'));assert.equal(before.encoding,'shift_jis');assert.equal(before.ins[0][2][2],'こんにちは');assert.match(partial.truncated,/0x3/)
assert.equal(containerReport(root).arcs['game/Rio1.arc'].truncatedScripts,1)
// A per-game override must invalidate exports without rewriting the archive.
const changed={...config,encoding:'gbk'};await ensureContainers({mediaDir:root,config:changed});assert.equal(JSON.parse(await readFile(path.join(root,'arc/script/Rio1/01_H.advhd'),'utf8')).encoding,'gbk')
await ensureContainers({mediaDir:root,config});assert.equal(JSON.parse(await readFile(path.join(root,'arc/script/Rio1/01_H.advhd'),'utf8')).encoding,'shift_jis')
console.log('PASS ANSI/UTF-16 WS2 auto framing, Japanese/GBK game override, native game anchor, unsupported-op diagnostics and encoding cache invalidation:',root)
