import path from 'node:path'
import { kagArchive, readKagEntry } from './kag-archive.mjs'
import {
  ncCrc64,
  encodeCp932,
  ncHash,
  readAcvIndex,
  namedAcvEntry,
  readAcvEntry,
  ncImagePng,
} from './noncolor-archive.mjs'
import { parseKagData } from './kag-data.mjs'
import { tlgToPng } from './tlg.mjs'
import { nativeVideoMp4 } from './native-video.mjs'
import { kaijuCsv } from './kaiju-data.mjs'

const sjis = new TextDecoder('shift_jis', { fatal: true }),
  safe = (n) => n && !n.startsWith('/') && !n.split(/[\\/]/).some((s) => s === '..'),
  text = (b) =>
    b.subarray(0, 2).equals(Buffer.from([255, 254]))
      ? b.toString('utf16le').replace(/^\uFEFF/, '')
      : b.subarray(0, 3).equals(Buffer.from([239, 187, 191]))
        ? b.toString('utf8').replace(/^\uFEFF/, '')
        : sjis.decode(b)
const pairs = (a) =>
  Object.fromEntries(Array.from({ length: Math.floor((a?.length || 0) / 2) }, (_, i) => [a[i * 2], a[i * 2 + 1]]))
const rows = (s) =>
  kaijuCsv(s)
    .filter((r) => r[0]?.trim() && !/^[#:]/.test(r[0].trim()))
    .map((r) => r.map((s) => s.trim()))

function portraitLayers(source, base) {
  const lines = source.split(/\r?\n/),
    layers = [],
    byId = new Map()
  let width = 0,
    height = 0
  for (const line of lines) {
    const c = line.split('\t')
    if (!c[0] && !width) {
      width = Number(c[4])
      height = Number(c[5])
      continue
    }
    if (!/^[02]$/.test(c[0])) continue
    const l = {
      id: Number(c[9]),
      name: c[1].trim(),
      x: Number(c[2]),
      y: Number(c[3]),
      width: Number(c[4]),
      height: Number(c[5]),
      opacity: Number(c[7]) / 255,
      visible: c[8] === '1',
      group: c[10] ? Number(c[10]) : null,
      kind: Number(c[0]),
    }
    layers.push(l)
    byId.set(l.id, l)
  }
  for (const layer of layers) {
    const names = [layer.name],
      seen = new Set([layer.id])
    let g = byId.get(layer.group)
    while (g) {
      if (seen.has(g.id)) throw Error('KAG portrait group cycle')
      seen.add(g.id)
      names.unshift(g.name)
      g = byId.get(g.group)
    }
    layer.path = names.join('/')
    layer.file = base + '_' + layer.id + '.tlg'
  }
  if (!(width > 0 && height > 0 && width * height <= 64 * 1024 * 1024))
    throw Error('KAG portrait canvas bounds: ' + base)
  return { width, height, layers }
}

export async function indexKag(api) {
  const { root, cfg, names, scripts, media, add } = api,
    opts = cfg.nativeOptions || {},
    archives = names
      .filter((n) => !n.includes('/') && /\.xp3$/i.test(n))
      .sort((a, b) => Number(/^patch/i.test(a)) - Number(/^patch/i.test(b)) || a.localeCompare(b)),
    entries = new Map(),
    definitions = Object.create(null),
    warnings = []
  let total = 0
  for (const archive of archives) {
    const file = path.join(root, archive),
      arc = await kagArchive(file, opts)
    try {
      if (arc.kind !== 'plain') throw Error('KAG requires named XP3 index, not Hxv4')
      for (const row of arc.entries) {
        if (!safe(row.name) || row.name.startsWith('$$$')) continue
        entries.set(row.name.toLowerCase(), { ...row, file, archive })
      }
    } finally {
      await arc.close()
    }
  }
  if (entries.size > (cfg.maxEntries || 200000)) throw Error('KAG resource count limit')
  const read = (e) => readKagEntry(e.file, e, opts),
    aliases = new Map(),
    lowerTexts = new Map()
  const remember = (name, rel) => {
    media[name.toLowerCase()] = rel
    const base = path.posix.basename(name).toLowerCase()
    if (!aliases.has(base)) aliases.set(base, rel)
    else if (aliases.get(base) !== rel) aliases.set(base, null)
  }
  for (const e of entries.values()) {
    const ext = path.extname(e.name).toLowerCase()
    if (['.ks', '.tjs', '.stand', '.stage', '.func', '.ini', '.csv', '.txt'].includes(ext)) {
      if (e.originalSize > 8 * 1024 * 1024 || (total += e.originalSize) > 64 * 1024 * 1024)
        throw Error('KAG definitions byte limit: ' + e.name)
      lowerTexts.set(e.name.toLowerCase(), text(await read(e)))
      continue
    }
    if (!['.png', '.jpg', '.jpeg', '.tlg', '.ogg', '.wav', '.mp3', '.mpg', '.avi', '.wmv', '.mp4'].includes(ext))
      continue
    const video = ['.mpg', '.avi', '.wmv', '.mp4'].includes(ext),
      out = e.name + (ext === '.tlg' ? '.png' : video && ext !== '.mp4' ? '.mp4' : '')
    const rel = add(out, e.file, 0, e.originalSize, async () => {
      const b = await read(e)
      return ext === '.tlg' ? tlgToPng(b) : video && ext !== '.mp4' ? nativeVideoMp4(b) : b
    })
    remember(e.name, rel)
  }
  for (const [base, rel] of aliases) if (rel && !media[base]) media[base] = rel
  const get = (name) => lowerTexts.get(name.toLowerCase()) || ''
  for (const [name, s] of lowerTexts)
    if (/\.(stand|stage)$|\/envinit\.tjs$/.test(name)) {
      try {
        definitions[name] = parseKagData(s)
      } catch (error) {
        throw Error(name + ': ' + error.message, { cause: error })
      }
    }
  const environment = definitions['main/envinit.tjs']
  if (!environment) throw Error('KAG environment missing: main/envinit.tjs')
  const portraits = Object.create(null)
  for (const [name, source] of lowerTexts)
    if (name.startsWith('fgimage/') && name.endsWith('.txt') && !name.endsWith('_info.txt')) {
      const base = name.slice(0, -4)
      portraits[path.posix.basename(base)] = portraitLayers(source, base)
    }
  for (const [key, model] of Object.entries(portraits))
    model.rules = get('fgimage/' + key + '_info.txt')
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => l.split('\t'))
  const characters = []
  for (const row of rows(get('main/charlist.csv'))) {
    const poses = definitions['fgimage/' + row[1].toLowerCase()]
    if (!Array.isArray(poses)) throw Error('KAG character definition missing: ' + row[1])
    characters.push({ name: row[0], poses })
  }
  const scenes = []
  for (const [name, source] of lowerTexts)
    if (/^scenario\/(?!.*(?:デバッグ|debug)).*\.ks$/i.test(name) && !/(?:^|\/)test\.ks$/i.test(name)) {
      const id = path.posix.basename(name, '.ks'),
        script = cfg.dir + '/script/' + id + '.kag'
      if (scenes.some((s) => s.id === id)) throw Error('KAG duplicate scene name: ' + id)
      const labels = [...source.matchAll(/^\*([^|\r\n]+)/gm)].map((m) => m[1].trim())
      scenes.push({ id, title: id, script, labels })
      scripts.push({ name: id + '.kag', data: { format: 'kag-ks/1', id, source: name, text: source } })
    }
  const voiceRows = rows(get('main/charvoice.csv')),
    groupNames = Object.fromEntries(
      voiceRows.map((r) => [/^[a-z]+/i.exec(r[1] || '')?.[0]?.toLowerCase(), r[0]]).filter((r) => r[0]),
    )
  const special = rows(get('main/scenelist.csv')).map((row) => {
    const [name, label = 'start'] = String(row[2] || '').split('*'),
      s = scenes.find((s) => s.id.toLowerCase() === name.toLowerCase())
    if (!s || !s.labels.includes(label)) throw Error('KAG replay target missing: ' + row[2])
    return {
      id: row[0],
      title: s.id,
      script: s.script + '::' + label,
      group:
        groupNames[row[0].replace(/^thum_sc_/, '').replace(/_\d+$/, '')] ||
        row[0].replace(/^thum_sc_/, '').replace(/_\d+$/, ''),
      thumbnail: row[0],
    }
  })
  return {
    format: 'jitaku-context/1',
    family: 'kag',
    media,
    scenes,
    special,
    characters,
    portraits,
    environment,
    stageInfo: definitions['bgimage/base.stage'] || {},
    voiceRows,
    warnings,
    archiveEntries: entries.size,
  }
}

export function noncolorNames(sources) {
  const refs = new Set(),
    models = new Map()
  for (const source of sources) {
    for (const m of source.matchAll(/"([^"\r\n]*\.(?:tlg|ogg|avi|dat))"/gi)) refs.add(m[1])
    for (const m of source.matchAll(/^\s*(BG|EV(?:\.C)?|BGM|SE\d*)\s+([\w]+)/gm)) {
      const prefix = m[1] === 'BG' ? 'bg' : m[1].startsWith('EV') ? 'ev' : m[1] === 'BGM' ? 'bgm' : 'se'
      refs.add(prefix + '/' + m[2] + (prefix === 'bg' || prefix === 'ev' ? '.tlg' : '.ogg'))
    }
    for (const m of source.matchAll(/CGS?\s+[^,]+,\s*([^,@\s]+)/g)) refs.add(m[1] + '.tlg')
    for (const m of source.matchAll(/【[^】,]+,([A-Za-z0-9_]+)】/g))
      refs.add('vo/' + m[1].slice(1, 4) + '/' + m[1] + '.ogg')
    for (const m of source.matchAll(/\b(S(\d{3})_([A-Z0-9]{6})_(\d{3})([A-Z]?)_([A-Z]))\b/g)) {
      const [, id, char, pose, face, variant, size] = m,
        body = 'st/' + char + size + '/S' + char + '_' + pose + '_000' + variant + '_' + size + '.tlg',
        expression = 'st/' + char + size + '/' + pose[3] + '_' + face + '.tlg'
      refs.add(body)
      refs.add(expression)
      models.set(id, { body, face: expression })
    }
  }
  return { refs, models }
}

export async function indexNoncolor(api) {
  const { root, cfg, names, scripts, media, add } = api,
    entries = new Map(),
    opts = cfg.nativeOptions || {},
    archives = names
      .filter((n) => /^(?:script|arc\d+)\.dat$/i.test(n))
      .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b)),
    warnings = []
  for (const name of archives)
    for (const entry of await readAcvIndex(path.join(root, name))) entries.set(entry.hash, entry)
  if (entries.size > (cfg.maxEntries || 200000)) throw Error('ACV resource count limit')
  const scriptRows = await readAcvIndex(path.join(root, 'script.dat')),
    candidates = opts.archiveTitle
      ? [opts.archiveTitle]
      : names
          .filter((n) => !n.includes('/') && /\.exe$/i.test(n) && !/(?:launcher|setting|checking)/i.test(n))
          .map((n) => n.slice(0, -4))
  let master, first
  for (const title of candidates)
    try {
      const key = Number(ncCrc64(encodeCp932(title)) & 0xffffffffn)
      first = text(await readAcvEntry(scriptRows[0], key))
      if (!/\b(?:defsub|string|gosub|int)\b/.test(first)) continue
      master = key
      break
    } catch {}
  if (master === undefined)
    throw Error('ACV script key unavailable; set noncolor::script.archiveTitle to the original archive title')
  const sources = []
  for (const row of scriptRows) {
    if (row.flags !== 6) throw Error('ACV script codec unsupported: ' + row.flags)
    sources.push(text(await readAcvEntry(row, master)))
  }
  const { refs, models } = noncolorNames(sources),
    named = new Map()
  const lookup = (name) => {
    const normalized = name.replaceAll('\\', '/')
    if (!safe(normalized)) return null
    const key = normalized.toLowerCase()
    if (named.has(key)) return named.get(key)
    const e = entries.get(ncHash(normalized))
    if (!e) return null
    const out = namedAcvEntry(e, normalized)
    named.set(key, out)
    return out
  }
  const register = (name) => {
    const e = lookup(name)
    if (!e) return ''
    const isImage = /\.tlg$/i.test(name),
      out = name + (isImage ? '.png' : '')
    const rel = add(out, e.file, e.offset, e.size, () => (isImage ? ncImagePng(e, lookup) : readAcvEntry(e)))
    media[name.toLowerCase()] = rel
    return rel
  }
  api.dynamic = (_key, clean) => {
    const prefix = cfg.dir + '/res/'
    if (!clean.startsWith(prefix)) return null
    const name = clean.slice(prefix.length).replace(/\.tlg\.png$/i, '.tlg')
    if (!/\.(?:tlg|ogg)$/i.test(name)) return null
    const rel = register(name)
    return rel ? api.lookup(rel) : null
  }
  for (const name of refs) register(name)
  for (const [model, part] of models) {
    const body = lookup(part.body),
      face = lookup(part.face)
    if (!body) {
      warnings.push({ kind: 'missing-body', model, name: part.body })
      continue
    }
    const rel = add('stand/' + model + '.png', body.file, body.offset, body.size, () =>
      face ? ncImagePng(face, lookup, body) : ncImagePng(body, lookup),
    )
    media['stand/' + model.toLowerCase()] = rel
    if (!face) warnings.push({ kind: 'missing-expression', model, name: part.face })
  }
  const scenes = [],
    special = [],
    groups = Object.create(null)
  for (let i = 0; i < sources.length; i++) {
    const source = sources[i],
      id = /^\*([A-Z]h?\d+_\d+)\s*$/m.exec(source)?.[1]
    if (!id) continue
    const script = cfg.dir + '/script/' + id + '.noncolor',
      voices = [...source.matchAll(/【([^】,]+),S(\d{3})_/g)]
    for (const m of voices) groups[m[2]] = m[1]
    const scene = { id, title: id, script, labels: [...source.matchAll(/^\*([^\s]+)/gm)].map((m) => m[1]) }
    scenes.push(scene)
    scripts.push({
      name: id + '.noncolor',
      data: { format: 'noncolor-script/1', id, source: 'script.dat#' + scriptRows[i].hash, text: source },
    })
    if (/^[A-Z]h/.test(id)) special.push({ ...scene, script: script + '::' + id, group: voices[0]?.[2] || id[0] })
  }
  for (const s of special) s.group = groups[s.group] || s.group
  const size = /Width=(\d+),\s*Height=(\d+)/.exec(sources.join('\n'))
  return {
    format: 'jitaku-context/1',
    family: 'noncolor',
    media,
    scenes,
    special,
    warnings,
    stage: size ? [Number(size[1]), Number(size[2])] : [1920, 1080],
    archiveEntries: entries.size,
    namedEntries: named.size,
  }
}
