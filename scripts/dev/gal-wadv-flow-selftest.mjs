import assert from 'node:assert/strict'
import {parse,prepare} from '../../web/library/gal/adapters/wadv-table.mjs'
import {stateAt,initialState,applyCommand} from '../../web/static/gal-engine.js'
import {saveEntryPresentation,loadEntryPresentation,withEntryPresentation} from '../../web/static/gal-entry-presentation.js'
const table={message:['entry','unused','outro','ending'],f_label:['','','','finish'],
  f_bustup:['ev:test','','','ev'],f_bustup_face:['hurry','','','touch_crotch'],
  f_extra:['extraButton active:opening:finish','','',''],b_bg_effect:['','','feed_out',''],
  next_scene:['','','next','opening:entry']}
table.f_label[0]='entry'
const data={format:'wadv-context/1',stage:[1600,900],sourceTables:{opening:table},
  media:{},models:{m:{skel:'m.skel',atlas:'m.atlas',textureMap:{},animations:[{name:'hurry'},{name:'touch_crotch'}]}},
  prefabs:{ev:[[{model:'m',stage:[1600,900],place:{x:0,y:0,scale:1}}],[],[]]},
  scenes:[{id:'opening',script:'arc/script/opening.wadv'},
    {id:'touch',kind:'interaction',sourceId:'opening',row:0,slot:1,touchId:'test',script:'arc/script/interaction/touch.wadv'},
    {id:'next',script:'arc/script/next.wadv'}],
  touch:{test:{hip_mes:['one'],hip_count:[1],hip_scene:['opening:finish']}}}
const ctx=prepare({texts:{'arc/native.json':JSON.stringify(data)}})
const scene=parse(JSON.stringify({format:'wadv-table/1',id:'opening',table}),ctx,{scene:'finish'})
assert.equal(stateAt(scene,0).black,false,'native finish must not inherit an unreachable branch fade')
const jump=scene.steps.flatMap(s=>s.commands).find(c=>c.op==='goto')
assert.equal(jump.node,'s:opening.wadv::entry','native paths/labels must link to playable nodes')
assert.equal(jump.preservePresentation,true)
const state=initialState(),command={op:'spine',slot:'a',skel:'m.skel',anim:'touch_crotch',loop:false,restart:true}
applyCommand(state,command);const token=state.spines.a.restartToken
applyCommand(state,command);assert.notEqual(state.spines.a.restartToken,token,'repeated authored touch must restart')
state.bg={src:'chosen-branch.png'};state.black=false;state.vars.secret=42
saveEntryPresentation('game-a','s:next','version-a',state)
assert.equal(loadEntryPresentation('game-a','s:other','version-a'),null)
assert.equal(loadEntryPresentation('game-b','s:next','version-a'),null)
assert.equal(loadEntryPresentation('game-a','s:next','version-b'),null)
const presentation=loadEntryPresentation('game-a','s:next','version-a')
assert.ok(!presentation.vars,'native presentation must not copy choice/game variables')
const restored=withEntryPresentation({steps:[{commands:[{op:'fade',to:'black'},{op:'entryPresentation'}]}]},presentation)
assert.equal(stateAt(restored,0).black,false)
assert.equal(stateAt(restored,0).bg.src,'chosen-branch.png')
const single=parse(JSON.stringify({format:'wadv-table/1',id:'single',table:{message:['one'],select_message1:['continue'],select_destination1:['next']}}),ctx)
assert.equal(single.steps.flatMap(s=>s.commands).find(c=>c.op==='choice').autoSingle,true,'native single choices opt into automatic continuation')
console.log('PASS WAdv flow: reachable visual reconstruction, full label jumps and explicit repeated-animation tokens')
