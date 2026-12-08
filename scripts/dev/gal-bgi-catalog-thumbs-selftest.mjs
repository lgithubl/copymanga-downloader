import assert from 'node:assert/strict'
import { prepare, catalog } from '../../web/library/gal/adapters/bgi-bs.mjs'
const native = { format: 'bgi-native-context/1', scenes: [
  { id: 'replay', title: 'Replay', script: 'arc/script/replay.bgi', group: 'Character', special: true, thumbnail: 'arc/res/Composites/cg01.png' },
  { id: 'story', title: 'Story', script: 'arc/script/story.bgi', thumbnail: 'arc/res/bg01.png' },
  { id: 'performance', title: 'Performance', script: 'arc/script/performance.bgi', performance: true, thumbnail: 'arc/res/cg02.png' },
], media: {} }
for (const resourceRoot of ['arc/res/', '']) {
  const ctx = prepare({ options: { nativeDir: 'arc' }, files: [], texts: { 'arc/native.json': JSON.stringify(native) }, toResourcePath: p => p.startsWith(resourceRoot) ? p.slice(resourceRoot.length) : p })
  const tree = catalog(ctx)
  const visit = node => {
    if (node.thumb) assert.equal(node.thumb.startsWith('arc/res/'), !resourceRoot, node.id + ': catalog thumbnail must use the resource namespace')
    for (const child of node.children || []) visit(child)
  }
  visit(tree)
  assert.equal(tree.children[0].children[0].children[0].script, 'arc/script/replay.bgi', 'script paths remain in the script namespace')
}
assert.equal(catalog(prepare({ options: {}, files: [], texts: {} })), null, 'ordinary BGI keeps its existing catalog behavior')
console.log('PASS BGI native catalog thumbnails: replay, character, story, performance, root mapping and ordinary BGI')
