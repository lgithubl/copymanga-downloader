// Only explicit native jumps opt in. Preserve presentation, never dialogue,
// choice variables or game saves. A direct entry still has adapter defaults.
const fields=['bg','black','white','movie','live2d','live2ds','spines','stand','stands','overlays','rpgMap','rpgUi','camera','bgm','bgse','bgvoices','ui','bgfx','bgZoom','bgPan']
const memory=new Map(),storageKey=scope=>'copymanga.gal.entry-presentation.'+scope
export function capturePresentation(state){return structuredClone(Object.fromEntries(fields.filter(k=>Object.hasOwn(state||{},k)).map(k=>[k,state[k]])))}
export function saveEntryPresentation(scope,node,version,state){
  const frame={node,version:String(version||''),at:Date.now(),state:capturePresentation(state)}
  memory.set(scope,frame);if(memory.size>32)memory.delete(memory.keys().next().value)
  try{const text=JSON.stringify(frame);if(text.length<256*1024)sessionStorage.setItem(storageKey(scope),text)}catch{}
}
export function loadEntryPresentation(scope,node,version){
  let frame=memory.get(scope)
  if(!frame)try{frame=JSON.parse(sessionStorage.getItem(storageKey(scope))||'null')}catch{}
  return frame?.node===node&&frame.version===String(version||'')&&Date.now()-frame.at<3600000?capturePresentation(frame.state):null
}
export function withEntryPresentation(scene,state){
  if(!state)return scene
  return {...scene,steps:scene.steps.map(step=>({...step,commands:step.commands.map(c=>c.op==='entryPresentation'?{...c,state}:c)}))}
}
