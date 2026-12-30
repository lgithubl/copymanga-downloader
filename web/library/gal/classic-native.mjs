import { indexBgiNative } from './bgi-native.mjs'
import { indexMusica } from './musica-native.mjs'
import { indexCatSystem2 } from './catsystem2-native.mjs'
import {indexSas5} from './sas5-native.mjs'
import {indexCiel} from './ciel-native.mjs'
import { indexCrowd } from './crowd-native.mjs'
import {indexSoftpal} from './softpal-native.mjs'
import {indexOmega} from './omega-native.mjs'
import {indexImel} from './imel-native.mjs'
import {indexKag,indexNoncolor} from './jitaku-native.mjs'
import { indexCatSystem } from './catsystem-native.mjs'
import { exhibitReplayState } from './exhibit-control.mjs'
import { nativeVideoMp4 } from './native-video.mjs'
import { exhibitCharacters } from './exhibit-character.mjs'
import { exhibitGrpIndex } from './exhibit-grp.mjs'
// Lazy native-resource bridge for SystemC / ExHIBIT. Only normalized scripts are
// materialized; original archives, images and audio remain untouched.
import { readdir, stat, readFile, writeFile, mkdir, rename, open } from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { fpkIndex, readFpkEntry, kgPng } from './systemc-fpk.mjs'
import { systemcScenes, systemcSpt } from './systemc-source.mjs'
import { systemcCharacterRows } from './systemc-audio.mjs'
import { deriveExhibitSeeds, decodeExhibit, exhibitTextDecoder } from './exhibit-rld.mjs'
import { gyuPng } from './exhibit-gyu.mjs'
const recent = new Map(),
  pending = new Map(),
  VERSION = 3,
  EXHIBIT_VERSION = 5,
  CATSYSTEM_VERSION = 3,
  cp932 = new TextDecoder('shift_jis', { fatal: true }),
  safe = (p) => p && !path.isAbsolute(p) && !p.split(/[\\/]/).some((s) => s === '..')
async function sources(root, cfg) {
  const found = []
  async function visit(dir, depth) {
    if (depth > 12) return
    for (const e of await readdir(path.join(root, dir), { withFileTypes: true })) {
      const rel = path.posix.join(dir, e.name)
      if (rel === cfg.dir || rel.startsWith(cfg.dir + '/') || e.isSymbolicLink()) continue
      if (e.isDirectory()) await visit(rel, depth + 1)
      else if (e.isFile()) {
        found.push(rel)
        if (found.length > 200000) throw Error('Native directory entry limit')
      }
    }
  }
  await visit('', 0)
  return found.sort()
}
export function invalidateClassicNative(root) {
  for (const m of [recent, pending]) for (const key of m.keys()) if (key.startsWith(root + '|')) m.delete(key)
}
export function classicNativeIndex(root, cfg) {
  const key = root + '|' + JSON.stringify(cfg),
    hit = recent.get(key)
  if (hit && Date.now() - hit.at < 20000) return hit.promise
  const promise = buildClassicNativeIndex(root, cfg)
  recent.set(key, { promise, at: Date.now() })
  promise.catch(() => recent.delete(key))
  while (recent.size > 8) recent.delete(recent.keys().next().value)
  return promise
}
async function buildClassicNativeIndex(root, cfg) {
  if (!safe(cfg.dir) || cfg.scan?.some((s) => s !== '.' && !safe(s))) throw Error('Native index config path invalid')
  const sourceRoot = path.join(root, cfg.scan?.[0] || '.'),
    names = await sources(sourceRoot, {
      dir: path.relative(sourceRoot, path.join(root, cfg.dir)).replaceAll('\\', '/'),
    }),
    source = []
  for (const name of names.filter((n) => (cfg.format==='buriko'&&/\.arc$/i.test(n)) || (cfg.format==='musica'&&/\.paz[a-z]?$/i.test(n)) || (cfg.format==='crowd'&&/\.(?:dat|pck|gax|eog|mpg|exe|dll|psb)$/i.test(n)) || (cfg.format==='catsystem2'&&/\.int$/i.test(n)) || (cfg.format==='sas5'&&/\.(?:sec5|iar|war|gar)$/i.test(n)) || (cfg.format==='softpal'&&/\.pac$/i.test(n)) || (cfg.format==='ciel'&&/\.(?:arc|bmp)$/i.test(n)) || /\.(?:fpk|rld|grp|exe|ini|dll|rnf|gyu|dlt|ogg|wav|wmv|mp4)$/i.test(n) || (['musica','sas5','catsystem2','catsystem','noncolor','kag','imel','qlie','fvp','ast','softpal','ciel'].includes(cfg.format) && (/\.(?:dat|xp3|pfs(?:\.\d+)?|pack|hcb|bin|fkey)$/i.test(n) || (['qlie','fvp','ast'].includes(cfg.format) && /\.(?:ogv|mpg|mp3)$/i.test(n)) || (['qlie','fvp','ast'].includes(cfg.format) && !path.extname(n)))))) {
    const s = await stat(path.join(sourceRoot, name))
    source.push([name, s.size, s.mtimeMs])
  }
  const sig = createHash('sha256')
      .update(JSON.stringify([cfg.scriptDecoder==='bgi-native'?'bgi-native-v4':cfg.format==='musica'?'musica-native-v1':cfg.format==='crowd'?'crowd-native-v3':cfg.format==='catsystem2'?'catsystem2-native-v3':cfg.format==='sas5'?'sas5-native-v6':cfg.format==='ciel'?'ciel-native-v3':cfg.format==='softpal'?'softpal-native-v5':['qlie','fvp','ast'].includes(cfg.format)?'omega-native-v2':cfg.format==='imel'?'imel-native-v1':['noncolor','kag'].includes(cfg.format) ? 'jitaku-native-v3' : cfg.format === 'catsystem' ? CATSYSTEM_VERSION : cfg.format === 'exhibit' ? EXHIBIT_VERSION : VERSION, cfg, source]))
      .digest('hex'),
    key = root + '|' + cfg.dir + '|' + sig
  if (pending.has(key)) return pending.get(key)
  const promise = (async () => {
    const map = new Map(),
      files = [],
      fileSet = new Set(),
      scripts = [],
      media = {},
      add = (name, file, offset, size, read) => {
        if (!safe(name)) throw Error('Native resource path invalid')
        const rel = cfg.dir + '/res/' + name,
          k = rel.toLowerCase(),
          hit = { rel, file, offset, size, version: ['buriko','musica','sas5','catsystem2','crowd','catsystem','noncolor','kag','imel','qlie','fvp','ast','softpal','ciel'].includes(cfg.format) ? sig + '|' + rel : sig, transform: 'unity-native', readNative: read }
        map.set(k, hit)
        if (!fileSet.has(rel)) {
          fileSet.add(rel)
          files.push(rel)
        }
        return rel
      },
      api = { root: sourceRoot, cfg, names, scripts, media, add, lookup: rel => map.get(rel.toLowerCase()) }
    let context
    if (cfg.scriptDecoder === 'bgi-native') context = await indexBgiNative(api)
    else if (cfg.format === 'musica') context = await indexMusica(api)
    else if (cfg.format === 'catsystem2') context = await indexCatSystem2(api)
    else if (cfg.format === 'crowd') context = await indexCrowd(api)
    else if (cfg.format === 'sas5') context = await indexSas5(api)
    else if (cfg.format === 'systemc') context = await systemc(api)
    else if (cfg.format === 'exhibit') context = await exhibit(api)
    else if (cfg.format === 'catsystem') context = await indexCatSystem(api)
    else if (cfg.format === 'kag') context = await indexKag(api)
    else if (cfg.format === 'imel') context = await indexImel(api)
    else if (cfg.format === 'ciel') context = await indexCiel(api)
    else if (cfg.format === 'softpal') context = await indexSoftpal(api)
    else if (cfg.format === 'noncolor') context = await indexNoncolor(api)
    else if (['qlie','fvp','ast'].includes(cfg.format)) context = await indexOmega(api)
    else throw Error('Unknown classic native format')
    if (!scripts.length) throw Error('Native scene index empty')
    return { map, files, scripts, context, sig, ...(api.dynamic ? { dynamic: api.dynamic } : {}) }
  })()
  pending.set(key, promise)
  promise.catch(() => pending.delete(key))
  while (pending.size > 8) pending.delete(pending.keys().next().value)
  return promise
}
async function systemc({ root, cfg, names, scripts, media, add }) {
  const archives = names
      .filter((n) => !n.includes('/') && /\.fpk$/i.test(n))
      .sort((a, b) => Number(/^patch/i.test(a)) - Number(/^patch/i.test(b)) || a.localeCompare(b)),
    entries = new Map()
  for (const name of archives) {
    let rows
    try { rows = await fpkIndex(path.join(root, name)) }
    catch (e) { throw Error(name + ': ' + e.message, { cause: e }) }
    if (!rows) {
      media['movie/' + path.basename(name, path.extname(name))] = add(
        'Video/' + name + '.mp4',
        path.join(root, name),
        0,
        (await stat(path.join(root, name))).size,
        () => nativeVideoMp4(path.join(root, name)),
      )
      continue
    }
    for (const e of rows) {
      const ext = path.extname(e.name).toLowerCase(),
        base = path.basename(name, path.extname(name)).toLowerCase(),
        key = e.name.toLowerCase()
      if (['.ogg', '.wav', '.mp3', '.opus'].includes(ext)) {
        const rel = add('Audio/' + base + '/' + e.name, e.file, e.offset, e.size, () => readFpkEntry(e))
        media[base + '/' + key] = rel
      } else {
        entries.set(key, e)
        if (['.png', '.kg', '.bmp', '.jpg'].includes(ext)) {
          const rel = add('Images/' + e.name, e.file, e.offset, e.size, async () => {
            const b = await readFpkEntry(e)
            return b.subarray(0, 4).toString() === 'GCGK' ? kgPng(b) : b
          })
          media[key] = rel
        }
      }
    }
  }
  const text = async (name) => {
      const e = entries.get(name)
      return e ? cp932.decode(await readFpkEntry(e)) : ''
    },
    authors = [...entries].filter(([name]) => /^act_[a-z]+\.txt$/.test(name)),
    scenes = []
  if (!authors.length) throw Error('SystemC author ACT source absent; compiled-only SPT semantics unsupported')
  for (const [name, e] of authors) scenes.push(...systemcScenes(cp932.decode(await readFpkEntry(e)), name))
  const spt = []
  for (const [name, e] of entries)
    if (name.endsWith('.spt')) {
      systemcSpt(await readFpkEntry(e))
      spt.push(name.slice(0, -4).toUpperCase())
    }
  const ids = new Set()
  for (const s of scenes) {
    if (ids.has(s.id)) throw Error('SystemC scene collision ' + s.id)
    ids.add(s.id)
    scripts.push({ name: s.id + '.systemc', data: { format: 'systemc-act/1', ...s } })
  }
  return {
    format: 'systemc-context/1',
    media,
    characters: systemcCharacterRows(await text('charaid.tbl')),
    cvdiv: await text('cvdiv.txt'),
    nativeGallery: await text('specialscene.txt'),
    scenes: scenes.map((s) => ({
      id: s.id,
      title: s.title,
      kind: s.kind,
      next: s.next,
      script: cfg.dir + '/script/' + s.id + '.systemc',
    })),
    compiledScenes: spt,
    cgDefinitions: await text('cg.def'),
    sceneArt: Object.fromEntries(
      scenes.map((s) => [s.id, s.lines.map((r) => /^(?:CG|EF_B\d+)_(HG[^_ ]+)/.exec(r.text)?.[1]).filter(Boolean)]),
    ),
  }
}
async function exhibit({ root, cfg, names, scripts, media, add }) {
  const ini = names.find((n) => n.toLowerCase() === 'exhibit.ini'),
    exe = names.filter((n) => !n.includes('/') && /\.exe$/i.test(n)),
    decoder = exhibitTextDecoder(cfg.encoding)
  if (!ini) throw Error('ExHIBIT.ini absent')
  let seeds = []
  for (const name of exe)
    try {
      seeds.push(...(await deriveExhibitSeeds(path.join(root, name), await readFile(path.join(root, ini)))))
    } catch {}
  if (!seeds.length) throw Error('ExHIBIT EXE native key bitmap not found')
  const scenes = [],
    definitions = {},
    skipped = []
  // Candidates: EXE-derived ordinary keys, the shared definition key, then unencrypted (0) — retail packages can
  // ship a leftover plain RLD (SR少女たち2: rld/title_trial.rld). One unreadable RLD is skipped with a diagnostic
  // instead of failing every scene of the game.
  for (const name of names.filter((n) => /\.rld$/i.test(n))) {
    const id = path.basename(name, '.rld')
    let data
    try { data = decodeExhibit(await readFile(path.join(root, name)), [...seeds, 0xae85a916, 0], decoder.encoding) }
    catch (e) { skipped.push({ source: name, error: e.message.slice(0, 400) }); continue }
    if (['defChara', 'library'].includes(id)) definitions[id] = data.records
    scripts.push({ name: id + '.exhibit', data: { format: 'exhibit-rld/1', id, source: name, records: data.records } })
    scenes.push({ id, script: cfg.dir + '/script/' + id + '.exhibit' })
  }
  if (!scenes.length) throw Error('ExHIBIT: no RLD could be decoded: ' + skipped.slice(0, 3).map((x) => x.source + ': ' + x.error).join('; '))
  const images = {}
  for (const name of names.filter((n) => /\.(?:gyu|ogg|wav|wmv|mp4)$/i.test(n))) {
    const file = path.join(root, name),
      s = await stat(file)
    if (/\.gyu$/i.test(name) && s.size > 128 * 1024 * 1024) throw Error('GYU source exceeds128MiB')
    if (/\.gyu$/i.test(name)) {
      const f = await open(file, 'r')
      try {
        const b = Buffer.alloc(36)
        if ((await f.read(b, 0, 36, 0)).bytesRead !== 36) throw Error('GYU header truncated')
        images[name.toLowerCase()] = { w: b.readUInt32LE(16), h: b.readUInt32LE(20) }
      } finally {
        await f.close()
      }
    }
    media[name.toLowerCase()] = add(
      name.replace(/\.gyu$/i, '.png').replace(/\.wmv$/i, '.mp4'),
      file,
      0,
      s.size,
      async () =>
        /\.gyu$/i.test(name)
          ? gyuPng(await readFile(file), { paletteZeroTransparent: /^res\/g\/ch\//i.test(name) })
          : /\.wmv$/i.test(name)
            ? nativeVideoMp4(file)
            : readFile(file),
    )
  }
  const audio = {}
  for (const name of names.filter((n) => /res\d+\.grp$/i.test(n))) {
    const file = path.join(root, name),
      f = await open(file, 'r')
    let signature
    try {
      const b = Buffer.alloc(4)
      await f.read(b, 0, 4, 0)
      signature = b.toString()
    } finally {
      await f.close()
    }
    if (signature !== 'AiFS') continue
    if ((await stat(file)).size > 64 * 1024 * 1024) throw Error('ExHIBIT TOC exceeds64MiB')
    const toc = await readFile(file),
      base = Number(/res(\d+)\.grp$/i.exec(name)[1])
    for (const e of exhibitGrpIndex(toc)) {
      const source = name.replace(/res\d+\.grp$/i, 'res' + String(base + e.archive).padStart(4, '0') + '.grp'),
        data = path.join(root, source)
      let size
      try {
        size = (await stat(data)).size
      } catch {
        throw Error('ExHIBIT GRP data archive absent: ' + source)
      }
      if (e.offset + e.size > size) throw Error('ExHIBIT GRP data bounds')
      const rel = add('Audio/' + e.id + '.ogg', data, e.offset, e.size, async () => {
        const f = await open(data, 'r')
        try {
          const b = Buffer.alloc(e.size),
            r = await f.read(b, 0, b.length, e.offset)
          if (r.bytesRead !== b.length) throw Error('ExHIBIT audio truncated')
          if (b.subarray(0, 4).toString() !== 'OggS' && b.subarray(0, 4).toString() !== 'RIFF')
            throw Error('ExHIBIT audio format unsupported')
          return b
        } finally {
          await f.close()
        }
      })
      if (audio[e.id]) throw Error('ExHIBIT duplicate audio id ' + e.id)
      audio[e.id] = rel
    }
  }
  const gallery = []
  for (const name of names.filter((n) => /replay\d+\.rnf$/i.test(n))) {
    const text = decoder.decode(await readFile(path.join(root, name)))
    for (const line of text.split(/\r?\n/)) {
      const m = /^tn\d+=(.*)/.exec(line)
      if (m) {
        const p = m[1].split(',')
        if (p.length >= 7)
          gallery.push({ title: p[5], scene: p[6], thumbnail: p[4].replaceAll('\\', '/').toLowerCase() })
      }
    }
  }
  return {
    format: 'exhibit-context/1',
    media,
    audio,
    images,
    scenes,
    gallery,
    replayState: exhibitReplayState(scripts, gallery),
    characters: exhibitCharacters(definitions.defChara || []),
    library: definitions.library || [],
    skipped,
  }
}
export async function expandClassicNative(root, cfg) {
  const index = await classicNativeIndex(root, cfg),
    out = path.join(root, cfg.dir),
    stamp = path.join(out, '.classic-stamp.json')
  let old
  try {
    old = JSON.parse(await readFile(stamp, 'utf8'))
  } catch {}
  const report = { at: Date.now(), arcs: { native: { scripts: index.scripts.length, res: index.files.length } } }
  if (old?.sig === index.sig) return report
  const tmp = path.join(out, '.scripts-' + randomUUID())
  await mkdir(tmp, { recursive: true })
  let total = 0
  for (const s of index.scripts) {
    if (!safe(s.name)) throw Error('Native script path invalid')
    const b = JSON.stringify(s.data)
    total += Buffer.byteLength(b)
    if (total > (cfg.maxTotalMB || 256) * 1024 * 1024) throw Error('Native script export limit')
    const file = path.join(tmp, s.name)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, b)
  }
  const target = path.join(out, 'script')
  try {
    await stat(target)
    const backup = path.join(out, 'cache', 'script-backups', Date.now() + '-' + randomUUID())
    await mkdir(path.dirname(backup), { recursive: true })
    await rename(target, backup)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  await rename(tmp, target)
  for (const [name, data] of [
    ['native.json', index.context],
    ['.classic-stamp.json', { sig: index.sig, ...report }],
  ]) {
    const file = path.join(out, name),
      part = file + '.' + randomUUID() + '.part'
    await writeFile(part, JSON.stringify(data))
    await rename(part, file)
  }
  return report
}
