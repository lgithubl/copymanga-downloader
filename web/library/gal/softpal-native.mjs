import { kaijuCsv } from './kaiju-data.mjs'
import { SOFTPAL_DIALOGUE_CALLS } from './softpal-calls.mjs'
import { softpalCheckpoints } from './softpal-checkpoints.mjs'
import { encodePng } from './bgi.mjs'
import path from 'node:path'
import {
  softpalPac,
  softpalRead,
  softpalDecrypt,
  softpalImageInfo,
  softpalPng,
  softpalTgaPng,
  softpalJpegInfo,
} from './softpal-assets.mjs'
import { softpalProgram } from './softpal-vm.mjs'
import { omegaHeaders } from './omega-archives.mjs'
import { parse as parseScene } from './adapters/softpal-src.mjs'
export function softpalScenes(program, replayLabels = []) {
  const rows = [...program.instructions.values()],
    functions = []
  let current
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (r.op === 32) {
      current = { entry: r.pc, end: 0, texts: 0, rows: [], checkpoints: [] }
      functions.push(current)
    }
    current?.rows.push(r)
    if (r.op === 23 && SOFTPAL_DIALOGUE_CALLS.includes(r.args[0]) && current) current.texts++
  }

  const functionsByEntry = new Map(functions.map((f) => [f.entry, f])),
    callTarget = (call) => functionsByEntry.get(program.points[call.args[0] - 1]),
    narrative = (f) => f?.texts >= 2,
    reachableTexts = (fn, seen = new Set(), depth = 0) => {
      if (!fn || seen.has(fn.entry) || depth > 32 || seen.size > 4096) return 0
      seen.add(fn.entry)
      let count = fn.texts
      for (const call of fn.rows) {
        if (count >= 2) break
        if (call.op === 11) count += reachableTexts(callTarget(call), seen, depth + 1)
      }
      return count
    },
    callableNarrative = (f) => reachableTexts(f) >= 2
  const checkpoints = softpalCheckpoints(program, functions, callableNarrative)
  for (const hit of checkpoints) hit.fn.checkpoints.push(hit)
  const special = []
  for (const hit of checkpoints) {
    if (special.some((s) => s.id === hit.name)) continue
    // Older scripts set replay flags in the dispatcher AFTER calling the scene.
    // Newer scripts place the checkpoint at the end of the scene procedure itself.
    if (replayLabels.length && !replayLabels.includes(hit.name)) continue
    const fn = narrative(hit.fn)
      ? hit.fn
      : hit.previousCalls.map(callTarget).findLast(callableNarrative) ||
        (hit.fn?.checkpoints.length === 1
          ? hit.fn.rows
              .filter((r) => r.pc > hit.pc && r.op === 11)
              .map(callTarget)
              .find(callableNarrative)
          : null)
    // Bulk unlock/reset routines mention every label but are not playable scenes.
    if (!fn) continue
    special.push({ id: hit.name, entry: fn.entry, title: hit.name, group: '回想' })
  }
  const title = (f) => {
    for (let i = 0; i < f.rows.length; i++)
      if (f.rows[i].op === 23 && f.rows[i].args[0] === 0xf0002 && f.rows[i - 1]?.op === 31) {
        const value = f.rows[i - 1].args[0]
        if (value >>> 28 === 0) return program.text(value)
      }
    return ''
  }
  const scenes = functions
    .filter((f) => f.texts >= 4 && title(f) && !/^■|^test/i.test(title(f)))
    .map((f) => ({
      id: 'SCENE_' + f.entry.toString(16),
      entry: f.entry,
      title: title(f) || 'Scene ' + f.entry.toString(16).toUpperCase(),
    }))
  for (const s of special) {
    const fn = functions.find((f) => f.entry === s.entry),
      label = title(fn)
    if (label) s.title = s.id + ' · ' + label
  }
  if (replayLabels.length) special.sort((a, b) => replayLabels.indexOf(a.id) - replayLabels.indexOf(b.id))
  const unresolvedReplays = replayLabels
    .filter((name) => !special.some((s) => s.id === name))
    .map((id) => ({
      id,
      reason: checkpoints.some((hit) => hit.name === id)
        ? 'no-supported-narrative-body'
        : 'checkpoint-not-found',
      checkpoints: checkpoints
        .filter((hit) => hit.name === id)
        .map((hit) => ({ script: 'SCRIPT.SRC', offset: hit.pc, function: hit.fn?.entry })),
    }))
  return { special, scenes, unresolvedReplays }
}
export async function indexSoftpal({ root, cfg, names, scripts, media, add }) {
  const opts = cfg.nativeOptions || {},
    encoding = cfg.encoding && cfg.encoding !== 'auto' ? cfg.encoding : opts.encoding || 'shift_jis',
    decode = new TextDecoder(encoding, { fatal: true }),
    archives = new Map(),
    native = {},
    sources = {},
    animations = {},
    voiceMix = {},
    imageInfo = {},
    resources = {}
  for (const name of names.filter((n) => !n.includes('/') && /\.pac$/i.test(n)).sort()) {
    const rows = await softpalPac(path.join(root, name), encoding)
    archives.set(name.toLowerCase().replace(/\.pac$/i, ''), rows)
  }
  const entryRead = (e) => softpalRead(e.file, e.offset, e.size),
    nativeArchive = archives.get('data')
  if (!nativeArchive) throw Error('Softpal data.pac absent')
  for (const e of [
    ...nativeArchive,
    ...[...archives]
      .filter(([name]) => name !== 'data')
      .flatMap(([, rows]) => rows.filter((e) => /\.(?:csv|ini)$/i.test(e.name))),
  ]) {
    if (e.size > 16 * 1024 * 1024) throw Error('Softpal native definition bounds')
    const raw = softpalDecrypt(await entryRead(e)),
      key = e.name.toLowerCase()
    if (/^(?:script\.src|(?:point|file|text|mem|graphic)\.dat)$/.test(key)) native[key] = raw
    else if (/\.ani$/i.test(key)) animations[key] = raw.toString('base64')
    else if (/\.mix$/i.test(key)) {
      const wide = raw[1] === 0 && raw[3] === 0,
        stride = wide ? 64 : 32
      if (!raw.length || raw.length % stride || raw.length > stride * 8)
        throw Error('Softpal MIX layout unsupported: ' + key)
      voiceMix[key.replace(/\.mix$/, '')] = Array.from(
        { length: raw.length / stride },
        (_, i) =>
          new TextDecoder(wide ? 'utf-16le' : encoding, { fatal: true })
            .decode(raw.subarray(i * stride, (i + 1) * stride))
            .split('\0')[0],
      ).filter(Boolean)
    } else if (/\.(?:csv|ini)$/i.test(key) || key === 'archive.dat') sources[key] = decode.decode(raw)
  }
  for (const n of ['script.src', 'point.dat', 'file.dat', 'text.dat', 'mem.dat'])
    if (!native[n]) throw Error('Softpal table missing: ' + n)
  const program = softpalProgram(
      ...['script.src', 'point.dat', 'file.dat', 'text.dat', 'mem.dat'].map((n) => native[n]),
      encoding,
    ),
    catalog = softpalScenes(program, [
      ...new Set(
        Object.entries(sources)
          .filter(([name]) => /^rep(?:_ex)?\.csv$/i.test(name))
          .flatMap(([, src]) =>
            kaijuCsv(
              src
                .split(/\r?\n/)
                .filter((line) => !/^\s*\/\//.test(line))
                .join('\n'),
            ).flatMap((row) => row.filter((v) => /^REP_LABEL\d+$/.test(v))),
          ),
      ),
    ]),
    profiles = (sources['archive.dat'] || '')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((s) =>
        s
          .replace(/,$/, '')
          .split('|')
          .map((n) => n.toLowerCase()),
      ),
    order = profiles[0] || [...archives.keys()],
    all = new Map()
  for (const [archive, entries] of archives)
    for (const e of entries) all.set(archive + '/' + e.name.toLowerCase(), e)
  const baseRead = async (archive, name) => {
    const e =
      all.get(archive + '/' + name.toLowerCase()) || all.get(archive + '/' + name.toLowerCase() + '.pgd')
    if (!e) throw Error('Softpal PGD base missing: ' + name)
    return entryRead(e)
  }
  for (const [archive, entries] of archives) {
    const visual = entries.filter((e) => /\.(?:pgd|jpg|jpeg|png|bmp|tga)$/i.test(e.name)),
      headers = await omegaHeaders(entries[0].file, visual)
    for (const e of entries) {
      const key = archive + '/' + e.name.toLowerCase(),
        ext = path.posix.extname(key),
        stem = e.name.toLowerCase().replace(/\.[^.]*$/, ''),
        isPgd = ext === '.pgd'
      if (!/\.(?:pgd|jpg|jpeg|png|bmp|tga|ogg|wav|mp3)$/i.test(key)) continue
      const rel = add(key + (isPgd || ext === '.tga' ? '.png' : ''), e.file, e.offset, e.size, async () =>
        isPgd
          ? softpalPng(await entryRead(e), (name) => baseRead(archive, name))
          : ext === '.tga'
            ? softpalTgaPng(await entryRead(e))
            : entryRead(e),
      )
      media[key] = rel
      media[archive + '/' + stem] = rel
      const info = isPgd
        ? softpalImageInfo(headers.get(e.offset))
        : /\.jpe?g$/.test(key)
          ? softpalJpegInfo(await softpalRead(e.file, e.offset, Math.min(65536, e.size)))
          : null
      if (info) imageInfo[rel] = info
      resources[key] = { rel, archive, stem, kind: /\.(?:ogg|wav|mp3)$/.test(ext) ? 'audio' : 'image' }
    }
  }
  for (const n of program.names.filter((n) => /^#[a-f0-9]{6,8}$/i.test(n))) {
    const rgba =
        n.length === 9
          ? [
              parseInt(n.slice(3, 5), 16),
              parseInt(n.slice(5, 7), 16),
              parseInt(n.slice(7, 9), 16),
              parseInt(n.slice(1, 3), 16),
            ]
          : [parseInt(n.slice(1, 3), 16), parseInt(n.slice(3, 5), 16), parseInt(n.slice(5, 7), 16), 255],
      e = nativeArchive[0]
    media[n.toLowerCase()] = add('color/' + n.slice(1) + '.png', e.file, e.offset, 0, () => {
      const pixels = Buffer.alloc(1280 * 720 * 4)
      for (let i = 0; i < pixels.length; i += 4) pixels.set(rgba, i)
      return encodePng(1280, 720, 4, pixels)
    })
    imageInfo[media[n.toLowerCase()]] = { width: 1280, height: 720, x: 0, y: 0 }
  }
  const aliases = (profile) => {
    const result = {}
    for (const archive of profile)
      for (const [key, r] of Object.entries(resources))
        if (r.archive === archive) {
          result[key.slice(archive.length + 1)] = r.rel
          result[r.stem] = r.rel
        }
    return result
  }
  Object.assign(media, aliases(order))
  const context = {
    format: 'jitaku-context/1',
    family: 'softpal',
    stage: opts.stage || [1280, 720],
    media,
    imageInfo,
    sources,
    animations,
    voiceMix,
    profiles: profiles.map(aliases),
    native: Object.fromEntries(Object.entries(native).map(([k, b]) => [k, b.toString('base64')])),
    encoding,
    scenes: [],
    special: [],
    unresolvedReplays: catalog.unresolvedReplays,
    warnings: ['Softpal: 未支持的原生命令会保留脚本偏移诊断；ANI 演出与游戏 UI 不等同完整引擎仿真。'],
  }
  for (const item of catalog.unresolvedReplays)
    context.warnings.push(
      'Softpal 回想未解析 ' +
        item.id +
        ': ' +
        item.reason +
        '; SCRIPT.SRC ' +
        (item.checkpoints.map((hit) => '@0x' + hit.offset.toString(16)).join(', ') || '无直接标签调用'),
    )
  const graphics = native['graphic.dat']
  if (graphics && graphics.length >= 0x808) {
    context.graphics = {}
    const z = (at, n) => decode.decode(graphics.subarray(at, at + n)).split('\0')[0]
    for (let bucket = 0; bucket < 255; bucket++) {
      const count = graphics.readUInt16LE(16 + bucket * 8),
        start = 0x808 + graphics.readUInt32LE(20 + bucket * 8)
      for (let i = 0; i < count; i++) {
        const at = start + i * 0x84
        if (at + 0x84 > graphics.length) throw Error('Softpal GRAPHIC record bounds')
        const flags = graphics.readUInt32LE(at + 32),
          record = { flags },
          key = z(at, 32).toLowerCase()
        record.replacement = z(at + 0x24, 28)
        if (flags & 0x2000) record.z = 134 * (graphics.readInt32LE(at + 0x68) + 1)
        if (flags & 0x60000) {
          record.x = graphics.readInt32LE(at + 0x6c)
          record.y = graphics.readInt32LE(at + 0x70)
        }
        if (flags & 0x100000) record.scale = graphics.readInt32LE(at + 0x74) / 100
        context.graphics[key] = record
      }
    }
  }
  for (const [key, r] of Object.entries(resources)) {
    const info = imageInfo[r.rel]
    if (info?.delta) {
      const base = resources[r.archive + '/' + info.base.toLowerCase()]
      if (base && imageInfo[base.rel]) imageInfo[r.rel] = { ...imageInfo[base.rel], base: info.base }
    }
  }
  const nativeName = 'SCRIPT.SRC',
    addScene = (s) => {
      const script = 'script/' + s.id + '.softpal',
        payload = JSON.stringify({ format: 'softpal-scene/1', source: nativeName, id: s.id, entry: s.entry })
      scripts.push({ name: s.id + '.softpal', data: JSON.parse(payload) })
      return { ...s, script: cfg.dir + '/' + script }
    }
  context.scenes = catalog.scenes.map(addScene)
  context.special = catalog.special.map((s) => {
    const row = addScene(s)
    try {
      const result = parseScene(
          JSON.stringify({ format: 'softpal-scene/1', source: nativeName, entry: s.entry }),
          {
            ...context,
            opts: { ...opts, maxMessages: 30 },
          },
        ),
        images = result.steps.flatMap((s) => s.commands).filter((c) => c.op === 'overlay' && c.src),
        first = images.find((c) => c.cg) || images[0]
      if (first) {
        media['thumb:' + s.id.toLowerCase()] = first.src
        row.thumbnail = 'thumb:' + s.id.toLowerCase()
      }
    } catch (error) {
      context.warnings.push(s.id + ': ' + error.message)
    }
    return row
  })
  return context
}
