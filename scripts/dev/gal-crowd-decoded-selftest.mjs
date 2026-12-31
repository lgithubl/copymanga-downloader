// Regression over previously exported decoded contexts. Does not open original archives, EXEs or drivers.
// GAL_CROWD_DECODED=<collector 5.02 extracted directory>
import assert from 'node:assert/strict'
import{readFileSync,writeFileSync}from'node:fs'
import path from'node:path'
import{parse}from'../../web/library/gal/adapters/crowd-sce.mjs'
import{crowdSceneEntries}from'../../web/library/gal/crowd-scenes.mjs'
import{materializeCrowdRead}from'../../web/static/gal-crowd-read.js'
const root=process.env.GAL_CROWD_DECODED
if(!root){console.log('SKIP set GAL_CROWD_DECODED to existing decoded collection');process.exit(0)}
const rows=readFileSync(path.join(root,'games.tsv'),'utf8').trim().split('\n').slice(1).map(l=>l.split('\t')),report=[]
let games=0,scripts=0,continued=0
for(const[gid,game]of rows){
 const base=path.join(root,gid),rep=JSON.parse(readFileSync(path.join(base,'__anim_status/index.json'))),hit=rep.contexts.filter(c=>c.name).sort((a,b)=>b.mtime-a.mtime)[0]
 if(!hit){report.push({gid,game,status:'missing-existing-cache'});continue}
 const ctx=JSON.parse(readFileSync(path.join(base,hit.name))),options=rep.metadata[0]?.config?.adapterOptions?.['crowd::sce']||{}
 const entries=crowdSceneEntries(ctx,options);Object.assign(ctx,entries);ctx.opts=options
 const selected=entries.scripts
 for(const s of selected){
  const result=parse(JSON.stringify(s.data),ctx,{options});assert.ok(!result.stats.incomplete?.length,`${gid}/${s.name}: ${JSON.stringify(result.stats.incomplete)}`)
  assert.ok(result.steps.length,`${gid}/${s.name}: no steps`);scripts++
 }
 if(gid==='g05')assert.equal(entries.scenes.filter(s=>!s.empty).length,35)
 if(gid==='g41')assert.equal(entries.scenes.filter(s=>!s.empty).length,87)
 if(['g28','g33','g43'].includes(gid)){
  const id=gid==='g28'?'mem02':gid==='g33'?'mem09':'030-010',s=selected.find(s=>s.data.id===id)
  const original=parse(JSON.stringify(s.data),ctx,{options:{...options,maxChoiceStates:1}})
  assert.ok(original.nativeRead,'force selected-path continuation in original problematic scene')
  let live=original,choices={},visits=0
  for(;visits<32&&!live.stats.complete;visits++){
   const c=live.steps.flatMap(s=>s.commands).filter(c=>c.op==='choice').at(-1);assert.ok(c)
   choices[c.id]=c.options.at(-1).value;live=materializeCrowdRead(original,choices)
   assert.ok(!live.stats.incomplete?.length,`${gid}: selected route budget`)
  }
  assert.ok(live.stats.complete,`${gid}: last available native choices must reach an original ending/next chapter`)
  assert.deepEqual(materializeCrowdRead(original,JSON.parse(JSON.stringify(choices))).steps,live.steps,'restore original native variables')
  continued++;console.log('PASS original native route',gid,id,'decisions',visits,'dialogue',live.stats.messages)
 }
 games++;report.push({gid,game,status:'decoded-parser-pass',scripts:selected.length,visibleStory:entries.scenes.filter(s=>!s.empty).length})
}
if(process.env.GAL_CROWD_REPORT)writeFileSync(process.env.GAL_CROWD_REPORT,JSON.stringify(report,null,2))
console.log(`PASS ${games} decoded contexts / ${scripts} scene entries / ${continued} native counter-menu exit routes; ${rows.length-games} contexts unavailable (not claimed supported)`)
