// CROWD / ANIM native index: lazy virtual resources + decoded scenario program for the crowd::sce adapter.
// Source files stay untouched; scripts are materialized as small JSON scene descriptors.
import path from 'node:path'
import { open, readFile, stat } from 'node:fs/promises'
import { crowdDecrypt, crowdOpcodes, decodeSce, crowdRecollections, crowdPackIndex, crowdPackIndexBytes, eogOgg, gaxPng } from './crowd-assets.mjs'
import { convertEmotePsb, findEmoteSeed } from './emote-psb.mjs'
import { nativeVideoMp4 } from './native-video.mjs'

const sjis = new TextDecoder('shift_jis')
async function readRange(file, offset, size) {
  const h = await open(file, 'r')
  try {
    const b = Buffer.alloc(size)
    if ((await h.read(b, 0, size, offset)).bytesRead !== size) throw Error('CROWD source truncated: ' + file)
    return b
  } finally { await h.close() }
}
async function packIndex(file) {
  const size = (await stat(file)).size, head = await readRange(file, 0, Math.min(size, 4 * 1024 * 1024))
  const bytes = crowdPackIndexBytes(head)
  return crowdPackIndex(bytes <= head.length ? head : await readRange(file, 0, bytes), size)
}
// define.dat header: … u32 count, then hero names as {u32 id, name\0[, alt\0]}; @gn01 / @gn02 are the
// addressed and narrated forms (verified against usage in the script: 「おーい！　@gn01！」 / 「@gn02の…」).
function heroNames(define) {
  const p = 32
  if (define.length < p + 8) return {}
  const count = define.readUInt32LE(p)
  if (count < 1 || count > 8) return {}
  const strings = []
  for (let q = p + 4; q < Math.min(define.length, p + 256) && strings.length < count + 2;) {
    if (q + 4 <= define.length && define.readUInt32LE(q) >= 0x10 && define.readUInt32LE(q) < 0x100 && define[q + 4] >= 0x80) { q += 4; continue }
    const e = define.indexOf(0, q)
    if (e <= q) break
    const s = sjis.decode(define.subarray(q, e))
    if (!/^[぀-ヿ一-鿿＀-￯]+$/.test(s)) break
    strings.push(s); q = e + 1
  }
  if (strings.length < 3) return {}
  return { gn00: strings[0], gn01: strings[1], gn02: strings[2] }
}

export async function indexCrowd({ root, cfg, names, scripts, media, add }) {
  const opts = cfg.nativeOptions || {}, stage = opts.stage || [1280, 720]
  const sce = names.filter((n) => /(^|\/)[^/]+_sce\.dat$/i.test(n)).sort((a, b) => a.split('/').length - b.split('/').length)[0]
  if (!sce) throw Error('CROWD *_sce.dat absent')
  const dir = path.posix.dirname(sce) === '.' ? '' : path.posix.dirname(sce), stem = path.posix.basename(sce).replace(/_sce\.dat$/i, '')
  const inDir = (n) => (dir ? n.startsWith(dir + '/') : true) ? (dir ? n.slice(dir.length + 1) : n) : null
  const local = names.map((n) => [n, inDir(n)]).filter(([, r]) => r !== null)
  // exe: the one whose compiler table parses (a launcher next to the game may exist one level up)
  const plain = crowdDecrypt(await readFile(path.join(root, sce)))
  if (plain.length < 8 || plain.readUInt32LE(0) < 8 || plain.readUInt32LE(0) > plain.length || plain.readUInt32LE(4) > plain.length)
    throw Error('CROWD 早期剧本格式（sce.dat 没有标签表 / 字符串池头）暂不支持：' + sce)
  let program = null, exeName = '', opcodeSource = null, table = null
  if (opts.opcodes?.table) {
    // decided by gal-layout (exe table or inference, already validated there); the server only decodes
    table = opts.opcodes.table
    try { program = decodeSce(plain, table) } catch (e) { throw Error('配置里的 CROWD 操作码表与剧本不匹配（' + e.message.slice(0, 120) + '），请重跑 gal-layout') }
    opcodeSource = { source: opts.opcodes.source || 'config', profile: opts.opcodes.profile, repairs: opts.opcodes.repairs || [], exe: opts.opcodes.exe }
    exeName = opts.opcodes.exe || ''
  } else {
    // configs written before gal-layout recorded the table: read it from an unprotected exe (deterministic)
    const exes = local.filter(([, r]) => /^[^/]+\.exe$/i.test(r)).map(([n]) => n).sort((a, b) => (path.posix.basename(a).toLowerCase().startsWith(stem.toLowerCase()) ? -1 : 1) - (path.posix.basename(b).toLowerCase().startsWith(stem.toLowerCase()) ? -1 : 1))
    for (const n of exes) {
      const file = path.join(root, n), size = (await stat(file)).size
      if (size > 64 * 1024 * 1024) continue
      try { table = crowdOpcodes(await readFile(file)); program = decodeSce(plain, table); exeName = n; opcodeSource = { source: 'exe', exe: n }; break } catch { table = null; program = null }
    }
    if (!program) throw Error('配置里没有 CROWD 操作码表（adapterOptions["crowd::sce"].opcodes），exe 也读不出可用的表：请用新版 gal-layout 重跑')
  }
  const definePath = local.find(([, r]) => r.toLowerCase() === stem.toLowerCase() + '_define.dat')?.[0]
  const define = definePath ? crowdDecrypt(await readFile(path.join(root, definePath))) : Buffer.alloc(0)
  const context = {
    format: 'crowd-context/1', family: 'crowd', stage, exe: exeName, script: sce, opcodes: table,
    program, opcodeSource, media, recollections: define.length ? crowdRecollections(define) : [], heroNames: { ...heroNames(define), ...(opts.heroNames || {}) },
    scenes: [], special: [], warnings: [], emote: {},
  }
  if (opcodeSource.source === 'inferred') context.warnings.push('操作码表由 gal-layout 按已知版本推断（exe 受保护）：基于 ' + opcodeSource.profile + '，修正 ' + JSON.stringify(opcodeSource.repairs) + '；整段字节码、跳转与字符串引用已全部校验')
  const key = (kind, name) => kind + '/' + String(name).toLowerCase()
  // scene paths are relative to the resource root (the layout base, e.g. data/), the virtual index to the media dir
  const scanRoot = cfg.scan?.[0] && cfg.scan[0] !== '.' ? cfg.scan[0].replace(/\/+$/, '') + '/' : ''
  const register = (name, file, offset, size, read) => { const rel = add(name, file, offset, size, read); return rel.startsWith(scanRoot) ? rel.slice(scanRoot.length) : rel }
  // images
  for (const [n, r] of local) {
    if (!/\.gax$/i.test(r)) continue
    const base = path.posix.basename(r, path.posix.extname(r)), k = key('cg', base)
    if (media[k] && !/^cg\//i.test(r)) continue
    const file = path.join(root, n), size = (await stat(file)).size
    media[k] = register('img/' + r.replace(/\.gax$/i, '.png'), file, 0, size, async () => gaxPng(await readFile(file), { stage }))
  }
  // audio: packed voices / loose eog (bgm, early loose voices)
  for (const [n, r] of local) {
    const file = path.join(root, n)
    if (/\.pck$/i.test(r)) {
      const idx = await packIndex(file)
      for (const e of idx.entries) {
        if (!/\.eog$/i.test(e.name)) continue
        const base = e.name.replace(/\.eog$/i, '')
        media[key('voice', base)] = register('voice/' + base + '.ogg', file, e.offset, e.size, async () => eogOgg(await readRange(file, e.offset, e.size)))
      }
    } else if (/\.eog$/i.test(r)) {
      const size = (await stat(file)).size, base = path.posix.basename(r, '.eog'), kind = /^bgm\//i.test(r) ? 'bgm' : 'voice'
      media[key(kind, base)] = register(kind + '/' + base + '.ogg', file, 0, size, async () => eogOgg(await readFile(file)))
    } else if (/\.mpg$/i.test(r)) {
      const size = (await stat(file)).size, base = path.posix.basename(r, '.mpg')
      media[key('movie', base)] = register('movie/' + base + '.mp4', file, 0, size, () => nativeVideoMp4(file))
    }
  }
  // E-mote: psbpack.dat entries + loose .psb; header seed from the game's emotedriver.dll
  const dllName = local.find(([, r]) => /^emotedriver\.dll$/i.test(r))?.[0]
  let seed = Number.isFinite(Number(opts.emoteSeed)) && opts.emoteSeed !== null && opts.emoteSeed !== '' ? Number(opts.emoteSeed) : null
  const psbs = []
  for (const [n, r] of local) {
    const file = path.join(root, n)
    if (/(^|\/)psbpack\.dat$/i.test(r)) for (const e of (await packIndex(file)).entries) { if (/\.psb$/i.test(e.name)) psbs.push({ name: e.name, file, offset: e.offset, size: e.size }) }
    else if (/\.psb$/i.test(r)) psbs.push({ name: path.posix.basename(r), file, offset: 0, size: (await stat(file)).size })
  }
  if (psbs.length && seed === null && dllName) {
    const first = psbs.find((p) => p.size >= 64)
    const head = first ? await readRange(first.file, first.offset, Math.min(4096, first.size)) : null
    if (head && head.readUInt16LE(6) !== 0) seed = findEmoteSeed(await readFile(path.join(root, dllName)), head)
  }
  context.emote = { models: psbs.length, seed, driver: dllName || '' }
  if (psbs.length && seed === null) context.warnings.push('E-mote 模型的头是加密的，没在 emotedriver.dll 里找到种子：立绘不可用（可在 adapterOptions["crowd::sce"].emoteSeed 指定）')
  for (const p of psbs) {
    const base = p.name.replace(/\.psb$/i, '')
    media[key('emote', base)] = register('emote/' + base + '.emote.psb', p.file, p.offset, p.size, async () => {
      if (seed === null) throw Error('CROWD E-mote seed unknown')
      return convertEmotePsb(await readRange(p.file, p.offset, p.size), { seed })
    })
  }
  // scenes
  const { ops, strings, labels } = program, at = new Map(ops.map((o, i) => [o[0], i]))
  const thumbFrom = (start) => {
    for (let i = start; i < Math.min(ops.length, start + 4000); i++) {
      const [, name, args] = ops[i]
      if (name === 'VideoEnd') break
      if (name === 'CgFull' || (name === 'CgMidAuto' && !/\.psb$/i.test(strings[args[1]]))) {
        const s = strings[name === 'CgFull' ? args[0] : args[1]], hit = media[key('cg', s)]
        if (hit && !/^bg[a-z]?$/i.test(s) && !/^(?:black|white)$/i.test(s)) return hit
      }
    }
    return ''
  }
  const recTitle = new Map(context.recollections.map((r) => [r.number, r]))
  for (const [label, offset] of Object.entries(labels)) {
    const m = /^Mem(\d+)$/.exec(label)
    if (!m || !at.has(offset)) continue
    const number = Number(m[1]), rec = recTitle.get(number), id = 'mem' + m[1].padStart(2, '0'), name = 'replay/' + id + '.crowd'
    scripts.push({ name, data: { format: 'crowd-scene/1', id, mode: 'replay', start: label, number } })
    context.special.push({ id, number, title: rec ? rec.title : '回想' + m[1], summary: rec?.summary || '', script: cfg.dir + '/script/' + name, thumbnail: thumbFrom(at.get(offset)) })
  }
  context.special.sort((a, b) => a.number - b.number)
  // story: one script per flow-chart node label (NNN-NNN[a-z]*), grouped by the NNN chapter prefix
  for (const [label, offset] of Object.entries(labels).sort((a, b) => a[1] - b[1])) {
    const m = /^(\d{3})-\d{3}[a-z]*$/.exec(label)
    if (!m || !at.has(offset)) continue
    const name = 'story/' + label + '.crowd'
    scripts.push({ name, data: { format: 'crowd-scene/1', id: label, mode: 'story', start: label } })
    let text = false
    for (let i = at.get(offset) + 1; i < Math.min(ops.length, at.get(offset) + 20000); i++) {
      if (ops[i][1] === 'Text') { text = true; break }
      if (ops[i][1] === 'Label' && /^\d{3}-\d{3}[a-z]*$/.test(ops[i][2][0])) break
    }
    context.scenes.push({ id: label, chapter: m[1], title: label, script: cfg.dir + '/script/' + name, thumbnail: thumbFrom(at.get(offset)), ...(text ? {} : { empty: true }) })
  }
  if (!scripts.length) throw Error('CROWD scenario has no Mem / chapter labels')
  return context
}
