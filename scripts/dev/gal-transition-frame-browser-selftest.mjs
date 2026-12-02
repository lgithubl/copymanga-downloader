import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'@playwright/test')
const app=await fs.readFile('web/static/app.js','utf8')
const open=app.slice(app.indexOf('async function openMediaUnit('),app.indexOf('\nfunction renderMediaReader('))
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})})
const page=await browser.newPage(),errors=[]
let releaseImage
const imageReady=new Promise(resolve=>{releaseImage=resolve})
page.on('pageerror',e=>errors.push(e.message))
await page.route('http://transition.test/**',async route=>{
  const u=new URL(route.request().url())
  if(u.pathname==='/res'){await imageReady;return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="green"/></svg>'})}
  if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<main id="host"><div class="gal-stage"><canvas width="4" height="4"></canvas></div></main>'})
  return route.fulfill({contentType:'text/javascript',body:await fs.readFile('web/static'+u.pathname)})
})
try{
  await page.goto('http://transition.test/')
  await page.evaluate(async source=>{
    const helpers=await import('/gal-transition-frame.js');Object.assign(window,helpers)
    const host=document.querySelector('#host'),stage=host.firstElementChild,canvas=stage.querySelector('canvas')
    canvas.getContext('2d').fillRect(0,0,4,4)
    saveGalTransitionFrame('game','s:next',stage)
    window.currentLibraryItem={type:'gal',itemId:'game'};window.currentMediaReader={type:'gal'}
    window.els={views:[{classList:{contains:()=>true},id:'media-viewer-view'}],mediaReaderContent:host}
    for(const key of ['mediaReaderBack','mediaReaderPrev','mediaReaderNext','mediaSectionSelect','mediaPagePrev','mediaPageNext','mediaReaderTitle','mediaReaderMeta'])els[key]={}
    window.showView=()=>{};window.setMediaViewerMode=()=>{};window.loadReaderWithRecovery=()=>new Promise(()=>{})
    window.openTest=new Function(source+';return openMediaUnit')()
    void openTest('main','s:next')
  },open)
  assert.equal(await page.locator('#host .gal-transition-frame').count(),1,'actual app loader must retain last frame during API wait')
  assert.ok(await page.locator('#host img').getAttribute('src'))
  await page.evaluate(async()=>{
    const {saveGalTransitionFrame,loadGalTransitionFrame,clearGalTransitionFrame}=await import('/gal-transition-frame.js')
    const first=loadGalTransitionFrame('game','s:next')
    if(loadGalTransitionFrame('other-game','s:next'))throw Error('cross-game frame leak')
    if(loadGalTransitionFrame('game','s:other'))throw Error('cross-node frame leak')
    saveGalTransitionFrame('game','s:next',first)
    clearGalTransitionFrame('game','s:next',first.dataset.transitionToken)
    if(!loadGalTransitionFrame('game','s:next'))throw Error('old cleanup erased a newer transition')
  })
  await page.evaluate(async()=>{
    const {createGalPlayer}=await import('/gal-player.js')
    window.player=createGalPlayer({container:document.querySelector('#host'),viewKey:'game',reader:{node:{id:'s:next',markers:[]},resourceBase:'/res',scene:{steps:[{commands:[{op:'bg',src:'slow.svg'},{op:'text',segments:[{text:'new scene'}]}]}]}}})
  })
  await page.waitForTimeout(150)
  assert.equal(await page.locator('.gal-player .gal-transition-frame').count(),1,'cover stays while destination image is loading')
  releaseImage()
  await page.waitForFunction(()=>!document.querySelector('.gal-transition-frame'))
  await page.evaluate(()=>player.destroy())
  assert.deepEqual(errors,[])
  console.log('PASS real app loading path: painted frame retained, game/node isolation and overlapping transition cleanup')
}finally{await browser.close()}
