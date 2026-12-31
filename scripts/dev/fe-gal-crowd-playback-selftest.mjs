// Browser playback of decoded native menu data: counter changes CG, repeat/exit, back/reselect and saved-choice restore.
import assert from 'node:assert/strict'
import http from 'node:http'
import {readFile,mkdir} from 'node:fs/promises'
import path from 'node:path'
import {createRequire} from 'node:module'
import {parse} from '../../web/library/gal/adapters/crowd-sce.mjs'
import {crowdPlaybackFixture} from './gal-crowd-playback-fixture.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'@playwright/test')
const out=path.resolve(process.env.GAL_CROWD_PLAYBACK_OUT||'.cache/anim-status-20261231/browser');await mkdir(out,{recursive:true})
const errors=[],missing=[],colors={'opening.svg':'#14253a','red.svg':'#a52234','blue.svg':'#2455aa','green.svg':'#228844'}
const server=http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://localhost')
 if(u.pathname==='/resource'){const name=u.searchParams.get('path');if(!colors[name]){missing.push(name);res.writeHead(404).end();return}res.setHeader('Content-Type','image/svg+xml');res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="${colors[name]}"/></svg>`);return}
 if(u.pathname==='/'){res.setHeader('Content-Type','text/html');res.end('<link rel="stylesheet" href="/style.css"><div id="fixture" style="width:1280px;height:850px"></div>');return}
 const root=path.resolve('web/static'),f=path.resolve(root,'.'+decodeURIComponent(u.pathname))
 if(!f.startsWith(root+path.sep)){res.writeHead(403).end();return}
 try{const b=await readFile(f);res.setHeader('Content-Type',f.endsWith('.css')?'text/css':'text/javascript');res.end(b)}catch{res.writeHead(404).end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r));const host='http://127.0.0.1:'+server.address().port
const scene={format:'gal-scene/1',adapter:'crowd::sce',...parse(JSON.stringify({format:'crowd-scene/1',id:'counter',start:'Mem01',mode:'replay',number:1}),crowdPlaybackFixture(),{options:{maxChoiceStates:1}})}
let browser
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--autoplay-policy=no-user-gesture-required']})
 const page=await browser.newPage({viewport:{width:1280,height:850}});page.setDefaultTimeout(10000);page.on('console',m=>{if(m.type()==='error')console.log('BROWSER',m.text())});page.on('pageerror',e=>errors.push(e.message));await page.goto(host)
 const mount=async(choices={})=>page.evaluate(async({scene,host,choices})=>{window.player?.destroy();document.querySelector('#fixture').replaceChildren();const {createGalPlayer}=await import('/gal-player.js');window.saved={...choices};window.player=createGalPlayer({container:document.querySelector('#fixture'),reader:{scene:structuredClone(scene),resourceBase:host+'/resource',node:{id:'s:counter',player:{}}},startChoices:choices,onChoices:c=>window.saved=c})},{scene,host,choices})
 await mount()
 const next=()=>page.keyboard.press('ArrowRight')
 await page.getByText('opening',{exact:true}).waitFor()
 await next();await page.locator('.gal-choice[data-value="1"]').click()
 await page.getByText('repeated once',{exact:true}).waitFor()
 await next();await page.locator('.gal-choice[data-value="1"]').click()
 await page.getByText('repeated twice',{exact:true}).waitFor()
 await page.waitForFunction(()=>[...document.querySelectorAll('.gal-bg')].some(e=>getComputedStyle(e).backgroundImage.includes('blue.svg')))
 await next();await page.locator('.gal-choice[data-value="2"]').click()
 await page.getByText('ending',{exact:true}).waitFor()
 await page.waitForFunction(()=>[...document.querySelectorAll('.gal-bg')].some(e=>getComputedStyle(e).backgroundImage.includes('green.svg')))
 await page.keyboard.press('ArrowLeft');await page.locator('.gal-choice[data-value="1"]').click()
 await page.getByText('repeated twice',{exact:true}).waitFor()
 await next();await page.locator('.gal-choice[data-value="2"]').click();await page.getByText('ending',{exact:true}).waitFor()
 const saved=await page.evaluate(()=>window.saved);assert.equal(Object.keys(saved).length,4)
 assert.ok((await page.locator('.gal-stage').boundingBox()).width>800,'full-size player stage')
 await page.screenshot({path:path.join(out,'native-counter-exit.png')})
 await mount(saved)
 // Restore starts at the opening; advancing must replay exactly the saved native decisions.
 for(const text of ['repeated once','repeated twice','repeated twice','ending']){await next();await page.getByText(text,{exact:true}).waitFor()}
 assert.deepEqual(errors,[]);assert.deepEqual(missing,[])
 console.log('PASS browser: native counter menu repeat twice, correct CG references, exit and saved-choice restore; no page/resource errors:',out)
}finally{await browser?.close();await new Promise(r=>server.close(r))}
