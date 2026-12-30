#!/usr/bin/env node
// 遺作 re 类（探索型 Azurite MES）：原生调用返回槽、模式 0 跳转即停、native(1,[2]) 菜单、回环菜单连回祖先、
// 按层号叠立绘（1920×1080）、热点按脚本顺序逐个调查后走出口、空转帧结束。全是合成指令，不依赖真实游戏文件。
import assert from 'node:assert/strict'
import { runSilky } from '../../web/library/gal/silky-vm.mjs'
import { parse } from '../../web/library/gal/adapters/silky-mes.mjs'

const lib = { name: 'LIBLARY', ops: [] }
// [op, arg] 列表 → 带 at 的指令（at = 下标，跳转参数直接写目标下标）
const prog = (name, list) => ({ format: 'silky-mes/1', name, ops: list.map(([op, arg], at) => (arg === undefined ? { at, op } : { at, op, arg })) })
const texts = (run) => run.events.flatMap((e) => e.commands).filter((c) => c.op === 'text').map((c) => c.segments[0].text)
const azurite = { profile: 'azurite-emote', resolve: (x, kind) => (kind === 'video-optional' ? '' : x) }
// gal-layout 给遺作 re 类写的配置（服务端只照做；默认值全部保持原行为）
const explore = { ...azurite, menuNative: { id: 1, sub: 2 }, transferJumpMode: 0, explorationMenu: [], idleEnd: { instructions: 200000, repeat: true } }
let n = 0
const ok = (label) => { n++; console.log('PASS', label) }

{ // 没有返回值的原生调用，被后面的指令读取时为 0；被下一个调用的参数收集时丢弃
  const run = runSilky(prog('void', [[50, 17], [50, 29], [24], [50, 18], [14], [50, 5], [50, 29], [24]]), lib, azurite)
  assert.equal(run.context.globals.find(([k]) => k === '4:18')?.[1], 0)
  ok('原生调用返回槽：被读取 = 0，不会栈下溢')
}
{ // native(21,[x.mes,0]) = 跳转：后面的指令不再执行；模式 1（调用）继续
  const jumpOps = [[51, 'next.mes'], [50, 0], [50, 21], [24], [25, 1], [10, 'after']]
  const jump = runSilky(prog('jump', jumpOps), lib, explore)
  assert.equal(jump.next, 'next'); assert.deepEqual(texts(jump), [])
  const call = runSilky(prog('call', [[51, 'sub.mes'], [50, 1], [50, 21], [24], [25, 1], [10, 'after']]), lib, explore)
  assert.equal(call.next, 'sub'); assert.deepEqual(texts(call), ['after'])
  const legacy = runSilky(prog('jump', jumpOps), lib, azurite)
  assert.equal(legacy.next, 'next'); assert.deepEqual(texts(legacy), ['after'])
  ok('脚本跳转：transferJumpMode=0 时模式 0 立即结束、模式 1 继续；未配置保持原行为（只记目标）')
}
{ // op27 选项 + 库菜单 native(1,[2]) 返回原始选项值
  const ops = [[26], [50, 0], [27, 4], [10, 'A'], [50, 1], [27, 7], [10, 'B'], [50, 2], [50, 1], [24], [50, 13], [14]]
  const first = runSilky(prog('menu', ops), lib, explore)
  assert.deepEqual(first.pending.options.map((o) => [o.value, o.segments[0].text]), [[1, 'A'], [2, 'B']])
  const picked = runSilky(prog('menu', ops), lib, { ...explore, decisions: [2] })
  assert.equal(picked.context.globals.find(([k]) => k === '4:13')?.[1], 1)
  assert.equal(runSilky(prog('menu', ops), lib, azurite).pending, null)
  ok('menuNative {1,2}：列出 op27 选项，选中后返回原始值（选项值 - 1）；未配置不当菜单')
}
{ // 选 0 = 回到同一菜单（变量不变）→ 连回祖先选项节点，不无限展开
  const ops = [[25, 1], [10, 'q'], [26], [50, 0], [27, 6], [10, 'again'], [50, 1], [27, 9], [10, 'leave'], [50, 2], [50, 1], [24], [50, 13], [14],
    [50, 13], [4], [50, 0], [66], [20, 20], [21, 2], [25, 2], [10, 'bye']]
  const scene = parse(JSON.stringify(prog('loop', ops)), { library: lib }, { options: { profile: 'azurite-emote', maxBranches: 8, menuNative: { id: 1, sub: 2 } } })
  assert.ok(scene.stats.messages >= 2)
  ok('回环菜单：同位置同变量的菜单连回祖先，不触发分支上限')
}
{ // 按层叠加：层号 = 第一个数字，层号大的在上；inner 11 清掉全部层
  const draw = (layer, name) => [[50, layer], [50, 0], [51, name], [50, 1], [50, 12], [50, 29], [24]]
  const run = runSilky(prog('layers', [...draw(0, 'k01f.akb'), ...draw(1, 'k01f_03.akb'), [25, 1], [10, 't'], [50, 11], [50, 12], [50, 29], [24], [25, 2], [10, 'u']]), lib,
    { ...azurite, overlayModel: 'layers', stage: [1920, 1080], isCg: () => false })
  const cmds = run.events.flatMap((e) => e.commands)
  const body = cmds.find((c) => c.slot === 'silky:layer:0'), face = cmds.find((c) => c.slot === 'silky:layer:1')
  assert.deepEqual([body.src, body.x, body.y, body.stage], ['k01f.akb', -960, -540, [1920, 1080]]); assert.ok(face.z > body.z)
  assert.deepEqual(cmds.filter((c) => c.op === 'overlayOff' && c.slot?.startsWith('silky:layer:')).map((c) => c.slot).sort(), ['silky:layer:0', 'silky:layer:1'])
  const legacy = runSilky(prog('legacy', draw(0, 'k01f.akb')), lib, azurite).events.flatMap((e) => e.commands)
  assert.ok(legacy.some((c) => c.slot === 'silky:cg-diff') && !legacy.some((c) => c.slot?.startsWith('silky:layer:')))
  ok('立绘按层号叠加（1920×1080），inner 11 清层；默认仍是 WASABI 单差分槽')
}
{ // 热点：逐个调查（脚本顺序），出口最后；默认（不开）仍然空转到指令上限
  const block = (area, skip, body) => [[50, 21], [4], [50, 1], [66], [50, 13], [4], [50, area], [66], [58], [20, skip], ...body]
  const ops = [
    ...block(9, 14, [[51, 'next.mes'], [50, 0], [50, 21], [24]]),          // 0..13 出口（排在前面也最后走）
    ...block(5, 27, [[25, 2], [10, 'look5'], [21, 0]]),                    // 14..26
    ...block(6, 40, [[25, 3], [10, 'look6'], [21, 0]]),                    // 27..39
    [21, 0],                                                               // 40 没点到：下一帧
  ]
  const run = runSilky(prog('room', ops), lib, { ...explore, hotspots: { tests: [[4, 21], [4, 13]] } })
  assert.deepEqual(texts(run), ['look5', 'look6']); assert.equal(run.next, 'next'); assert.equal(run.hotspotTour.visited, 3)
  assert.throws(() => runSilky(prog('room', ops), lib, { ...azurite, maxInstructions: 50000 }), /instruction limit/)
  ok('热点巡访：调查类按顺序各一次，出口最后；未开启时行为不变')
}
{ // 空转：同一条回应反复出现、期间没有新消息也没有新热点 → 结束
  const idleOps = [[25, 1], [10, 'once'], [25, 2], [10, 'nag'], [21, 2]]
  const run = runSilky(prog('idle', idleOps), lib, explore)
  assert.deepEqual(texts(run), ['once', 'nag']); assert.equal(run.idleEnd, true)
  const quiet = runSilky(prog('quiet', [[25, 1], [10, 'once'], [21, 2]]), lib, { ...azurite, idleEnd: { instructions: 1000, repeat: false } })
  assert.equal(quiet.idleEnd, true)
  assert.throws(() => runSilky(prog('idle', idleOps), lib, { ...azurite, maxInstructions: 50000 }), /instruction limit/)
  ok('idleEnd：默认回应每帧重说 / 长时间没有新台词 → 结束；未配置仍报指令上限')
}
{ // 三条件热点块（道具×动作×区域）：tests 写几项就认几项
  const block = [[50, 30], [4], [50, 7], [66], [50, 21], [4], [50, 1], [66], [58], [50, 13], [4], [50, 2], [66], [58], [20, 18], [25, 1], [10, 'use7'], [21, 0], [21, 0]]
  const run = runSilky(prog('item', block), lib, { ...explore, hotspots: { tests: [[4, 30], [4, 21], [4, 13]] } })
  assert.deepEqual(texts(run), ['use7']); assert.equal(run.hotspotTour.done, true)
  ok('热点 tests 可配：三条件块按配置识别')
}
{ // explorationMenu：默认仍按 WASABI 在 29/43 停下；[] = 不当探索菜单
  const ops = [[50, 0], [50, 1], [50, 43], [50, 29], [24], [25, 1], [10, 'go']]
  const wasabi = runSilky(prog('m43', ops), lib, azurite)
  assert.equal(wasabi.blocked?.opcode, 'native-29-43'); assert.deepEqual(texts(wasabi), [])
  assert.deepEqual(texts(runSilky(prog('m43', ops), lib, explore)), ['go'])
  ok('explorationMenu：默认 29/42|43|210 停在探索菜单；[] 时继续播放')
}
console.log(`${n} passed, 0 failed`)
