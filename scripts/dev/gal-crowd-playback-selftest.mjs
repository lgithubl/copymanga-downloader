// Playback-only regression: already decoded programs, no archives, executable scanning or cryptographic work.
import assert from 'node:assert/strict'
import {materializeCrowdRead} from '../../web/static/gal-crowd-read.js'
import {parse} from '../../web/library/gal/adapters/crowd-sce.mjs'
import {activePath,stateAt,initialState,condMet,applyCommand} from '../../web/static/gal-engine.js'
const ops=[['Label',['Mem01']],['Text',[0]],['Label',['Menu']],['Select',[[1,1],[2,2]]],['SelectDefault',[1]],['Text',[3]],['Goto',[3]],['SelectDefault',[2]],['Text',[4]],['VideoEnd',[]]].map(([n,a],i)=>[i+1,n,a])
const ctx={format:'crowd-context/1',program:{ops,labels:{Mem01:1,Menu:3},strings:['opening','again','finish','repeat','ending']},media:{}}
const origin=parse(JSON.stringify({format:'crowd-scene/1',id:'loop',start:'Mem01',mode:'replay',number:1}),ctx)
let r=origin
for(const pick of [1,1,2]){const c=r.steps.flatMap(s=>s.commands).filter(c=>c.op==='choice').at(-1);const selected={...(r.testChoices||{}),[c.id]:pick};r=materializeCrowdRead(origin,selected);r.testChoices=selected}
assert.ok(r.steps.length<100,'a repeating native menu must be represented by a bounded graph')
const menus=r.steps.flatMap(s=>s.commands.filter(c=>c.op==='choice'))
assert.ok(menus.length>=3,'menu can be revisited')
const choices=Object.fromEntries(menus.map((c,i)=>[c.id,i<2?1:2]))
const state=initialState(),played=[]
for(const step of r.steps)for(const c of step.commands){if(condMet(c.when,state.vars)&&c.op==='text')played.push(c.segments.map(s=>s.text).join(''));applyCommand(state,c,choices)}
assert.ok(played.includes('ending'),'exit remains reachable after repeating the menu')
assert.equal(played.filter(x=>x==='repeat').length,2,'each menu visit retains its own choice')
assert.equal(r.stats.incomplete?.length||0,0)
console.log('PASS decoded CROWD repeating choice, separate decisions, native exit and bounded output')
const{crowdPlaybackFixture}=await import('./gal-crowd-playback-fixture.mjs')
const{crowdSceneEntries}=await import('../../web/library/gal/crowd-scenes.mjs')
const descriptor=JSON.stringify({format:'crowd-scene/1',id:'counter',start:'Mem01',mode:'replay',number:1})
const live=parse(descriptor,crowdPlaybackFixture(),{options:{maxChoiceStates:1,emoteSeed:'must-not-leak',opcodes:{table:{private:'must-not-leak'}}}})
assert.equal(live.nativeRead?.format,'crowd-read/1')
assert.ok(!JSON.stringify(live).includes('must-not-leak'))
let selected={},expanded=live
for(const [pick,text]of [[1,'repeated once'],[1,'repeated twice'],[2,'ending']]){
 const c=expanded.steps.flatMap(s=>s.commands).filter(c=>c.op==='choice').at(-1);selected[c.id]=pick
 expanded=materializeCrowdRead(live,selected)
 assert.ok(expanded.steps.some(s=>s.commands.some(c=>c.op==='text'&&c.segments[0].text===text)),text)
}
assert.equal(expanded.stats.complete,true)
const restored=materializeCrowdRead(live,JSON.parse(JSON.stringify(selected)))
assert.deepEqual(restored.steps,expanded.steps,'saved choices recreate counters and presentation')
const reselected=materializeCrowdRead(live,{[Object.keys(selected)[0]]:2})
assert.ok(!reselected.steps.some(s=>s.commands.some(c=>c.op==='text'&&c.segments[0].text==='repeated once')))
const entries=crowdSceneEntries({program:{labels:{'04-010':1,'60-001-010':3,ResetSelect:5},strings:[],ops:[[1,'Label',['04-010']],[2,'Text',[0]],[3,'Label',['60-001-010']],[4,'Text',[0]],[5,'Label',['ResetSelect']],[6,'Return',[]]]},media:{}})
assert.deepEqual(entries.scenes.map(s=>s.id),['04-010','60-001-010'])
assert.equal(crowdSceneEntries({program:{labels:{'04-010':1},strings:[],ops:[[1,'Label',['04-010']]]}},{storyLabels:['^(\\d{3})-\\d{3}$']}).scenes.length,0,'per-game label rules can narrow discovery')
const replaced=crowdPlaybackFixture();replaced.program.ops.splice(1,0,[100,'CgMidAuto',[1,6]],[101,'CgMidAuto',[1,10]],[102,'CgMidReplace',[1,6]])
replaced.program.strings[10]='actor.psb';replaced.media['emote/actor']='actor.psb'
const rendered=parse(descriptor,replaced,{options:{maxChoiceStates:1}})
assert.ok(rendered.steps.flatMap(s=>s.commands).some(c=>c.op==='overlayOff'))
assert.ok(rendered.steps.flatMap(s=>s.commands).some(c=>c.op==='standOff'))
console.log('PASS counter-driven continuation, replay/restoration/reselection, no key exposure, configurable chapter discovery, old-layer removal')
const{buildScene}=await import('../../web/library/gal/scene.mjs')
const classifiedCtx=crowdPlaybackFixture();classifiedCtx.program.strings[11]='narration';classifiedCtx.media['voice/narration']='narration.ogg';classifiedCtx.program.ops.splice(12,0,[105,'VOICEPLAY',[11]])
const classified=buildScene('crowd::sce',descriptor,classifiedCtx,{options:{maxChoiceStates:1},config:{classify:[{match:'.*',from:['voice'],as:'se'}]}})
const c=classified.steps.flatMap(s=>s.commands).find(c=>c.op==='choice'),after=materializeCrowdRead(classified,{[c.id]:1})
assert.ok(after.steps.flatMap(s=>s.commands).some(c=>c.op==='se'&&c.src==='narration.ogg'))
assert.ok(!after.steps.flatMap(s=>s.commands).some(c=>c.op==='voice'))
const alias=crowdPlaybackFixture();delete alias.media['cg/opening.svg'];alias.media['cg/actual']='actual.svg'
const aliased=parse(descriptor,alias,{options:{maxChoiceStates:1,mediaAliases:{'cg/opening.svg':'cg/actual'}}})
assert.ok(aliased.steps.flatMap(s=>s.commands).some(c=>c.op==='bg'&&c.src==='actual.svg'))
const missing=parse(descriptor,alias,{options:{maxChoiceStates:1}})
assert.ok(missing.stats.unresolvedAt['cg/opening.svg'].length)
console.log('PASS audio classify survives browser continuation, explicit media aliases and missing-reference source offsets')
const union={format:'crowd-context/1',program:{labels:{Mem01:1},strings:['actor.psb','extra.psb','union-face','line'],ops:[[1,'Label',['Mem01']],[2,'CgMidAuto',[1,0]],[3,'CgEmoteUnion',[1,1]],[4,'Stack',[1,[[0,'CEUEMT',[1,2,0]]]]],[5,'Text',[3]],[6,'VideoEnd',[]]]},media:{'emote/actor':'actor.psb','emote/extra':'extra.psb'}}
const unionScene=parse(JSON.stringify({format:'crowd-scene/1',start:'Mem01',mode:'replay',number:1}),union)
assert.ok(unionScene.steps.flatMap(s=>s.commands).some(c=>c.op==='stand'&&c.parts[1]?.emote?.diff==='union-face'))
console.log('PASS decoded Stack CEUEMT updates the union model expression')
