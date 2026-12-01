import { yurisReplayRows, yurisImageDefinitions, nekoNativeCatalog } from './native-vn-catalogs.mjs'
import path from 'node:path'
import { open, readFile, mkdir, writeFile } from 'node:fs/promises'
import { readNativeIndex, readNativeEntry, nativePath } from './native-vn-archives.mjs'
import { decodeNekoScript } from './nekosdk.mjs'
import { decodeBsx } from './bishop.mjs'
import {
  yurisCommands,
  yurisScriptNames,
  yurisLabels,
  decodeYurisScript,
  guessYurisKey,
  yurisVariables,
} from './yuris.mjs'
import { bsgMetadata, bsgPng } from './bishop-graphics.mjs'
import { nekoBitmapPng } from './nekosdk-graphics.mjs'
export const NATIVE_FORMATS = ['nekopack', 'ypf', 'bishop']
const extension = { nekopack: 'neko', ypf: 'yuris', bishop: 'bishop' },
  image = /\.(?:png|jpe?g|webp|bmp|bsg)$/i,
  audio = /\.(?:ogg|wav|mp3)$/i
export async function nativeIndex(file, format) {
  if (format === 'bishop' && /\.dat$/i.test(file)) {
    const b = await readFile(file)
    if (!/^BSXScript/.test(b.toString('ascii', 0, 16))) throw Error('Not BSXScript')
    return { entries: [{ name: 'bsxx.dat', offset: 0, size: b.length }] }
  }
  return readNativeIndex(file, format === 'bishop' ? 'bsa' : format)
}
const allowed = (e, rule) =>
  (!rule.include.length || rule.include.some((r) => r.test(e.name))) && !rule.exclude.some((r) => r.test(e.name))
export async function expandNative({ file, arcName, rule, cfg, outRoot, budget }) {
  const { entries } = await nativeIndex(file, cfg.format),
    stem = arcName.replace(/\.[^.]+$/, ''),
    ext = extension[cfg.format],
    result = { entries: entries.length, scripts: 0, res: 0, skipped: 0, bad: [] }
  if (entries.length > cfg.maxEntries) throw Error('Native archive entry limit exceeded')
  result.res = rule.kinds.has('res')
    ? entries.filter((e) => allowed(e, rule) && (image.test(e.name) || audio.test(e.name) || /\.link$/i.test(e.name)))
        .length
    : 0
  if (!rule.kinds.has('script')) return result
  let tables = null,
    key = null
  if (cfg.format === 'ypf' && entries.some((e) => /\.ybn$/i.test(e.name))) {
    const find = (n) => entries.find((e) => new RegExp('(?:^|/)' + n + '\\.ybn$', 'i').test(e.name)),
      read = async (n) => {
        const e = find(n)
        if (!e) throw Error('Missing YU-RIS ' + n)
        return readNativeEntry(file, e)
      },
      defs = yurisCommands(await read('ysc')),
      names = yurisScriptNames(await read('yst_list')),
      labels = yurisLabels(await read('ysl')),
      config = await read('yscfg')
    tables = {
      defs,
      names,
      labels,
      initialVariables: yurisVariables(await read('ysv')),
      stage: [config.readUInt32LE(16), config.readUInt32LE(20)],
    }
    const candidate = entries.find(
      (e) =>
        /yst\d+\.ybn$/i.test(e.name) &&
        names.find((n) => n.id === Number(/yst(\d+)\.ybn$/i.exec(e.name)?.[1]) && /\/story\//i.test(n.name)),
    )
    if (candidate)
      key = guessYurisKey(
        await readNativeEntry(file, candidate),
        defs,
        labels.map((l) => l.name),
      )
  }
  const metadata = { format: cfg.format === 'ypf' ? 'yuris-catalog/1' : 'nekosdk-catalog/1', programs: [], replay: [] }
  let nekoCatalog = null
  if (tables) {
    metadata.initialVariables = tables.initialVariables
    const definitions = []
    for (const e of entries.filter((e) => /yst\d+\.ybn$/i.test(e.name))) {
      const id = Number(/yst(\d+)\.ybn$/i.exec(e.name)[1]),
        source = tables.names.find((n) => n.id === id)
      if (!source || !/\/userdefine\//i.test(source.name)) continue
      definitions.push(
        decodeYurisScript(await readNativeEntry(file, e), tables.defs, { id, key, labels: tables.labels }),
      )
    }
    metadata.replay = yurisReplayRows(definitions, tables.labels)
    Object.assign(metadata, yurisImageDefinitions(definitions))
  }
  for (const e of entries) {
    if (!allowed(e, rule)) {
      result.skipped++
      continue
    }
    const script =
      cfg.format === 'nekopack'
        ? /\.txt$/i.test(e.name) && (!e.name.includes('/') || /^scr\//i.test(e.name))
        : cfg.format === 'ypf'
          ? /yst\d+\.ybn$/i.test(e.name)
          : /\.dat$/i.test(e.name)
    if (!script) {
      result.skipped++
      continue
    }
    try {
      const b = await readNativeEntry(file, e)
      budget.bytes += b.length
      if (budget.bytes > budget.limit) throw Error('Native expanded byte limit exceeded')
      let d,
        name = e.name.replace(/\.[^.]+$/, '')
      if (cfg.format === 'nekopack') name = name.replace(/^scr\//i, '')
      if (cfg.format === 'nekopack') {
        d = decodeNekoScript(b, { name, arc: stem })
        if (!d.nodes.some((n) => n.op === 5 && n.strings[2])) {
          result.skipped++
          continue
        }
        if (!nekoCatalog) {
          nekoCatalog = await nekoNativeCatalog(file)
          Object.assign(metadata, nekoCatalog)
        }
      } else if (cfg.format === 'ypf') {
        const id = Number(/yst(\d+)\.ybn$/i.exec(e.name)[1]),
          source = tables.names.find((n) => n.id === id)
        d = decodeYurisScript(b, tables.defs, { name: source?.name || name, id, key, labels: tables.labels })
        if (!/\/userscript\/story\//i.test(source?.name || '') || !d.commands.some((c) => c.name === 'WORD')) {
          result.skipped++
          continue
        }
        name = source?.name?.replace(/^.*?\/userscript\//i, '').replace(/\.[^.]+$/, '') || name
        d.stage = tables.stage
        d.labels = tables.labels.filter((l) => l.script === id)
        d.sourceId = id
      } else d = decodeBsx(b, { name })
      if (cfg.format === 'ypf')
        metadata.programs.push({
          id: d.id,
          name: d.name,
          rel: `${cfg.dir}/script/${stem}/${name}.${ext}`,
          labels: d.labels,
        })
      if (nekoCatalog) {
        const current = nekoCatalog.flows.find((f) => f.calls.includes(name))
        const at = current?.calls.indexOf(name) ?? -1
        if (at >= 0 && at + 1 < current.calls.length) d.next = current.calls[at + 1]
      }
      const dest = path.join(outRoot, 'script', stem, ...(name + '.' + ext).split('/'))
      await mkdir(path.dirname(dest), { recursive: true })
      const value = JSON.stringify(d)
      budget.bytes += Buffer.byteLength(value)
      if (budget.bytes > budget.limit) throw Error('Native expanded JSON byte limit exceeded')
      await writeFile(dest, value)
      result.scripts++
    } catch (error) {
      result.bad.push({ name: e.name, error: error.message })
      if (/byte limit/.test(error.message)) throw error
    }
  }
  if (metadata.programs.length || nekoCatalog) {
    const dest = path.join(outRoot, 'res', stem, 'native-catalog.json')
    await mkdir(path.dirname(dest), { recursive: true })
    await writeFile(dest, JSON.stringify(metadata))
  }
  return result
}
export async function buildNativeVirtual(cfg, arcs, sig) {
  const map = new Map(),
    files = [],
    rawByName = new Map()
  const add = (rel, hit) => {
    const key = rel.toLowerCase()
    if (!map.has(key)) files.push(rel)
    map.set(key, { rel, ...hit })
  }
  for (const { file, rule } of arcs) {
    if (!rule.kinds.has('res')) continue
    const { entries } = await nativeIndex(file, cfg.format)
    if (entries.length > cfg.maxEntries) throw Error('Native virtual entry limit')
    for (const e of entries) {
      if (!allowed(e, rule)) continue
      const hit = {
        file,
        entry: e,
        offset: e.offset,
        size: e.size,
        version: 'native-vn-v3:' + sig + ':body',
        transform: 'native-vn',
        nativeFormat: cfg.format,
      }
      const logical =
        cfg.format === 'nekopack' && !e.name.includes('/')
          ? path
              .basename(file)
              .replace(/\.pak$/i, '')
              .replace(/\d+$/, '')
              .toLowerCase() +
            '/' +
            e.name
          : e.name
      if (cfg.format === 'bishop') rawByName.set(path.posix.basename(e.name).toLowerCase(), hit)
      hit.logical = logical
      rawByName.set(logical.toLowerCase(), hit)
      if (!rawByName.has(e.name.toLowerCase())) rawByName.set(e.name.toLowerCase(), hit)
      if (image.test(e.name) || audio.test(e.name) || /\.link$/i.test(e.name)) {
        const name = logical.replace(/\.(?:bmp|bsg|link)$/i, '.png'),
          rel = cfg.dir + '/res/' + name
        add(rel, hit)
        if (/\.(?:bsg|link)$/i.test(e.name))
          add(rel + '.pos.json', { ...hit, metadata: true, version: 'native-vn-v3:' + sig + ':position' })
      }
    }
  }
  for (const hit of map.values()) {
    if (hit.nativeFormat === 'nekopack' && /\.bmp$/i.test(hit.entry.name))
      hit.alpha = rawByName.get(hit.logical.replace(/\.bmp$/i, '.alp').toLowerCase())
    if (/\.link$/i.test(hit.entry.name)) hit.aliases = rawByName
  }
  return { map, files, sig }
}
export async function readNativeVirtual(hit, depth = 0) {
  if (depth > 8) throw Error('BSA link cycle')
  const name = hit.entry.name
  if (/\.link$/i.test(name)) {
    const b = await readNativeEntry(hit.file, hit.entry),
      text = b
        .toString(b[1] === 0 ? 'utf16le' : 'utf8')
        .replace(/^\ufeff/, '')
        .replace(/\0.*$/s, '')
        .trim(),
      key = nativePath(text).toLowerCase(),
      target = hit.aliases?.get(key) || hit.aliases?.get(key + '.bsg') || hit.aliases?.get(key + '.link')
    if (!target) throw Error('BSA link target missing: ' + name)
    return readNativeVirtual({ ...target, metadata: hit.metadata, aliases: hit.aliases }, depth + 1)
  }
  if (hit.metadata) {
    const f = await open(hit.file, 'r')
    try {
      const b = Buffer.alloc(Math.min(96, hit.entry.size))
      const r = await f.read(b, 0, b.length, hit.entry.offset)
      if (r.bytesRead !== b.length) throw Error('BSG metadata truncated')
      return Buffer.from(JSON.stringify(bsgMetadata(b)))
    } finally {
      await f.close()
    }
  }
  const b = await readNativeEntry(hit.file, hit.entry)
  if (/\.bsg$/i.test(name)) return bsgPng(b)
  if (hit.nativeFormat === 'nekopack' && /\.bmp$/i.test(name)) {
    const a = hit.alpha ? await readNativeEntry(hit.alpha.file, hit.alpha.entry) : null
    return nekoBitmapPng(b, a)
  }
  return b
}
