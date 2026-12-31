// Selected-path continuation for native menus whose counters make exhaustive branch expansion unbounded.
// All inputs are already decoded data. No executable, archive decoder, network or new runtime dependency.
import {applyCompiledClassify} from './gal-audio-classify.js'
import {runCrowd} from './gal-crowd-vm.js'
export function materializeCrowdRead(source,choices={}){
  const data=source.nativeRead
  if(data?.format!=='crowd-read/1')return source
  const {program,media,heroNames,scene,cfg}=data,ctx={program,media,heroNames},steps=[]
  const stats={script:scene.start,messages:0,choices:0,raw:{},rawAt:{},unresolved:{},unresolvedAt:{},notes:['循环选项按当前选择续读；步数随已选择路线展开。未实现演出保留源脚本和偏移诊断。']}
  let resume=null,executed=0,next,complete=false
  for(let visit=0;visit<=Math.min(2048,cfg.maxNativeDecisions||512);visit++){
    const r=runCrowd(ctx,scene,cfg,resume);executed+=r.executed
    for(const k of ['raw','unresolved'])for(const[n,c]of Object.entries(r.stats[k]))stats[k][n]=(stats[k][n]||0)+c
    for(const[n,ats]of Object.entries(r.stats.unresolvedAt))stats.unresolvedAt[n]=[...new Set([...(stats.unresolvedAt[n]||[]),...ats])].slice(0,8)
    for(const[n,ats]of Object.entries(r.stats.rawAt))stats.rawAt[n]=[...new Set([...(stats.rawAt[n]||[]),...ats])].slice(0,8)
    for(const e of r.events){steps.push({index:steps.length,source:e.source,commands:e.commands});stats.messages+=e.commands.filter(c=>c.op==='text').length}
    if(r.blocked)(stats.incomplete||=[]).push(r.blocked)
    if(!r.pending){complete=!r.blocked;if(r.next)next=data.targets.find(t=>t.script===r.next)||{script:r.next};break}
    const p=r.pending,id='crowd:'+scene.id+':'+p.source+':'+visit,command={op:'choice',id,var:p.key,options:p.options}
    steps.push({index:steps.length,source:p.source,flow:true,commands:[command]});stats.choices++
    const picked=choices[id]
    if(!p.options.some(o=>String(o.value)===String(picked)))break
    if(executed>cfg.maxTotalInstructions||steps.length>cfg.maxSteps||visit===(cfg.maxNativeDecisions||512)){
      ;(stats.incomplete||=[]).push({reason:'native-reading-budget',at:p.source})
      steps.push({index:steps.length,commands:[{op:'raw',cmd:'native-reading-budget',args:scene.start+' @'+p.source}]});break
    }
    resume={...p.snapshot,pc:new Map(p.cases).get(Number(picked))}
  }
  if(data.classify?.length)stats.classified=applyCompiledClassify(steps,data.classify)
  stats.executedInstructions=executed;stats.nativeRead=true;stats.complete=complete
  return{...source,steps,stats,nativeRead:data,...(next?{next}:{next:undefined})}
}
