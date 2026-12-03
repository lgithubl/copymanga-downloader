// Opt-in original-media verification. Requires bounded AdvHD collector evidence
// rehydrated under ADVHD_EVIDENCE_DIR; no copyrighted game data is committed.
// Uses production import/layout/list/scene/resource paths and browser renderer.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {createRequire} from 'node:module';
import {generateTags} from '../../scripts/tag-scripts/gal-layout/main.js';
import {createGalHandler} from '../../scripts/dev/gal-handler-compat.mjs';
import {virtualEntry,virtualIndex} from '../../web/library/gal/containers.mjs';
import {stateAt} from '../../web/static/gal-engine.js';
const base=path.resolve(process.env.ADVHD_EVIDENCE_DIR||'.cache/gal-advhd-20261204'),repo=process.cwd(),cases=[],games=new Map();
for(const game of ['koakumanurse','harameido']){
 const root=path.join(base,'runtime',game),report=JSON.parse(await fs.readFile(path.join(base,game+'-report.json')));
 const handler=createGalHandler({dataDir:path.join(base,'original-import',game),safeSegment:v=>String(v).replace(/[^\w.-]/g,'_'),pathExists:p=>fs.stat(p).then(()=>true,()=>false),getConfig:()=>({mediaImportProfiles:{'gal-import':{rootDir:root,adapters:['advhd::ws2']}}})});
 const item=(await handler.importFromSource({options:{adapters:['advhd::ws2'],config:report.importConfig}})).items[0];
 const tags=await generateTags({item,script:{id:'gal-layout',version:'2.92.1',options:{}}});assert.ok(tags.itemPatch?.gal?.config);await handler.patchItemMetadata(item.itemId,{gal:tags.itemPatch.gal});
 const current=await handler.getItem(item.itemId),config=current.config;
 const home=await handler.getReaderContent(item.itemId,'main',{}),dirItem=home.node.items.find(i=>i.title==='Rio1');assert.ok(dirItem,JSON.stringify(home.node.problems));
 const dir=await handler.getReaderContent(item.itemId,'main',{sectionId:dirItem.node}),special=dir.node.items.find(i=>i.title==='特殊场景');assert.ok(special,game+' special folder');
 const specials=await handler.getReaderContent(item.itemId,'main',{sectionId:special.node});console.log('LIST',game,'stories',dir.node.items.filter(i=>i.type==='script').length,'specials',specials.node.items.length);
 const v=await virtualIndex({mediaDir:root,config});
 const covered=src=>{const hit=[...v.map.values()].find(h=>h.rel?.endsWith('/'+src)||h.rel===src||h.rel?.endsWith('/arc/res/'+src));if(!hit)return false;const source=path.relative(root,hit.file).replaceAll('\\','/');return report.files.some(f=>f.source===source&&f.offset<=hit.offset&&f.offset+f.bytes>=hit.offset+hit.size)};
 games.set(game,{root,config,covered});
 for(const name of game==='koakumanurse'?['01-01','03-04_H1']:['HM_e001','HM_e008_H']){
  const card=dir.node.items.find(i=>i.title===name);assert.ok(card,name);const reader=await handler.getReaderContent(item.itemId,'main',{sectionId:card.node});assert.ok(reader.scene?.steps?.length);assert.ok(!reader.scene.stats.truncated);
  let picked=-1,expect=null;
  for(let i=0;i<reader.scene.steps.length;i++){
   const state=stateAt(reader.scene,i),images=[state.bg?.src,state.bg?.over,...(state.stands||[]).flatMap(s=>(s.parts||[]).map(p=>p.src))].filter(Boolean),voice=reader.scene.steps[i].commands.find(c=>c.op==='voice')?.src;
   if(images.length&&images.every(covered)&&(!voice||covered(voice))){picked=i;expect={images,voice:voice||('Voice/'+(game==='koakumanurse'?(name.includes('_H')?'MAN_0224.ogg':'MAN_0001.ogg'):(name.includes('_H')?'TOK_1116.ogg':'IYO_0436.ogg'))),stands:state.stands?.length||0};if(voice||game==='koakumanurse')break}
  }
  assert.ok(picked>=0,game+'/'+name+' has no captured renderable step');const id=cases.length;reader.resourceBase='/resource/'+game;cases.push({id,game,name,reader,step:picked,expect});console.log('CASE',JSON.stringify({id,game,name,step:picked+1,expect}));
 }
}
const types={'.js':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.ogg':'audio/ogg','.svg':'image/svg+xml','.woff2':'font/woff2'};
const omissions=[];
const server=http.createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1');if(u.pathname==='/verify'){res.setHeader('Content-Type','text/html');return res.end('<link rel="stylesheet" href="/style.css"><main class="media-reader-content media-gal" id="root" style="height:100vh"></main><script type="module">import{createGalPlayer}from"/gal-player.js";const c=await(await fetch("/case?"+location.search.slice(1))).json();window.player=createGalPlayer({container:document.querySelector("#root"),reader:c.reader,startStep:c.step,viewKey:"verify-"+c.id});window.ready=true;</script>')}
 if(u.pathname==='/case'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(cases[Number(u.searchParams.get('id'))]))}
 if(u.pathname.startsWith('/resource/')){const game=u.pathname.split('/')[2],g=games.get(game),src=u.searchParams.get('path');if(!g.covered(src)){omissions.push({game,src});res.statusCode=424;return res.end('Not collected in bounded evidence; not an original game error')}const entry=await virtualEntry({mediaDir:g.root,config:g.config,rels:[src,'arc/res/'+src]});assert.ok(entry,src);const data=await entry.read();res.setHeader('Content-Type',types[path.extname(src)]||'application/octet-stream');return res.end(data)}
 const rel=decodeURIComponent(u.pathname).replace(/^\//,'');assert.ok(!rel.split('/').includes('..'));const data=await fs.readFile(path.join(repo,'web/static',rel));res.setHeader('Content-Type',types[path.extname(rel)]||'application/octet-stream');res.end(data)
 }catch(e){res.statusCode=500;res.end(e.stack)}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
const{chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'@playwright/test');const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--autoplay-policy=no-user-gesture-required']});
try{for(const c of cases){const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url+'/verify?id='+c.id);await page.waitForFunction(()=>window.ready);await page.waitForFunction(()=>document.querySelector('.gal-text')?.textContent?.length>0,null,{timeout:45000});await page.waitForTimeout(500);
 const media=await page.evaluate(()=>({background:[...document.querySelectorAll('.gal-bg')].map(e=>e.style.backgroundImage).filter(Boolean),canvas:[...document.querySelectorAll('canvas.gal-stand')].map(c=>{const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let visible=0;for(let i=3;i<p.length;i+=4)if(p[i]>0)visible++;return{width:c.width,height:c.height,visible}})}));
 for(const img of c.expect.images){const dimensions=await page.evaluate(async src=>{const b=await(await fetch(src)).blob(),i=await createImageBitmap(b);return[i.width,i.height]},'/resource/'+c.game+'?path='+encodeURIComponent(img));assert.ok(dimensions[0]>0&&dimensions[1]>0)}
 const audio=await page.evaluate(src=>new Promise((resolve,reject)=>{const a=new Audio(src);a.onloadedmetadata=()=>resolve({duration:a.duration});a.onerror=()=>reject(Error('audio decode '+a.error?.code))}),'/resource/'+c.game+'?path='+encodeURIComponent(c.expect.voice));assert.ok(audio.duration>0);assert.deepEqual(errors,[]);if(c.expect.stands)assert.ok(media.canvas.some(c=>c.visible>1000));
 await page.screenshot({path:path.join(base,c.game+'-'+c.name+'-original.png')});console.log('PASS REAL BROWSER',JSON.stringify({game:c.game,script:c.name,line:c.step+1,media,audio}));await page.close()}
 await fs.writeFile(path.join(base,'original-sample-omissions.json'),JSON.stringify(omissions,null,2));console.log('Bounded sample omissions (e.g. BGM, not original missing)',JSON.stringify(omissions));
}finally{await browser.close();await new Promise(r=>server.close(r))}
