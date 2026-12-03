import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createSceneFavorites, favoritesNode, favoriteCard } from '../../web/library/gal/favorites.mjs'
import { createGalHandler } from '../../web/library/types/gal.mjs'
const work=await mkdtemp(path.join(os.tmpdir(),'gal-favorites-'))
const store=createSceneFavorites(path.join(work,'state')), card=(n,extra={})=>({type:'script',node:`s:scene${n}.csv`,id:`scene${n}.csv`,title:`Scene ${String(n).padStart(3,'0')}`,...extra})
assert.deepEqual((await store.read('one')).items,[])
await Promise.all(Array.from({length:25},(_,n)=>store.update('one',{add:[card(n)]})))
assert.equal((await store.read('one')).items.length,25)
assert.equal((await store.update('one',{add:[card(1),card(1)]})).added,0)
assert.equal((await createSceneFavorites(path.join(work,'state')).read('one')).items.length,25)
assert.equal((await store.read('two')).items.length,0)
assert.equal((await store.update('one',{remove:[card(1).node,card(1).node]})).removed,1)
const data=await store.read('one'), node=favoritesNode(data,'x:favorites|n=20#2')
assert.equal(node.items.length,4);assert.equal(node.page,2);assert.equal(node.total,24)
assert.equal(favoritesNode(data,'x:favorites|q=Scene%20002').items[0].node,card(2).node)
assert.equal(favoritesNode(data,'x:favorites|s=title').items[0].node,card(0).node)
assert.equal(favoritesNode(data,'x:favorites#9999').page,1)
assert.throws(()=>favoriteCard({type:'dir',node:'d:foo',title:'directory'}),/只能收藏/)
assert.throws(()=>favoriteCard(card(3,{title:'x'.repeat(2049)})),/无效/)
assert.throws(()=>favoriteCard(card(4,{thumbs:'not-an-array'})),/封面无效/)
await assert.rejects(store.update('one',{add:Array(2001).fill(card(1))}),/2000/)
const source=path.join(work,'game');await mkdir(source);await writeFile(path.join(source,'scene.csv'),'speaker,text\nA,Hello\n')
const options={dataDir:path.join(work,'data'),safeSegment:String,pathExists:async p=>existsSync(p),getConfig:()=>({mediaImportProfiles:{}})}
let handler=createGalHandler(options)
const item=(await handler.importFromSource({sourcePath:source,options:{adapters:['uviewer-csv'],config:{game:{id:'favorite-test',title:'Favorite test'}}}})).items[0]
const initial=await handler.getReaderContent(item.itemId,'main');assert.equal(initial.favorites.count,0)
await handler.saveSceneFavorites(item.itemId,{add:[card(3,{thumb:'image.png',markers:[{label:'中途开始',step:7,ratio:.2}],render:{key:'a'.repeat(40)}})]})
const updated=await handler.getReaderContent(item.itemId,'main');assert.equal(updated.favorites.count,1);assert.equal(updated.node.id,initial.node.id)
handler=createGalHandler(options)
const reader=await handler.getReaderContent(item.itemId,'main',{sectionId:'x:favorites'})
assert.equal(reader.node.kind,'cards');assert.equal(reader.node.total,1);assert.equal(reader.favorites.count,1)
assert.equal(reader.node.items[0].markers[0].step,7);assert.equal(reader.node.items[0].render.key,'a'.repeat(40))
assert.equal(reader.node.items[0].node,'s:scene3.csv');assert.equal(reader.item.itemId,item.itemId)
await handler.saveSceneFavorites(item.itemId,{remove:['s:scene3.csv']})
assert.equal((await handler.getReaderContent(item.itemId,'main',{sectionId:'x:favorites'})).node.total,0)
console.log('PASS favorites concurrent atomic edits, deduplication, restart persistence, game isolation, pagination/search, invalid input, actual handler import/reader and marker/render preservation:',work)
