import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { normalizeGalConfig, cleanGalConfigRaw, applyGalConfigPatch } from '../../web/library/gal/config.mjs'
import { SCRIPT_DECODERS, ensureContainers, virtualEntry } from '../../web/library/gal/containers.mjs'
import { convertReaani2Ast } from '../../web/library/gal/artemis-reaani2.mjs'
import { parseLua } from '../../web/library/gal/artemis-lua.mjs'
import { parse, prepare } from '../../web/library/gal/adapters/artemis-ast.mjs'
import { buildPf8, astOf } from './make-artemis-fixture.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { stateAt, condMet } from '../../web/static/gal-engine.js'

const src = `--[=[ multi-line comment ]=]
ast={
 {{"bg",file="bg02a",path=":bg/"},{"text"},line=10},
 {{"select",text="select",label="second"},{"select",text="select",label="first"},{"select",mode="sys"},line=20},
 {{"eval",exp="skipped"},{"text"},{"excall",label="join"},{"text"},{"excall",label="join"},{"text"},line=30},
 text={
  [1]={name={name="奈央"},vo={{"vo",file="vo1",ch="nao"}},ja={{[[quote " and
newline]]}},en={{[=[English "quote"]=]}}},
  [2]={select={ja={"second","first"}}},
  [3]={ja={{"after label"}}}
 },label={first={block=3,label=2},second={block=3,label=4},join={block=3,label=6}}
}`
const target = (id, compatibility = {}) => normalizeGalConfig({ game:{id}, compatibility, adapterOptions:{'artemis::ast':{_reaani2:true}}, scriptRoots:[{id:'story',dir:'arc/script'}],resourceRoots:['arc/res'],scriptExtensions:['ast'],containers:{enabled:true,format:'pf8',dir:'arc',scan:['.'],scriptDecoder:'artemis-ast',scriptExt:'ast',flat:true,rules:[{match:'\\.pfs(?:\\.\\d+)?$'}]}})
const profile={artemis:'sequential-table-v1'}
const cfg=target('artemis::renamed',profile), other=target('artemis::Reaani2')
assert.equal(cfg.containers._reaani2,true)
assert.equal(other.containers._reaani2,undefined)
assert.equal(other.adapterOptions['artemis::ast']._reaani2,undefined)
assert.equal(target('artemis::another',profile).containers._reaani2,true,'game ID does not control compatibility')
assert.equal(target('artemis::renamed',{artemis:'unknown-profile'}).containers._reaani2,undefined)
assert.ok(target('artemis::renamed',{artemis:'unknown-profile'}).warnings.some(w=>w.field==='compatibility.artemis'))
assert.deepEqual(cleanGalConfigRaw({compatibility:profile}),{compatibility:profile})
assert.deepEqual(normalizeGalConfig(applyGalConfigPatch({compatibility:profile},{compatibility:null})).compatibility,{})
assert.throws(()=>SCRIPT_DECODERS['artemis-ast'].decode(Buffer.from(src)),/不是 Artemis/)
assert.throws(()=>parseLua('x=[[long]]'),/缺|看不懂/)
const converted=convertReaani2Ast(Buffer.from(src),{name:'opening'})
const context=prepare({options:cfg.adapterOptions['artemis::ast'],files:['image/bg/bg02a.jpg','sound/vo/nao/vo1.ogg']})
let scene=parse(converted,context,{rel:'opening.ast'})
assert.equal(scene.stats.messages,1)
assert.equal(scene.stats.choices,1)
assert.deepEqual(scene.steps[0].commands.find(c=>c.op==='speaker').segments,[{text:'奈央'}])
assert.match(scene.steps[0].commands.find(c=>c.op==='text').segments[0].text,/quote " and\nnewline/)
assert.ok(scene.steps[0].commands.some(c=>c.op==='voice'&&c.src==='sound/vo/nao/vo1.ogg'))
assert.deepEqual(scene.steps.flatMap(s=>s.commands).filter(c=>c.op==='goto').map(c=>c.script),['opening::second','opening::first'])
scene=parse(converted,context,{rel:'opening.ast',scene:'second'})
assert.equal(scene.stats.messages,2,'middle-block label and native jump to join must not execute unrelated text segments')
assert.ok(!scene.stats.ignored.eval)
assert.throws(()=>parse(converted,context,{scene:'missing'}),/标签不存在/)
assert.throws(()=>convertReaani2Ast(Buffer.from('ast={text={},label={x={block=2,label=1}}}')),/标签越界/)
const route = parse(convertReaani2Ast(Buffer.from('ast={{{"eval",exp="f.route=1"},{"excall",file="next",cond="f.route==1&&f.route>0"}},text={},label={}}'),{name:'routing'}),context)
const goto = route.steps.flatMap(s=>s.commands).find(c=>c.op==='goto')
assert.equal(goto.script,'next')
assert.ok(condMet(goto.when,stateAt(route,route.steps.length-1).vars),'native assignments feed conditional route checks without executing Lua')
assert.throws(()=>convertReaani2Ast(Buffer.from('ast={{{"excall",file="x",cond="os.execute(1)"}},text={},label={}}')),/条件尚未支持/)
const replayText=convertReaani2Ast(Buffer.from('ast={{{"text"}},{{"sceneend",file="scene101"}},{{"text"}},text={[1]={ja={{"replay"}}},[3]={ja={{"later story"}}}},label={scene={block=1,label=1}}}'))
assert.equal(parse(replayText,context,{scene:'scene'}).stats.messages,1,'native replay ends at sceneend')
assert.equal(parse(replayText,context).stats.messages,2,'normal story continues past replay registration')

const work=await fs.mkdtemp(path.join(os.tmpdir(),'artemis-reaani2-'))
await fs.writeFile(work+'/Reaani2.pfs',buildPf8([{name:'script/opening.ast',data:Buffer.from(src)}]))
const patch=buildPf8([{name:'script/opening.ast',data:Buffer.from(src.replace('奈央','complete volume'))},{name:'script/extra_H1.ast',data:Buffer.from(src)},{name:'image/bg/bg02a.jpg',data:Buffer.from('original resource')}],{encrypt:false});patch[2]=0x36
await fs.writeFile(work+'/Reaani2.pfs.011',patch)
const item={itemId:'fixture',source:{path:work},adapters:['artemis::ast'],config:{game:{id:'artemis::Reaani2',title:'Configured title'}}}
const layoutOptions={overrides:[{path:'*'+work,config:{compatibility:profile}},{path:'*'+work,config:{pageSize:30}}]}
const layout=await generateTags({item,script:{id:'gal-layout',version:'2.94.2',options:layoutOptions}})
const lc=normalizeGalConfig(layout.itemPatch.gal.config)
assert.equal(lc.containers._reaani2,true)
assert.deepEqual(cleanGalConfigRaw(layout.itemPatch.gal.config).compatibility,profile)
assert.equal(lc.pageSize,30,'another matching rule without compatibility preserves it')
assert.ok(layout.details.changes.added.some(field=>field.field==='compatibility'))
const noMatch=await generateTags({item,script:{id:'gal-layout',version:'2.94.2',options:{overrides:[{path:'*'+work+'/other',config:{compatibility:profile}}]}}})
assert.deepEqual(noMatch.itemPatch.gal.config.compatibility,{})
assert.equal(normalizeGalConfig(noMatch.itemPatch.gal.config).containers._reaani2,undefined)
const rerun=await generateTags({item:{...item,config:applyGalConfigPatch(item.config,layout.itemPatch.gal.config)},script:{id:'gal-layout',version:'2.94.2',options:{}}})
assert.deepEqual(applyGalConfigPatch(layout.itemPatch.gal.config,rerun.itemPatch.gal.config).compatibility,{},'removing path rule and rerunning clears the old activation')
const disabled=await generateTags({item,script:{id:'gal-layout',version:'2.94.2',options:{overrides:[...layoutOptions.overrides,{path:'*'+work,config:{compatibility:{}}}]}}})
assert.equal(normalizeGalConfig(disabled.itemPatch.gal.config).containers._reaani2,undefined)
const renamed=await generateTags({item:{...item,config:{game:{id:'artemis::pathconfigured'}}},script:{id:'gal-layout',version:'2.94.2',options:layoutOptions}})
assert.equal(normalizeGalConfig(renamed.itemPatch.gal.config).containers._reaani2,true)
await fs.mkdir(work+'/arc',{recursive:true})
await fs.writeFile(work+'/arc/.stamp.json',JSON.stringify({version:22,arcs:{'./Reaani2.pfs':{sig:'old-failed',result:{scripts:0,notScript:1}}}}))
let report=await ensureContainers({mediaDir:work,config:cfg})
assert.equal(report.arcs['./Reaani2.pfs'].scripts,0)
assert.equal(report.arcs['./Reaani2.pfs.011'].scripts,2)
assert.equal(report.arcs['./Reaani2.pfs'].shadowedScripts,1)
assert.match(await fs.readFile(work+'/arc/script/Reaani2_011/opening.ast','utf8'),/complete volume/)
await assert.rejects(fs.stat(work+'/arc/script/Reaani2/opening.ast'))
assert.equal((await virtualEntry({mediaDir:work,config:cfg,rels:['arc/res/image/bg/bg02a.jpg']})).size,17)
report=await ensureContainers({mediaDir:work,config:cfg})
assert.ok(Object.values(report.arcs).every(r=>r.cached),'subsequent request uses successful cache')
await fs.writeFile(work+'/Reaani2.pfs.012',buildPf8([{name:'script/broken.ast',data:Buffer.from('ast={not valid')}]))
report=await ensureContainers({mediaDir:work,config:cfg})
assert.ok(report.arcs['./Reaani2.pfs.012'].bad[0].includes('broken.ast'))
assert.equal(report.arcs['./Reaani2.pfs.012'].notScript,1)
assert.equal(report.arcs['./Reaani2.pfs'].scripts,0,'one malformed script does not discard valid scripts')
const offReport=await ensureContainers({mediaDir:work,config:normalizeGalConfig(disabled.itemPatch.gal.config)})
assert.equal(offReport.arcs['./Reaani2.pfs.011'].scripts,0,'disabling profile invalidates the converted-script cache')
await assert.rejects(fs.stat(work+'/arc/script/Reaani2_011/opening.ast'))
const restored=await ensureContainers({mediaDir:work,config:cfg})
assert.equal(restored.arcs['./Reaani2.pfs.011'].scripts,2,'reenabling restores conversion from unchanged source archives')
// Ordinary family scripts and resource loading retain the existing path.
const old=await fs.mkdtemp(path.join(os.tmpdir(),'artemis-other-'))
await fs.writeFile(old+'/old.pfs',buildPf8([{name:'script/old.ast',data:Buffer.from(astOf([{text:{lines:['legacy']}}]))}]))
const oldReport=await ensureContainers({mediaDir:old,config:other})
assert.equal(oldReport.arcs['./old.pfs'].scripts,1)
console.log('PASS path override activation, persistence, no-match/removal/explicit-off, ID independence, opt-in long strings/comments, independent text/voice tables, choice label offsets and joins, layout, failed-cache rebuild, archive shadowing, successful-cache reuse and old-family isolation. '+work)
