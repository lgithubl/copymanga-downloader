// Import and reader integration with an already exported decoded game. No original archive processing.
import assert from 'node:assert/strict'
import{mkdtemp,mkdir,writeFile}from'node:fs/promises'
import{existsSync}from'node:fs'
import path from'node:path'
import{createGalHandler}from'../../web/library/types/gal.mjs'
import{crowdPlaybackFixture}from'./gal-crowd-playback-fixture.mjs'
import{crowdSceneEntries}from'../../web/library/gal/crowd-scenes.mjs'
const work=await mkdtemp(path.resolve('.cache/anim-status-20261231/reader-')),root=path.join(work,'game'),ctx=crowdPlaybackFixture()
ctx.program.labels['001-010']=1000;ctx.program.ops.push([1000,'Label',['001-010']],[1001,'Text',[5]],[1002,'EndingEnd',[]])
const entries=crowdSceneEntries(ctx);Object.assign(ctx,entries)
await mkdir(path.join(root,'arc'),{recursive:true});await writeFile(path.join(root,'arc/native.json'),JSON.stringify(ctx))
for(const s of entries.scripts){const f=path.join(root,'arc/script',s.name);await mkdir(path.dirname(f),{recursive:true});await writeFile(f,JSON.stringify(s.data))}
const h=createGalHandler({dataDir:path.join(work,'data'),safeSegment:String,pathExists:async p=>existsSync(p),getConfig:()=>({mediaImportProfiles:{'gal-import':{rootDir:root}}})})
const item=(await h.importFromSource({sourcePath:root,options:{adapters:['crowd::sce'],config:{game:{id:'crowd::plain-test'},scriptRoots:[{id:'native',dir:'arc/script'}],resourceRoots:[''],scriptExtensions:['crowd'],containers:{enabled:false},adapterOptions:{'crowd::sce':{maxChoiceStates:1}},classify:[{match:'.*',from:['voice'],as:'se'}]}}})).items[0]
const home=await h.getReaderContent(item.itemId,'main'),group=home.node.items.find(c=>c.title==='回想');assert.ok(group)
const listing=await h.getReaderContent(item.itemId,'main',{sectionId:group.node}),card=listing.node.items.find(c=>c.type==='script');assert.ok(card)
const reader=await h.getReaderContent(item.itemId,'main',{sectionId:card.node});assert.equal(reader.scene.nativeRead.format,'crowd-read/1')
assert.ok(reader.scene.nativeRead.targets.find(t=>t.script==='001-010')?.node,'continuation next chapter resolves through ordinary script node linking')
assert.equal(reader.scene.nativeRead.classify[0].as,'se')
console.log('PASS imported decoded CROWD catalog, scene payload, next-chapter node linking and classify settings:',work)
