// Regression: a cropped Artemis IPT difference must never be displayed alone.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { astOf, buildPf8 } from './make-artemis-fixture.mjs'
import { artemisAstAdapter as adapter, parse, prepare, readImageRecipe } from '../../web/library/gal/adapters/artemis-ast.mjs'
import { normalizeGalConfig } from '../../web/library/gal/config.mjs'
import { ensureContainers } from '../../web/library/gal/containers.mjs'
import { loadAdapterContext } from '../../web/library/gal/context.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const prefix = 'image/ev/cg/', recipe = 'ipt={mode="diff",base={"base",x=0,y=0,w=1920,h=1080,ax=960,ay=540},{id=1,file="diff",x=502,y=156}}'
const hi = 'ipt={mode="diff",base={"hi_base",x=-320,y=-180,w=2560,h=1440,ax=1280,ay=720},{id=1,file="hi_diff",x=670,y=208}}'
const texts = { ['arc/res/'+prefix+'diff.ipt']: recipe, ['arc/res/'+prefix+'hi_diff.ipt']: hi }
const resources = ['base.png','diff.png','diff.ipt','hi_base.png','hi_diff.png','hi_diff.ipt','ui.png'].map(n=>'arc/res/'+prefix+n)
const make = files => prepare({ options: {}, files, texts, toResourcePath: n=>n.replace(/^arc\/res\//,'') })
const bg = (file, extra={}) => ['bg',{file,path:':ev/cg/',...extra}]
const story = commands => astOf(commands.map(cmds=>({cmds,text:{lines:['regression']}})))
let scene = parse(story([[bg('diff'),bg('ui',{id:5})],[bg('hi_diff',{face:1})],[['cgdel',{id:-1}]],[bg('base',{face:1})]]),make(resources))
let s=stateAt(scene,0)
assert.equal(s.bg.src,prefix+'base.png')
assert.deepEqual(s.overlays.filter(p=>p.slot.startsWith('bg0:ipt:')).map(p=>[p.src,p.x,p.y,p.stage]),[[prefix+'base.png',-960,-540,[1920,1080]],[prefix+'diff.png',-458,-384,[1920,1080]]])
s=stateAt(scene,1)
assert.equal(s.overlays.length,3) // old difference replaced, unrelated UI retained
assert.ok(s.overlays.some(p=>p.slot==='bg5'))
assert.ok(!s.overlays.some(p=>p.src===prefix+'diff.png'))
assert.deepEqual(s.overlays.filter(p=>p.slot.startsWith('bg0:ipt:')).map(p=>[p.x,p.y]),[[-1280,-720],[-610,-512]])
assert.equal(stateAt(scene,2).overlays.length,2) // cgdel(all) preserves main CG composition
assert.equal(stateAt(scene,3).overlays.length,0) // switch back to an ordinary image
scene=parse(story([[bg('base'),bg('diff',{id:3})],[['cgdel',{id:3}]]]),make(resources))
assert.equal(stateAt(scene,0).overlays.length,2)
assert.equal(stateAt(scene,1).overlays.length,0)
assert.equal(stateAt(scene,1).bg.src,prefix+'base.png')
const cut=readImageRecipe('ipt={mode="cut",base={w=1920,h=1080},{id=1,file="left",x=0,y=0},{id=2,file="right",x=1024,y=0}}')
assert.equal(cut.parts.length,2)
assert.equal(cut.parts[1].x,1024)
assert.throws(()=>readImageRecipe('ipt={mode="anime",base={w=1920,h=1080}}'),/模式尚未支持/)
assert.throws(()=>readImageRecipe('ipt={mode="diff",base={"base",w=-1,h=1080},{file="patch"}}'),/画布/)
scene=parse(story([[bg('diff')]]),make(resources.filter(r=>!r.endsWith('/base.png'))))
assert.equal(stateAt(scene,0).bg,null)
assert.equal(stateAt(scene,0).overlays.length,0)
assert.ok(Object.keys(scene.stats.unresolved).some(s=>s.includes('base')))
// An unrelated directory's same-name recipe must not override an exact PNG.
let ctxFallback = prepare({options:{},files:[...resources,'arc/res/image/elsewhere/ui.ipt'],texts:{'arc/res/image/elsewhere/ui.ipt':recipe},toResourcePath:n=>n.replace(/^arc\/res\//,'')})
assert.equal(stateAt(parse(story([[bg('ui')]]),ctxFallback),0).overlays.length,0)
ctxFallback = prepare({options:{},files:resources,texts:{...texts,['arc/res/'+prefix+'diff.ipt']:'ipt={mode="anime",base={w=1920,h=1080}}'},toResourcePath:n=>n.replace(/^arc\/res\//,'')})
const unsupported=parse(story([[bg('diff')]]),ctxFallback,{rel:'original.ast'})
assert.equal(stateAt(unsupported,0).bg.src,prefix+'diff.png') // keep old fallback, with an explicit warning
assert.equal(unsupported.stats.warnings[0].step,0)
assert.ok(unsupported.steps[0].commands.some(c=>c.op==='raw'&&c.cmd==='artemis:ipt'))
// Exercise the production context loader, not just prepare() with injected recipes.
const work=await fs.mkdtemp(path.join(os.tmpdir(),'gal-artemis-ipt-'))
const data=[...Object.entries(texts).map(([name,value])=>({name:name.replace('arc/res/',''),data:Buffer.from(value)})),...['base.png','diff.png','hi_base.png','hi_diff.png'].map(name=>({name:prefix+name,data:Buffer.from('fixture image')}))]
await fs.writeFile(work+'/game.pfs',buildPf8(data))
const config=normalizeGalConfig({scriptRoots:[{id:'story',dir:'arc/script'}],resourceRoots:['arc/res'],containers:{enabled:true,format:'pf8',dir:'arc',flat:true,scan:['.'],rules:[{match:'\\.pfs$'}]}})
await ensureContainers({mediaDir:work,config})
const ctx=await loadAdapterContext({adapter,mediaDir:work,config})
assert.equal(ctx.imageRecipes.size,2)
assert.equal(ctx.imageRecipes.get(prefix+'diff.ipt').parts[1].x,502)
assert.equal(stateAt(parse(story([[bg('diff')]]),ctx),0).overlays.length,2)
console.log('PASS IPT native and oversized canvases, patch replacement, cgdel, cut data, missing-base diagnostics, virtual context loading; ordinary PNG paths unchanged')
