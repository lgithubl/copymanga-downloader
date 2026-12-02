// Optional original-media integration: local reconstructed KKC6 fixture only.
// Controlled Audio tests sequencing; the actual original ev06 Spine is rendered.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {createServer} from 'node:http'
import {createRequire} from 'node:module'
import {unityNativeIndex} from '../../web/library/gal/unity-native.mjs'
import {createBrowseProvider} from '../../web/library/gal/browse.mjs'
if(!process.env.GAL_WADV_ORIGINAL_ROOT||!process.env.GAL_WADV_LAYOUT_JSON){
  console.log('SKIP original KKC6 flow: set GAL_WADV_ORIGINAL_ROOT and GAL_WADV_LAYOUT_JSON');process.exit(0)
}
const root=path.resolve(process.env.GAL_WADV_ORIGINAL_ROOT),branch=Number(process.env.WADV_BRANCH||1)
assert.ok(branch===1||branch===2)
const layout=JSON.parse(await fs.readFile(process.env.GAL_WADV_LAYOUT_JSON))
layout.player={interactionMode:'choices',interactionRounds:32,interactionExtraTriggers:[8,8]}
const provider=createBrowseProvider({mediaDir:root,config:layout,resolveAsset:async()=>null})
const index=await unityNativeIndex(root,{format:'unity-native',dir:'arc',scriptDecoder:'wadv',scan:['KKC6_Data']})
const misses=[],errors=[],server=createServer(async(req,res)=>{
  try{
    const u=new URL(req.url,'http://localhost')
    if(u.pathname==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><link rel="stylesheet" href="/style.css"><main id="host"></main>');return}
    if(u.pathname==='/scene'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({...await provider.getNode(u.searchParams.get('node')),resourceBase:'/res'}));return}
    if(u.pathname==='/res'){
      const rel=u.searchParams.get('path').toLowerCase(),entry=index.map.get(rel)||index.map.get(rel.replace(/^kkc6_data\//,''))
      if(!entry)throw Error('Missing original resource '+rel)
      res.end(await entry.readNative());return
    }
    if(u.pathname==='/favicon.ico'){res.end();return}
    if(u.pathname.startsWith('/vendor/')){res.end(await fs.readFile(path.join(process.env.GAL_WADV_VENDOR_ROOT||'.cache/five-new-games-20261116/vendor',u.pathname.slice(8))));return}
    res.setHeader('Content-Type',u.pathname.endsWith('.css')?'text/css':'text/javascript');res.end(await fs.readFile('web/static'+u.pathname))
  }catch(e){misses.push({path:req.url,error:e.message});res.writeHead(500);res.end(e.message)}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'@playwright/test')
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--autoplay-policy=no-user-gesture-required']})
const page=await browser.newPage({viewport:{width:1280,height:900}})
page.on('pageerror',e=>errors.push(e.message))
const watchdog=setTimeout(()=>browser.close(),90000)
try{
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.evaluate(async()=>{
    localStorage.setItem('copymanga.gal.autoVoiceDelay','0');window.plays=[];window.animCalls=[];window.jumps=[]
    window.Audio=class extends EventTarget{
      constructor(src){super();this.src=src;this.paused=true;this.ended=false;this.readyState=4}
      play(){this.paused=false;this.ended=false;plays.push(this);return Promise.resolve()}
      pause(){this.paused=true}removeAttribute(){}load(){}
      finish(){this.paused=true;this.ended=true;this.dispatchEvent(new Event('ended'))}
    }
    const {createGalPlayer}=await import('/gal-player.js'),{loadSpineRuntime}=await import('/gal-spine.js')
    const spine=await loadSpineRuntime('4.2'),prototype=spine.AnimationState.prototype,old=prototype.setAnimation
    prototype.setAnimation=function(...args){const entry=old.apply(this,args);animCalls.push({name:args[1],loop:args[2],entry,duration:entry.animation?.duration});return entry}
    window.mount=async node=>{
      if(node.endsWith('::finish')){const {loadGalTransitionFrame}=await import('/gal-transition-frame.js');window.lastCaptureSize=loadGalTransitionFrame('m001-original-flow',node)?.querySelector('img.gal-spine')?.src.length||0}
      const reader=await(await fetch('/scene?node='+encodeURIComponent(node))).json()
      if(!reader.scene)throw Error(JSON.stringify(reader))
      window.currentReader=reader;window.player?.destroy()
      window.player=createGalPlayer({container:document.querySelector('#host'),reader,startStep:0,viewKey:'m001-original-flow',chapter:{jump:async n=>{jumps.push(n);await mount(n);return true}}})
    }
    await mount('s:interaction/m001_07_h-86-1.wadv')
  })
  await page.waitForFunction(()=>plays.length===1&&animCalls.some(c=>c.name==='touch_crotch'),{},{timeout:45000})
  assert.equal(await page.locator('.gal-choice:visible').count(),0,'single part does not ask for a choice or show duplicate finish')
  await page.waitForTimeout(3200)
  await page.evaluate(()=>plays.at(-1).finish())
  await page.waitForFunction(()=>plays.length===2)
  await page.waitForTimeout(250)
  const calls=await page.evaluate(()=>animCalls.filter(c=>c.name==='touch_crotch').map(c=>({time:c.entry.trackTime,duration:c.duration})))
  assert.equal(calls.length,2);assert.ok(calls[1].time<calls[1].duration,'same one-shot restarts')
  for(let n=3;n<=8;n++){await page.evaluate(()=>plays.at(-1).finish());await page.waitForFunction(n=>plays.length===n,n)}
  await page.evaluate(()=>plays.at(-1).finish())
  await page.waitForFunction(()=>currentReader.node.id.endsWith('::finish')&&document.querySelector('[data-spines]')?.dataset.spines.includes('touch_crotch'))
  assert.equal(await page.locator('.gal-black').first().evaluate(e=>e.style.opacity),'0')
  assert.ok(await page.evaluate(()=>window.lastCaptureSize>10000),'native handoff keeps a painted Spine bitmap')
  assert.equal(await page.evaluate(()=>currentReader.scene.steps.length),8)
  for(let n=0;n<10;n++){if(await page.evaluate(()=>currentReader.node.id.endsWith('::confluence1')))break;await page.evaluate(()=>{player.next();player.next()});await page.waitForTimeout(120)}
  await page.waitForFunction(()=>currentReader.node.id.endsWith('::confluence1'))
  for(let n=0;n<8;n++){
    if(await page.evaluate(()=>document.querySelector('.gal-choice')&&!document.querySelector('.gal-choice').closest('[hidden]')))break
    await page.evaluate(()=>{void player.next()});await page.waitForTimeout(300)
  }
  await page.locator(`.gal-choice[data-value="${branch}"]`).click({force:true})
  await page.waitForFunction(branch=>currentReader.node.id.endsWith('::ejaculation'+branch),branch)
  for(let n=0;n<40;n++){if(await page.evaluate(()=>currentReader.node.id.endsWith('::confluence2')))break;await page.evaluate(()=>{player.next();player.next()});await page.waitForTimeout(100)}
  await page.waitForFunction(()=>currentReader.node.id.endsWith('::confluence2'))
  const carried=await page.evaluate(async()=>{const {loadEntryPresentation}=await import('/gal-entry-presentation.js');return loadEntryPresentation('m001-original-flow',currentReader.node.id,currentReader.resourceVersion)})
  assert.match(carried.bg.src,branch===1?/ev06e\.png$/i:/ev06g\.png$/i,'merge keeps the chosen branch CG')
  assert.deepEqual(errors,[])
  console.log('PASS original ev06: automatic eight triggers, repeated Spine restart, visible finish, native choices and branch '+branch+' merge',await page.evaluate(()=>jumps))
  if(misses.length){console.log('PARTIAL original static media unavailable in local fixture',misses);assert.notEqual(process.env.GAL_WADV_REQUIRE_FULL_MEDIA,'1')}
}finally{clearTimeout(watchdog);await browser.close();server.closeAllConnections();server.close()}
