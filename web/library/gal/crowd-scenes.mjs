import {CROWD_STORY_LABELS,crowdStoryMatch} from '../../static/gal-crowd-labels.js'
export {CROWD_STORY_LABELS,crowdStoryMatch}
export function crowdSceneEntries(context, {dir='arc', storyLabels=CROWD_STORY_LABELS}={}) {
  const {ops,strings,labels}=context.program, media=context.media||{}, at=new Map(ops.map((o,i)=>[o[0],i])),special=[],scenes=[],scripts=[]
  const ordered=Object.entries(labels).filter(([,offset])=>at.has(offset)).sort((a,b)=>a[1]-b[1])
  const story=(label)=>crowdStoryMatch(label,storyLabels)
  const thumbFrom=(start)=>{
    for(let i=start;i<Math.min(ops.length,start+4000);i++){
      const [,name,args]=ops[i]
      if(name==='VideoEnd')break
      if(name==='CgFull'||name==='CgFullRep'||(name==='CgMidAuto'&&!/\.psb$/i.test(strings[args[1]]))){
        const s=strings[name==='CgMidAuto'?args[1]:args[0]],hit=media['cg/'+String(s).toLowerCase()]
        if(hit&&!/^bg[a-z]?$|^(?:black|white)$/i.test(s))return hit
      }
    }
    return ''
  }
  const titles=new Map((context.recollections||[]).map(r=>[r.number,r]))
  for(const[label,offset]of ordered){
    const m=/^Mem(\d+)$/.exec(label)
    if(!m)continue
    const number=Number(m[1]),rec=titles.get(number),id='mem'+m[1].padStart(2,'0'),name='replay/'+id+'.crowd'
    scripts.push({name,data:{format:'crowd-scene/1',id,mode:'replay',start:label,number}})
    special.push({id,number,title:rec?.title||'回想'+m[1],summary:rec?.summary||'',script:dir+'/script/'+name,thumbnail:thumbFrom(at.get(offset))})
  }
  special.sort((a,b)=>a.number-b.number)
  for(const[label,offset]of ordered){
    const m=story(label)
    if(!m)continue
    const name='story/'+label+'.crowd'
    scripts.push({name,data:{format:'crowd-scene/1',id:label,mode:'story',start:label}})
    let text=false
    for(let i=at.get(offset)+1;i<Math.min(ops.length,at.get(offset)+20000);i++){
      if(ops[i][1]==='Text'){text=true;break}
      if(ops[i][1]==='Label'&&story(ops[i][2][0]))break
    }
    scenes.push({id:label,chapter:m[1]||label.split('-')[0],title:label,script:dir+'/script/'+name,thumbnail:thumbFrom(at.get(offset)),...(text?{}:{empty:true})})
  }
  return{special,scenes,scripts}
}
