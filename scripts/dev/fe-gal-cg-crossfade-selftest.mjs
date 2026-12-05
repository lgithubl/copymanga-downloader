import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,mkdtemp} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import {encodePng} from '../../web/library/gal/bgi.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'@playwright/test')
const work=await mkdtemp(path.join(os.tmpdir(),'gal-cg-crossfade-')), files=new Map(), errors=[]
for(const [name,rgb]of[['red',[255,0,0]],['blue',[0,0,255]],['green',[0,255,0]]]){
 files.set(name+'.png',encodePng(1,1,4,Buffer.from([...rgb,255])))
 if(name!=='green'){
  const file=path.join(work,name+'.mp4')
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i',`color=c=${name}:s=32x32:r=10:d=1`,'-an','-c:v','libx264','-pix_fmt','yuv420p',file])
  files.set(name+'.mp4',await readFile(file))
 }
}
const delayed=[]
const server=createServer(async(req,res)=>{try{
 const name=new URL(req.url,'http://localhost').pathname.slice(1)
 if(!name){res.setHeader('Content-Type','text/html');res.end('<!doctype html><body>');return}
 if(name==='delayed.png'){delayed.push(()=>{res.setHeader('Content-Type','image/png');res.end(files.get('blue.png'))});return}
 if(files.has(name)){res.setHeader('Content-Type',name.endsWith('.mp4')?'video/mp4':'image/png');res.end(files.get(name));return}
 if(name==='favicon.ico'){res.writeHead(204);res.end();return}
 if(!/^[\w.-]+\.js$/.test(name))throw Error('route')
 res.setHeader('Content-Type','text/javascript');res.end(await readFile('web/static/'+name))
 }catch{res.writeHead(404);res.end()}})
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
 const page=await browser.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto('http://127.0.0.1:'+server.address().port)
 await page.evaluate(async()=>{
  window.now=1000;Object.defineProperty(performance,'now',{value:()=>now});window.jobs=new Map();let id=0
  window.requestAnimationFrame=cb=>{jobs.set(++id,cb);return id};window.cancelAnimationFrame=id=>jobs.delete(id)
  const {createOverlayLayer}=await import('/gal-stand.js');window.layer=createOverlayLayer({parent:document.body,url:src=>'/'+src})
  window.spec=src=>({slot:'cg',src,fit:'cover',fade:1,crossfade:true})
  window.tick=ms=>{now+=ms;const callbacks=[...jobs.values()];jobs.clear();callbacks.forEach(cb=>cb(now))}
  window.pixel=()=>[...layer.canvas.getContext('2d').getImageData(500,500,1,1).data]
  await layer.set([spec('red.png')]);await layer.set([spec('blue.png')],{live:true});tick(500)
 })
 const middle=await page.evaluate(()=>pixel());assert.ok(middle[0]>110&&middle[2]>110&&middle[3]===255,'same-slot replacement must visibly mix old and new CG: '+middle)
 await page.evaluate(()=>tick(600));assert.deepEqual(await page.evaluate(()=>pixel()),[0,0,255,255])
 await page.evaluate(async()=>{await layer.set([spec('red.png')],{live:true});tick(250);window.before=pixel();await layer.set([spec('green.png')],{live:true})})
 assert.deepEqual(await page.evaluate(()=>pixel()),await page.evaluate(()=>before),'rapid replacement starts at the displayed blended frame')
 await page.evaluate(async()=>{tick(1100);await layer.set([spec('green.png')],{live:true})});assert.deepEqual(await page.evaluate(()=>pixel()),[0,255,0,255],'same source does not restart fading')
 await page.evaluate(async()=>{await layer.set([spec('red.png')],{live:true});await layer.set([spec('blue.png')],{live:false,reset:true})});assert.deepEqual(await page.evaluate(()=>pixel()),[0,0,255,255],'seek/fast-forward displays final frame immediately');assert.equal(await page.evaluate(()=>jobs.size),0)
 await page.evaluate(()=>{window.loading=layer.set([spec('delayed.png')],{live:true})});await page.waitForFunction(()=>true);await new Promise(r=>setTimeout(r,50));assert.deepEqual(await page.evaluate(()=>pixel()),[0,0,255,255],'old frame stays visible during loading')
 await page.evaluate(()=>layer.set([spec('red.png')],{live:false}));for(const release of delayed)release();await page.evaluate(()=>loading);assert.deepEqual(await page.evaluate(()=>pixel()),[255,0,0,255],'stale resource completion must not replace a newer selection')
 await page.evaluate(async()=>{await layer.set([{...spec('red.mp4'),video:true}],{live:false});await layer.set([{...spec('blue.mp4'),video:true}],{live:true});tick(500)})
 const video=await page.evaluate(()=>pixel());assert.ok(video[0]>100&&video[2]>100&&video[3]===255,'video overlays must crossfade: '+video)
 await page.evaluate(async()=>{tick(1100);await layer.set([spec('green.png')],{live:true});tick(500)})
 const still=await page.evaluate(()=>pixel());assert.ok(still[1]>110&&still[2]>100,'video to static transition must mix: '+still)
 await page.evaluate(async()=>{tick(1100);await layer.set([],{live:true});tick(500)})
 assert.ok((await page.evaluate(()=>pixel()))[3]>110&&(await page.evaluate(()=>pixel()))[3]<145,'clearing CG fades out without retaining the old picture')
 await page.evaluate(()=>tick(600));assert.deepEqual(await page.evaluate(()=>pixel()),[0,0,0,0])
 await page.evaluate(async()=>{await layer.set([spec('red.png')]);await layer.set([spec('blue.png')],{live:true});tick(250);layer.setPaused(true);window.held=pixel();tick(2000)})
 assert.deepEqual(await page.evaluate(()=>pixel()),await page.evaluate(()=>held));assert.equal(await page.evaluate(()=>jobs.size),0,'paused crossfade stops RAF')
 await page.evaluate(()=>{layer.setPaused(false);tick(800)});assert.deepEqual(await page.evaluate(()=>pixel()),[0,0,255,255],'resume continues from paused fade position')
 await page.evaluate(async()=>{await layer.set([{...spec('red.png'),crossfade:false}],{live:false});await layer.set([{...spec('blue.png'),crossfade:false}],{live:true})});assert.deepEqual(await page.evaluate(()=>pixel()),[0,0,255,255],'legacy overlays retain their existing replacement behavior')
 await page.evaluate(async()=>{await layer.set([],{live:false,reset:true});layer.destroy()});assert.equal(await page.evaluate(()=>jobs.size),0);assert.deepEqual(errors,[])
 console.log('PASS visible image/video crossfades, rapid replacement, same-source continuity, async loading cancellation, seeks and RAF cleanup:',work)
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r))}
