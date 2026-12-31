// CROWD / ANIM: crypto, packs, exe opcode table, sce decoding and the crowd::sce interpreter.
// Part A is synthetic (always runs). Part B runs the whole import → layout → containers → adapter pipeline on a
// real library built by make-crowd-fixture.mjs: GAL_CROWD_FIXTURE=<dir containing [G]/ANIM/...>.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, stat, writeFile, open } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { crowdDecrypt, crowdOpcodes, crowdPackIndex, decodeSce, eogOgg, gaxPng, crowdRecollections, crowdInferTable, crowdStringCoverage } from '../../web/library/gal/crowd-assets.mjs'
import { galAdapter } from '../../web/library/gal/adapters/index.mjs'
import { encodePng } from '../../web/library/gal/bgi.mjs'
import { readCrowdProgram } from '../tag-scripts/gal-layout/main.js'

let passed = 0
const check = (name, fn) => { fn(); passed++; console.log('PASS', name) }

// ---------- synthetic helpers ----------
function crowdEncrypt(plain, key = Buffer.from('0123456789abcdef')) {
  const k = Buffer.from(key), out = Buffer.alloc(plain.length)
  for (let blk = 0; blk < plain.length; blk += 16) {
    const n = Math.min(16, plain.length - blk)
    for (let i = 0; i < n; i++) out[blk + i] = plain[blk + i] ^ k[i]
    if (n < 16) break
    const m = plain[blk + 14]
    switch (m & 7) {
      case 0: k[0] += m; k[3] += m + 2; k[4] = k[2] + m + 11; k[8] = k[6] + 7; break
      case 1: k[2] = k[9] + k[10]; k[6] = k[7] + k[15]; k[8] += k[1]; k[15] = k[3] + k[5]; break
      case 2: k[1] += k[2]; k[5] += k[6]; k[7] += k[8]; k[10] += k[11]; break
      case 3: k[9] = k[1] + k[2]; k[11] = k[5] + k[6]; k[12] = k[7] + k[8]; k[13] = k[10] + k[11]; break
      case 4: k[0] = k[1] + 0x6f; k[3] = k[4] + 0x47; k[4] = k[5] + 0x11; k[14] = k[15] + 0x40; break
      case 5: k[2] += k[10]; k[4] = k[5] + k[12]; k[6] = k[8] + k[14]; k[8] = k[0] + k[11]; break
      case 6: k[9] = k[1] + k[11]; k[11] = k[3] + k[13]; k[13] = k[5] + k[15]; k[15] = k[7] + k[9]
      // falls through
      case 7: k[1] = k[5] + k[9]; k[2] = k[6] + k[10]; k[3] = k[7] + k[11]; k[4] = k[8] + k[12]; break
    }
  }
  return Buffer.concat([Buffer.from([0, 0, 0, 1]), key, out])
}
// Opcodes as in the 2017-era build (kabef.exe); the synthetic exe exposes them through the compiler pattern.
const BASE_OPS = { Label: 0x0a, Goto: 0x0b, Gosub: 0x0c, Return: 0x0d, FlagSet: 0x1e, CgFull: 0x4b, CgMidAuto: 0x52, CgMidClear: 0x57, CgEmoteAnimSet: 0x81, MusicPlay: 0x86, MemoryGet: 0xac, StackCommand: 0xb8, StackCommandSingle: 0xb9, SelectPrint: 0xd0, SelectDefault: 0xd1, TextSet: 0xe2, VideoStart: 0x02, VideoEnd: 0x03 }
const OPS = BASE_OPS
function syntheticExe(table, { wide = false, accessor = false, noisyOperand = false } = {}) {
  const base = 0x400000, kw = Object.keys(table)
  const rdata = [], at = {}
  let off = 0
  rdata.push(Buffer.alloc(wide?2:1)); off = wide?2:1
  for (const k of kw) { at[k] = off; const b = Buffer.from(k + '\0', wide?'utf16le':'latin1'); rdata.push(b); off += b.length }
  const rdataBuf = Buffer.concat(rdata), textVa = 0x1000, rdataVa = 0x8000, text = []
  let pos = 0
  const emitVa = base + textVa // emit() = first byte of .text (ret)
  text.push(Buffer.from([0xc3])); pos = 1
  // a decoy with "75 6a" (jne +0x6a) right after the compare, as in the real compiler
  for (const k of kw) {
    const b = Buffer.alloc(5 + 6 + 2 + 2 + 2 + 5 + (accessor?6:0) + (noisyOperand?6:0))
    let q = 0
    b[q++] = 0x68; b.writeUInt32LE(base + rdataVa + at[k], q); q += 4
    if(accessor){b[q++]=0xe8;b.writeInt32LE(emitVa-(base+textVa+pos+q+4),q);q+=4;b[q++]=0x50}
    b[q++] = 0xff; b[q++] = 0x15; b.writeUInt32LE(0x409000, q); q += 4
    b[q++] = 0x85; b[q++] = 0xc0; b[q++] = 0x75; b[q++] = 0x6a
    b[q++] = 0x6a; b[q++] = table[k]
    if(noisyOperand){Buffer.from([0x8b,0x8d,0xd0,0xe8,0xff,0xff]).copy(b,q);q+=6}
    b[q++] = 0xe8; b.writeInt32LE(emitVa - (base + textVa + pos + q + 4), q); q += 4
    text.push(b); pos += b.length
  }
  const textBuf = Buffer.concat(text)
  const hdr = Buffer.alloc(0x200)
  hdr.write('MZ', 0, 'latin1'); hdr.writeUInt32LE(0x40, 0x3c); hdr.write('PE\0\0', 0x40, 'latin1')
  hdr.writeUInt16LE(0x14c, 0x44); hdr.writeUInt16LE(2, 0x46); hdr.writeUInt16LE(0xe0, 0x54)
  hdr.writeUInt16LE(0x10b, 0x58); hdr.writeUInt32LE(base, 0x58 + 28)
  const sec = (o, name, va, size, raw) => { hdr.write(name, o, 'latin1'); hdr.writeUInt32LE(size, o + 8); hdr.writeUInt32LE(va, o + 12); hdr.writeUInt32LE(size, o + 16); hdr.writeUInt32LE(raw, o + 20) }
  const textRaw = 0x200, rdataRaw = textRaw + Math.ceil(textBuf.length / 0x200) * 0x200
  sec(0x58 + 0xe0, '.text', textVa, textBuf.length, textRaw)
  sec(0x58 + 0xe0 + 40, '.rdata', rdataVa, rdataBuf.length, rdataRaw)
  const out = Buffer.alloc(rdataRaw + rdataBuf.length)
  hdr.copy(out); textBuf.copy(out, textRaw); rdataBuf.copy(out, rdataRaw)
  return out
}
// Shift-JIS encoder for the synthetic string pool (reverse of TextDecoder over the double-byte range)
const SJIS = (() => {
  const dec = new TextDecoder('shift_jis'), map = new Map()
  for (let a = 0x81; a <= 0xef; a++) { if (a > 0x9f && a < 0xe0) continue; for (let b = 0x40; b <= 0xfc; b++) { if (b === 0x7f) continue; const ch = dec.decode(Uint8Array.from([a, b])); if (ch.length === 1 && !map.has(ch)) map.set(ch, [a, b]) } }
  return (s) => Buffer.from([...s].flatMap((ch) => (ch.charCodeAt(0) < 0x80 ? [ch.charCodeAt(0)] : map.get(ch) || (() => { throw Error('no SJIS for ' + ch) })())))
})()
// minimal assembler for the synthetic scenario
function assemble(build, OPS = BASE_OPS) {
  const strings = [], sid = (s) => { let i = strings.indexOf(s); if (i < 0) { strings.push(s); i = strings.length - 1 } return i }
  const parts = [], labels = {}, fix = []
  let size = 8
  const put = (b) => { parts.push(b); size += b.length }
  const u8 = (v) => Buffer.from([v]), u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b }
  const int = (v) => Buffer.concat([u8(0x43), u32(v)])
  const svar = (i) => { const b = Buffer.alloc(3); b[0] = 0x40; b.writeUInt16LE(i, 1); return b }
  const op = {
    label: (n) => { labels[n] = size; put(Buffer.concat([u8(OPS.Label), Buffer.from(n + '\0', 'latin1')])) },
    jump: (code, n) => { put(u8(code)); fix.push([size, n]); put(u32(0)) },
    goto: (n) => op.jump(OPS.Goto, n), gosub: (n) => op.jump(OPS.Gosub, n), ret: () => put(u8(OPS.Return)),
    music: (n) => put(Buffer.from([OPS.MusicPlay, n])),
    cg: (s) => put(Buffer.concat([u8(OPS.CgFull), u32(sid(s))])),
    effect: (t, ms) => put(Buffer.concat([u8(0x6a), u8(0x6b), u8(0x6d), u8(t), u32(ms)])),
    mid: (slot, s) => put(Buffer.concat([u8(OPS.CgMidAuto), int(slot), u32(sid(s))])),
    face: (slot, s) => put(Buffer.concat([u8(OPS.CgEmoteAnimSet), int(slot), u32(sid(s)), u32(0)])),
    voice: (v, n, t, line) => put(Buffer.concat([u8(OPS.TextSet - 4), u32(sid(v)), u32(sid(n)), u32(sid(t)), u32(line)])),
    text: (t, line) => put(Buffer.concat([u8(OPS.TextSet - 1), u32(sid(t)), u32(line)])),
    select: (items) => put(Buffer.concat([u8(OPS.SelectPrint), u8(items.length), ...items.flatMap((t, i) => [u32(10 + i), u32(sid(t))])])),
    caseOf: (n) => put(Buffer.from([OPS.SelectDefault, n])),
    memoryGet: (i) => put(Buffer.concat([u8(OPS.MemoryGet), svar(i)])),
    flag: (i, v) => put(Buffer.concat([u8(OPS.FlagSet), svar(i), int(v)])),
    stack: (slot, emts) => put(Buffer.concat([u8(OPS.StackCommandSingle), int(slot), ...emts.flatMap(([delay, s]) => [int(delay), u8(0xbe), int(slot), u32(sid(s)), u32(200)]), Buffer.from([0xc4, 0, 0])])),
    videoEnd: () => put(u8(OPS.VideoEnd)), nop: () => put(u8(0)),
  }
  build(op)
  const code = Buffer.concat(parts), labelAt = 8 + code.length
  for (const [at, n] of fix) code.writeUInt32LE(labels[n], at - 8)
  const table = Buffer.concat(Object.entries(labels).map(([n, a]) => Buffer.concat([Buffer.from(n + '\0', 'latin1'), u32(a)])))
  const pool = Buffer.concat([...strings.map((s) => Buffer.concat([SJIS(s), Buffer.from([0])])), Buffer.from([0])])
  const head = Buffer.alloc(8); head.writeUInt32LE(labelAt, 0); head.writeUInt32LE(labelAt + table.length, 4)
  return { plain: Buffer.concat([head, code, table, pool]), strings, labels }
}

// ---------- Part A ----------
check('rolling XOR: encrypt → crowdDecrypt round trip over every key-update branch', () => {
  const plain = Buffer.alloc(4096); for (let i = 0; i < plain.length; i++) plain[i] = (i * 37 + (i >> 4)) & 255
  assert.deepEqual(crowdDecrypt(crowdEncrypt(plain)), plain)
  assert.throws(() => crowdDecrypt(Buffer.from('PNG nope nope nope nope')), /header/)
})
check('GAX: 2048² PNG with the picture top-left is cropped to the stage; other content is served unchanged', () => {
  const w = 64, h = 64, rgba = Buffer.alloc(w * h * 4)
  for (let y = 0; y < 36; y++) for (let x = 0; x < 48; x++) rgba.writeUInt32BE(0xff0000ff, (y * w + x) * 4)
  const cropped = gaxPng(crowdEncrypt(encodePng(w, h, 4, rgba)), { stage: [48, 36] })
  assert.deepEqual([cropped.readUInt32BE(16), cropped.readUInt32BE(20)], [48, 36])
  rgba.writeUInt32BE(0x00ff00ff, (60 * w + 60) * 4)
  const kept = gaxPng(crowdEncrypt(encodePng(w, h, 4, rgba)), { stage: [48, 36] })
  assert.deepEqual([kept.readUInt32BE(16), kept.readUInt32BE(20)], [64, 64])
})
check('PCK: count + {0, offset, size} + names; EOG strips CRM header to Ogg', () => {
  const names = Buffer.from('a.eog\0b.csv\0'), head = Buffer.alloc(4 + 24)
  head.writeUInt32LE(2, 0)
  const first = head.length + names.length
  head.writeUInt32LE(first, 8); head.writeUInt32LE(16, 12); head.writeUInt32LE(first + 16, 20); head.writeUInt32LE(3, 24)
  const idx = crowdPackIndex(Buffer.concat([head, names]), first + 19)
  assert.deepEqual(idx.entries.map((e) => [e.name, e.offset, e.size]), [['a.eog', first, 16], ['b.csv', first + 16, 3]])
  const ogg = eogOgg(Buffer.concat([Buffer.from('CRM\0'), Buffer.alloc(4), Buffer.from('OggS rest')]))
  assert.equal(ogg.toString('latin1', 0, 4), 'OggS')
  assert.throws(() => crowdPackIndex(Buffer.concat([head, names]), first + 10), /outside/)
})
const exe = syntheticExe(OPS)
check('exe compiler table: keyword push → stricmp → (jne decoy) → push op → call emit', () => {
  const t = crowdOpcodes(exe)
  for (const [k, v] of Object.entries(OPS)) assert.equal(t[k], v, k)
})
check('stored plain PE after a launcher exposes its own compiler table', () => {
  const launcher=syntheticExe({NotACompilerKeyword:1}),wrapped=Buffer.concat([launcher,Buffer.alloc(4096-launcher.length),exe])
  assert.deepEqual(crowdOpcodes(wrapped),crowdOpcodes(exe))
})
check('Unicode compiler aliases, string accessor calls and E8 operand bytes are decoded correctly', () => {
  const table={...OPS,select:OPS.SelectPrint,case:OPS.SelectDefault};delete table.SelectPrint;delete table.SelectDefault
  const found=crowdOpcodes(syntheticExe(table,{wide:true,accessor:true,noisyOperand:true}))
  for(const[k,v]of Object.entries(OPS))assert.equal(found[k],v,k)
})
check('PE code selection respects NUL-terminated names and executable section flags', () => {
  const section=0x58+0xe0
  for(const flagsOnly of [false,true]){
    const changed=Buffer.from(exe),first=Buffer.from(changed.subarray(section,section+40)),second=Buffer.from(changed.subarray(section+40,section+80))
    first.fill(0,0,8);first.write(flagsOnly?'.code':'.text',0,'latin1');if(!flagsOnly){first[6]=88;first[7]=89}
    first.writeUInt32LE(0x60000020,36);second.writeUInt32LE(0x40000040,36)
    second.copy(changed,section);first.copy(changed,section+40)
    assert.deepEqual(crowdOpcodes(changed),crowdOpcodes(exe))
  }
})
{
  const base=await mkdtemp(path.join(os.tmpdir(),'crowd-large-pe-')),file=path.join(base,'large.exe'),large=Buffer.from(exe),section=0x58+0xe0+80
  large.writeUInt16LE(3,0x46);large.write('.rsrc',section,'latin1');large.writeUInt32LE(1024*1024,section+16);large.writeUInt32LE(16*1024*1024,section+20)
  await writeFile(file,large);const handle=await open(file,'r+');try{await handle.truncate(17*1024*1024)}finally{await handle.close()}
  const read=await readCrowdProgram(file)
  assert.ok(read.length<64*1024,'the large resource section must not be loaded')
  assert.deepEqual(crowdOpcodes(read),crowdOpcodes(exe));passed++
  console.log('PASS large PE reads bounded code/data sections while retaining its compiler table; fixture:',base)
}
const scenario = assemble((o) => {
  o.label('SetPosInit'); o.flag(10, 640); o.ret()
  o.label('Mem01'); o.music(3); o.cg('BG010'); o.effect(1, 600); o.mid(1, 'Msat102.psb'); o.face(1, 'em101')
  o.voice('w000001a', '@[悠飛:ゆうと]', '「@[徳永:とくなが]、@kくん」@n二行目', 0)
  o.gosub('Sub'); o.stack(1, [[0, 'em102'], [300, 'emYes01']]); o.text('after', 2); o.videoEnd(); o.text('not in replay', 3); o.ret()
  o.label('Sub'); o.text('in sub', 1); o.ret()
  o.label('000-000'); o.memoryGet(4); o.text('pick', 4); o.select(['A', 'B']); o.caseOf(1); o.goto('000-010'); o.goto('000-020'); o.caseOf(2); o.goto('000-020'); o.goto('000-020')
  o.label('000-010'); o.text('route A', 5); o.label('000-020'); o.text('route B', 6)
})
const program = decodeSce(scenario.plain, crowdOpcodes(exe))
check('sce: header offsets, label table, indexed string pool, every jump lands on an instruction', () => {
  assert.equal(program.labels.Mem01, scenario.labels.Mem01)
  assert.equal(program.strings.length, scenario.strings.length)
  assert.ok(program.ops.some((o) => o[1] === 'Stack' && o[2][1].length === 2))
  assert.ok(program.ops.some((o) => o[1] === 'Effect' && o[2][0] === 1 && o[2][1] === 600))
  assert.ok(program.ops.some((o) => o[1] === 'Text' && o[3] === 'voice'))
})
check('protected exe: opcode table inferred from a known build (renumbered run ≥0xc4 +1), validated by full decode + string coverage', () => {
  const shifted = Object.fromEntries(Object.entries(BASE_OPS).map(([k, v]) => [k, v >= 0xc4 ? v + 1 : v]))
  const built = assemble((o) => { o.label('000-000'); o.text('alpha', 0); o.select(['A', 'B']); o.caseOf(1); o.goto('000-010'); o.goto('000-010'); o.caseOf(2); o.goto('000-010'); o.goto('000-010'); o.label('000-010'); o.voice('w1', 'name', 'beta', 1); o.text('gamma', 2) }, shifted)
  assert.throws(() => decodeSce(built.plain, BASE_OPS))
  const r = crowdInferTable(built.plain, [{ id: 'base', table: BASE_OPS }])
  // the tiny program under-determines unused commands: check the ones it uses
  for (const k of ['Label', 'Goto', 'TextSet', 'SelectPrint', 'SelectDefault']) assert.equal(r.table[k], shifted[k], k)
  assert.equal(r.repairs.length, 1)
  assert.equal(crowdStringCoverage(r.program).unreferenced, 0)
  assert.throws(() => crowdInferTable(Buffer.concat([built.plain.subarray(0, 8), Buffer.alloc(32, 0xfe), built.plain.subarray(40)]), [{ id: 'base', table: BASE_OPS }], { rounds: 2 }), /not inferable|timed out|header/)
})
const adapter = galAdapter('crowd::sce')
const media = { 'cg/bg010': 'arc/res/cg/BG010.png', 'emote/msat102': 'arc/res/emote/Msat102.emote.psb', 'voice/w000001a': 'arc/res/voice/w000001a.ogg', 'bgm/03': 'arc/res/bgm/03.ogg' }
const ctx = adapter.prepare({ texts: { 'arc/native.json': JSON.stringify({ format: 'crowd-context/1', program, media, heroNames: { gn00: '良平' }, special: [{ id: 'mem01', number: 1, title: '回想01', script: 'arc/script/replay/mem01.crowd', thumbnail: 'arc/res/cg/BG010.png' }], scenes: [{ id: '000-000', chapter: '000', title: '000-000', script: 'arc/script/story/000-000.crowd' }, { id: '000-010', chapter: '000', title: '000-010', script: 'x', empty: true }] }) }, options: {} })
const flat = (r) => r.steps.flatMap((s) => s.commands).filter((c) => c.op !== 'set').map(({ when, ...c }) => c)
check('replay: MemNN → VideoEnd with bgm, faded bg, E-mote stand (native stage coords), voice, ruby, hero name, gosub, stack face', () => {
  const r = adapter.parse(JSON.stringify({ format: 'crowd-scene/1', id: 'mem01', mode: 'replay', start: 'Mem01', number: 1 }), ctx, {})
  const c = flat(r)
  assert.deepEqual(c.find((x) => x.op === 'bgm'), { op: 'bgm', src: media['bgm/03'] })
  assert.deepEqual(c.find((x) => x.op === 'bg'), { op: 'bg', src: media['cg/bg010'], fade: 0.6 })
  const stand = c.filter((x) => x.op === 'stand').at(-1)
  assert.equal(stand.parts[0].emote.src, media['emote/msat102'])
  assert.equal(stand.parts[0].emote.diff, 'emYes01', 'StackCommand EMT sequence ends on its last face')
  assert.deepEqual(stand.parts[0].emote.native.stage, [1280, 720])
  const texts = c.filter((x) => x.op === 'text').map((x) => x.segments.map((s) => s.text).join(''))
  assert.deepEqual(texts, ['「徳永、良平くん」\n二行目', 'in sub', 'after'])
  assert.deepEqual(c.find((x) => x.op === 'text').segments[1], { text: '徳永', ruby: 'とくなが' })
  assert.deepEqual(c.find((x) => x.op === 'speaker').segments, [{ text: '悠飛' }])
  assert.equal(c.find((x) => x.op === 'voice').src, media['voice/w000001a'])
  assert.deepEqual(r.stats.unresolved, {})
})
check('story node: choice compiles both cases; branches that reach different nodes jump to those node scripts', () => {
  const r = adapter.parse(JSON.stringify({ format: 'crowd-scene/1', id: '000-000', mode: 'story', start: '000-000' }), ctx, {})
  const c = r.steps.flatMap((s) => s.commands)
  const choice = c.find((x) => x.op === 'choice')
  assert.deepEqual(choice.options.map((o) => [o.value, o.segments[0].text]), [[1, 'A'], [2, 'B']])
  assert.deepEqual(c.filter((x) => x.op === 'goto').map((x) => x.script).sort(), ['000-010', '000-020'])
  assert.equal(r.stats.choices, 1)
})
check('catalog: 回想 group + chapter groups; dialogue-less routing nodes hidden', () => {
  const cat = adapter.catalog(ctx)
  assert.deepEqual(cat.children.map((g) => g.title), ['回想', '剧情'])
  assert.deepEqual(cat.children[1].children[0].children.map((s) => s.id), ['000-000'])
})

// ---------- Part B (real library) ----------
const fixture = process.env.GAL_CROWD_FIXTURE
if (fixture && existsSync(fixture)) {
  const { createGalHandler } = await import('../../web/library/types/gal.mjs')
  const { classicNativeIndex } = await import('../../web/library/gal/classic-native.mjs')
  const { ensureContainers, virtualEntry, materialize } = await import('../../web/library/gal/containers.mjs')
  const { normalizeGalConfigWithWarnings } = await import('../../web/library/gal/config.mjs')
  const { generateTags } = await import('../tag-scripts/gal-layout/main.js')
  const base = path.join(fixture, '[G]', 'ANIM')
  for (const game of (await readdir(base)).sort()) {
    const root = path.join(base, game), work = await mkdtemp(path.join(os.tmpdir(), 'crowd-native-'))
    const h = createGalHandler({ dataDir: work, safeSegment: String, pathExists: async (p) => existsSync(p), getConfig: () => ({ mediaImportProfiles: { 'gal-import': { rootDir: root } } }) })
    const item = (await h.importFromSource({ sourcePath: root, options: { adapters: ['crowd::sce'], config: { game: { id: 'crowd::game', title: game } } } })).items[0]
    const layout = await generateTags({ item, script: { version: 'crowd-test', options: {} } })
    assert.ok(layout.itemPatch?.gal?.config, layout.logs.join('\n'))
    const { config: cfg, warnings } = normalizeGalConfigWithWarnings(layout.itemPatch.gal.config)
    assert.equal(cfg.containers.format, 'crowd'); assert.deepEqual(warnings, [])
    cfg.thumbRender.enabled = false
    const expanded = await ensureContainers({ mediaDir: root, config: cfg })
    assert.equal(expanded.arcs.native?.error, undefined, JSON.stringify(expanded))
    const index = await classicNativeIndex(root, { ...cfg.containers, nativeOptions: cfg.adapterOptions['crowd::sce'], encoding: cfg.encoding || 'shift_jis' })
    const real = galAdapter('crowd::sce').prepare({ texts: { [cfg.containers.dir + '/native.json']: JSON.stringify(index.context) }, options: cfg.adapterOptions['crowd::sce'] })
    const scripts = [...real.special, ...real.scenes]
    let messages = 0, incomplete = 0
    for (const s of scripts) {
      const file = path.join(root, s.script)
      assert.ok(existsSync(file), 'materialized script ' + s.script)
      const { readFile } = await import('node:fs/promises')
      const r = galAdapter('crowd::sce').parse(await readFile(file, 'utf8'), real, { options: cfg.adapterOptions['crowd::sce'] })
      messages += r.stats.messages; if (r.stats.incomplete) incomplete++
    }
    assert.equal(incomplete, 0)
    assert.ok(real.special.length >= 40 && real.special.every((s) => /回想/.test(s.title)))
    // resources that exist in the fixture decode through the virtual index
    const sample = Object.entries(index.context.media).filter(([k]) => /^(cg|voice|emote)\//.test(k))
    const reads = []
    for (const kind of ['cg', 'voice', 'emote']) {
      for (const [k, rel] of sample.filter(([k]) => k.startsWith(kind + '/')).slice(0, 3)) {
        // context paths are relative to the resource root (layout base); the virtual index is relative to the media dir
        const scan = cfg.containers.scan?.[0] && cfg.containers.scan[0] !== '.' ? cfg.containers.scan[0] + '/' : ''
        const entry = await virtualEntry({ mediaDir: root, config: cfg, rels: [scan + rel] })
        if (!entry) continue   // listed in a pack but not present in the sampled fixture
        let data
        try { data = await entry.read() } catch (e) { if (/truncated|outside/.test(e.message)) continue; throw e }
        if (kind === 'cg') { assert.equal(data.readUInt32BE(0), 0x89504e47, k); assert.ok(data.readUInt32BE(16) <= 2048) }
        if (kind === 'voice') assert.equal(data.toString('latin1', 0, 4), 'OggS', k)
        if (kind === 'emote') { assert.equal(data.toString('latin1', 0, 4), 'PSB\0', k); assert.equal(data.readUInt16LE(6), 0, 'E-mote header decrypted') }
        reads.push(kind + ':' + path.posix.basename(rel) + ':' + data.length)
      }
    }
    void materialize
    assert.ok(reads.some((r) => r.startsWith('cg:')) && reads.some((r) => r.startsWith('voice:')), reads.join(' '))
    passed++
    console.log('PASS real', game, '| scripts', scripts.length, 'replays', real.special.length, 'messages', messages, '| opcodes from', index.context.exe, '| emote seed', index.context.emote.seed, '| reads', reads.join(' '), '| recollections', crowdRecollections.name && real.recollections.length)
  }
} else console.log('SKIP real library (set GAL_CROWD_FIXTURE)')
console.log(`\n${passed} passed, 0 failed`)
