// Native scene chains keep the last painted stage through API and GPU loading.
// Frames are in-memory DOM snapshots, scoped to one game and destination.
let serial=0
const frames=new Map()
export function saveGalTransitionFrame(scope,node,stage,canvases=[]){
  if(!stage)return
  const copy=stage.cloneNode(true),originals=[...stage.querySelectorAll('canvas')]
  for(const [i,canvas]of [...copy.querySelectorAll('canvas')].entries()){
    try{
      const source=canvases.find(c=>c.canvas===originals[i])?.src||originals[i].toDataURL('image/png')
      const image=document.createElement('img');image.src=source;image.className=canvas.className;image.style.cssText=canvas.style.cssText;image.hidden=canvas.hidden;canvas.replaceWith(image)
    }catch{canvas.remove()}
  }
  for(const node of copy.querySelectorAll('[id]'))node.removeAttribute('id')
  for(const node of copy.querySelectorAll('[data-spines]'))node.removeAttribute('data-spines')
  for(const node of copy.querySelectorAll('.gal-choices'))node.remove()
  copy.dataset.transitionToken=String(++serial)
  copy.classList.add('gal-transition-frame');copy.inert=true;copy.setAttribute('aria-hidden','true');copy.tabIndex=-1
  copy.style.pointerEvents='none'
  const width=stage.getBoundingClientRect().width;if(width>0)copy.style.maxWidth=width+'px'
  frames.set(scope,{node,stage:copy,at:Date.now()});if(frames.size>8)frames.delete(frames.keys().next().value)
}
export function loadGalTransitionFrame(scope,node){
  const frame=frames.get(scope)
  return frame?.node===node&&Date.now()-frame.at<120000?frame.stage.cloneNode(true):null
}
export function clearGalTransitionFrame(scope,node,token){const frame=frames.get(scope);if(frame?.node===node&&(!token||frame.stage.dataset.transitionToken===token))frames.delete(scope)}
