import assert from 'node:assert/strict'
import { interactionChoices } from '../../web/library/gal/interaction-choices.mjs'
import { activePath, stateAt, activeCommandsAt, visibleChoiceOptions, dropChoicesFrom } from '../../web/static/gal-engine.js'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'
import { parse, prepare } from '../../web/library/gal/adapters/wadv-table.mjs'

const config = normalizeGalConfigWithWarnings({player:{interactionMode:'choices',interactionRounds:3}})
assert.equal(config.config.player.interactionMode,'choices')
assert.equal(config.warnings.length,0)
assert.ok(normalizeGalConfigWithWarnings({player:{interactionMode:'invalid'}}).warnings.length)
const context={format:'wadv-context/1',stage:[1600,900],models:{},prefabs:{},media:{'voice/v1':'1.ogg','voice/v2':'2.ogg'},
  sourceTables:{opening:{message:['before','after'],f_label:['','later']}},recall:[],
  scenes:[{id:'opening',script:'arc/script/opening.wadv'},{id:'touch',kind:'interaction',sourceId:'opening',row:0,slot:1,touchId:'test',script:'arc/script/interaction/touch.wadv'}],
  touch:{test:{type:1,bust_mes:['one','two'],bust_voice:['v1','v2'],bust_count:[2],bust_scene:['opening:later'],hip_mes:['other']}}}
const ctx=prepare({texts:{'arc/native.json':JSON.stringify(context)}}),entry=context.scenes[1]
const input=JSON.stringify({...entry,format:'wadv-table/1'})
assert.ok(parse(input,ctx).interaction,'default keeps panel')
const scene=parse(input,ctx,{config:config.config})
assert.equal(scene.interaction,undefined)
const key='inline-touch:touch',choices={[key+':0']:'bust',[key+':1']:'bust'}
const path=activePath(scene,choices),end=stateAt(scene,scene.steps.length-1,choices)
assert.equal(end.vars['wadv-touch:touch:bust'],2)
assert.equal(end.vars[key+':active'],0)
assert.ok(path.some(i=>scene.steps[i].commands.some(c=>c.op==='goto'&&c.node==='s:opening.wadv::later')))
assert.ok(!path.some(i=>scene.steps[i].commands.some(c=>c.id===key+':2')))
const reset=stateAt(scene,scene.steps.length-1,{[key+':0']:'bust',[key+':1']:'hip'})
assert.equal(reset.vars['wadv-touch:touch:bust'],0,'native different-part reset')
const story=parse(JSON.stringify({format:'wadv-table/1',id:'opening',table:context.sourceTables.opening}),ctx,{config:config.config})
assert.ok(story.steps.some(s=>s.commands.some(c=>c.op==='choice')))
assert.ok(!story.steps.some(s=>s.commands.some(c=>c.op==='interaction')))
const continued=stateAt(scene,scene.steps.length-1,{[key+':0']:'continue'})
assert.equal(continued.vars['wadv-touch:touch:bust'],0)
assert.equal(continued.vars[key+':active'],0)
const bounded={steps:interactionChoices({id:'bound',initial:[],areas:[{id:'a',title:'A',commands:[{op:'text',segments:[{text:'reply'}]}]}],rounds:1})}
assert.ok(activePath(bounded,{'inline-touch:bound:0':'a'}).some(i=>bounded.steps[i].commands.some(c=>c.id==='inline-touch:bound:limit'&&c.autoPick==='random')),'hard limit leaves through a noninteractive automatic exit')
console.log('PASS inline interaction: opt-in config, native replies, counter reset, delayed native jump, continue and round limit')

// Native readiness + saved random quota: two native triggers, then three extra.
const delayedConfig={player:{interactionMode:'choices',interactionRounds:12,interactionExtraTriggers:[2,4]}}
assert.deepEqual(normalizeGalConfigWithWarnings(delayedConfig).config.player.interactionExtraTriggers,[2,4])
assert.deepEqual(normalizeGalConfigWithWarnings({player:{interactionExtraTriggers:[150,-1]}}).config.player.interactionExtraTriggers,[0,128])
assert.ok(normalizeGalConfigWithWarnings({player:{interactionExtraTriggers:[true,3]}}).warnings.length)
const delayed=parse(input,ctx,{config:delayedConfig}),saved={[key+':quota']:'3'}
const nativeReadyIndex=delayed.steps.findIndex(s=>s.commands.some(c=>c.id===key+':2'))
const first=delayed.steps.find(s=>s.commands.some(c=>c.id===key+':0')).commands.find(c=>c.op==='choice')
assert.ok(!visibleChoiceOptions(first,stateAt(delayed,0,saved).vars).some(o=>o.value==='continue'),'no premature bypass')
for(let i=0;i<5;i++)saved[key+':'+i]='bust'
const spoken=[];let nativeJumps=[]
for(const i of activePath(delayed,saved))for(const c of activeCommandsAt(delayed,i,saved)){
 if(c.op==='text'&&!c.segments[0].text.includes('上限'))spoken.push(c.segments[0].text)
 if(c.op==='goto')nativeJumps.push({i,node:c.node})
}
assert.deepEqual(spoken,['one','two','one','two','one'],'extra stage cycles existing authored replies')
assert.equal(nativeJumps.length,1)
assert.equal(nativeJumps[0].node,'s:opening.wadv::later')
assert.ok(nativeJumps[0].i>nativeReadyIndex)
const done=stateAt(delayed,delayed.steps.length-1,saved)
assert.equal(done.vars[key+':extra'],3)
assert.equal(done.vars['wadv-touch:touch:bust'],2,'extra replay freezes native counters')
assert.equal(done.vars[key+':active'],0)
const beforeExtra={...saved};delete beforeExtra[key+':2'];delete beforeExtra[key+':3'];delete beforeExtra[key+':4']
assert.equal(stateAt(delayed,nativeReadyIndex-1,beforeExtra).vars[key+':extra'],0,'threshold trigger excluded from extra quota')
const switched={...saved,[key+':2']:'hip',[key+':3']:'hip',[key+':4']:'bust'}
assert.equal(stateAt(delayed,delayed.steps.length-1,switched).vars[key+':pending'],done.vars[key+':pending'],'first destination stays latched')
const resetHistory=dropChoicesFrom(saved,nativeReadyIndex,delayed)
assert.equal(resetHistory[key+':quota'],'3','reselect preserves random quota')
assert.equal(resetHistory[key+':0'],'bust','reselect retains earlier rounds')
assert.equal(resetHistory[key+':2'],undefined)
const boundedDelay=parse(input,ctx,{config:{player:{interactionMode:'choices',interactionRounds:1,interactionExtraTriggers:[2,4]}}})
const boundSaved={[key+':quota']:'3',[key+':0']:'bust',[key+':limit']:'continue'}
assert.ok(activePath(boundedDelay,boundSaved).some(i=>activeCommandsAt(boundedDelay,i,boundSaved).some(c=>c.op==='goto'&&c.node==='s:opening.wadv::row-1')),'hard cap exits without native readiness')
console.log('PASS delayed interaction: inclusive range, saved quota, exact extra count, authored replay, route latch, history and hard-cap exit')

const immediate=parse(input,ctx,{config:{player:{interactionMode:'choices',interactionRounds:8,interactionExtraTriggers:[0,0]}}})
const immediateSaved={[key+':0']:'bust',[key+':1']:'bust'}
assert.equal(stateAt(immediate,immediate.steps.length-1,immediateSaved).vars[key+':extra'],0)
assert.equal(stateAt(immediate,immediate.steps.length-1,immediateSaved).vars[key+':active'],0)
const cappedReady=parse(input,ctx,{config:{player:{interactionMode:'choices',interactionRounds:3,interactionExtraTriggers:[5,5]}}})
const cappedSaved={[key+':0']:'bust',[key+':1']:'bust',[key+':2']:'bust',[key+':limit']:'continue'}
assert.ok(activePath(cappedReady,cappedSaved).some(i=>activeCommandsAt(cappedReady,i,cappedSaved).some(c=>c.op==='goto'&&c.node==='s:opening.wadv::later')))
const alreadyReady={steps:interactionChoices({id:'ready',initial:[],rounds:4,extraTriggers:[2,2],areas:[
 {id:'a',title:'A',commands:[{op:'text',segments:[{text:'reply'}]}]},
 {id:'finish',title:'Finish',commands:[{op:'interactionNavigate',node:'finish-node'}]},
]})}
const readySaved={'inline-touch:ready:0':'a','inline-touch:ready:1':'a'}
const readyDone=stateAt(alreadyReady,alreadyReady.steps.length-1,readySaved)
assert.equal(readyDone.vars['inline-touch:ready:extra'],2)
assert.equal(readyDone.vars['inline-touch:ready:active'],0)
console.log('PASS delayed boundary cases: zero extra, hard cap uses latched route, native finish already available')
