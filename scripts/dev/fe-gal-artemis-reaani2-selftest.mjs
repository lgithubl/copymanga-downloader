// Original-sample import/layout/reader/resource and actual browser display test.
// Repackages only verified collected ranges; uncollected media are absent,
// never zero-filled and mistaken for original files. Source game stays read-only.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { buildPf8 } from './make-artemis-fixture.mjs'
import { pf8Decrypt } from '../../web/library/gal/pf8.mjs'
import { createGalHandler } from './gal-handler-compat.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { stateAt } from '../../web/static/gal-engine.js'

if (!process.env.REAANI2_COLLECT_ROOT) {
  console.log('SKIP set REAANI2_COLLECT_ROOT to a local g01 original-range collection')
  process.exit(0)
}
const source = path.resolve(process.env.REAANI2_COLLECT_ROOT)
const out = path.resolve(process.env.REAANI2_TEST_OUT || '.cache/gal-reaani2-display-' + Date.now())
const media = out + '/sample', report = JSON.parse(await fs.readFile(source + '/__reaani2/index.json'))
assert.deepEqual(report.omitted, [], 'complete script and requested-media collection required')
await fs.mkdir(media, { recursive: true })
for (const archive of report.archives) {
  const rows = []
  for (const record of report.files.filter(f => f.source === archive.source && f.member)) {
    const raw = await fs.readFile(path.join(source, record.name))
    assert.equal(createHash('sha256').update(raw).digest('hex'), record.sha256)
    rows.push({ name: record.member, data: pf8Decrypt(raw, archive.headHex.startsWith('706636') ? null : Buffer.from(archive.indexSha1, 'hex')) })
  }
  const bytes = buildPf8(rows, { encrypt: !archive.headHex.startsWith('706636') })
  if (archive.headHex.startsWith('706636')) bytes[2] = 0x36
  await fs.writeFile(path.join(media, archive.source), bytes)
}
const dataDir = out + '/data'
const handler = createGalHandler({ dataDir, safeSegment:v=>String(v).replace(/[^\w.-]/g,'_'), pathExists:async p=>fs.stat(p).then(()=>true,()=>false),getConfig:()=>({mediaImportProfiles:{'gal-import':{rootDir:media,adapters:['artemis::ast']}}}) })
const imported = await handler.importFromSource({options:{adapters:['artemis::ast'],config:{game:{id:'artemis::pathconfigured',title:'Original Reaani2 sample'}}}})
const item=imported.items[0],id=item.itemId
const layout=await generateTags({item,script:{id:'gal-layout',version:'2.94.2',options:{overrides:[{path:'*'+media,config:{compatibility:{artemis:'sequential-table-v1'}}}]} }})
await handler.internals.updateItem(id,it=>({...it,config:{...it.config,...layout.itemPatch.gal.config}}))
const reader = sectionId => handler.getReaderContent(id,'main',{sectionId})
const home=await reader('')
assert.ok(!home.node.problems?.some(p=>p.level==='error'),JSON.stringify(home.node.problems))
assert.ok(home.node.items.some(n=>n.id==='v:special'||n.id.includes('special')),'special-scene entry')
const special=await reader('v:special')
assert.equal(special.node.total,54,'native replay table, not an H-suffix approximation')
for (const entry of special.node.items) {
  const replay=await reader(entry.node)
  assert.ok(replay.scene?.stats.messages>0,entry.node)
}
const opening=await reader('s:Reaani2_011/共通02.ast')
assert.equal(opening.scene.stats.messages,223)
assert.ok(opening.scene.stats.voices.resolved===opening.scene.stats.voices.referenced,JSON.stringify(opening.scene.stats))
const branching=await reader('s:Reaani2_011/共通41.ast')
const gotos=branching.scene.steps.flatMap(s=>s.commands).filter(c=>c.op==='goto'&&c.script.includes('::point'))
assert.equal(gotos.length,3)
for (const cmd of gotos) {
  assert.ok(cmd.node?.includes('::point'),JSON.stringify(cmd))
  const branch=await reader(cmd.node)
  assert.ok(branch.scene.stats.messages>0)
}
const cg=await reader('s:Reaani2_011/りの02.ast::scene')
const voice=opening.scene.steps.flatMap(s=>s.commands).find(c=>c.op==='voice').src
const audio=await handler.getResource(id,voice)
assert.equal(audio.body.toString('ascii',0,4),'OggS')
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'@playwright/test')
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--autoplay-policy=no-user-gesture-required']})
const page=await browser.newPage({viewport:{width:1440,height:1000}}), errors=[],missing=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('http://reaani2.test/**',async route=>{
  const u=new URL(route.request().url())
  try {
    if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<link rel="stylesheet" href="/style.css"><main id="host" style="height:950px"></main>'})
    if(u.pathname==='/favicon.ico')return route.fulfill({status:204})
    if(u.pathname==='/media/') { const r=await handler.getResource(id,u.searchParams.get('path'));return route.fulfill({contentType:r.contentType,body:r.body}) }
    return route.fulfill({contentType:u.pathname.endsWith('.css')?'text/css':'text/javascript',body:await fs.readFile('web/static'+u.pathname)})
  } catch(error) { missing.push(u.pathname+u.search+': '+error.message);return route.fulfill({status:404,body:error.message}) }
})
try {
  await page.goto('http://reaani2.test/')
  const mount=async(r,step,file)=>{
    await page.evaluate(async({r,step})=>{window.player?.destroy();const{createGalPlayer}=await import('/gal-player.js');r.resourceBase='/media/';window.player=createGalPlayer({container:document.getElementById('host'),reader:r,startStep:step})},{r,step})
    await page.waitForFunction(()=>document.querySelector('.gal-text')?.textContent?.length>0)
    await page.waitForLoadState('networkidle')
    if (stateAt(r.scene, step).bg?.src) {
      await page.waitForFunction(() => [...document.querySelectorAll('.gal-bg')].some(e => e.style.backgroundImage.includes('url(')))
      await page.evaluate(async () => { for (const e of document.querySelectorAll('.gal-bg')) { const m=e.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/);if(m){const im=new Image();im.src=m[1];await im.decode()} } })
      await page.waitForTimeout(1500)
    }
    await page.screenshot({path:out+'/'+file+'.png'})
  }
  await mount(opening,1,'dialogue-and-voice')
  const duration=await page.evaluate(async src=>{const r=await fetch('/media/?path='+encodeURIComponent(src));const ctx=new AudioContext();const b=await ctx.decodeAudioData(await r.arrayBuffer());await ctx.close();return b.duration},voice)
  assert.ok(duration>0)
  const standStep=opening.scene.steps.findIndex((s,i)=>stateAt(opening.scene,i).overlays.some(p=>p.kind==='stand'))
  assert.ok(standStep>=0,'original standing portrait composition')
  await mount(opening,standStep,'original-portrait')
  const ink=await page.evaluate(()=>[...document.querySelectorAll('canvas.gal-overlay')].some(c=>c.width&&c.height&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0)))
  assert.ok(ink,'original portrait must produce visible canvas pixels')
  await mount(cg,0,'original-cg')
  const size=await page.evaluate(async()=>{const e=[...document.querySelectorAll('.gal-bg')].find(e=>e.style.backgroundImage.includes('url('));if(!e)return null;const m=e.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/);const im=new Image();im.src=m[1];await im.decode();return[im.naturalWidth,im.naturalHeight]})
  assert.ok(size?.[0]>500&&size[1]>300,'actual original CG image decoded')
  assert.deepEqual(errors,[])
  assert.deepEqual(missing,[])
  await fs.writeFile(out+'/result.json',JSON.stringify({id,nativeReplays:special.node.total,messages:opening.scene.stats.messages,voices:opening.scene.stats.voices,images:opening.scene.stats.images,standStep,duration,cgSize:size,errors,missing},null,2))
  console.log('PASS original import/layout/list → dialogue and voice decode → visible original portrait pixels → CG image; all three native choice label targets open. '+out)
} finally {await browser.close()}
