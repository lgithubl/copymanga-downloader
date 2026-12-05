import assert from 'node:assert/strict'
import {mkdtemp,readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {normalizeGalConfig,cleanGalConfigRaw} from '../../web/library/gal/config.mjs'
import {ensureContainers,virtualIndex} from '../../web/library/gal/containers.mjs'
import {createGalHandler} from '../../web/library/types/gal.mjs'
import {generateTags} from '../tag-scripts/gal-layout/main.js'

// Replay the user's two overrides, including the unrelated Artemis mode on Honey.
const options={overrides:[
 {path:'*honey*',config:{compatibility:{artemis:'imel-lua-v1'}}},
 {path:'*naderevo*',config:{compatibility:{artemis:'imel-text-v1'}}},
 {path:'*h3*',config:{compatibility:{artemis:'imel-lua-v1'}}},
]},before=JSON.stringify(options)
for(const format of ['noncolor','imel']){
 const raw={game:{id:'noncolor::honeyhoneyhoney'},containers:{enabled:true,format,scriptDecoder:'noncolor-script'},compatibility:{artemis:'imel-lua-v1'},adapterOptions:{'artemis::ast':{_imel:'imel-lua-v1'}}}
 const cfg=normalizeGalConfig(raw)
 assert.equal(cfg.containers.format,'noncolor','Artemis compatibility must not change a NonColor container')
 assert.equal(cfg.adapterOptions['artemis::ast']?._imel,undefined)
 assert.ok(cfg.warnings.some(w=>w.field==='compatibility.artemis'))
}
const stored=cleanGalConfigRaw({containers:{enabled:true,format:'imel',scriptDecoder:'artemis-ast'},compatibility:{artemis:'imel-text-v1'},adapterOptions:{'artemis::ast':{_imel:'imel-lua-v1'}}})
assert.equal(stored.adapterOptions?.['artemis::ast']?._imel,undefined,'Do not persist derived mode flags')
assert.equal(normalizeGalConfig(stored).adapterOptions['artemis::ast']._imel,'imel-text-v1')
const work=await mkdtemp(path.join(os.tmpdir(),'gal-compatibility-')),
 h=createGalHandler({dataDir:work,safeSegment:String,pathExists:async p=>existsSync(p),getConfig:()=>({})})
for(const [game,adapter,id,source,count,format,profile]of[
 ['h3','artemis::ast','artemis::h3','.cache/gal-jitaku-next-20261205/fixture/h3',302,'imel','imel-lua-v1'],
 ['honey','noncolor::script','noncolor::honeyhoneyhoney','.cache/gal-jitaku-two-20261205/final-fixture/honey',37,'noncolor',null],
 ['naderevo','artemis::ast','artemis::naderevo','.cache/gal-jitaku-next-20261205/fixture/naderevo',203,'imel','imel-text-v1'],
]){
 const root=path.resolve(source),item=(await h.importFromSource({sourcePath:root,options:{adapters:[adapter],config:{game:{id,title:game}}}})).items[0]
 for(let pass=0;pass<2;pass++){
  const current=await h.internals.readItem(item.itemId),r=await generateTags({item:current,script:{version:'test',options}})
  await h.patchItemMetadata(item.itemId,r.itemPatch)
  const saved=JSON.parse(await readFile(h.internals.metaPath(item.itemId),'utf8')),cfg=normalizeGalConfig(saved.config)
  assert.equal(cfg.containers.format,format,game)
  assert.equal(cfg.adapterOptions['artemis::ast']?._imel,profile||undefined)
  assert.equal(saved.config.adapterOptions?.['artemis::ast']?._imel,undefined)
  const report=await ensureContainers({mediaDir:root,config:cfg});assert.equal(report.arcs.native.error,undefined,game+': '+JSON.stringify(report))
  assert.equal(report.arcs.native.scripts,count)
  if(profile){
   const stale={...cfg,adapterOptions:{...cfg.adapterOptions,'artemis::ast':{...cfg.adapterOptions['artemis::ast'],_imel:profile==='imel-text-v1'?'imel-lua-v1':'imel-text-v1'}}}
   const publicReport=await ensureContainers({mediaDir:root,config:stale})
   assert.equal(publicReport.arcs.native.error,undefined,'Public per-game profile must win over stale private flag')
   assert.equal((await virtualIndex({mediaDir:root,config:stale})).context.profile,profile)
  }
  const reader=await h.getReaderContent(item.itemId,'main')
  assert.ok(reader.node.items.length,game+' must open after saved layout')
 }
}
assert.equal(JSON.stringify(options),before,'Shared override objects must stay unchanged')
console.log('PASS cross-family mode isolation and saved/reloaded Honey/Naderevo/Hx3 layouts:',work)
