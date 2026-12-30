// gal-layout decides the CROWD opcode table (exe / inference) and writes it to config; the server only decodes.
// main.js cannot import server modules, so it carries a copy of the engine: this guard keeps the copy identical to
// web/library/gal/crowd-assets.mjs (source text), keeps the embedded profiles equal to crowd-profiles.json, and with
// GAL_CROWD_COLLECTION=<extracted 4.89 publisher:anim-scripts dir> compares both sides' tables on every game.
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { crowdLayoutOpcodes, crowdLayoutEngine } from '../tag-scripts/gal-layout/main.js'
import * as server from '../../web/library/gal/crowd-assets.mjs'

const norm = (t) => t.replace(/^export (function|const|async function|let) /gm, '$1 ').split('\n').map((l) => l.trimEnd()).join('\n').trim()
const unindent = (t) => t.split('\n').map((l) => l.replace(/^  /, '')).join('\n')
const src = readFileSync(new URL('../../web/library/gal/crowd-assets.mjs', import.meta.url), 'utf8'), layout = readFileSync(new URL('../tag-scripts/gal-layout/main.js', import.meta.url), 'utf8')
const iife = layout.slice(layout.indexOf('const CROWD = (() => {') + 'const CROWD = (() => {'.length, layout.indexOf('  return { crowdDecrypt, crowdOpcodes, decodeSce, crowdInferTable, crowdStringCoverage }'))
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)))
for (const [name, a, b] of [['decrypt', 'export const isCrowdEncrypted', '// count + entries + names.'], ['exe table / bytecode', '// ---------- keyword → opcode from the game exe ----------', '// *_define.dat: recollection titles'], ['inference', '// ---------- opcode table without a readable exe ----------', '\u0000']]) {
  const part = b === '\u0000' ? src.slice(src.indexOf(a)) : cut(a, b)
  assert.ok(norm(unindent(iife)).includes(norm(part)), `gal-layout copy of crowd-assets.mjs «${name}» drifted: re-copy it into main.js`)
}
console.log('PASS gal-layout engine copy is identical to crowd-assets.mjs (decrypt, exe table, bytecode, inference)')
const profiles = JSON.parse(readFileSync(new URL('../../web/library/gal/crowd-profiles.json', import.meta.url), 'utf8'))
assert.deepEqual(JSON.parse(layout.match(/^const CROWD_PROFILES = (\[.*\])$/m)[1]), profiles)
console.log('PASS embedded profiles equal crowd-profiles.json')
assert.equal(typeof crowdLayoutEngine.crowdInferTable, 'function')

const dir = process.env.GAL_CROWD_COLLECTION
if (dir && existsSync(dir + '/games.tsv')) {
  const rows = readFileSync(dir + '/games.tsv', 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t'))
  let same = 0, failedBoth = 0
  for (const [gid, rel] of rows) {
    const rep = JSON.parse(readFileSync(`${dir}/${gid}/__anim/index.json`, 'utf8')), sce = rep.files.find((x) => /_sce\.dat$/i.test(x.source))
    const base = sce.source.includes('/') ? sce.source.slice(0, sce.source.lastIndexOf('/') + 1) : ''
    const exes = rep.files.filter((x) => x.kind === 'program' && x.source.startsWith(base) && !x.source.slice(base.length).includes('/')).map((x) => ({ name: x.source.slice(base.length), data: readFileSync(`${dir}/${gid}/${x.name}`) }))
    const sceBuf = readFileSync(`${dir}/${gid}/${sce.name}`)
    let a = null, b = null
    try { a = await crowdLayoutOpcodes(sceBuf, exes, { budgetMs: 60000 }) } catch {}
    try {
      const plain = server.crowdDecrypt(sceBuf)
      for (const e of exes) { try { const t = server.crowdOpcodes(e.data); server.decodeSce(plain, t); b = t; break } catch {} }
      if (!b) b = server.crowdInferTable(plain, profiles, { budgetMs: 60000 }).table
    } catch {}
    if (!a && !b) { failedBoth++; console.log('  both undecided', gid, rel.split('/').pop().slice(0, 16)); continue }
    assert.deepEqual(a?.table, b, gid + ' layout and server tables differ')
    server.decodeSce(server.crowdDecrypt(sceBuf), a.table)
    same++
  }
  console.log(`PASS layout table == server table on ${same} games (${failedBoth} undecided by both)`)
} else console.log('SKIP per-game comparison (set GAL_CROWD_COLLECTION)')
