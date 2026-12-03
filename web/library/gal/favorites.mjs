import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { atomicWriteJson, withFileLock } from '../atomic-json-store.mjs'

export const FAVORITES_NODE = 'x:favorites'
const fail = message => Object.assign(new Error(message), { statusCode: 400 })
const fields = ['id', 'node', 'title', 'subtitle', 'thumb', 'thumbs', 'render', 'renders', 'ruleCover', 'carousel', 'markers', 'badge']
export function favoriteCard(value) {
  if (value?.type !== 'script' || typeof value.node !== 'string' || !/^(?:@[^|]+\|)?s:.+/.test(value.node) || value.node.length > 4096) throw fail('只能收藏场景卡片')
  const card = { type: 'script' }
  for (const key of fields) if (Object.hasOwn(value, key)) card[key] = value[key]
  if (typeof card.title !== 'string' || card.title.length > 2048 || JSON.stringify(card).length > 64000) throw fail('场景收藏数据过大或标题无效')
  for (const key of ['id', 'subtitle', 'thumb', 'badge']) if (card[key] !== undefined && typeof card[key] !== 'string') throw fail('场景收藏字段无效：' + key)
  if (card.thumbs !== undefined && (!Array.isArray(card.thumbs) || card.thumbs.length > 512 || card.thumbs.some(v => typeof v !== 'string' || v.length > 4096))) throw fail('场景收藏封面无效')
  const validRender = r => r && !Array.isArray(r) && typeof r.key === 'string' && r.key.length <= 256
  if (card.render !== undefined && !validRender(card.render) || card.renders !== undefined && (!Array.isArray(card.renders) || card.renders.length > 512 || !card.renders.every(validRender))) throw fail('场景收藏渲染封面无效')
  if (card.markers !== undefined && (!Array.isArray(card.markers) || card.markers.length > 128 || card.markers.some(m => !m || typeof m.label !== 'string' || !Number.isInteger(m.step) || m.step < 0))) throw fail('场景收藏跳转点无效')
  return JSON.parse(JSON.stringify(card))
}
export function createSceneFavorites(dir) {
  const fileOf = id => path.join(dir, createHash('sha256').update(String(id)).digest('hex') + '.json')
  async function read(id) {
    try {
      const data = JSON.parse(await readFile(fileOf(id), 'utf8'))
      if (data.version !== 1 || !Array.isArray(data.items)) throw Error('收藏文件格式无效')
      return { version: 1, items: data.items.map(favoriteCard) }
    } catch (e) { if (e.code === 'ENOENT') return { version: 1, items: [] }; throw e }
  }
  async function update(id, { add = [], remove = [] } = {}) {
    if (!Array.isArray(add) || !Array.isArray(remove) || add.length + remove.length > 2000 || remove.some(v => typeof v !== 'string' || v.length > 4096)) throw fail('一次最多修改 2000 个收藏场景')
    const cards = add.map(favoriteCard)
    return withFileLock(fileOf(id), async () => {
      const data = await read(id), items = new Map(data.items.map(card => [card.node, card]))
      let added = 0, removed = 0
      for (const node of remove) if (items.delete(node)) removed++
      for (const card of cards) { if (!items.has(card.node)) added++; items.set(card.node, card) }
      if (items.size > 20000) throw fail('每个游戏最多收藏 20000 个场景')
      const next = { version: 1, items: [...items.values()] }
      if (JSON.stringify(next).length > 16 * 1024 * 1024) throw fail('收藏数据超过 16MB，请减少单次收藏或收藏数量')
      await atomicWriteJson(fileOf(id), next)
      return { nodes: next.items.map(card => card.node), count: items.size, added, removed }
    })
  }
  return { read, update }
}
export function favoritesNode(data, sectionId = FAVORITES_NODE) {
  const match = /^x:favorites(?:\|([^#]*))?(?:#(\d+))?$/.exec(sectionId)
  if (!match) throw fail('收藏页地址无效')
  const params = new URLSearchParams(match[1]), q = (params.get('q') || '').slice(0, 200), sort = ['title', 'title-desc'].includes(params.get('s')) ? params.get('s') : 'default'
  const size = Math.max(1, Math.min(200, Math.floor(Number(params.get('n'))) || 50)), query = q.toLocaleLowerCase()
  let items = data.items.filter(card => !query || (card.title + ' ' + (card.subtitle || '')).toLocaleLowerCase().includes(query)).slice().reverse()
  if (sort !== 'default') items.sort((a, b) => a.title.localeCompare(b.title) * (sort === 'title-desc' ? -1 : 1))
  const pageCount = Math.max(1, Math.ceil(items.length / size)), page = Math.max(1, Math.min(pageCount, Math.floor(Number(match[2])) || 1))
  const clean = new URLSearchParams(); if(q)clean.set('q',q);if(sort!=='default')clean.set('s',sort);if(size!==50)clean.set('n',String(size))
  const base = FAVORITES_NODE + (clean.size ? '|' + clean : '')
  return { id: base + (page > 1 ? '#' + page : ''), kind: 'cards', title: '收藏场景', parent: '', breadcrumb: [{ id: '', title: '首页' }, { id: FAVORITES_NODE, title: '收藏场景' }], page, pageCount, pageSize: size, total: items.length, items: items.slice((page - 1) * size, page * size), viewBase: FAVORITES_NODE,
    view: { q, sort, seed: 0, size, defaultSize: 50, sizes: [20,50,100,200], unfiltered: data.items.length, sorts: [{id:'default',label:'最近收藏'},{id:'title',label:'名称升序'},{id:'title-desc',label:'名称降序'}] } }
}
