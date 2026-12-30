// KiriKiri Z with the scenario in data.xp3 and no scn.xp3 (e.g. a DMM edition): a declared krkr:: id now gets the
// data.xp3 layout (krkr::twiv rules) instead of no config at all; undeclared auto-detection is unchanged; a missing
// key bundle surfaces as an explicit container error.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { buildHxv4Xp3, buildPsb, makeBundle } from './make-krkr-fixture.mjs'
import { ensureContainers, setKeysFile } from '../../web/library/gal/containers.mjs'
import { normalizeGalConfig } from '../../web/library/gal/config.mjs'

test('declared krkr:: game without scn.xp3 uses data.xp3 as the Hxv4 scenario archive', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'krkr-data-script-')), bundle = makeBundle('data-script'), keys = path.join(dir, '..', path.basename(dir) + '-keys.json')
  await writeFile(keys, JSON.stringify([bundle])); setKeysFile(keys)
  const root = { name: 'opening.txt', scenes: [{ label: '*start', title: '', nexts: [], lines: [['startline', 'name', 'A', 'text', 1], 1], texts: [['A', [[null, 'Dialogue from data.xp3', 20]], null, 192, { data: [] }]] }] }
  await writeFile(path.join(dir, 'data.xp3'), buildHxv4Xp3([['/', 'opening.txt.scn', buildPsb(root)], ['/', 'startup.tjs', Buffer.from('// startup')]], bundle))
  for (const name of ['fgimage', 'evimage', 'voice']) await writeFile(path.join(dir, name + '.xp3'), buildHxv4Xp3([['/', 'resource.bin', Buffer.from('resource only')]], bundle))
  await writeFile(path.join(dir, 'game.exe'), Buffer.from('MZ'))

  const declared = await generateTags({ item: { source: { path: dir }, title: 'maid-like', adapters: ['krkr::scn'], config: { game: { id: 'krkr::game' } }, itemId: 'x' }, script: { version: 'test', options: {} } })
  const cfg = declared.itemPatch?.gal?.config
  assert.ok(cfg, declared.logs.join('\n'))
  assert.ok(declared.logs.some((l) => l.includes('剧本包改用 data.xp3')), declared.logs.join('\n'))
  assert.equal(cfg.game.id, 'krkr::game', 'the declared id is kept')
  assert.ok(cfg.containers.rules.some((r) => new RegExp(r.match).test('data.xp3') && r.kinds.includes('script')), JSON.stringify(cfg.containers.rules))
  assert.notEqual(cfg.scriptRoots?.[0]?.dir, 'resources/download/adv/text')
  const report = await ensureContainers({ mediaDir: dir, config: normalizeGalConfig(cfg) })
  assert.equal(report.arcs['./data.xp3']?.scripts, 1, JSON.stringify(report))
  assert.ok((await readdir(path.join(dir, 'arc/script'), { recursive: true })).some((f) => /opening/.test(f)))

  const auto = await generateTags({ item: { source: { path: dir }, title: 'maid-like', config: {}, itemId: 'y' }, script: { version: 'test', options: {} } })
  assert.notEqual(auto.details?.kind, 'krkr', 'undeclared auto-detection keeps the old krkr scope (scn.xp3 only)')

  // wrong key bundle: explicit diagnostic instead of the default UViewer script root
  await writeFile(keys, JSON.stringify([makeBundle('another-game')]))
  setKeysFile(keys)
  const wrong = await mkdtemp(path.join(os.tmpdir(), 'krkr-data-script-wrong-'))
  await writeFile(path.join(wrong, 'data.xp3'), buildHxv4Xp3([['/', 'opening.txt.scn', buildPsb(root)]], bundle))
  for (const name of ['fgimage', 'evimage']) await writeFile(path.join(wrong, name + '.xp3'), buildHxv4Xp3([['/', 'resource.bin', Buffer.from('x')]], bundle))
  const w = await generateTags({ item: { source: { path: wrong }, adapters: ['krkr::scn'], config: { game: { id: 'krkr::game' } }, itemId: 'z' }, script: { version: 'test', options: {} } })
  const bad = await ensureContainers({ mediaDir: wrong, config: normalizeGalConfig(w.itemPatch.gal.config) }).catch((e) => ({ error: e.message }))
  assert.match(JSON.stringify(bad), /密钥|解不开|key/i, JSON.stringify(bad))
  setKeysFile('')
})
