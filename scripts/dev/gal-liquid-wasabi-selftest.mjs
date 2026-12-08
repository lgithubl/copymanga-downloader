// Data-only regression checks; optional real collection checks remain local.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFile} from 'node:fs/promises'
import {decodeEmoteDxt5} from '../../web/library/gal/emote-dxt.mjs'
import {unityTexturePng} from '../../web/library/gal/unity-media.mjs'
import {convertEmotePsb,emoteStencilFallback} from '../../web/library/gal/emote-psb.mjs'
import {Psb} from '../../web/library/gal/psb.mjs'
import {compileYurisText,yurisTextLanguage} from '../../web/library/gal/yuris-text.mjs'
import {parse,prepare} from '../../web/library/gal/adapters/yuris-ystb.mjs'
import {runSilky} from '../../web/library/gal/silky-vm.mjs'
const sharp=createRequire(new URL('../../web/package.json',import.meta.url))('sharp')
let seed=123456;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed&255}
for(const [width,height]of[[4,4],[7,5],[1,8],[16,12]]){
 const raw=Buffer.from(Array.from({length:Math.ceil(width/4)*Math.ceil(height/4)*16},rnd)),expected=await sharp(await unityTexturePng({m_Width:width,m_Height:height,m_TextureFormat:12},raw)).flip().raw().toBuffer()
 assert.deepEqual(decodeEmoteDxt5(raw,width,height),expected)
}
assert.throws(()=>decodeEmoteDxt5(Buffer.alloc(15),4,4),/length/)
assert.throws(()=>decodeEmoteDxt5(Buffer.alloc(0),-1,1),/dimensions/)
console.log('PASS BC3 pixels/alpha, cropped edge blocks, existing Unity decoder parity and bounds')
const d=compileYurisText('\\DrawCG("ev_test")\n\\BGM("m01")\n\\VO("v001")\n\\LE("A // quoted, line")\n\\RP.END()',{name:'scenario/test.txt',id:1}),ctx=await prepare({options:{runtime:'eris-text'},files:[],texts:{}}),scene=parse(JSON.stringify(d),ctx)
assert.equal(scene.stats.messages,1);assert.equal(scene.steps[0].commands.find(c=>c.op==='text').segments[0].text,'A // quoted, line');assert.ok(scene.steps[0].commands.some(c=>c.op==='bg'&&c.src==='ev_test'));assert.ok(scene.steps[0].commands.some(c=>c.op==='voice'))
assert.equal(yurisTextLanguage('sc_cn_scenario/a.txt'),'zh-CN');assert.equal(yurisTextLanguage('sc_tw_scenario/a.txt'),'zh-TW');assert.equal(yurisTextLanguage('engine/a.txt'),null)
console.log('PASS external ERIS quoted text, image/audio translation and language directory isolation')
const lib={ops:[]},ops=[{at:0,op:50,arg:3},{at:1,op:57},{at:2,op:50,arg:1},{at:3,op:12},{at:4,op:25,arg:1},{at:5,op:10,arg:'reachable'}],run=runSilky({name:'random',ops},lib)
assert.ok(run.events.flatMap(e=>e.commands).some(c=>c.op==='text'));assert.ok(run.context.globals.some(([k,v])=>k==='2:1'&&v===0))
const boundary=runSilky({name:'map',ops:[{at:0,op:50,arg:42},{at:1,op:50,arg:29},{at:2,op:24}]},lib,{profile:'azurite-emote'})
assert.equal(boundary.blocked.opcode,'native-29-42');assert.equal(boundary.pending,null);assert.equal(boundary.diagnostics['native-exploration-menu'],1)
console.log('PASS unary random stack and explicit native exploration boundary without invented choices')
if(process.env.LIQUID_WASABI_EVIDENCE){
 const root=process.env.LIQUID_WASABI_EVIDENCE,r=JSON.parse(await readFile(root+'/runtime/scene-check.json')),g=r.find(g=>g.gid==='g01'),choices=g.scene.steps.flatMap(s=>s.commands).filter(c=>c.op==='choice');assert.equal(choices.length,1);assert.equal(choices[0].options.length,2);assert.equal(g.scene.stats.raw['choice-state-unresolved'],undefined)
 for(const name of['TA10_H0007','TA10_H0813']){const data=await readFile(root+'/runtime/'+name+'.PSB.converted.psb'),psb=new Psb(data);assert.equal(psb.root().spec,'common');assert.ok(psb.resources().length);assert.deepEqual(convertEmotePsb(data),data);const before=Buffer.from(data),compat=emoteStencilFallback(data);assert.deepEqual(data,before);let count=0;const visit=x=>{if(!x||typeof x!=='object')return;if(x.stencilCompositeMaskLayerList?.length>2){assert.equal(x.stencilType,1);count++}if(x.stencilCompositeMaskLayerList?.includes('shirome'))assert.equal(x.stencilType,5);for(const v of Object.values(x))visit(v)};visit(new Psb(compat).root().object);assert.ok(count);assert.deepEqual(new Psb(compat).resources(),psb.resources())}
 console.log('PASS original multilingual native selection branches and two converted real DXT5 E-mote models')
}
const q=value=>{const b=Buffer.from(JSON.stringify(value)),h=Buffer.alloc(3);h[0]=0x4d;h.writeUInt16LE(b.length,1);return Buffer.concat([h,b]).toString('hex')},call=(label,...values)=>({name:'GOSUB',args:[{name:'#',hex:q(label)},...values.map((v,i)=>({name:'PSTR'+(i?i+1:''),hex:q(v)}))]}),condition=(value,stop)=>({name:'IF',args:[{hex:'480300402a00420100'+value+'3d0000'},{size:0},{size:stop}]}),word=value=>({name:'_',args:[{name:'TEXT',hex:q(value)}]}),fixture={format:'yuris-ystb/1',encoding:'utf-8',name:'native-selection',id:9,commands:[call('ES.SEL.GO','甲','乙'),call('ES.SEL.SET','A','B','繁A','繁B','简A','简B'),condition('00',4),word('First branch'),{name:'IFEND',args:[]},condition('01',7),word('Second branch'),{name:'IFEND',args:[]}]}
import {stateAt} from '../../web/static/gal-engine.js'
const choiceScene=parse(JSON.stringify(fixture),await prepare({options:{language:'zh-CN'},texts:{},files:[]})),choice=choiceScene.steps.flatMap(s=>s.commands).find(c=>c.op==='choice')
assert.deepEqual(choice.options.map(o=>o.segments[0].text),['简A','简B'])
for(const [value,text]of[[0,'First branch'],[1,'Second branch']])assert.equal(stateAt(choiceScene,choiceScene.steps.length-1,{[choice.id]:value}).text[0].text,text)
console.log('PASS native UTF-8 translated choice as first command, both conditional continuations remain independent')
import {decodeAkb,akbFacePng} from '../../web/library/gal/silky.mjs'
const green=Buffer.alloc(32);green.write('AKB ');green.writeUInt16LE(1,4);green.writeUInt16LE(1,6);green.writeUInt32LE(0x80000000,8);Buffer.from([0,255,0,255]).copy(green,12)
assert.deepEqual([...decodeAkb(green).rgba],[0,255,0,255]);assert.deepEqual([...await sharp(akbFacePng(decodeAkb(green))).raw().toBuffer()],[0,255,0,0]);green[15]=128;assert.equal((await sharp(akbFacePng(decodeAkb(green))).raw().toBuffer())[3],128)
console.log('PASS actor face copy-through key, original BGRA alpha and opaque image kept separate')
let offset=0;const nativeCalls=rows=>rows.flatMap(args=>[...args,29].map(arg=>({at:offset++,op:typeof arg==='string'?51:50,arg})).concat({at:offset++,op:24})),movieRun=runSilky({name:'movie-test',ops:[...nativeCalls([[0,'bg.akb',0,12],[0,'slash.vsd',2,1002],[3,1002]]),{at:offset++,op:25,arg:1},{at:offset++,op:10,arg:'frame'}]},lib,{profile:'azurite-modern',resolve:name=>name.replace(/\.akb$/i,'.png')})
const media=movieRun.events.flatMap(e=>e.commands)
assert.ok(media.some(c=>c.op==='overlay'&&c.slot==='silky:bg-video'&&c.video===true&&c.under===true));assert.ok(media.some(c=>c.op==='bg'&&c.src==='bg.png'));assert.ok(media.some(c=>c.op==='overlayOff'&&c.slot==='silky:movie:0'));assert.ok(!stateAt({steps:movieRun.events},0).overlays.some(o=>o.slot==='silky:movie:0'))
console.log('PASS native VSD image substitution uses an animated video layer, retains poster and clears transient effect')
const creditContext=await prepare({options:{},files:[],texts:{'native-catalog.json':JSON.stringify({format:'yuris-catalog/1',languageVariables:{en:'flag'},programs:[{id:1,name:'userscript/_credit.txt',rel:'_credit.yuris'},{id:2,name:'userscript/story.txt',rel:'story.yuris'}],replay:[]})}})
assert.deepEqual(creditContext.catalogTree.children.find(c=>c.id==='story').children.map(c=>c.script),['story.yuris'])
console.log('PASS localized native ending/unlock helper is excluded from dialogue catalog')
