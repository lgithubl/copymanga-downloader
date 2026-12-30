#!/usr/bin/env node
// TinkerBell（ユメウツツ类）：gal-layout 从 Arc01 描述表 + Arc04 实际用到的 $ 指令决定 tomoe::arc04 drawOps / speakerLine；
// 适配器按配置画背景与分站位立绘；0x64 立绘差分按底图重建。合成数据，不依赖真实游戏文件。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tomoeLayoutDrawOps } from '../tag-scripts/gal-layout/main.js'
import * as adapter from '../../web/library/gal/adapters/tomoe-arc04.mjs'
import { encodePng, imageToBytes, probeImage, parseDrawTables, decodeArc, splitScenesForTest } from '../../web/library/gal/tomoe.mjs'
import { pngRgba } from '../../web/library/gal/crowd-assets.mjs'
import { normalizeGalConfigWithWarnings } from '../../web/library/gal/config.mjs'

let n = 0
const ok = (label) => { n++; console.log('PASS', label) }

{ // gal-layout 里的 TINKER 是 tomoe.mjs 的逐字副本
  const norm = (t) => t.replace(/^export (function|const) /gm, '$1 ').split('\n').map((l) => l.trimEnd()).join('\n').trim()
  const unindent = (t) => t.split('\n').map((l) => l.replace(/^  /, '')).join('\n')
  const src = readFileSync(new URL('../../web/library/gal/tomoe.mjs', import.meta.url), 'utf8'), layout = readFileSync(new URL('../tag-scripts/gal-layout/main.js', import.meta.url), 'utf8')
  const iife = unindent(layout.slice(layout.indexOf('const TINKER = (() => {'), layout.indexOf('  return { decodeArc, parseResourceTable, parseDrawTables, parseScriptRecords, parseRecord }')))
  const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)))
  for (const [name, a, b] of [['LZSS / Arc / 资源表', 'const N = 4096', '// $204 selects an image'], ['绘图描述表', '// Every f descriptor whose payload is a key table', 'export function parseDrawImageKeys'], ['剧本记录', 'export function parseScriptRecords(buf) {', '// 剧本 → 章节']])
    assert.ok(norm(iife).includes(norm(cut(a, b))), `gal-layout TINKER 副本「${name}」与 tomoe.mjs 不一致：重新抄进 main.js`)
  ok('gal-layout TINKER 与 tomoe.mjs 逐字一致')
}

// ---- 合成 Arc01（LZSS 原样字节 + 两个 8 位十进制头）/ Arc04（记录流 + 描述表数据）----
const lzssLiteral = (buf) => { const out = []; for (let i = 0; i < buf.length; i += 8) { const k = Math.min(8, buf.length - i); out.push((1 << k) - 1, ...buf.subarray(i, i + k)) } return Buffer.from(out) }
const dec8 = (v) => Buffer.from(String(v).padStart(8, '0').split('').map((d) => Number(d) ^ 0x7f))
const arcFile = (plain) => { const packed = lzssLiteral(plain); return Buffer.concat([dec8(plain.length), dec8(packed.length), packed]) }
const u32 = (...v) => { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeUInt32LE(x >>> 0, 4 * i)); return b }
const record = (body) => Buffer.concat([u32(body.length + 4), body, u32(9999)])
const op = (kind, ...args) => record(Buffer.concat([Buffer.from('M' + kind, 'latin1'), ...args.map((v) => { const b = Buffer.alloc(5); b[0] = 0x4e; b.writeInt32LE(v, 1); return b })]))
const text = (s) => { const b = Buffer.alloc(9 + 2 * s.length); b[0] = 0x54; b.writeUInt32LE(1, 1); b.writeUInt32LE(s.length, 5); for (let i = 0; i < s.length; i++) b.writeUInt16LE(s.charCodeAt(i) ^ s.length, 9 + 2 * i); return record(b) }
function build(drawRecords, tables) {
  const recs = Buffer.concat(drawRecords), blobs = [], rows = []
  let at = recs.length
  const max = Math.max(...Object.keys(tables).map(Number))
  for (let i = 0; i <= max; i++) {
    const keys = tables[i], data = keys ? u32(keys.length, ...keys) : Buffer.alloc(0)
    const row = Buffer.alloc(27); row.writeUInt32LE(0x17, 0); row.writeUInt32LE(i, 4); row.writeUInt32LE(data.length, 8); row.writeUInt32LE(data.length, 12); row.writeUInt32LE(data.length ? at : 0, 16); row.writeUInt16LE('f'.charCodeAt(0) ^ 0x3000, 20); row.writeInt32LE(-1, 22)
    rows.push(row); blobs.push(data); at += data.length
  }
  return { arc01: arcFile(Buffer.concat(rows)), arc04: Buffer.concat([recs, ...blobs]) }
}
const yume = build([
  ...Array.from({ length: 4 }, () => op('$', 133, 1, 0, 5, 0, 120, 1)),
  op('$', 134, 1, 0, 3, 1, 2, 1), op('$', 134, 1, 0, 4, 3, 2, 1), op('$', 134, 9, 7, 1, 28, 28), op('$', 134, 0, 9999, 1),
  ...Array.from({ length: 100 }, () => Buffer.concat([text('【花怜】\n'), text('「こんにちは」\n')])),
], { 133: Array.from({ length: 8 }, (_, i) => 20000000 + i), 134: Array.from({ length: 8 }, (_, i) => 110000000 + i) })

{
  const draw = tomoeLayoutDrawOps(yume.arc01, yume.arc04)
  assert.deepEqual(draw.drawOps[133], { forms: { 6: { id: 2, layer: 4 } } })
  assert.deepEqual(draw.drawOps[134].forms, { 3: { clearSlot: 1 }, 5: { id: 1, slot: 2 }, 6: { id: 2, layer: 4, slot: 3 } })
  assert.deepEqual(draw.drawOps[134].slots, { 1: -320, 3: 320 })
  assert.equal(draw.speakerLine, '^【(.+)】$'); assert.equal(draw.clearFrom, 100000)
  assert.deepEqual([...parseDrawTables(decodeArc(yume.arc01), yume.arc04).keys()], [133, 134])
  const tomoe = build(Array.from({ length: 6 }, () => op('$', 204, 1, 0, 5, 0, 2, 1)), { 204: [20000000, 20000001] })
  assert.equal(tomoeLayoutDrawOps(tomoe.arc01, tomoe.arc04), null)
  ok('gal-layout：用到的绘图指令 + 描述表 → drawOps（站位不定 = 立绘）；只用 $204 的友恵不写配置')
}

{ // 适配器：$133 背景、$134 分站位立绘（叠加层，带横坐标）、换站位撤旧位置、清除；【名字】行 = 说话人
  const opts = { speakerLine: '^【(.+)】$', clearFrom: 100000, drawOps: { 133: { forms: { 6: { id: 2, layer: 4 } } }, 134: { forms: { 6: { id: 2, layer: 4, slot: 3 }, 5: { id: 1, slot: 2 }, 3: { clearSlot: 1 } }, slots: { 1: -320, 3: 320 } } } }
  const files = ['img/native/133/5.png', 'img/native/134/3.png', 'img/native/134/4.png', 'img/native/134/7.png']
  const events = [['$', 133, 1, 0, 5, 0, 120, 1], ['#', 13, 2], ['$', 134, 1, 0, 3, 1, 2, 1], ['#', 13, 2], ['T', '【花怜】\n'], ['#', 43, 1, 2], ['T', '「あ」\n'], ['#', 70],
    ['$', 134, 1, 0, 4, 3, 2, 1], ['#', 13, 2], ['T', 'い\n'], ['#', 70], ['$', 134, 9, 7, 3, 28, 28], ['#', 13, 2], ['T', 'う\n'], ['#', 70], ['$', 134, 0, 9999, 1], ['#', 13, 2], ['T', 'え\n'], ['#', 70]]
  const r = adapter.parse(JSON.stringify({ format: 'tomoe-arc04/1', arc: 'Arc04.dat', name: 'x', imageDir: 'img/native', events }), adapter.prepare({ options: opts, files }), { options: opts })
  const steps = r.steps.map((s) => s.commands)
  assert.ok(steps[0].some((c) => c.op === 'bg' && c.src === 'img/native/133/5.png'))
  const sprite = steps[0].find((c) => c.op === 'overlay')
  assert.deepEqual([sprite.src, sprite.x, sprite.anchor, sprite.y], ['img/native/134/3.png', -320, [0.5, 0], -540])
  assert.deepEqual(steps[0].find((c) => c.op === 'speaker').segments, [{ text: '花怜' }]); assert.equal(steps[0].find((c) => c.op === 'text').segments.map((x) => x.text).join(''), '「あ」')
  assert.ok(steps[1].some((c) => c.op === 'overlayOff' && c.slot === sprite.slot) && steps[1].some((c) => c.op === 'overlay' && c.x === 320 && c.src.endsWith('134/4.png')))
  assert.ok(steps[2].some((c) => c.op === 'overlay' && c.x === 320 && c.src.endsWith('134/7.png')))
  assert.ok(steps[3].some((c) => c.op === 'overlayOff') && !steps[3].some((c) => c.op === 'overlay'))
  assert.equal(r.stats.images.unresolved, 0)
  ok('适配器：背景 + 分站位立绘（叠加层），换站位撤旧、五参数换表情、清除；【名字】行作说话人')
  const legacy = adapter.parse(JSON.stringify({ format: 'tomoe-arc04/1', arc: 'Arc04.dat', name: 'x', events: [['$', 204, 1, 0, 1, 0, 2, 1], ['T', '【友恵】\n'], ['#', 43, 1, 1], ['T', 'x\n'], ['#', 70]] }), adapter.prepare({ options: {}, files: ['img/1.png'] }), { options: {} })
  assert.deepEqual(legacy.steps[0].commands.find((c) => c.op === 'speaker').segments, [{ text: '友恵' }])
  assert.ok(legacy.steps[0].commands.find((c) => c.op === 'text').segments.some((x) => x.text === '【友恵】'))
  ok('默认（未配置）：$204 照旧，名字行照旧当正文、说话人来自 speakers 表')
}

{ // 切小节 / CG：配置里没站位的绘图指令参与背景切换与 CG 判定；立绘进接续画面；默认（$204）不认 $133
  const drawOps = { 133: { forms: { 6: { id: 2, layer: 4 } } }, 134: { forms: { 6: { id: 2, layer: 4, slot: 3 }, 3: { clearSlot: 1 } }, slots: { 1: -320 } } }
  const events = [['$', 133, 1, 0, 1, 0, 120, 1], ['$', 134, 1, 0, 3, 1, 2, 1], ['T', 'a'], ['T', 'b'], ['#', 29, 2], ['$', 133, 1, 0, 2, 0, 120, 1],
    ...[5, 6, 7, 8].map((id) => ['$', 133, 1, 0, id, 0, 2, 1]), ['T', 'c'], ['T', 'd']]
  const scenes = splitScenesForTest(events, { sceneTexts: 2, sceneMax: 300, drawOps, clearFrom: 100000 })
  assert.equal(scenes.length, 2); assert.equal(scenes[0].cg, false); assert.equal(scenes[1].cg, true)
  assert.deepEqual(scenes[1].events.slice(0, 2), [['$', 133, 1, 0, 1, 0, 120, 1], ['$', 134, 1, 0, 3, 1, 2, 1]])
  assert.equal(splitScenesForTest(events, { sceneTexts: 2, sceneMax: 300 }).length, 1)
  ok('切小节：$133 背景层切换、第 2 层 CG 判定、立绘带进接续画面；默认仍只认 $204')
}
{ // compatibility：tomoe / silky 预设只收认识的值
  const { config, warnings } = normalizeGalConfigWithWarnings({ compatibility: { tomoe: 'tinker-draw-v1', silky: 'nope', artemis: 'imel-text-v1' } })
  assert.deepEqual(config.compatibility, { tomoe: 'tinker-draw-v1', artemis: 'imel-text-v1' }); assert.ok(warnings.some((w) => /compatibility\.silky/.test(JSON.stringify(w))))
  assert.deepEqual(normalizeGalConfigWithWarnings({ compatibility: { silky: 'azurite-explore-v1' } }).config.compatibility, { silky: 'azurite-explore-v1' })
  ok('compatibility.tomoe = tinker-draw-v1 / silky = azurite-explore-v1 通过校验，未知值丢弃并警告')
}
{ // 0x64 差分：底图 0x63 内嵌 PNG（2×2），改 1 个像素（遮罩按底图宽度逐像素，低位在前）
  const basePx = Buffer.from([10, 10, 10, 255, 20, 20, 20, 255, 30, 30, 30, 255, 40, 40, 40, 255])
  const base = Buffer.concat([Buffer.from([0x63, 0, 0, 0, 0, 0]), encodePng(2, 2, basePx, 4)])
  const head = Buffer.alloc(25); head[0] = 0x64; head.writeUInt32LE(110000042, 1); head.writeUInt32LE(1, 21)
  const patch = Buffer.concat([head, Buffer.from([200]), u32(1), Buffer.from([0b0100]), u32(3), Buffer.from([3, 2, 1])])
  assert.deepEqual(probeImage(patch, false), { type: 'patch', flag: 1, baseKey: 110000042 })
  const out = pngRgba(imageToBytes(patch, { base }))
  assert.deepEqual([...out.pixels], [10, 10, 10, 255, 20, 20, 20, 255, 1, 2, 3, 200, 40, 40, 40, 255])
  assert.throws(() => imageToBytes(patch, {}), /缺少指定底图/)
  const bad = Buffer.concat([head, Buffer.from([200]), u32(1), Buffer.from([0b0110]), u32(3), Buffer.from([3, 2, 1])])
  assert.throws(() => imageToBytes(bad, { base }), /数量不一致/)
  ok('0x64 立绘差分：按底图键找底图，遮罩逐像素覆盖 BGR + 透明度；缺底图 / 数量不符拒绝输出')
}
console.log(`${n} passed, 0 failed`)
