import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { readArtemisNativeTables, artemisNativeCatalog } from '../../web/library/gal/artemis-native-tables.mjs'
import { convertReaani2Ast } from '../../web/library/gal/artemis-reaani2.mjs'
import { prepare, parse, readImageRecipe } from '../../web/library/gal/adapters/artemis-ast.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
import { normalizeGalConfig } from '../../web/library/gal/config.mjs'
import { ensureContainers, virtualFiles, virtualEntry } from '../../web/library/gal/containers.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { astOf, buildPf8 } from './make-artemis-fixture.mjs'
const native = `init={game_scale={1920,1080,}}\ncsv={extra_scene={\n scene01={1,1,"scene01","scene","scene01"},\n },extra_bgm={bgm52={3,"bgm52_a","none",27429,125144,3000}}}`
const metadata = readArtemisNativeTables(native)
assert.deepEqual(metadata.stage, [1920, 1080])
assert.equal(metadata.bgm.bgm52.file, 'bgm52_a')
assert.equal(metadata.bgm.bgm52.timing.loopMilliseconds, 125144)
const animation = readImageRecipe(
  'ipt={mode="anime_full",base={w=1920,h=1080,time=100,max=3,loop=0},{"one"},{"two"},{"none"}}',
)
assert.deepEqual(animation.frames, ['one', 'two', 'none'])
assert.equal(animation.seconds, 0.1)
assert.equal(animation.loop, false)
assert.throws(() => readArtemisNativeTables('csv=os.execute("bad")'))
const wrapper =
  'astver=2.0\nast={block_00000={{"selback",file="main"},{"excall",file="main",label="scene"}},label={top={block="block_00000"}}}'
const main =
  'astver=2.0\nast={block_00000={{"bgm",file="bgm52"},{"bg",file="effect",path=":ani/",id=1,movie=1,loop=0,style="add"},{"text"},text={ja={{"日本語"}},cn={{"中文"}}}},label={scene={block="block_00000"},top={block="block_00000"}}}'
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'artemis-native-tables-'))
await fs.writeFile(
  root + '/base.pfs',
  buildPf8([
    { name: 'script/main.ast', data: Buffer.from(astOf([{ text: { lines: ['shadowed'] } }])) },
    { name: 'script/base-only.ast', data: Buffer.from(astOf([{ text: { lines: ['base only'] } }])) },
    { name: 'system/table/list_windows.tbl', data: Buffer.from(native) },
    { name: 'image/fg/character/body.png', data: Buffer.from('detector index evidence') },
  ]),
)
await fs.writeFile(
  root + '/base.pfs.040',
  buildPf8([
    { name: 'script/main.ast', data: Buffer.from(main) },
    { name: 'script/scene01.ast', data: Buffer.from(wrapper) },
    { name: 'sound/bgm/bgm52_a.ogg', data: Buffer.from('OggSactual fixture') },
    { name: 'sound/bgm/bgm52_b.ogg', data: Buffer.from('OggSactual loop fixture') },
    { name: 'image/anime/effect.ogv', data: Buffer.from('fixture video') },
  ]),
)
const layout = await generateTags({
  item: {
    itemId: 'test',
    source: { path: root },
    adapters: ['artemis::ast'],
    config: { game: { id: 'artemis::renamed', title: 'User title' } },
  },
  script: { id: 'gal-layout', version: '2.101.0', options: {} },
})
const cfg = normalizeGalConfig(layout.itemPatch.gal.config)
assert.equal(cfg.compatibility.artemis, 'native-table-v1')
assert.equal(cfg.game.title, 'User title')
assert.deepEqual(cfg.adapterOptions['artemis::ast'].stage, [1920, 1080])
const report = await ensureContainers({ mediaDir: root, config: cfg })
assert.equal(report.arcs['./base.pfs'].shadowedScripts, 1)
assert.equal(report.arcs['./base.pfs'].scripts, 1)
assert.equal(report.arcs['./base.pfs.040'].scripts, 2)
const vf = await virtualFiles({ mediaDir: root, config: cfg }),
  texts = {}
assert.ok(vf.files.includes('arc/res/system/table/list_windows.native.json'))
const hit = await virtualEntry({ mediaDir: root, config: cfg, rels: ['arc/res/system/table/list_windows.native.json'] })
texts['arc/res/system/table/list_windows.native.json'] = (await hit.read()).toString('utf8')
for (const rel of ['arc/script/base_040/main.ast', 'arc/script/base_040/scene01.ast', 'arc/script/base/base-only.ast'])
  texts[rel] = await fs.readFile(root + '/' + rel, 'utf8')
const options = { ...cfg.adapterOptions['artemis::ast'], language: 'cn', variables: { 's.r18': 1 } },
  ctx = prepare({
    options,
    files: [...vf.files, ...Object.keys(texts)],
    texts,
    toResourcePath: (r) => r.replace(/^arc\/res\//, ''),
  })
assert.equal(ctx.catalogTree.children[0].children[0].script, 'arc/script/base_040/main.ast::scene')
const scene = parse(main, ctx, { scene: 'scene' }),
  commands = scene.steps.flatMap((s) => s.commands)
assert.equal(commands.find((c) => c.op === 'text').segments[0].text, '中文')
assert.equal(commands.find((c) => c.op === 'bgm').src, 'sound/bgm/bgm52_a.ogg')
assert.equal(commands.find((c) => c.op === 'bgm').loopSrc, 'sound/bgm/bgm52_b.ogg')
assert.equal(
  commands.find((c) => c.op === 'bgm').loopRegion,
  undefined,
  'music room durations must never become invalid seek endpoints in the intro file',
)
assert.ok(commands.some((c) => c.op === 'set' && c.var === 's.r18' && c.value === 1))
assert.ok(
  commands.some(
    (c) => c.op === 'overlay' && c.src === 'image/anime/effect.mp4' && c.video && c.loop === false && c.blend === 'add',
  ),
)
const old = convertReaani2Ast(
  Buffer.from('ast={{{"selback",file="main"},{"excall",file="main",label="scene"}},text={},label={}}'),
)
const catalog = artemisNativeCatalog(
  ['arc/script/main.ast', 'arc/script/scene01.ast'],
  { 'arc/script/main.ast': main, 'arc/script/scene01.ast': old },
  metadata,
)
assert.equal(catalog.children[0].children[0].script, 'arc/script/main.ast::scene')
const plain = normalizeGalConfig({
  containers: { _nativeArtemis: true },
  adapterOptions: { 'artemis::ast': { _nativeArtemis: true } },
})
assert.equal(plain.containers._nativeArtemis, undefined)
assert.equal(plain.adapterOptions['artemis::ast']._nativeArtemis, undefined)
console.log(
  'PASS native table indentation, safe data parser, wrapper labels (AST 2 and sequential), native BGM alias, language, opt-in variables, video add/clear flags, structural layout, user title, patch script dedup/base preservation, metadata virtual read and private-flag isolation:',
  root,
)

const branching =
  'astver=2.0\nast={a={{"select",label="one"},{"select",label="two"},{"text"},select={ja={"one","two"}}},b={{"eval",exp="f.route=1"},{"excall",label="done"},text={ja={{"unreachable"}}}},c={{"text"},text={ja={{"finished"}}}},label={top={block="a"},one={block="b"},two={block="c"},done={block="c"}}}'
const choices = parse(branching, ctx, { stem: 'chapter' })
assert.deepEqual(
  choices.steps
    .flatMap((s) => s.commands)
    .filter((c) => c.op === 'goto')
    .map((c) => c.script),
  ['chapter::one', 'chapter::two'],
)
const joined = parse(branching, ctx, { stem: 'chapter', scene: 'one' })
assert.ok(joined.steps.flatMap((s) => s.commands).some((c) => c.op === 'set' && c.var === 'f.route'))
assert.ok(
  joined.steps.flatMap((s) => s.commands).some((c) => c.op === 'text' && c.segments.some((s) => s.text === 'finished')),
)

assert.ok(
  !joined.steps
    .flatMap((s) => s.commands)
    .some((c) => c.op === 'text' && c.segments.some((s) => s.text === 'unreachable')),
)

const compositing = parse(
  astOf([
    {
      cmds: [
        ['bg', { file: 'black' }],
        ['bg', { file: 'effect', path: ':ani/', id: 1, movie: 1, style: 'add' }],
      ],
      text: { lines: ['effect'] },
    },
    { cmds: [['cgdel', { id: 1 }]], text: { lines: ['cleared'] } },
  ]),
  ctx,
)
assert.equal(stateAt(compositing, 0).overlays.find((o) => o.slot === 'native:composite-base').color, '#000000')
assert.ok(
  !stateAt(compositing, 1).overlays.some((o) => o.slot === 'native:composite-base' || o.video),
  'clearing additive video also clears its duplicate canvas backdrop',
)

const savedTiming = ctx.native.bgm.bgm52.timing
ctx.native.bgm.bgm52.timing = {}
assert.equal(parse(main,ctx).steps.flatMap(s=>s.commands).find(c=>c.op==='bgm').loopSrc,'sound/bgm/bgm52_b.ogg','later native tables may omit music-room durations but still contain the actual paired loop stream')
ctx.native.bgm.bgm52.timing = savedTiming
