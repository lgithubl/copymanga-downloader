import path from 'node:path'
import { sasApplyPatch } from './sas5-patch.mjs'
import { readFile, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import {
  sasProgram,
  sasInstruction,
  sasRecord,
  sasMacroDefaults,
  sasValue,
  sasExpression,
} from './sas5-data.mjs'
import { sasArchive, sasRange, sasImage, sasRgba, sasImagePng, sasAudioBytes } from './sas5-archive.mjs'
import { encodePng } from './bgi.mjs'
import { nativeVideoMp4 } from './native-video.mjs'
const safe = (n) => typeof n === 'string' && n && !path.isAbsolute(n) && !n.split(/[\\/]/).includes('..')
export function sasCompile(p, source) {
  const rows = []
  let at = source.offset
  while (at < source.end) {
    let c
    try {
      c = sasInstruction(p, at)
    } catch (error) {
      rows.push({ at, error: error.message })
      break
    }
    if (c.next <= at || c.next > source.end)
      throw Error('SAS5 instruction crosses source ' + source.name + ' @' + at)
    at = c.next
    if (c.text !== undefined) {
      rows.push({ at: c.at, text: c.text })
      continue
    }
    if (c.executor === 57) {
      rows.push({ at: c.at, checkpoint: sasValue(c.args[0], p.types) })
      continue
    }
    if (c.executor === 18) {
      try {
        const f = sasRecord(p, c),
          record = sasMacroDefaults(p, f.target, f.record)
        rows.push({
          at: c.at,
          fn: f.name,
          ...(c.args[0] ? { condition: c.args[0] } : {}),
          record,
          target: f.target,
          ...(c.args[1]?.some((o) => [41, 42].includes(o.op)) ? { dynamicArgs: c.args[1] } : {}),
          ...(!f.name ? { executor: c.executor, args: c.args } : {}),
        })
      } catch (error) {
        const type = c.args[1]?.find((o) => [32, 120].includes(o.op))?.value,
          target = sasValue(c.args[2], p.types),
          name = p.types[type]?.name
        if (name)
          rows.push({
            at: c.at,
            fn: name,
            ...(c.args[0] ? { condition: c.args[0] } : {}),
            record: sasMacroDefaults(p, target, { __type: type }),
            dynamicArgs: c.args[1],
            target,
          })
        else rows.push({ ...c, error: error.message })
      }
      continue
    }
    rows.push(c)
  }
  return rows
}
export function sasReplays(p, scenes, resources, warnings) {
  const source = p.sources.find((s) => s.name.endsWith('extra/playback.sal')),
    out = [],
    seen = new Set()
  if (!source) {
    warnings.push('SAS5 native playback definition absent')
    return out
  }
  let at = source.offset
  while (at < source.end) {
    let c
    try {
      c = sasInstruction(p, at)
    } catch (error) {
      if (!out.length) warnings.push('SAS5 replay table: ' + error.message)
      break
    }
    at = c.next
    for (const { id, ops } of c.arguments || []) {
      if (id !== 1) continue
      const target = ops.find(
        (o) => [18, 112].includes(o.op) && scenes.some((s) => o.value >= s.start && o.value < s.end),
      )?.value
      if (target === undefined || seen.has(target)) continue
      const thumb = ops.find(
        (o, i) =>
          [19, 20, 21, 23, 24, 25].includes(o.op) &&
          ops[i + 1]?.op === 62 &&
          resources[o.value]?.type === 'image',
      )?.value
      if (thumb === undefined) continue
      const owner = scenes.find((s) => target >= s.start && target < s.end),
        label = owner.labels.findLast((l) => l.at <= target) || owner.labels.find((l) => l.at >= target),
        title = label?.title || owner.title
      const group =
        owner.group ||
        (title.includes('：')
          ? title.split('：')[0]
          : /^\d+[a-z]+|^knl_[a-z]+|^kc_[a-z]+/i.exec(owner.id)?.[0] || '回想')
      out.push({
        id: owner.id + '@' + target,
        title,
        group,
        script: owner.script + '::@' + target,
        thumbnail: resources[thumb].src,
      })
      seen.add(target)
    }
  }
  if (!out.length) warnings.push('SAS5 native replay table not resolved; no guessed replay scenes')
  return out
}

export function sasFunctions(p, scripts) {
  const functions = {},
    failed = {},
    pending = []
  const discover = (ops) => {
    for (const o of ops || []) if ([14, 15].includes(o.op)) pending.push(o.value)
  }
  for (const s of scripts)
    for (const r of s.data.rows) {
      for (const a of r.arguments || []) discover(a.ops)
      discover(r.dynamicArgs)
      discover(r.condition)
    }
  while (pending.length) {
    const at = pending.pop()
    if (functions[at] || failed[at]) continue
    try {
      if (at < 0 || at >= p.code.length) throw Error('function bounds')
      const ops = sasExpression(
        p.code.subarray(at, Math.min(p.code.length, at + 65536)),
        at,
        p.types,
        p.encoding,
        true,
      )
      if (![10, 17].includes(ops.at(-1)?.op)) throw Error('function return absent')
      functions[at] = ops
      discover(ops)
    } catch (error) {
      failed[at] = error.message
    }
    if (Object.keys(functions).length > 1000) throw Error('SAS5 function count limit')
  }
  return { functions, failed }
}

export async function indexSas5(api) {
  const { root, cfg, names, scripts, add } = api,
    o = cfg.nativeOptions || {},
    warnings = [],
    encoding = cfg.encoding && cfg.encoding !== 'auto' ? cfg.encoding : 'shift_jis',
    archives = new Map(),
    candidates = []
  const nativeNames = names.filter((n) => !n.includes('/'))
  for (const n of nativeNames.filter((n) => /^[\w]+\.sec5$/i.test(n) && !/_\d+\.sec5$/i.test(n))) {
    if (o.mainScript && n !== o.mainScript) continue
    const stem = n.slice(0, -5),
      score = nativeNames.filter(
        (f) =>
          f.toLowerCase().startsWith(stem.toLowerCase() + '_') &&
          /_(?:basic|ui|voice)\.(?:iar|war)$/i.test(f),
      ).length
    candidates.push({ name: n, score })
  }
  candidates.sort((a, b) => b.score - a.score)
  if (!candidates.length || (candidates.length > 1 && candidates[0].score === candidates[1].score))
    throw Error('SAS5 main script ambiguous; configure adapterOptions["sas5::sec5"].mainScript')
  const main = candidates[0].name,
    raw = await (async () => {
      const file = path.join(root, main)
      if ((await stat(file)).size > 32 * 1024 * 1024) throw Error('SAS5 main script limit')
      return readFile(file)
    })()
  if (raw.length > 32 * 1024 * 1024) throw Error('SAS5 main script limit')
  // SEP5 patches are cumulative deltas against OLDF, never against each other.
  const patches = nativeNames
    .filter(
      (n) => n.toLowerCase().startsWith(main.slice(0, -5).toLowerCase() + '_') && /_\d+\.sec5$/i.test(n),
    )
    .sort((a, b) => Number(/_(\d+)\.sec5$/i.exec(b)[1]) - Number(/_(\d+)\.sec5$/i.exec(a)[1]))
  const appliedPatch = patches[0] || null
  let effective = raw
  if (appliedPatch) {
    const file = path.join(root, appliedPatch)
    if ((await stat(file)).size > 32 * 1024 * 1024) throw Error('SEP5 patch input limit')
    try {
      effective = sasApplyPatch(raw, await readFile(file), main).data
    } catch (error) {
      throw Error('SAS5 patch ' + appliedPatch + ': ' + error.message)
    }
  }
  const p = sasProgram(effective, encoding),
    stage = [p.options.MainWindow?.ClientWidth, p.options.MainWindow?.ClientHeight]
  if (
    !stage.every((n) => Number.isInteger(n) && n > 0 && n <= 8192) ||
    stage[0] * stage[1] > 32 * 1024 * 1024
  )
    throw Error('SAS5 stage invalid')
  const resources = p.resources.map((r) => ({ name: r.name, type: r.type })),
    entriesById = new Map()
  for (const r of p.resources) {
    const name = r.props.path
    if (!safe(name)) throw Error('SAS5 resource archive path invalid: ' + name)
    if (!archives.has(name)) {
      if (!nativeNames.includes(name)) throw Error('SAS5 mapped archive absent: ' + name)
      archives.set(name, await sasArchive(path.join(root, name)))
    }
  }
  if (p.resources.length > (cfg.maxEntries || 300000)) throw Error('SAS5 resource count limit')
  for (let id = 0; id < p.resources.length; id++) {
    const r = p.resources[id],
      a = archives.get(r.props.path),
      e =
        r.kind === 'file-gar'
          ? a.find(
              (e) =>
                e.name?.toLowerCase() ===
                String(r.props['file-name'] || r.props.name || r.name).toLowerCase(),
            )
          : a[r.props['arc-index']]
    // GAR maps use a filename property; never guess an unrelated video on a miss.
    let hit = e
    if (!hit && r.kind === 'file-gar') {
      const v = Object.values(r.props).find((v) => typeof v === 'string' && /\.(?:mpg|webm|mp4)$/i.test(v))
      hit = a.find((e) => e.name?.toLowerCase() === v?.replace(/^\//, '').toLowerCase())
    }
    if (!hit) throw Error('SAS5 resource index absent: ' + r.name + ' ' + JSON.stringify(r.props))
    const ext = r.type === 'image' ? 'png' : r.type === 'video' ? 'mp4' : hit.format === 0 ? 'wav' : 'ogg',
      rel = add('r/' + id + '.' + ext, hit.file, hit.offset, hit.size, async () =>
        r.type === 'image'
          ? sasImagePng(a, r.props['arc-index'])
          : r.type === 'video'
            ? nativeVideoMp4(await sasRange(hit.file, hit.offset, hit.size))
            : sasAudioBytes(await sasRange(hit.file, hit.offset, hit.size), hit.magic, hit.format),
      )
    entriesById.set(id, { r, a, e: hit, rel })
    resources[id].src = rel
  }
  const sources = p.sources.filter((s) => /(?:^|\/)(?:story\/|himekuri\/[^/]+\/)/i.test(s.name)),
    scenes = [],
    special = []
  for (const source of sources) {
    const id = path.posix.basename(source.name, '.sal'),
      name = source.name.replace(/^(?:\.\.\/)+/, '').replace(/\.sal$/i, '.sas5')
    if (!safe(name)) throw Error('SAS5 source name unsafe')
    const rows = sasCompile(p, source)
    if (!rows.some((r) => r.text)) continue
    const labels = rows
        .filter((r) => r.fn?.split('::').at(-2) === 'scene')
        .map((r) => ({ at: r.at, title: r.record.v_name || id })),
      first = labels[0],
      script = cfg.dir + '/script/' + name
    const voices = new Map()
    for (const r of rows)
      if (r.fn?.endsWith('::name::') && r.record?.v_voice !== undefined) {
        const name = r.record.v_dname || r.record.v_name
        if (typeof name === 'string' && name) voices.set(name, (voices.get(name) || 0) + 1)
      }
    const group = [...voices].sort((a, b) => b[1] - a[1])[0]?.[0] || ''
    const row = {
      id,
      title: first?.title || id,
      script,
      start: source.offset,
      end: source.end,
      labels,
      group,
      category: /(?:^|\/)himekuri\//i.test(source.name) ? 'calendar' : 'story',
    }
    scenes.push(row)
    scripts.push({
      name,
      data: { format: 'sas5-scene/1', id, source: source.name, start: source.offset, end: source.end, rows },
    })
  }
  if (!scenes.length) throw Error('SAS5 native story sources absent')
  special.push(...sasReplays(p, scenes, resources, warnings))
  const prefix = cfg.dir + '/res/render/'
  api.dynamic = (_key, rel) => {
    if (!rel.startsWith(prefix) || !rel.endsWith('.png')) return null
    const token = rel.slice(prefix.length, -4)
    if (token.length > 4096 || !/^[\w-]+$/.test(token)) throw Error('SAS5 render token')
    const recipe = JSON.parse(Buffer.from(token, 'base64url').toString()),
      entry = entriesById.get(recipe.id)
    if (!entry || entry.r.type !== 'image') throw Error('SAS5 render resource absent')
    for (const k of ['x', 'y', 'scaleX', 'scaleY'])
      if (recipe[k] !== undefined && (!Number.isFinite(recipe[k]) || Math.abs(recipe[k]) > 16384))
        throw Error('SAS5 render parameter ' + k)
    const hash = createHash('sha256').update(JSON.stringify(recipe)).digest('hex')
    return {
      rel,
      file: entry.e.file,
      offset: entry.e.offset,
      size: entry.e.size,
      version: api.lookup(entry.rel)?.version + '|sas5-render-v2|' + hash,
      transform: 'unity-native',
      readNative: async () => sasCanvas(await sasImage(entry.a, entry.r.props['arc-index']), recipe, stage),
    }
  }
  return {
    ...sasFunctions(p, scripts),
    format: 'jitaku-context/1',
    family: 'sas5',
    dir: cfg.dir,
    stage,
    resources,
    scenes,
    special,
    types: p.types,
    warnings,
    mainScript: main,
    appliedPatch,
    patchCandidates: patches,
    renderPrefix: prefix,
    endpoints: p.sources
      .filter((s) =>
        /(?:^|\/)(?:extra\/(?:playback|album)|himekuri\/(?:himekuri|himekuri_album)|title|app)\.sal$/i.test(
          s.name,
        ),
      )
      .map((s) => ({ start: s.offset, end: s.end })),
  }
}
export async function sasCanvas(im, recipe, stage) {
  const sx = recipe.scaleX ?? 1,
    sy = recipe.scaleY ?? 1
  if (sx <= 0 || sy <= 0 || sx > 8 || sy > 8) throw Error('SAS5 render scale bounds')
  const w = Math.max(1, Math.round(im.width * sx)),
    h = Math.max(1, Math.round(im.height * sy)),
    x = Math.round((recipe.x || 0) + im.x * sx),
    y = Math.round((recipe.y || 0) + im.y * sy)
  if (w * h > 32 * 1024 * 1024) throw Error('SAS5 scaled image limit')
  const left = Math.max(0, x),
    top = Math.max(0, y),
    width = Math.min(stage[0], x + w) - left,
    height = Math.min(stage[1], y + h) - top
  if (width <= 0 || height <= 0)
    return encodePng(stage[0], stage[1], 4, Buffer.alloc(stage[0] * stage[1] * 4))
  const sharp = (await import('sharp')).default,
    input = await sharp(sasRgba(im), { raw: { width: im.width, height: im.height, channels: 4 } })
      .resize(w, h)
      .extract({ left: left - x, top: top - y, width, height })
      .png()
      .toBuffer()
  return sharp({
    create: { width: stage[0], height: stage[1], channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input, left, top }])
    .png()
    .toBuffer()
}
