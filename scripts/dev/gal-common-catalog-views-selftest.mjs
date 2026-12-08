import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { galAdapterIds, galAdapter, registerGalAdapter } from '../../web/library/gal/adapters/index.mjs'
import { createBrowseProvider } from '../../web/library/gal/browse.mjs'
const catalogs = galAdapterIds().map(galAdapter).filter(a => typeof a.catalog === 'function')
assert.deepEqual(catalogs.filter(a => !a.catalogViews).map(a => a.id), [], 'every registered catalog must expose common matching')
const root = await mkdtemp(path.resolve('.cache/common-catalog-views-'))
await mkdir(root + '/arc/script', { recursive: true })
const scenes = ['1001', '1002', '2001_H'].map(id => ({ id, script: 'arc/script/' + id + '.exhibit' }))
await writeFile(root + '/arc/native.json', JSON.stringify({ format: 'exhibit-context/1', scenes, gallery: [{ scene: '2001_H' }], media: {}, library: [] }))
for (const s of scenes) await writeFile(root + '/' + s.script, JSON.stringify({ format: 'exhibit-rld/1', id: s.id, source: s.script, records: [{ op: 47, ints: [7], strings: [], offset: 0 }] }))
const config = { scriptRoots: [{ id: 'native', dir: 'arc/script' }], resourceRoots: [''], scriptExtensions: ['exhibit'], adapterOptions: { 'exhibit::rld': { dir: 'arc' } }, thumbRender: { enabled: false }, thumbFallback: { enabled: false }, sceneMarkers: [{ label: 'Marker7', kind: 'cmd', op: 'label', match: '^7$', pick: 'first', max: 1 }], views: [] }
const before = JSON.stringify(config), make = c => createBrowseProvider({ mediaDir: root, config: c, adapters: ['exhibit::rld'], resolveAsset: async p => path.join(root, p) })
const p = make(config), home = await p.getNode(''), native = home.node.items.find(c => c.title === '特殊场景')
assert.ok(native, 'native gallery remains')
const rule = home.node.viewRules?.find(r => r.as === 'ss')
assert.ok(rule?.node, 'unconfigured ExHIBIT exposes editable matching and a destination')
assert.equal(rule.count, 0, 'no default guesses or full scene parsing')
const nativeCards = await p.getNode(native.node)
assert.equal(nativeCards.node.items.length, 1)
assert.ok(nativeCards.node.viewRules?.length, 'matching controls available inside native folders too')
const overridden = { ss: { on: 'name', match: '^100' } }
const filtered = await p.getNode(rule.node, { viewRules: overridden })
assert.deepEqual(filtered.node.items.map(c => c.title), ['1001', '1002'])
assert.equal(filtered.node.viewRules[0].local, true)
const canonical = (await p.getNode((await p.getNode(home.node.items.find(c => c.title === '剧情').node)).node.items[0].node)).node.parent
assert.equal((await p.getNode(filtered.node.items[0].node)).node.parent, canonical, 'matching does not replace canonical scene parents or progress IDs')
assert.equal((await p.getNode(rule.node)).node.total, 0, 'overrides do not leak across requests')
assert.equal((await p.getNode(rule.node, { viewRules: { ss: { on: 'path', match: '2001_H' } } })).node.total, 1)
assert.equal((await p.getNode(rule.node, { viewRules: { ss: { on: 'marker', match: 'Marker7' } } })).node.total, 3)
assert.equal((await p.getNode(rule.node, { viewRules: { ss: { on: 'name', match: '' } } })).node.total, 0, 'blank disables the common rule')
assert.ok(!home.node.items.some(c => c.title === '特殊场景（匹配）'), 'disabled view stays out of the native home')
assert.ok((await p.getNode('', { viewRules: overridden })).node.items.some(c => c.title === '特殊场景（匹配）'), 'a nonempty rule exposes the matched view')
assert.ok(!(await p.getNode('', { viewRules: { ss: { match: '', on: 'marker' } } })).node.items.some(c => c.title === '特殊场景（匹配）'), 'blank marker matching also stays disabled')
assert.equal(JSON.stringify(config), before, 'server configuration is not mutated')
const preset = make({ ...config, views: [{ as: 'special', label: 'Existing preset', dirs: ['*'], match: '_H$' }] })
const presetHome = await preset.getNode(''), presetRule = presetHome.node.viewRules[0]
assert.equal(presetHome.node.viewRules.length, 1, 'presets do not get a duplicate fallback')
assert.equal(presetRule.count, 1, 'flat native catalogs also honor physical first-level presets')
assert.equal((await preset.getNode(presetRule.node)).node.items[0].node, nativeCards.node.items[0].node)
const graphConfig = { ...config, nodes: { home: { auto: true, children: ['special', 'story'] }, special: { auto: true, catalog: 'special' }, story: { auto: true, catalog: 'story' } } }
const graph = make(graphConfig), graphBefore = JSON.stringify(graphConfig), graphHome = await graph.getNode('')
assert.equal(graphHome.node.items.length, 2, 'generated node graphs stay unchanged while common matching is off')
const graphRule = graphHome.node.viewRules[0]
assert.equal((await graph.getNode(graphRule.node, { viewRules: { ss: { on: 'name', match: '^100' } } })).node.total, 2, 'catalog-backed node graphs also support common matching')
assert.equal(JSON.stringify(graphConfig), graphBefore, 'node graphs are never rewritten')
registerGalAdapter({ ...galAdapter('exhibit::rld'), id: 'test::catalog-labels', catalog: () => ({ children: [7, 8].map(n => ({ id: 'label-' + n, title: 'Label ' + n, script: 'arc/script/1001.exhibit::label-' + n })) }) })
const labels = createBrowseProvider({ mediaDir: root, config, adapters: ['test::catalog-labels'], resolveAsset: async p => path.join(root, p) })
const labelRule = (await labels.getNode('')).node.viewRules[0]
assert.equal((await labels.getNode(labelRule.node, { viewRules: { ss: { on: 'name', match: '^1001$' } } })).node.total, 2, 'existing filename rules still match file::scene entries')
assert.equal((await labels.getNode(labelRule.node, { viewRules: { ss: { on: 'name', match: '::label-7$' } } })).node.total, 1, 'scene suffixes can be selected independently')
registerGalAdapter({ id: 'test::common-catalog', parse: () => ({}), catalog: () => ({ children: [] }) })
assert.equal(galAdapter('test::common-catalog').catalogViews, true, 'future catalogs inherit support automatically')
registerGalAdapter({ id: 'test::physical', sniff: text => text.includes('exhibit-rld/1'), parse: () => ({ steps: [{ commands: [] }], stats: {} }) })
const physical = createBrowseProvider({ mediaDir: root, config, adapters: ['test::physical'], resolveAsset: async p => path.join(root, p) })
const physicalHome = await physical.getNode(''), physicalRule = physicalHome.node.viewRules[0]
assert.equal(physicalRule.optional, true, 'filesystem lists inherit the same disabled rule')
assert.equal(physicalHome.node.items.length, 3, 'default-off does not change the physical scene list')
assert.equal((await physical.getNode(physicalRule.node, { viewRules: { ss: { on: 'name', match: '^100' } } })).node.total, 2, 'common filesystem view includes scripts directly in the root')
assert.equal((await physical.getNode('')).node.items.length, 3, 'filesystem override does not leak')
await writeFile('.cache/common-catalog-views-fixture.json', JSON.stringify({ root, config }))
console.log('PASS all', catalogs.length, 'catalog adapters + ExHIBIT native folders/name/path/marker/reset/preset/progress isolation:', root)
