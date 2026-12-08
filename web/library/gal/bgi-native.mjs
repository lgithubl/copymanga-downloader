// Native label-based BGI profile. Old bgi-bs archives keep their existing pipeline.
import path from 'node:path'
import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import {
  readBurikoArcIndex,
  bseDecode,
  burikoPayload,
  isBurikoScript,
  readBurikoStatements,
  cbgToPng,
  bwToOgg,
  sniffEntry,
} from './bgi.mjs'
import { omegaRead } from './omega-archives.mjs'
import { executeBgiNative } from './bgi-native-script.mjs'
const safe = (n) => n && !/[\\/\0]/.test(n) && !['..', '__proto__', 'prototype', 'constructor'].includes(n)
const imageKey = (n) => String(n).toLowerCase()
export async function indexBgiNative(api) {
  const { root, cfg, names, scripts, media, add, lookup } = api
  const programs = {},
    assets = new Map(),
    recipes = {},
    imageInfo = {},
    scenes = [],
    opts = cfg.nativeOptions || {},
    dir = cfg.dir
  const context = {
    format: 'bgi-native-context/1',
    links: {},
    storyPrograms: [],
    programs,
    recipes,
    imageInfo,
    media,
    scenes,
    stage: opts.stage || [1920, 1080],
    warnings: [],
  }
  let totalEntries = 0,
    packedBytes = 0
  for (const archive of names.filter((n) => !n.includes('/') && /\.arc$/i.test(n)).sort()) {
    const file = path.join(root, archive),
      { entries } = await readBurikoArcIndex(file),
      handle = await open(file, 'r')
    if ((totalEntries += entries.length) > (cfg.maxEntries || 200000)) {
      await handle.close()
      throw Error('BGI native total entry limit')
    }
    try {
      for (const e of entries) {
        if (!safe(e.name) || e.size > 1024 * 1024 * 1024) throw Error('BGI native entry bounds: ' + e.name)
        if (/^data01\d+\.arc$/i.test(archive)) {
          const data = await omegaRead(file, e.offset, e.size, 16 * 1024 * 1024),
            raw = burikoPayload(data)
          if (isBurikoScript(raw)) {
            if ((packedBytes += data.length) > 16 * 1024 * 1024) throw Error('BGI native script byte limit')
            programs[imageKey(e.name)] = { source: archive + ':' + e.name, packed: data.toString('base64') }
          }
          continue
        }
        const head = Buffer.alloc(Math.min(80, e.size))
        if ((await handle.read(head, 0, head.length, e.offset)).bytesRead !== head.length)
          throw Error('BGI entry header truncated')
        const h = bseDecode(head),
          kind = sniffEntry(h),
          entry = { ...e, file, archive }
        if (kind === 'cbg') {
          const width = h.readUInt16LE(16),
            height = h.readUInt16LE(18)
          if (!width || !height || width * height > 64 * 1024 * 1024)
            throw Error('BGI native image dimensions invalid: ' + e.name)
          const rel = add(e.name + '.png', file, e.offset, e.size, async () =>
            cbgToPng(bseDecode(await omegaRead(file, e.offset, e.size))),
          )
          assets.set(imageKey(e.name), { ...entry, rel, width, height })
          media[imageKey(e.name)] = rel
          imageInfo[imageKey(e.name)] = { width, height }
        } else if (kind === 'bw')
          media[imageKey(e.name)] = add(e.name + '.ogg', file, e.offset, e.size, async () =>
            bwToOgg(bseDecode(await omegaRead(file, e.offset, e.size))),
          )
        else if (/\.(mp4|webm)$/i.test(e.name))
          media[imageKey(e.name)] = add(e.name, file, e.offset, e.size, () => omegaRead(file, e.offset, e.size))
      }
    } finally {
      await handle.close()
    }
  }
  if (!Object.keys(programs).length) throw Error('Native BGI script programs absent')
  const rawProgram = (n) => burikoPayload(Buffer.from(programs[n].packed, 'base64'))
  // 0x400 queues overlays; 0x401 registers the named base plus the queued overlays.
  if (programs.virtualbitmap) {
    let parts = []
    for (const s of readBurikoStatements(rawProgram('virtualbitmap')).stmts) {
      if (s.op === 'cmd' && s.token === 0x400 && typeof s.args[0] === 'string')
        parts.push({ name: s.args[0], x: Number(s.args[1]) || 0, y: Number(s.args[2]) || 0 })
      else if (s.op === 'cmd' && s.token === 0x401 && s.args.every((v) => typeof v === 'string')) {
        const [name, base] = s.args
        recipes[imageKey(name)] = [{ name: base, x: 0, y: 0 }, ...parts]
        parts = []
      }
    }
  }
  for (const [name] of Object.entries(programs)) {
    if (!/^(?:ev\d|ep)/i.test(name) || /^evh_/i.test(name)) continue
    const data = { format: 'bgi-bs/1', events: [], native: { program: name, labels: [] } }
    context.storyPrograms.push(name)
    scripts.push({ name: 'story/' + name + '.bgi', data })
    scenes.push({
      id: name,
      title: name,
      script: dir + '/script/story/' + name + '.bgi',
      program: name,
      special: false,
    })
  }
  for (const [name] of Object.entries(programs))
    for (const r of readBurikoStatements(rawProgram(name)).stmts)
      if (r.op === 'sys' && r.name === 'set_label') {
        const target = r.args.find((a) => typeof a === 'string' && programs[imageKey(a)])
        if (!target || !context.storyPrograms.includes(imageKey(target))) continue
        const labels = r.args.filter((a) => typeof a === 'string' && a !== target),
          key = JSON.stringify([imageKey(target), labels])
        if (context.links[key]) continue
        const file = 'links/' + createHash('sha1').update(key).digest('hex').slice(0, 20) + '.bgi'
        context.links[key] = file
        scripts.push({
          name: file,
          data: { format: 'bgi-bs/1', events: [], native: { program: imageKey(target), labels } },
        })
      }
  const labels = new Map(),
    wrappers = new Map()
  for (const [name] of Object.entries(programs)) {
    if (!/^(?:ev\d|ep|evh_)/i.test(name)) continue
    const rows = readBurikoStatements(rawProgram(name)).stmts
    for (const r of rows)
      if (r.op === 'sys' && r.name === 'test_label' && /^Hreplay/i.test(r.args[0] || ''))
        labels.set(name + '::' + r.args[0], { program: name, labels: [r.args[0]] })
    if (/^evh_/i.test(name))
      for (const r of rows)
        if (r.op === 'sys' && r.name === 'set_label') {
          const target = r.args.find((a) => typeof a === 'string' && programs[imageKey(a)]),
            label = r.args.find((a) => typeof a === 'string' && /^Hreplay/i.test(a))
          if (target && label) wrappers.set(imageKey(target) + '::' + label, name)
        }
  }
  for (const [name] of Object.entries(programs))
    if (/^rpfc_/i.test(name)) {
      scripts.push({
        name: 'performance/' + name + '.bgi',
        data: { format: 'bgi-bs/1', events: [], native: { program: name, labels: [], replay: true } },
      })
      scenes.push({
        id: name,
        title: name,
        script: dir + '/script/performance/' + name + '.bgi',
        program: name,
        labels: [],
        replay: true,
        performance: true,
        special: false,
      })
    }
  const registeredWrappers = new Set(),
    replayThumbs = new Map()
  for (const [name] of Object.entries(programs))
    if (/^setupfor(?:hs)?replay/i.test(name))
      for (const r of readBurikoStatements(rawProgram(name)).stmts)
        if (r.op === 'cmd' && r.token === 0x13b)
          for (const a of r.args)
            if (typeof a === 'string' && /^evh_/i.test(a) && programs[imageKey(a)]) {
              registeredWrappers.add(imageKey(a))
              if (typeof r.args[2] === 'string' && r.args[2]) replayThumbs.set(imageKey(a), imageKey(r.args[2]))
            }
  for (const [key, entry] of labels) {
    const wrapper = wrappers.get(key),
      id = wrapper || 'replay_' + entry.program + '_' + createHash('sha1').update(key).digest('hex').slice(0, 8),
      label = entry.labels[0]
    if (registeredWrappers.size && (!wrapper || !registeredWrappers.has(wrapper))) continue
    const start = { program: wrapper || entry.program, labels: wrapper ? [] : entry.labels, replay: true }
    const events = executeBgiNative(start, context, { maxEvents: 30000, maxSteps: 1000000 }).events
    const firstText = events.find((e) => e[0] === 'k' && e[1] === 0x140),
      speaker = String(firstText?.[3]?.[1] || '').replace(/[【】]/g, '')
    const code = (wrapper ? wrapper.replace(/^evh_(?:ex\d+)?(?:\d+)?/i, '') : label.replace(/^Hreplay_?/i, ''))
      .replace(/\d.*$/, '')
      .replace(/^_+|_+$/g, '')
    const group = opts.nativeCharacters?.[code] || code || speaker || '回想'
    const title = wrapper || label,
      data = { format: 'bgi-bs/1', events: [], native: start }
    scripts.push({ name: 'special/' + id + '.bgi', data })
    scenes.push({ id, title, group, script: dir + '/script/special/' + id + '.bgi', ...start, special: true })
  }
  if (!scenes.some((s) => s.special))
    context.warnings.push({ source: 'native replay index', reason: 'no Hreplay labels found' })
  // Recipes for names used by scripts, including body+face combinations. No arbitrary paths are accepted.
  const imageNames = new Set(Object.keys(recipes))
  for (const [name] of Object.entries(programs))
    if (/^(?:ev\d|ep)/i.test(name))
      for (const r of readBurikoStatements(rawProgram(name)).stmts)
        if (r.op === 'call' && ['_DrawScene', '_DrawBS', '_DrawSPR'].includes(r.name)) {
          const n = r.args[r.name === '_DrawScene' ? 0 : 1]
          if (typeof n === 'string') imageNames.add(imageKey(n))
        }
  const compose = async (name, stack = []) => {
    if (stack.includes(name) || stack.length > 16) throw Error('BGI virtual bitmap recipe cycle: ' + name)
    const asset = assets.get(name)
    if (asset) return cbgToPng(bseDecode(await omegaRead(asset.file, asset.offset, asset.size)))
    const rows = recipes[name] || name.split('+').map((n) => ({ name: n, x: 0, y: 0 }))
    if (rows.length === 1 && imageKey(rows[0].name) === name) throw Error('BGI image absent: ' + name)
    const base = await compose(imageKey(rows[0].name), [...stack, name]),
      meta = await sharp(base).metadata(),
      over = []
    if (rows.length > 64) throw Error('BGI virtual bitmap component limit')
    for (const r of rows.slice(1)) {
      let input = await compose(imageKey(r.name), [...stack, name])
      const m = await sharp(input).metadata(),
        left = Math.round(r.x),
        top = Math.round(r.y),
        x = Math.max(0, -left),
        y = Math.max(0, -top),
        width = Math.min(m.width - x, meta.width - Math.max(0, left)),
        height = Math.min(m.height - y, meta.height - Math.max(0, top))
      if (!(width > 0 && height > 0)) continue
      if (x || y || width !== m.width || height !== m.height)
        input = await sharp(input).extract({ left: x, top: y, width, height }).png().toBuffer()
      over.push({ input, left: Math.max(0, left), top: Math.max(0, top) })
    }
    return sharp(base).ensureAlpha().composite(over).png().toBuffer()
  }
  const resolveFirst = (n, seen = []) => {
    if (seen.includes(n) || seen.length > 16) return null
    return assets.get(n) || (recipes[n] ? resolveFirst(imageKey(recipes[n][0].name), [...seen, n]) : null)
  }
  const hasImage = (name, seen = []) => {
    name = imageKey(name)
    if (assets.has(name)) return true
    if (seen.includes(name) || seen.length > 16) return false
    const rows = recipes[name] || (name.includes('+') ? name.split('+').map((name) => ({ name })) : null)
    return !!rows?.length && rows.length <= 64 && rows.every((r) => hasImage(r.name, [...seen, name]))
  }
  let compositeCount = 0
  const registerComposite = (name) => {
    if (!safe(name) || name.length > 180 || !hasImage(name)) return ''
    if (++compositeCount > 20000) throw Error('BGI virtual bitmap count limit')
    const rows =
      recipes[name] ||
      name
        .split('+')
        .filter(safe)
        .map((name) => ({ name, x: 0, y: 0 }))
    if (!rows.length || rows.length > 64 || (!recipes[name] && rows.length < 2)) return ''
    const base = resolveFirst(imageKey(rows[0].name))
    if (!base) return ''
    const rel = add('Composites/' + name + '.png', base.file, base.offset, base.size, () => compose(name))
    media[name] = rel
    imageInfo[name] = { width: base.width, height: base.height }
    return rel
  }
  for (const name of imageNames) if (!assets.has(name)) registerComposite(name)
  api.dynamic = (key) => {
    const prefix = (dir + '/res/Composites/').toLowerCase()
    if (!key.startsWith(prefix) || !key.endsWith('.png')) return null
    const name = key.slice(prefix.length, -4)
    if (!name.includes('+')) return null
    const rel = registerComposite(name)
    return rel ? lookup(rel) : null
  }
  for (const s of scenes.filter((s) => !s.special))
    for (const r of readBurikoStatements(rawProgram(s.program)).stmts)
      if (
        r.op === 'call' &&
        r.name === '_DrawScene' &&
        media[imageKey(r.args[0])] &&
        !/black|white|frame/i.test(r.args[0])
      ) {
        s.thumbnail = media[imageKey(r.args[0])]
        break
      }
  for (const s of scenes.filter((s) => s.special)) {
    const events = executeBgiNative(s, context, { maxEvents: 30000, maxSteps: 1000000 }).events
    if (replayThumbs.has(s.program) && media[replayThumbs.get(s.program)]) {
      s.thumbnail = media[replayThumbs.get(s.program)]
      continue
    }
    for (const e of events)
      if (e[0] === 'c' && ['_DrawScene', '_DrawBS'].includes(e[1])) {
        const n = imageKey(e[3][e[1] === '_DrawScene' ? 0 : 1])
        if (media[n] && /^(?:v?cg|vcg|ae\d|akcg|kcev)/i.test(n)) {
          s.thumbnail = media[n]
          break
        }
      }
  }
  if (Buffer.byteLength(JSON.stringify(context)) > 32 * 1024 * 1024) throw Error('BGI native context exceeds 32 MiB')
  return context
}
