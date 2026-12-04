import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { catArchiveIndex, readCatEntry } from './catsystem-zip.mjs'
import { managedUserStrings } from './managed-strings.mjs'
import { decodeCstx } from './catsystem-source.mjs'
import { catAtxPng, catRgba } from './catsystem-image.mjs'
import { readCatPsz, embedCatPsb } from './catsystem-psb.mjs'
let modelQueue = Promise.resolve()
export function catText(data) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('shift_jis', { fatal: true }).decode(data)
  }
}
export function catSections(text) {
  const sections = {}
  let section = ''
  for (const line of text.split(/\r?\n/)) {
    const s = line.replace(/\/\/.*$/, '').trim()
    if (!s) continue
    if (s.startsWith('#')) {
      section = s.slice(1).toLowerCase()
      sections[section] ||= []
    } else (sections[section] ||= []).push(s)
  }
  return sections
}
export function catScene(source, name) {
  const id = path.posix.basename(name, '.cstx'),
    entry = id.replace(/(?<=\d)[a-z]+$/i, ''),
    chunks = source.chunks,
    match = (s) =>
      [id, entry].some(
        (n) =>
          s
            .replace(/\/\/.*$/, '')
            .trim()
            .toLowerCase() ===
          '#' + n.toLowerCase(),
      )
  if (/(?:^|_)(?:test|debug)(?:_|$)/i.test(id) || id.startsWith('#')) return null
  const start = chunks.findIndex((c) => c.some((r) => match(r.text)))
  if (start < 0) return null // Macro/include/debug/UI files are not scene entry points.
  const sub = chunks.slice(0, start).filter((c) => /^#sub_/.test(c.find((r) => r.text.trim())?.text || '')),
    rows = chunks.slice(start).flatMap((c) => [...c, { text: '@cat-page', offset: c.at(-1)?.offset || 0 }])
  const title =
    chunks
      .slice(Math.max(0, start - 1), start + 1)
      .flat()
      .map((r) => r.text.replace(/^\/\/\s*/, ''))
      .find((s) => /[ぁ-龯]/u.test(s) && !/[━─=]/.test(s)) || id
  return {
    format: 'catsystem-scene/1',
    id,
    entry: rows
      .find((r) => r.text.trim().startsWith('#'))
      ?.text.trim()
      .slice(1)
      .split(/\s/)[0],
    source: name,
    title,
    rows,
    sub: sub.flat(),
  }
}
export async function indexCatSystem(api) {
  const { root, cfg, names, scripts, media, add } = api
  const archives = names
      .filter((n) => /(?:^|\/)CatSystem\/[^/]+\.dat$/i.test(n))
      .sort(
        (a, b) =>
          Number(/\/patch/i.test(a)) - Number(/\/patch/i.test(b)) || a.localeCompare(b, 'en', { numeric: true }),
      ),
    entries = new Map()
  if (!archives.length) throw Error('CatSystem DAT archives absent')
  const indexes = []
  for (const n of archives) indexes.push(await catArchiveIndex(path.join(root, n)))
  const probe = indexes
    .flatMap((i) => i.entries)
    .filter((e) => e.flags & 1 && e.bytes > 0 && e.bytes < 4096 && /config\/.+\.(?:txt|json)$/i.test(e.name))[0]
  const dll = names.find((n) => /(?:^|\/)[^/]+_Data\/Managed\/Assembly-CSharp\.dll$/i.test(n))
  if (!probe || !dll) throw Error('CatSystem managed asset-key source absent')
  const assembly = await readFile(path.join(root, dll))
  if (assembly.length > 16 * 1024 * 1024) throw Error('CatSystem managed assembly size bound')
  let key = null
  for (const s of new Set(managedUserStrings(assembly).filter((s) => s.length > 0 && s.length <= 256))) {
    try {
      await readCatEntry(probe, s)
      key = s
      break
    } catch {}
  }
  if (key === null) throw Error('CatSystem original archive key not found in managed metadata')
  // Native packages overlay earlier entries; numeric package revision ordering.
  for (const i of indexes) for (const e of i.entries) entries.set(e.name.toLowerCase(), e)
  const read = async (n) => {
      const e = entries.get(n.toLowerCase())
      if (!e) throw Error('CatSystem resource absent: ' + n)
      return readCatEntry(e, key)
    },
    profiles = {},
    sceneIndex = []
  let recall = null
  for (const [n, e] of entries) {
    if (n.endsWith('.atx')) {
      const dest = add(n + '.png', e.file, e.offset, e.bytes, () => catAtxPngRead(n))
      media[n] = dest
    } else if (/\.(?:ogg|wav|mp3|png|webp|jpg)$/.test(n)) media[n] = add(n, e.file, e.offset, e.bytes, () => read(n))
    else if (n.endsWith('.psz')) media[n] = add(n + '.psb', e.file, e.offset, e.bytes, () => model(n))
    else if (/^m2config\/.*\.(?:inc|dif|pfl|cnf)$/.test(n))
      profiles[path.posix.basename(n)] = catSections(catText(await read(n)))
    else if (/^scene\/.*\.cstx$/.test(n)) {
      const decoded = decodeCstx(await read(n), {
        source: n,
        encoding: cfg.encoding && cfg.encoding !== 'auto' ? cfg.encoding : 'utf-8',
      })
      if (path.posix.basename(n) === 'rc.cstx') recall = decoded
      const d = catScene(decoded, n)
      if (d) {
        scripts.push({ name: d.id + '.catsystem', data: d })
        sceneIndex.push({
          id: d.id,
          entry: d.entry,
          title: d.title,
          script: cfg.dir + '/script/' + d.id + '.catsystem',
          special: false,
        })
      }
    }
  }
  // Global script labels and native replay entries. Hidden label entries let
  // cross-file `next` resume at its actual target rather than the file start.
  const labels = new Map(),
    original = [...scripts]
  for (const s of original)
    for (let i = 0; i < s.data.rows.length; i++) {
      const m = /^#([^\s=]+)(?:\s|$)/.exec(s.data.rows[i].text)
      if (m && !m[1].startsWith('sub_')) labels.set(m[1].toLowerCase(), { s, i })
    }
  const ids = new Set(sceneIndex.map((s) => s.id.toLowerCase()))
  for (const [label, { s }] of labels) {
    if (ids.has(label)) continue
    sceneIndex.push({ id: label, script: cfg.dir + '/script/' + s.name + '::' + label, title: label, internal: true })
  }
  if (recall) {
    const rows = recall.chunks.flatMap((c) => [...c, { text: '@cat-page', offset: c.at(-1)?.offset || 0 }])
    for (let i = 0; i < rows.length; i++) {
      const m = /^#(rc_\d+)(?:\s|$)/i.exec(rows[i].text)
      if (!m) continue
      let end = i + 1
      while (end < rows.length && !/^#/.test(rows[end].text)) end++
      const block = rows.slice(i, end),
        jump = block.findIndex((r) => /^\s*next\s+/i.test(r.text))
      if (jump < 0) continue
      const target = block[jump].text.trim().split(/\s+/)[1].toLowerCase(),
        hit = labels.get(target)
      if (!hit) continue
      const title =
          rows
            .slice(Math.max(0, i - 7), i)
            .reverse()
            .map((r) => r.text)
            .find((t) => /^\/\/.*シーン.*[（(]/.test(t))
            ?.replace(/^\/\/[※\s]*/, '') || m[1],
        name = m[1] + '.catsystem'
      scripts.push({
        name,
        data: { ...hit.s.data, id: m[1], rows: [...block.slice(0, jump), ...hit.s.data.rows.slice(hit.i)] },
      })
      sceneIndex.push({ id: m[1], title, script: cfg.dir + '/script/' + name, special: true })
    }
  }
  const converted = new Map(),
    sizes = new Map()
  let cacheBytes = 0
  const cached = (name, fn) => {
    if (!converted.has(name)) {
      const promise = fn()
      converted.set(name, promise)
      promise.then(
        (data) => {
          if (converted.get(name) !== promise) return
          sizes.set(name, data.length)
          cacheBytes += data.length
          while (cacheBytes > 128 * 1024 * 1024 && converted.size > 1) {
            const old = converted.keys().next().value
            converted.delete(old)
            cacheBytes -= sizes.get(old) || 0
            sizes.delete(old)
          }
        },
        () => {
          converted.delete(name)
          sizes.delete(name)
        },
      )
      while (converted.size > 6) {
        const old = converted.keys().next().value
        converted.delete(old)
        cacheBytes -= sizes.get(old) || 0
        sizes.delete(old)
      }
    }
    return converted.get(name)
  }
  function catAtxPngRead(n) {
    return cached(n, async () => catAtxPng(await read(n)))
  }
  function model(n) {
    return cached(n, () => {
      const task = modelQueue.then(async () => {
        const model = readCatPsz(await read(n)),
          textures = []
        let i = 0
        for (const source of Object.values(model.root.source)) {
          if (!source.texture) continue
          const t = source.texture
          textures.push(
            await catRgba(
              await read(n.slice(0, -4) + '_tex' + String(i++).padStart(3, '0') + '.png'),
              t.width,
              t.height,
            ),
          )
        }
        return embedCatPsb(model, textures)
      })
      modelQueue = task.then(
        () => {},
        () => {},
      )
      return task
    })
  }
  api.dynamic = (key) => {
    const prefix = (cfg.dir + '/res/').toLowerCase()
    if (!key.startsWith(prefix)) return null
    const m = /^(.+\.atx),([a-z0-9_,]+)\.png$/.exec(key.slice(prefix.length))
    if (!m) return null
    const selectors = m[2].split(',')
    if (selectors.length > 8 || selectors.some((s) => !s || s.length > 32)) return null
    const entry = entries.get(m[1])
    if (!entry) return null
    const rel = add(m[1] + ',' + m[2] + '.png', entry.file, entry.offset, entry.bytes, () =>
      cached(key, async () => catAtxPng(await read(m[1]), selectors)),
    )
    return api.lookup(rel)
  }
  const folders = JSON.parse(catText(await read('config/folder.json'))),
    graphic = JSON.parse(catText(await read('config/graphicconfig.json')))
  const vram = catText(await read('config/vram.xml')),
    modelDefaults = {}
  for (const m of vram.matchAll(/<mpl(\d+)>([\s\S]*?)<\/mpl\d+>/g)) {
    const pos = m[2].match(/<pos>([\s\S]*?)<\/pos>/)?.[1] || ''
    modelDefaults[Number(m[1])] = ['x', 'y'].map((k) => Number(pos.match(new RegExp('<' + k + '>([^<]+)'))?.[1] || 0))
  }
  return {
    format: 'catsystem-context/1',
    media,
    profiles,
    folders,
    modelDefaults,
    stage: [graphic.WindowWidth || 1920, graphic.WindowHeight || 1080],
    scenes: sceneIndex,
  }
}
