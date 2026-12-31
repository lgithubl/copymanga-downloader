#!/usr/bin/env node
// Exercise layout error propagation with a stub detector result. No original
// archives, executable parsing, or instruction-table inference are executed.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const main = new URL('../tag-scripts/gal-layout/main.js', import.meta.url)
const source = await readFile(main, 'utf8')
const call = 'const op=await crowdLayoutOpcodes(await readFile(path.join(dir,sce)),exes)'
assert.equal(source.split(call).length, 2, 'exactly one detector boundary to stub')
async function layoutWith(expression) {
  const code = source.replace(call, `const op=await (${expression})`)
    .replace("'./evb.mjs?v=2.64.0'", JSON.stringify(new URL('./evb.mjs?v=2.64.0', main).href))
  return (await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)).generateTags
}
const root = await mkdtemp(path.join(os.tmpdir(), 'crowd-layout-failure-'))
await writeFile(path.join(root, 'fixture_sce.dat'), 'synthetic fixture')
await writeFile(path.join(root, 'fixture_system.dat'), 'synthetic fixture')
const config = {
  game: { id: 'crowd::fixture', title: 'User title' },
  scriptRoots: [{ id: 'old', dir: 'old/scripts' }],
  adapterOptions: { 'crowd::sce': { opcodes: { source: 'existing' } } },
}
const ctx = {
  item: { itemId: 'fixture', title: 'Fixture', source: { path: root }, config },
  script: { id: 'gal-layout', version: '2.117.1', options: {} },
}
const before = structuredClone(ctx)
const files = await readdir(root)
const reject = await layoutWith('Promise.reject(new Error("fixture detector failure"))')
await assert.rejects(reject(ctx), error => {
  assert.match(error.message, /CROWD 布局失败/)
  assert.match(error.message, /未写入配置或版本标签，原配置保留/)
  assert.match(error.message, /fixture detector failure/)
  assert.equal(error.cause.message, 'fixture detector failure')
  return true
})
assert.deepEqual(ctx, before, 'failure preserves caller config and existing table')
assert.deepEqual(await readdir(root), files, 'failure does not create a partial script directory')

const success = await layoutWith('({source:"exe",exe:"synthetic",table:{SyntheticCommand:1}})')
const result = await success(ctx)
assert.equal(result.itemPatch.gal.config.game.title, 'User title')
assert.equal(result.itemPatch.gal.config.adapterOptions['crowd::sce'].opcodes.source, 'exe')
assert.ok(result.logs.some(line => line.includes('CROWD 操作码表：')))
assert.deepEqual(ctx, before, 'successful output also leaves caller config untouched')
console.log('PASS CROWD layout failure rejects without patch; success still returns patch')
console.log(`Synthetic fixtures retained: ${root}`)
