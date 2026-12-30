import{initialState,applyCommand}from '../../static/gal-engine.js'
// Bounded MES stack interpreter. Executes data instructions, never Windows code.
export function silkyFunctions(lib){const result=new Map();for(let i=2;i<lib.ops.length;i++){const x=lib.ops[i];if(x.op!==22)continue;const id=lib.ops[i-1],argc=lib.ops[i-2];if(id.op!==50||argc.op!==50||argc.arg<0||argc.arg>32)throw Error('Silky library registration invalid');result.set(id.arg,{argc:argc.arg,start:i+1,end:x.arg})}return result}
export function runSilky(data,library,{decisions=[],maxInstructions=2000000,maxSteps=20000,resolve=x=>x,isCg=name=>/^EV[0-9]/i.test(name),initialContext=null,onNative=null,profile='classic',emoteComposite='native',overlayModel='cg-diff',stage=[1280,720],hotspots=null,menuNative=null,transferJumpMode=null,explorationMenu=null,idleEnd=null}={}){
 const modern=profile!=='classic';const seed=initialContext?structuredClone(initialContext):null,display=seed?.display||initialState(),funcs=silkyFunctions(library),globals=new Map(seed?.globals||[]),events=[],diagnostics={},calls={},stackMaps=new WeakMap();let instructions=0,commands=[],source=0,message=-1,choiceIndex=0,options=[],pending=null,blocked=null,next='',actors=new Map(seed?.actors||[]),actorMemory=new Map(seed?.actorMemory||[])
 if(seed){if(display.bg)commands.push({op:'bg',...display.bg});if(display.bgZoom)commands.push({op:'bgZoom',...display.bgZoom});for(const overlay of display.overlays||[])commands.push({op:'overlay',...overlay});if(display.bgm)commands.push({op:'bgm',src:display.bgm})}
 const emoteSlots=new Set(),movieSlots=new Set(),layerSlots=new Set()
 // overlayModel 'layers' (遺作 re): native(29,[layer,x,name,1,12]) draws a full-canvas AKB on its own numbered layer;
 // higher layer numbers sit on top, inner 11 clears every layer. Default 'cg-diff' keeps the single WASABI diff slot.
 const [stageW,stageH]=Array.isArray(stage)&&stage.length===2&&stage.every(v=>v>0)?stage.map(Number):[1280,720]
 const clearLayers=()=>{for(const slot of layerSlots)emit({op:'overlayOff',slot});layerSlots.clear()}

 const get=(type,k)=>globals.get(type+':'+k)??0,set=(type,k,v)=>globals.set(type+':'+k,v)
 let progressAt=0
 const emit=c=>{commands.push(c);applyCommand(display,c);if(c.op==='text')progressAt=instructions},flush=()=>{if(commands.length){events.push({source,commands});commands=[];if(events.length>maxSteps)throw Error('Silky scene step limit')}}
 const diag=(op,at,args)=>{const key=op;diagnostics[key]=(diagnostics[key]||0)+1;emit({op:'raw',cmd:key,args:JSON.stringify({script:data.name,offset:at,message,args}).slice(0,700)})}
 const resource=(name,kind)=>{const video=modern&&kind==='image'&&/\.akb$/i.test(name)?resolve(name.replace(/\.akb$/i,'.mp4'),'video-optional'):'';const hit=video||resolve(name,kind);if(!hit)diag('unresolved-'+kind,source,name);return hit}
 const arithmetic=(op,a,b)=>{switch(op){case 52:return typeof a==='string'||typeof b==='string'?String(a)+String(b):(a+b)|0;case 53:return(a-b)|0;case 54:return Math.imul(a,b);case 55:return b?Math.trunc(a/b):0;case 56:return b?a%b:0;case 57:return 0;case 58:return +(!!a&&!!b);case 59:return +(!!a||!!b);case 60:return a&b;case 61:return a|b;case 62:return +(a<b);case 63:return +(a>b);case 64:return +(a<=b);case 65:return +(a>=b);case 66:return +(a===b);case 67:return +(a!==b)}}
 const native=(id,args,at,site)=>{
  onNative?.({id,args,at,source,message});calls[id]=(calls[id]||0)+1;const sub=args.at(-1),name=args.find(v=>typeof v==='string'),image=name&&/\.akb$/i.test(name)
  if(modern&&id===29&&sub===40){
   const inner=args.at(-2)
   if(inner===0&&args.some(v=>typeof v==='string'&&/\.psb$/i.test(v))){
    const names=args.filter(v=>typeof v==='string'&&/\.psb$/i.test(v)),target=names.at(-1),src=resource(target.replace(/\.psb$/i,'.emote.psb'),'model'),pos=Number(args[1])||0,slot='silky:emote:'+pos,scale=(Number(args[0])||100)/100
    if(src){emoteSlots.add(slot);emit({op:'stand',slot,parts:[{src:'',emote:{slot,src,...(emoteComposite==='legacy-stencil'?{maskMode:'stencil'}:{}),main:'',x:pos===1?-450:pos===2?450:0,view:/^HG/i.test(target)?'full':'bust',zoom:scale*1.5,top:0.03}}]})}
    return undefined
   }
   if(inner===4){for(const slot of emoteSlots)emit({op:'standOff',slot});emoteSlots.clear();return undefined}
   if(inner===2)return undefined
  }
  if(modern&&id===29&&sub===1002&&name&&/\.vsd$/i.test(name)){
   const src=resource(name.replace(/\.vsd$/i,'.mp4'),'video');if(src){const slot='silky:movie:'+Number(args[0]||0);movieSlots.add(slot);emit({op:'overlay',slot,src,video:true,stage:[1280,720],fit:'contain',z:5,cg:/^HG|^EV_/i.test(name),loop:false})}return undefined
  }
  if(modern&&id===29&&sub===1002&&args.at(-2)===3){for(const slot of movieSlots)emit({op:'overlayOff',slot});movieSlots.clear();return undefined}
  if(modern&&id===29&&sub===5&&name){emit({op:'speaker',segments:[{text:name.replace(/^【|】$/g,'')}]});return undefined}
  // Only a call whose result the script consumes (store / compare / branch / arithmetic) is the exploration menu;
  // titles such as 遺作 re issue native(29,…,43) as a plain UI call and continue straight into dialogue.
  // explorationMenu: null = WASABI subs 42/43/210; [] = none (遺作 re issues 29/43 as a plain UI call); [..] = these subs.
  const menuSubs=Array.isArray(explorationMenu)?explorationMenu:[42,43,210]
  if(modern&&id===29&&menuSubs.includes(sub)&&(sub===42&&args.length===1||sub===43||sub===210&&args.length===2&&args[0]===4||![42,43,210].includes(sub))){
   // This is the native exploration UI, not MES dialogue selection (syscall 20).
   // Its button hit map is not yet decoded: preserve a precise boundary instead
   // of inventing numbered options or choosing a fabricated engine return value.
   blocked={script:data.name,offset:source,message,opcode:'native-29-'+sub}
   diag('native-exploration-menu',at,args);throw STOP
  }
  if(id===29&&image){
   const inner=args.at(-2),nums=args.slice(0,-2).filter(v=>typeof v==='number');let target=name
   if(sub===10)target=name.replace(/\.akb$/i,'.ui.png')
   if(modern&&sub===13&&inner===1&&/_H[0-9]+\.AKB$/i.test(name))target=name.replace(/\.akb$/i,'.face.png')
   const src=resource(target,'image');if(!src)return undefined
   if(sub===12){if(inner===0||modern&&inner===10){emit({op:'overlayOff',slot:'silky:camera'});emit({op:'overlayOff',slot:'silky:cg-diff'});emit({op:'bgZoom',scale:1,x:0,y:0});emit({op:'overlayOff',slot:'silky:bg-video'});const movie=/\.mp4$/i.test(src),poster=movie?resolve(name.replace(/\.akb$/i,'.png'),'image'):src;if(poster)emit({op:'bg',src:poster,cg:isCg(name)});if(movie)emit({op:'overlay',slot:'silky:bg-video',src,video:true,under:true,stage:[1280,720],fit:'contain',z:-100,cg:isCg(name),loop:true})}else if(inner===1&&overlayModel==='layers'){const layer=Number(nums.at(-2))||0,slot='silky:layer:'+layer;layerSlots.add(slot);emit({op:'overlay',slot,src,stage:[stageW,stageH],fit:'none',anchor:[0,0],x:(Number(nums.at(-1))||0)-stageW/2,y:-stageH/2,z:1+layer/100,cg:isCg(name)})}else if(inner===1)emit({op:'overlay',slot:'silky:cg-diff',src,stage:[1280,720],fit:'none',anchor:[0,0],x:(nums.at(-1)||0)-640,y:(nums.at(-2)||0)-360,z:1,cg:true});else diag('image-12-'+inner,at,args);return undefined}
   if(sub===10){if([6,7,8].includes(inner))emit({op:'overlay',slot:'silky:ui:'+inner,src,stage:[1280,720],fit:'none',anchor:[0,0],x:-720,y:-40,scaleX:0.4,scaleY:0.4,z:100+inner});else diag('portrait-10-'+inner,at,args);return undefined}
   if(modern&&sub===13&&inner===17){
    const pos=Number(args.at(-3))||0,scale=Number(args[3])/100,src=resource(name,'image')
    if(!(scale>0&&scale<=4)){diag('actor-layout-17',at,args);return undefined}
    const geometry={stage:[1280,720],fit:'none',anchor:[0.5,0],x:Number(args[0])||0,y:(Number(args[1])||0)-360,scaleX:scale,scaleY:scale,z:10+pos*2}
    actors.set(pos,geometry);actorMemory.set(pos,{geometry,src,name,flags:Number(args[2])||0});emit({op:'overlayOff',slot:'silky:actor:'+pos+':face'});emit({op:'overlay',slot:'silky:actor:'+pos+':body',src,...geometry,kind:'stand'});return undefined
   }
   if(modern&&sub===210&&[1,2].includes(inner)){
    const src=resource(name,'image'),x=Number(args[inner===1?0:2])||0,y=Number(args[inner===1?1:3])||0;emit({op:'overlay',slot:'silky:camera',src,stage:[1280,720],fit:'none',anchor:[0,0],x:-x,y:-y,z:0,cg:isCg(name)});return undefined
   }
   if(sub===13&&[0,1,14].includes(inner)){
    if(inner===0||inner===14){let scale,pos,flags=16,x=0,y=null;const values=nums.slice(-3);if(inner===14&&nums.length>=5){const n=nums.slice(-5);x=n[0];y=n[1];flags=n[2];scale=n[3]/100;pos=n[4]}else if(values.length===3&&args.indexOf(name)===args.length-3){scale=values[0]/100;pos=values[1];flags=values[2]}else if(values.length===3){scale=values[2]/100;pos=values[0];flags=values[1]}else{diag('actor-layout-13',at,args);return undefined}
     if(!(scale>0&&scale<=4)||!Number.isInteger(pos)||pos<0||pos>7){diag('actor-layout-13',at,args);return undefined}
     x+=pos===0?0:pos===1?-300:pos===2?300:0;const geometry={stage:[1280,720],fit:'none',anchor:[0.5,0],x,y:(y??300-700*scale)-360,scaleX:scale,scaleY:scale,z:10+pos*2};actors.set(pos,geometry);actorMemory.set(pos,{geometry,src,name,flags});emit({op:'overlayOff',slot:'silky:actor:'+pos+':face'});emit({op:'overlay',slot:'silky:actor:'+pos+':body',src,...geometry,kind:'stand'})
    }else{const pos=nums.at(-1)||0,previous=actorMemory.get(pos);let geometry=actors.get(pos);if(!geometry&&previous&&previous.name.toUpperCase()===name.replace(/_H[0-9]+(?=\.AKB$)/i,'').toUpperCase()){geometry=previous.geometry;actors.set(pos,geometry);emit({op:'overlay',slot:'silky:actor:'+pos+':body',src:previous.src,...geometry,kind:'stand'})}if(geometry){if(previous)previous.faceSrc=src;emit({op:'overlay',slot:'silky:actor:'+pos+':face',src,...geometry,z:geometry.z+1,kind:'stand'})}else diag('actor-face-without-body',at,args)}return undefined
   }
   diag('image-'+sub+'-'+inner,at,args);return undefined
  }
  if(id===29&&sub===10&&[11,12].includes(args.at(-2))){for(const slot of[6,7,8])emit({op:'overlayOff',slot:'silky:ui:'+slot});return undefined}
  if(id===29&&sub===13&&args.at(-2)===4){const mask=args.at(-3);for(const pos of actors.keys()){if(Number.isInteger(mask)&&!(actorMemory.get(pos)?.flags&mask))continue;emit({op:'overlayOff',slot:'silky:actor:'+pos+':body'});emit({op:'overlayOff',slot:'silky:actor:'+pos+':face'});actors.delete(pos)}return undefined}
  if(id===29&&sub===13&&args.at(-2)===10){const n=args.slice(-5,-2),from=n[2],to=n[1],previous=actorMemory.get(from);if(!previous){diag('actor-move-without-body',at,args);return undefined}const position=i=>i===1?-300:i===2||i===3?300:0,geometry={...previous.geometry,x:previous.geometry.x+position(to)-position(from),z:10+to*2};for(const part of['body','face'])emit({op:'overlayOff',slot:'silky:actor:'+from+':'+part});actors.delete(from);actorMemory.delete(from);actors.set(to,geometry);actorMemory.set(to,{...previous,geometry});emit({op:'overlay',slot:'silky:actor:'+to+':body',src:previous.src,...geometry,kind:'stand'});if(previous.faceSrc)emit({op:'overlay',slot:'silky:actor:'+to+':face',src:previous.faceSrc,...geometry,z:geometry.z+1,kind:'stand'});return undefined}
  if(id===29&&sub===13&&args.at(-2)===2)return undefined // publish the prepared character set
  if(id===29&&sub===12&&args.at(-2)===11){emit({op:'overlayOff',slot:'silky:cg-diff'});clearLayers();return undefined}
  if(id===29&&sub===12&&args.at(-2)===4){emit({op:'bgZoom',merge:true,x:Number(args.at(-4))||0,y:Number(args.at(-3))||0});return undefined}
  if(id===29&&sub===12&&args.at(-2)===5){emit({op:'bgZoom',merge:true,scale:(Number(args.at(-3))||100)/100});return undefined}
  if(id===29&&sub===11){emit({op:'speaker',segments:name?[{text:name.replace(/^【|】$/g,'')}]:[]});return undefined}
  if(id===29&&sub===20&&options.length){
   flush();const key='silky:choice:'+choiceIndex,selected=decisions[choiceIndex++];if(selected===undefined){pending={key,options:options.map(x=>({...x})),source:at};throw STOP}
   if(!options.some(o=>o.value===selected))throw Error('Silky choice value invalid');options=[];return selected
  }
  // menuNative {id,sub} (遺作 re: 1/2): the library menu loop polls this native for the picked op-27 value (raw, -1 = none yet).
  if(menuNative&&id===menuNative.id&&sub===menuNative.sub&&args.length===1&&options.length){
   flush();const key='silky:choice:'+choiceIndex,selected=decisions[choiceIndex++];if(selected===undefined){pending={key,options:options.map(x=>({...x})),source:at};throw STOP}
   if(!options.some(o=>o.value===selected))throw Error('Silky choice value invalid');options=[];return selected-1
  }
  if((id===15||id===16||id===18)&&name&&/\.(ogg|wav|mp3)$/i.test(name)){const kind=id===15?'bgm':id===16?'se':/\.ogg$/i.test(name)?'voice':'se',src=resource(name,kind);if(src)emit({op:kind,src});return undefined}
  if(id===21&&name&&/\.mes$/i.test(name)){next=name.replace(/\.mes$/i,'');if(transferJumpMode!==null&&args.at(-1)===transferJumpMode)throw STOP;return undefined} // transferJumpMode (遺作 re: 0) = jump, nothing after it runs; unset = record the last target (Fuyukuru calls fk028a with mode 1 and continues)
  if(id===22){if(sub===3)flush();return undefined}
  // Engine query defaults are deterministic reader values; no mouse/timer/main-menu loops.
  if(id===25)return 0
  if(id===2)return 0
  if(id===20||id===19||id===23||id===24||id===26)return 0
  if(id===15||id===16||id===18)return sub===7?0:undefined
  if(id===27)return sub===2?0:undefined
  if(id===3)return 0
  if(id===29){if(sub===990)return 0;if(![10,11,12,13,20,1006].includes(sub))diag('native-29-'+sub,at,args);else if(sub===13&&![2,3,4].includes(args.at(-2)))diag('actor-operation-'+args.at(-2),at,args);return undefined}
  if(id===1)return undefined
  diag('syscall-'+id,at,args);return 0
 }
 const STOP=Symbol('choice')
 // A native call always leaves a slot: discarded by the next call's argument splice, read as 0 when a later
 // instruction consumes it (e.g. 遺作 re stores native(29,17) a few pushes later). Never fabricates arguments.
 const VOID=Symbol('void')
 // hotspots {type,verb,area} (遺作 re: 4/21/13): rooms poll the mouse each frame and dispatch
 //   `if var[verb]==V && var[area]==A` blocks. Reading mode tours them in script order: every look/talk block once,
 //   transfer blocks (a .mes jump inside) last; nothing left → the room is done. Off by default.
 const hotspotTests=!hotspots?null:Array.isArray(hotspots.tests)?hotspots.tests:[[hotspots.type,hotspots.verb],[hotspots.type,hotspots.area]]
 const tour=hotspotTests&&hotspotTests.length>=1&&hotspotTests.length<=4&&hotspotTests.every(t=>Array.isArray(t)&&t.length===2&&t.every(Number.isInteger))?{tests:hotspotTests,chains:null,visited:new Set(),done:false,idle:0}:null
 const idle=idleEnd&&Number.isInteger(idleEnd.instructions)&&idleEnd.instructions>0?{instructions:idleEnd.instructions,repeat:idleEnd.repeat!==false,seen:new Map(),fresh:0,hit:false}:null
 const hotspotChains=program=>{
  const o=program.ops,map=new Map(o.map((x,i)=>[x.at,i])),blocks=[]
  for(let i=0;i+4<o.length;i++){
   // block = `50(var) op(type) 50(value) 66` per configured test, joined by 58 (and), then 20(skip)
   let p=i;const values=[]
   for(const[k,[type,v]]of tour.tests.entries()){const q=o.slice(p,p+4);if(q.length<4||q[0].op!==50||q[0].arg!==v||q[1].op!==type||q[2].op!==50||q[3].op!==66){values.length=0;break}values.push(q[2].arg);p+=4;if(k>0){if(o[p]?.op!==58){values.length=0;break}p++}}
   if(values.length!==tour.tests.length||o[p]?.op!==20)continue
   const skip=map.get(o[p].arg);if(skip===undefined)continue
   let exit=false;for(let j=p+1;j<skip;j++)if(o[j].op===51&&typeof o[j].arg==='string'&&/\.mes$/i.test(o[j].arg)){exit=true;break}
   blocks.push({start:i,skip,values,exit})
  }
  const byStart=new Map(blocks.map(b=>[b.start,b])),heads=new Map(),inner=new Set(blocks.filter(b=>byStart.has(b.skip)).map(b=>b.skip))
  for(const b of blocks){if(inner.has(b.start))continue;const chain=[];let c=b;while(c&&chain.length<4096){chain.push(c);c=byStart.get(c.skip)}heads.set(b.start,chain)}
  return heads
 }
 function run(program,locals=[],start=0,end=Infinity,depth=0){
  if(depth>32)throw Error('Silky library call depth limit');let map=stackMaps.get(program);if(!map){map=new Map(program.ops.map((x,i)=>[x.at,i]));stackMaps.set(program,map)}
  const stack=[];let i=start
  const pop=()=>{if(!stack.length)throw Error(`Silky ${program.name} stack underflow @${program.ops[i-1]?.at}`);const v=stack.pop();return v===VOID?0:v}
  while(i<program.ops.length&&program.ops[i].at<end){if(++instructions>maxInstructions)throw Error(`Silky ${data.name} instruction limit @${program.ops[i].at}`)
   // Frame loops that only poll input (e.g. a final click-wait the engine leaves by switching scripts) end the reading run.
   if(idle&&instructions-progressAt>idle.instructions){idle.hit=true;throw STOP}
   if(tour&&program===data){tour.chains||=hotspotChains(data);const chain=tour.chains.get(i);if(chain){
    const all=[...tour.chains.values()].flat(),looks=all.some(b=>!b.exit&&!tour.visited.has(b.start))
    const pick=chain.find(b=>!b.exit&&!tour.visited.has(b.start))||(!looks&&chain.find(b=>b.exit&&!tour.visited.has(b.start)))
    if(pick){tour.idle=0;tour.visited.add(pick.start);tour.tests.forEach(([type,v],k)=>set(type,v,pick.values[k]))}
    else{tour.tests.forEach(([type,v],k)=>set(type,v,k?-1:0));if(++tour.idle>64||all.every(b=>tour.visited.has(b.start))){tour.done=true;throw STOP}} // other chains / timed events get their frames
   }}
   const x=program.ops[i++],op=x.op,v=x.arg;if(program===data)source=x.at
   if(op===50||op===51)stack.push(v)
   else if([2,3,4,5,7,8,9].includes(op))stack.push(get(op,pop()))
   else if(op===6){const k=pop();if(!Number.isInteger(k)||k<0||k>=locals.length)throw Error('Silky library parameter out of bounds');stack.push(locals[k])}
   else if(op>=12&&op<=19){const k=pop(),value=pop(),type=({12:2,13:3,14:4,15:5,17:7,18:8,19:9})[op];if(op===16)locals[k]=value;else set(type,k,value)}
   else if(op===57){pop();stack.push(0)} // native random(max) is unary; deterministic reading mode
   else if(op>=52&&op<=67){const b=pop(),a=pop();stack.push(arithmetic(op,a,b))}
   else if(op===20||op===21){if(op===21||!pop()){const target=map.get(v);if(target===undefined){if(v===end)return stack;throw Error(`Silky ${program.name} bad jump @${x.at}`)}i=target}}
   else if(op===22)i=map.get(v)??program.ops.length
   else if(op===23){const id=pop(),f=funcs.get(id);if(!f)throw Error(`Silky ${data.name} @${source} missing library ${id}`);const args=Array.from({length:f.argc},pop).reverse(),returned=run(library,args,f.start,f.end,depth+1);stack.push(...returned)}
   else if(op===24){const id=pop(),args=stack.splice(0).filter(v=>v!==VOID),returned=native(id,args,x.at,{program,next:i});stack.push(returned===undefined?VOID:returned)}
   else if(op===25){if(idle?.repeat&&program===data){const state=idle.fresh+':'+(tour?.visited.size||0),seen=idle.seen.get(v);if(seen===undefined)idle.fresh++;else if(seen===state){idle.hit=true;throw STOP}idle.seen.set(v,idle.fresh+':'+(tour?.visited.size||0))}flush();message=v;emit({op:'speaker',segments:[]})} // replies re-said with no new message and no new hotspot since = idle frames: the tour ends
   else if(op===26)options=[]
   else if(op===27){const value=pop();let text='';for(let j=i;j<program.ops.length&&program.ops[j].at<v;j++){const o=program.ops[j];if(o.op===10||o.op===11)text+=o.arg;else if(o.op===28)text+='\n'}options.push({value:Number(value)+1,segments:[{text}]});i=map.get(v)??program.ops.length}
   else if(op===10||op===11){const last=commands.at(-1);if(last?.op==='text')last.segments[0].text+=v;else emit({op:'text',segments:[{text:v}]})}
   else if(op===28){const last=commands.at(-1);if(last?.op==='text')last.segments[0].text+='\n'}
   else if(op===1)return stack
   else if(op!==0)diag('opcode-'+op,x.at,v)
  }
  return stack
 }
 try{run(data)}catch(e){if(e!==STOP)throw e}flush()
 return{events,pending,blocked,next,...(tour?{hotspotTour:{visited:tour.visited.size,done:tour.done}}:{}),...(idle?.hit?{idleEnd:true}:{}),instructions,diagnostics,calls,context:{globals:[...globals],actors:[...actors],actorMemory:[...actorMemory],display}}
}
