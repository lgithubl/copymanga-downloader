import assert from'node:assert/strict'
import fs from'node:fs/promises'
import os from'node:os'
import path from'node:path'
import{buildPf8,astOf}from'./make-artemis-fixture.mjs'
import{readPf8Index,pf8Decrypt}from'../../web/library/gal/pf8.mjs'
import{ensureContainers,virtualEntry}from'../../web/library/gal/containers.mjs'
import{normalizeGalConfig}from'../../web/library/gal/config.mjs'
const work=await fs.mkdtemp(path.join(os.tmpdir(),'artemis-pf6-'))
const image=Buffer.from('original legacy resource'),legacy=buildPf8([{name:'image/bg/legacy.png',data:image}],{encrypt:false});legacy[2]=0x36
await fs.writeFile(work+'/game.pfs.010',legacy)
const idx=await readPf8Index(work+'/game.pfs.010')
assert.equal(idx.key,null)
assert.deepEqual(pf8Decrypt(legacy.subarray(idx.entries[0].offset),idx.key),image)
await fs.writeFile(work+'/game.pfs',buildPf8([{name:'script/a.ast',data:Buffer.from(astOf([{text:{lines:['mixed archive']}}]))}]))
const config=normalizeGalConfig({scriptRoots:[{id:'story',dir:'arc/script'}],resourceRoots:['arc/res'],scriptExtensions:['ast'],containers:{enabled:true,format:'pf8',dir:'arc',flat:true,scan:['.'],scriptDecoder:'artemis-ast',scriptExt:'ast',rules:[{match:'\\.pfs(?:\\.\\d+)?$'}]}})
const report=await ensureContainers({mediaDir:work,config})
assert.ok(!Object.values(report.arcs).some(r=>r.error),JSON.stringify(report))
const e=await virtualEntry({mediaDir:work,config,rels:['arc/res/image/bg/legacy.png']})
assert.ok(e)
assert.deepEqual(await e.read(),image)
assert.match(await fs.readFile(work+'/arc/script/game/a.ast','utf8'),/mixed archive/)
console.log('PASS mixed encrypted pf8 scripts and independent unencrypted pf6 resources through container expansion and virtual reads')
