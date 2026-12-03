import { thumbUrl, CARD_THUMB_WIDTH } from './thumb-cycle.js'
const el = (tag, cls = '', text = '') => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n }
const isScene = card => card.type === 'script' && typeof card.node === 'string'
export function createGalFavorites({ reader, host, onOpen }) {
  const api = String(reader.resourceBase || '').replace(/\/resource$/, '') + '/scene-favorites'
  let nodes = new Set(reader.favorites?.nodes || []), busy = false, destroyed = false, generation = 0
  const buttons = new Map(), dialogs = new Set(), loaders = new Set()
  const entry = el('button', 'gal-btn gal-favorites-entry'), batch = el('button', 'gal-favorites-batch', '收藏当前页有封面的场景')
  entry.type = batch.type = 'button'
  entry.addEventListener('click', () => onOpen('x:favorites', 'child'))
  const status = el('div', 'gal-favorites-status'); status.setAttribute('role','status'); host.append(status)
  function refresh() {
    entry.textContent = `★ 收藏场景（${nodes.size}）`
    const rootTitle=host.querySelector('.gal-favorites-root .gal-card-title');if(rootTitle)rootTitle.textContent=`收藏场景（${nodes.size}）`
    batch.disabled = busy || !reader.node.items.some(isScene)
    for (const [node, list] of buttons) for (const button of list) {
      const saved = nodes.has(node)
      button.textContent = saved ? '★' : '☆'; button.classList.toggle('is-favorite', saved)
      button.title = saved ? '取消收藏场景' : '收藏场景'; button.setAttribute('aria-label',button.title); button.setAttribute('aria-pressed',String(saved)); button.setAttribute('aria-disabled',String(busy))
    }
  }
  async function request(patch) {
    const response = await fetch(api, patch ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(patch)} : {})
    const body = await response.json()
    if (!response.ok) throw Error(body.error || `HTTP ${response.status}`)
    if (!destroyed) { nodes = new Set(body.nodes); refresh() }
    return body
  }
  async function save(patch) {
    if (busy) return
    busy = true; refresh(); status.textContent = '正在保存收藏…'
    try {
      const result = await request(patch)
      if (destroyed) return
      status.textContent = `已添加 ${result.added} 个，取消 ${result.removed} 个 · 共 ${result.count} 个收藏场景`
      if (reader.node.id.startsWith('x:favorites')) onOpen(reader.node.id, 'self')
      return result
    } catch(e) { if(!destroyed)status.textContent = `收藏保存失败：${e.message}`; throw e }
    finally { busy = false; if(!destroyed)refresh() }
  }
  function attach(card) {
    const button = el('span','gal-card-favorite'); button.tabIndex = 0; button.setAttribute('role','button')
    if(!buttons.has(card.node))buttons.set(card.node,new Set());buttons.get(card.node).add(button)
    const run = event => { event.preventDefault();event.stopPropagation();if(!busy)save(nodes.has(card.node)?{remove:[card.node]}:{add:[card]}).catch(()=>{}) }
    button.addEventListener('click',run)
    button.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' ')run(event);else event.stopPropagation()})
    button.addEventListener('dblclick',event=>event.stopPropagation());refresh();return button
  }
  function imageWorks(url) {
    return new Promise(resolve=>{
      const img = new Image(); let settled = false
      const finish = good => { if(settled)return;settled=true;clearTimeout(timer);img.onload=img.onerror=null;loaders.delete(cancel);resolve(good?url:'') }
      const cancel = ()=>finish(false);loaders.add(cancel)
      const timer=setTimeout(cancel,8000);img.onload=()=>finish(img.naturalWidth>0);img.onerror=cancel;img.src=url
    })
  }
  async function cover(card) {
    const renders = card.renders?.length ? card.renders : card.render?.key ? [card.render] : []
    const thumbs = card.thumbs?.length ? card.thumbs : card.thumb ? [card.thumb] : []
    const urls = [...thumbs.map(p=>thumbUrl(reader.resourceBase,p,CARD_THUMB_WIDTH)),...renders.filter(r=>r?.key).map(r=>api.replace(/scene-favorites$/,'render-thumb')+'?key='+encodeURIComponent(r.key))]
    for(const url of [...new Set(urls)].slice(0,12)){if(destroyed)return '';const found=await imageWorks(url);if(found)return found}return ''
  }
  batch.addEventListener('click',async()=>{
    if(busy)return
    const token=++generation, dialog=el('dialog','gal-favorites-dialog'), title=el('h3','','收藏当前页有封面的场景'), summary=el('p','','正在检查当前页封面…'), list=el('div','gal-favorites-candidates'), footer=el('div','gal-favorites-footer'), cancel=el('button','gal-btn','取消'), confirm=el('button','gal-btn','确认添加'), selectAll=el('button','gal-btn','全选'), clear=el('button','gal-btn','全不选')
    for(const b of[cancel,confirm,selectAll,clear])b.type='button'
    confirm.disabled=selectAll.disabled=clear.disabled=true
    footer.append(selectAll,clear,cancel,confirm);dialog.append(title,summary,list,footer);host.append(dialog);dialogs.add(dialog)
    const close=()=>{generation++;dialog.close();dialog.remove();dialogs.delete(dialog)}
    cancel.onclick=close;dialog.addEventListener('cancel',event=>{event.preventDefault();close()});dialog.addEventListener('keydown',event=>event.stopPropagation());dialog.showModal()
    const choices=[];let skipped=0,existing=0
    const update=()=>{const count=choices.filter(c=>c.box.checked).length;summary.textContent=`将新增 ${count} 个 · 已收藏 ${existing} 个 · 无可用封面跳过 ${skipped} 个`;confirm.textContent=`确认添加 ${count} 个`;confirm.disabled=!count}
    selectAll.onclick=()=>{for(const c of choices)c.box.checked=true;update()};clear.onclick=()=>{for(const c of choices)c.box.checked=false;update()}
    try{
      await request();if(destroyed||generation!==token)return
      const cards=[...new Map(reader.node.items.filter(isScene).map(card=>[card.node,card])).values()], results=new Array(cards.length);let cursor=0,checked=0
      await Promise.all(Array.from({length:Math.min(6,cards.length)},async()=>{for(;;){const i=cursor++;if(i>=cards.length||generation!==token||destroyed)return;results[i]=await cover(cards[i]);checked++;if(generation===token)summary.textContent=`正在检查当前页封面 ${checked} / ${cards.length}…`}}))
      if(destroyed||generation!==token)return
      for(const[at,card]of cards.entries()){
        const src=results[at];if(!src){skipped++;continue}
        const row=el('label','gal-favorites-candidate'), box=el('input'), image=el('img'), saved=nodes.has(card.node)
        box.type='checkbox';box.checked=!saved;box.disabled=saved;image.src=src;image.alt='';row.append(box,image,el('span','',card.title),...(saved?[el('small','','已收藏')]:[]));list.append(row)
        if(saved)existing++;else choices.push({card,box});box.onchange=update
      }
      selectAll.disabled=clear.disabled=!choices.length;update()
      confirm.onclick=async()=>{confirm.disabled=true;cancel.disabled=true;selectAll.disabled=clear.disabled=true;for(const c of choices)c.box.disabled=true;try{await save({add:choices.filter(c=>c.box.checked).map(c=>c.card)});if(dialog.isConnected)close()}catch(e){if(dialog.isConnected){summary.textContent=`保存失败：${e.message}`;cancel.disabled=false;selectAll.disabled=clear.disabled=false;for(const c of choices)c.box.disabled=false;confirm.disabled=false}}}
    }catch(e){if(!destroyed&&generation===token)summary.textContent=`读取收藏失败：${e.message}`}
  })
  refresh()
  return {entry,batch,attach,isScene,destroy(){destroyed=true;generation++;for(const cancel of loaders)cancel();for(const dialog of dialogs){dialog.close();dialog.remove()}status.remove()}}
}
