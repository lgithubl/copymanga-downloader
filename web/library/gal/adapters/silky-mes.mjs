import{createOptionsReader,safeRegex}from'./options-merge.mjs'
import{completeJsonSamples}from'../context-complete-json.mjs'
import{createIndexResolver}from'../resolve.mjs'
import{runSilky}from'../silky-vm.mjs'
import{compileReadGraph}from'../read-graph.mjs'
export const ADAPTER_ID='silky::mes'
export const DEFAULT_OPTIONS={resDir:'arc/res',scriptDir:'arc/script',library:'LIBLARY',entryFrom:{},profile:'classic',emoteComposite:'native',storyPattern:'^FK[0-9_]',specialPattern:'',maxInstructions:2000000,maxSteps:20000,maxBranches:8,maxPasses:8,maxCommands:200000,cgMatch:'(?:^|/)EV[0-9]',overlayModel:'cg-diff',stage:[1280,720],hotspots:null,menuNative:null,transferJumpMode:null,explorationMenu:null,idleEnd:null}
const options=createOptionsReader(DEFAULT_OPTIONS)
export const sniff=t=>/^\s*\{\s*"format"\s*:\s*"silky-mes\/1"/.test(String(t))
const data=t=>{try{const d=JSON.parse(t);return d.format==='silky-mes/1'&&Array.isArray(d.ops)?d:null}catch{return null}}
export const contextDirs=o=>[options(o).resDir,options(o).scriptDir]
export const contextTextFilter=o=>{const cfg=options(o),names=new Set([cfg.library,...Object.values(cfg.entryFrom||{}).map(x=>x.script)].map(x=>String(x).toUpperCase()+'.SMES'));return rel=>names.has(rel.split('/').at(-1)?.toUpperCase())||rel.endsWith('/silky-native-catalog.json')}
export const contextWalkLimit=800000,contextSampleLimit=10000
export async function prepare({options:o,files=[],texts={},toResourcePath,resourceResolve,mediaDir}){
 const cfg=options(o);if(mediaDir)texts=await completeJsonSamples({texts,files,mediaDir},contextTextFilter(o))
 const scripts=Object.entries(texts).map(([rel,t])=>({rel,data:data(t)})).filter(x=>x.data),library=scripts.find(x=>x.data.name.toUpperCase()===cfg.library.toUpperCase())?.data
 const resolver=createIndexResolver({index:new Set(files.map(x=>toResourcePath?toResourcePath(x):x)),cfg:{...resourceResolve,caseInsensitive:true}}),all=[]
 for(const rel of files.filter(x=>/\.smes$/i.test(x))){const name=rel.split('/').at(-1).replace(/\.smes$/i,'');if(!safeRegex(cfg.storyPattern)?.test(name))continue;const node={id:rel,script:rel,title:name};all.push(node)}
 const entries={};if(library)for(const[name,entry]of Object.entries(cfg.entryFrom||{})){const source=scripts.find(x=>x.data.name.toUpperCase()===String(entry.script).toUpperCase())?.data;if(!source)throw Error('Silky entry source missing: '+entry.script);const previous=runSilky(source,library,{decisions:entry.decisions||[],resolve:(name)=>resolver.resolve(name.replace(/\.akb$/i,'.png'))||name.replace(/\.akb$/i,'.png'),maxInstructions:cfg.maxInstructions,maxSteps:cfg.maxSteps});if(previous.pending||previous.next.toUpperCase()!==name.toUpperCase())throw Error('Silky entry source does not reach '+name);entries[name.toUpperCase()]=previous.context}
 const native=Object.values(texts).map(t=>{try{return JSON.parse(t)}catch{return null}}).find(d=>d?.format==='silky-native-catalog/1');const sort=a=>a.sort((x,y)=>x.title.localeCompare(y.title,'ja',{numeric:true}));sort(all)
 const leaves=native?.scenes.map(s=>({...s,id:s.script,...(s.thumb?{thumb:toResourcePath?toResourcePath(s.thumb):s.thumb}:{})}))||[]
 const group=(id,title,children)=>({id,title,children,thumb:children.find(c=>c.thumb)?.thumb||'',thumbs:[...new Set(children.map(c=>c.thumb).filter(Boolean))].slice(0,6)})
 return{cfg,library,entries,resolver,hasIndex:files.length>0,catalogTree:native?{children:[group('special','特殊场景',leaves.filter(s=>s.special)),group('story','剧情',leaves.filter(s=>!s.special))]}:{children:[{id:'story',title:'剧情',children:all}]}}
}
export const catalog=ctx=>ctx?.catalogTree
export function parse(text,ctx={},meta={}){
 const d=data(text);if(!d)throw Error('不是 Silky MES 剧情');if(!ctx.library)throw Error('缺少 Silky LIBLARY.LIB，请执行 gal-layout 并检查 script.arc')
 const cfg=ctx.cfg||options(meta.options),nodes=[],stats={messages:0,choices:0,raw:{},unresolved:{},notes:['Silky MES 只读解释；随机数固定为0。未支持的原生效果保留脚本、偏移及源消息诊断；探索菜单尚未接入时停止于菜单，独立剧情可从列表进入。']};if(cfg.emoteComposite==='legacy-stencil')stats.notes.push('E-mote 三个以上区域的复合蒙版使用兼容裁剪；双区域眼部蒙版保留。复杂模型控制与嘴型仍见未支持指令。');const leaves=[];let branches=0
 const resolve=(name,kind)=>{const target=name.replace(/\.akb$/i,'.png'),hit=ctx.resolver?.resolve(target)||(!ctx.hasIndex?target:'');if(!hit&&kind!=='video-optional')stats.unresolved[target]=(stats.unresolved[target]||0)+1;return hit}
 const cg=safeRegex(cfg.cgMatch)
 const compile=(decisions,prefix=0,seen=new Map())=>{
  if(++branches>cfg.maxBranches)throw Error('Silky choice branch limit')
  const run=runSilky(d,ctx.library,{decisions,maxInstructions:cfg.maxInstructions,maxSteps:cfg.maxSteps,profile:cfg.profile,emoteComposite:cfg.emoteComposite,overlayModel:cfg.overlayModel,stage:cfg.stage,hotspots:cfg.hotspots,menuNative:cfg.menuNative,transferJumpMode:cfg.transferJumpMode,explorationMenu:cfg.explorationMenu,idleEnd:cfg.idleEnd,resolve,initialContext:ctx.entries?.[d.name.toUpperCase()],isCg:name=>Boolean(cg?.test(name))});if(run.blocked){stats.incomplete||=[];stats.incomplete.push(run.blocked)}Object.assign(stats.raw,run.diagnostics);for(const e of run.events)for(const c of e.commands)if(c.op==='stand'&&c.parts?.some(p=>p.emote)){stats.emote||={referenced:0,resolved:0};stats.emote.referenced++;stats.emote.resolved++}
  const start=nodes.length
  for(const e of run.events.slice(prefix)){nodes.push({commands:e.commands,source:e.source,endStep:e.commands.some(c=>c.op==='text'),next:nodes.length+1});for(const c of e.commands)if(c.op==='text')stats.messages++}
  // A menu that comes back with identical variables (遺作 re "keep climbing") links to its ancestor instead of unrolling forever.
  const loopKey=run.pending&&run.pending.source+'|'+JSON.stringify([...run.context.globals].filter(([,v])=>v!==0).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0))
  if(run.pending&&seen.has(loopKey)){const back=seen.get(loopKey);if(nodes.length===start)return back;nodes.at(-1).next=back;return start}
  if(run.pending){const c=run.pending,choiceNode=nodes.length;stats.choices++;seen=new Map(seen).set(loopKey,choiceNode);nodes.push({commands:[{op:'choice',var:c.key,options:c.options}],source:c.source,endStep:true,next:choiceNode+1})
   const tests=c.options.slice(0,-1).map(option=>{const at=nodes.length;nodes.push({test:{var:c.key,op:'==',value:option.value},yes:-1,no:-1,commands:[],source:c.source});return at})
   const children=c.options.map(option=>compile([...decisions,option.value],run.events.length,seen))
   if(!tests.length)nodes[choiceNode].next=children[0]
   for(let i=0;i<tests.length;i++){nodes[tests[i]].yes=children[i];nodes[tests[i]].no=tests[i+1]??children.at(-1)}
  }else{if(nodes.length===start)nodes.push({commands:[],source:0,next:-1});nodes.at(-1).next=-1;leaves.push({node:nodes.length-1,script:run.next})}
  return nodes.length===start?-1:start
 }
 compile([]);const next=leaves.length&&leaves[0].script&&leaves.every(x=>x.script===leaves[0].script)?leaves[0].script:'';if(!next)for(const leaf of leaves)if(leaf.script)nodes[leaf.node].commands.push({op:'goto',script:leaf.script});const result=compileReadGraph(nodes,{maxPasses:cfg.maxPasses,maxCommands:cfg.maxCommands,stats});if(next)result.next={script:next};return result
}
export const silkyMesAdapter={id:ADAPTER_ID,label:'Silky / Azurite MES',catalogViews:true,sniff,parse,prepare,contextDirs,contextTextFilter,contextWalkLimit,contextSampleLimit,catalog}
