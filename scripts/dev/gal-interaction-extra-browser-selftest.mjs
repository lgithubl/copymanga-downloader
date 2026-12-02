// Controlled Audio verifies ordinary-player choice/voice timing independently
// of a game's resource pack. Original KKC6 display is verified separately.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import { interactionChoices } from '../../web/library/gal/interaction-choices.mjs'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test')
const browser = await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})})
const page = await browser.newPage(), errors = []
page.on('pageerror',e=>errors.push(e.message))
await page.route('http://inline.test/**',async route=>{
  const u=new URL(route.request().url())
  if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><link rel="stylesheet" href="/style.css"><main id="host"></main>'})
  if(u.pathname==='/favicon.ico')return route.fulfill({status:204})
  try{return route.fulfill({contentType:u.pathname.endsWith('.css')?'text/css':'text/javascript',body:await fs.readFile('web/static'+u.pathname)})}
  catch(e){errors.push(e.message);return route.fulfill({status:404})}
})
const scene={steps:interactionChoices({id:'test',initial:[{op:'set',var:'count',value:0}],rounds:8,extraTriggers:[2,4],areas:[{id:'a',title:'A',commands:[{op:'set',var:'count',calc:'add',value:1},{op:'voice',src:'voice.ogg'},{op:'text',segments:[{text:'reply'}]},{op:'interactionNavigate',node:'native-next',when:[{var:'count',op:'===',value:2}]}]}]})}
try{
  await page.goto('http://inline.test/')
  await page.evaluate(async scene=>{
    window.plays=[]
    window.Audio=class extends EventTarget{
      constructor(src){super();this.src=src;this.paused=true;this.ended=false;this.readyState=4}
      play(){this.paused=false;this.ended=false;plays.push(this);return Promise.resolve()}
      pause(){this.paused=true} removeAttribute(){} load(){}
      finish(){this.paused=true;this.ended=true;this.dispatchEvent(new Event('ended'))}
    }
    Math.random=()=>.99
    localStorage.setItem('copymanga.gal.autoVoiceDelay','0')
    const {createGalPlayer}=await import('/gal-player.js')
    window.player=createGalPlayer({container:document.querySelector('#host'),reader:{scene,resourceBase:'/res',node:{markers:[],player:{autoDelay:0}}},chapter:{jump:n=>{window.destination=n;return true}}})
  },scene)
  assert.equal(await page.locator('.gal-choice:visible').count(),0,'single interaction needs no manual choice')
  await page.waitForFunction(()=>plays.length===1)
  await page.waitForTimeout(800)
  assert.equal(await page.evaluate(()=>plays.length),1,'auto waits for reply voice')
  await page.evaluate(()=>plays.at(-1).finish())
  await page.waitForFunction(()=>plays.length===2,{},{timeout:10000})
  assert.equal(await page.evaluate(()=>player.choices['inline-touch:test:1']),'a','auto reuses last selected part')
  assert.equal(await page.evaluate(()=>window.destination),undefined,'native jump waits for final reply')
  await page.evaluate(()=>plays.at(-1).finish())
  const quota=await page.evaluate(()=>player.choices['inline-touch:test:quota'])
  assert.equal(quota,'4','inclusive random upper endpoint')
  for(let n=3;n<=6;n++){
    await page.waitForFunction(n=>plays.length===n,n,{timeout:10000})
    assert.equal(await page.evaluate(()=>window.destination),undefined,'extra reply finishes before native jump')
    await page.evaluate(()=>plays.at(-1).finish())
  }
  await page.waitForFunction(()=>window.destination==='native-next',{},{timeout:10000})
  const saved=await page.evaluate(()=>({...player.choices}))
  await page.evaluate(({scene,saved})=>{
    player.destroy();Math.random=()=>0;window.destination=undefined;
    return import('/gal-player.js').then(({createGalPlayer})=>{
      window.player=createGalPlayer({container:document.querySelector('#host'),startStep:0,startChoices:saved,
        reader:{scene,resourceBase:'/res',node:{markers:[]}}})
    })
  },{scene,saved})
  await page.waitForFunction(()=>player.choices['inline-touch:test:quota']==='4')
  assert.equal(await page.evaluate(()=>player.choices['inline-touch:test:quota']),quota,'restored progress does not reroll')
  await page.evaluate(()=>player.destroy())
  const bounded={steps:interactionChoices({id:'cap',rounds:1,extraTriggers:[5,5],initial:[],areas:[{id:'a',title:'A',commands:[{op:'voice',src:'voice.ogg'},{op:'text',segments:[{text:'bounded reply'}]}]}]})}
  await page.evaluate(async scene=>{
    plays.length=0;const {createGalPlayer}=await import('/gal-player.js');
    window.player=createGalPlayer({container:document.querySelector('#host'),reader:{scene,resourceBase:'/res',node:{markers:[]}},chapter:{finish:()=>{window.capExited=true}}})
  },bounded)
  await page.waitForFunction(()=>plays.length===1)
  await page.evaluate(()=>plays.at(-1).finish())
  await page.waitForFunction(()=>window.capExited===true)
  assert.equal(await page.locator('.gal-choice:visible').count(),0,'single safety exit does not prompt again')
  await page.evaluate(()=>player.destroy())
  await page.evaluate(async()=>{
    window.nativeSingleDone=false
    const {createGalPlayer}=await import('/gal-player.js')
    const scene={steps:[{commands:[{op:'choice',autoSingle:true,id:'native-single',var:'native-single',options:[{value:1,segments:[{text:'continue'}]}]},
      {op:'goto',node:'next',when:[{var:'native-single',op:'===',value:1}]}]}]}
    window.player=createGalPlayer({container:document.querySelector('#host'),reader:{scene,node:{markers:[]}},chapter:{jump:()=>{window.nativeSingleDone=true;return true}}})
  })
  await page.waitForFunction(()=>window.nativeSingleDone)
  assert.equal(await page.locator('.gal-choice:visible').count(),0,'native single option also skips the prompt')
  await page.evaluate(()=>player.destroy())
  assert.deepEqual(errors,[])
  console.log('PASS delayed choices browser: random quota persisted, two native + four extra voice replies, final voice-end jump and reload without reroll')
}finally{await browser.close()}
