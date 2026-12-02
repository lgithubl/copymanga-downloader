// Reconstruct one reachable native path for direct entry/thumbnail rendering.
// A live jump additionally carries its actual presentation across branches.
export function wadvPresentationRows(d, ctx, target) {
  if (!target) return []
  const t=d.table,n=Math.min(t.message.length,ctx.options.maxRows),labels=new Map((t.f_label||[]).map((s,i)=>[s,i]).filter(([s])=>s))
  const rowOf=value=>{const [id,label]=String(value||'').split(':');return id?.toLowerCase()===d.id.toLowerCase()?(label?labels.get(label):0):undefined}
  const touches=new Map()
  for(const scene of ctx.scenes)if(scene.kind==='interaction'&&scene.sourceId===d.id){
    const table=ctx.touch[scene.touchId],destinations=[]
    for(const part of ['head','lip','bust','hip'])for(const dest of table?.[part+'_scene']||[])if(dest)destinations.push(dest)
    for(let i=scene.row;i>=0;i--){const flag=t.f_extra?.[i];if(String(flag||'').startsWith('extraButton active:')){destinations.push(flag.slice('extraButton active:'.length));break}if(/extraButton (?:off|nonactive)/.test(flag||''))break}
    touches.set(scene.row,[...(touches.get(scene.row)||[]),...destinations])
  }
  const parent=new Map([[0,null]]),queue=[0]
  for(let head=0;head<queue.length;head++){
    const row=queue[head]
    if(row===target){const path=[];for(let i=row;i!==null;i=parent.get(i))path.push(i);return path.reverse().slice(0,-1)}
    const next=t.next_scene?.[row],choices=[1,2,3].map(i=>t['select_destination'+i]?.[row]).filter(Boolean)
    const edges=next?[rowOf(next)]:choices.length?choices.map(rowOf):[row+1]
    edges.push(...(touches.get(row)||[]).map(rowOf))
    for(const edge of edges)if(Number.isInteger(edge)&&edge>=0&&edge<n&&!parent.has(edge)){parent.set(edge,row);queue.push(edge)}
  }
  return null
}
