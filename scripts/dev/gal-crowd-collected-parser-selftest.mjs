// Original collector scenarios -> layout -> native index -> every scene payload.
// Resource bodies were not collected, so this does not claim visual/audio verification.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, mkdtemp, readdir } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { generateTags, crowdLayoutEngine } from '../tag-scripts/gal-layout/main.js'
import { indexCrowd } from '../../web/library/gal/crowd-native.mjs'
import { galAdapter } from '../../web/library/gal/adapters/index.mjs'

const collection=process.env.GAL_CROWD_PARSER_COLLECTION
if(!collection){console.log('SKIP set GAL_CROWD_PARSER_COLLECTION to collector 5.05 output');process.exit(0)}
const rows=(await readFile(path.join(collection,'games.tsv'),'utf8')).trim().split('\n').slice(1).map(l=>l.split('\t'))
const profiles=JSON.parse(await readFile(new URL('../../web/library/gal/crowd-profiles.json',import.meta.url),'utf8'))
const fixture=await mkdtemp(path.join(os.tmpdir(),'crowd-parser-collected-')),adapter=galAdapter('crowd::sce'),report=[]
let games=0,scenes=0,messages=0
for(const[gid,title]of rows){
  const base=path.join(collection,gid),doc=JSON.parse(await readFile(path.join(base,'__anim_parser/index.json'),'utf8'))
  const source=doc.files.find(f=>/_sce\.dat$/i.test(f.source));if(!source)continue
  const sce=await readFile(path.join(base,source.name)),plain=crowdLayoutEngine.crowdDecrypt(sce)
  let known
  try{known=crowdLayoutEngine.crowdInferTable(plain,profiles,{rounds:0})}catch(error){report.push({gid,title,status:'parser-unsupported',error:error.message});continue}
  const root=path.join(fixture,gid)
  for(const f of doc.files){
    const raw=await readFile(path.join(base,f.name));assert.equal(createHash('sha256').update(raw).digest('hex'),f.sha256)
    const dest=path.join(root,f.source);assert.ok(dest.startsWith(root+path.sep));await mkdir(path.dirname(dest),{recursive:true});await writeFile(dest,raw)
  }
  const output=await generateTags({item:{itemId:gid,title,adapters:['crowd::sce'],source:{path:root},config:{game:{id:'crowd::fixture-'+gid,title}}},script:{id:'gal-layout',version:'2.118.0',options:{}}})
  const config=output.itemPatch?.gal?.config;assert.ok(config?.adapterOptions?.['crowd::sce']?.opcodes?.table,gid+' layout must produce a table')
  const opts=config.adapterOptions['crowd::sce'],scripts=[],media={}
  const ctx=await indexCrowd({root,cfg:{...config.containers,nativeOptions:opts},names:doc.files.map(f=>f.source.replaceAll('\\','/')),scripts,media,add(){throw Error('Uncollected resource body unexpectedly requested')}})
  assert.ok(scripts.length,gid+' must produce native scene descriptors')
  assert.deepEqual(ctx.program.ops,known.program.ops,gid+' layout and native parser agree')
  const prepared=adapter.prepare({texts:{[opts.dir+'/native.json']:JSON.stringify(ctx)},options:opts}),failures=[]
  let count=0
  for(const s of scripts){
    const result=adapter.parse(JSON.stringify(s.data),prepared,{options:opts})
    if(result.stats.incomplete?.length)failures.push({scene:s.name,errors:result.stats.incomplete})
    assert.ok(result.steps.length,gid+'/'+s.name+' must produce a scene payload')
    count+=result.stats.messages||0;scenes++
  }
  games++;messages+=count
  report.push({gid,title,status:failures.length?'scene-incomplete':'parser-and-scenes-pass',scripts:scripts.length,messages:count,failures})
  console.log(gid,'scenes',scripts.length,'messages',count,'incomplete',failures.length)
}
if(process.env.GAL_CROWD_PARSER_REPORT)await writeFile(process.env.GAL_CROWD_PARSER_REPORT,JSON.stringify({fixture,games,scenes,messages,report},null,2))
const expected=Number(process.env.GAL_CROWD_EXPECT_SUPPORTED||0)
assert.ok(games>=expected,`only ${games} parser-supported directories; expected at least ${expected}`)
assert.equal(report.filter(r=>r.status==='scene-incomplete').length,0,'scene execution failures (see report)')
console.log(`PASS ${games}/${rows.length} original directories, ${scenes} scene payloads, ${messages} dialogue commands; fixtures retained: ${fixture}`)
