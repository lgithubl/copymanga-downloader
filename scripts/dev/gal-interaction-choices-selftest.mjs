import assert from 'node:assert/strict'
import { interactionChoices } from '../../web/library/gal/interaction-choices.mjs'
import { activePath, stateAt } from '../../web/static/gal-engine.js'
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
assert.ok(activePath(bounded,{'inline-touch:bound:0':'a'}).some(i=>bounded.steps[i].commands.some(c=>c.op==='text'&&c.segments[0].text.includes('轮上限'))))
console.log('PASS inline interaction: opt-in config, native replies, counter reset, delayed native jump, continue and round limit')
