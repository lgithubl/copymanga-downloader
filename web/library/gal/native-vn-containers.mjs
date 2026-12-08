import {expandYurisText,yurisTextLanguage} from './yuris-text.mjs'
import { yurisFaceDefinition } from './yuris-face.mjs'
import { expandNeko1, buildNeko1Virtual } from './nekopack1-containers.mjs'
import { nekoMngPng } from './nekopack1-mng.mjs'
import { ycgPng } from './yuris-graphics.mjs'
import { indexBssImage } from './bishop-animation.mjs'
import {
  yurisReplayRows,
  yurisReplayRoles,
  yurisForwarders,
  yurisImageDefinitions,
  nekoNativeCatalog,
} from './native-vn-catalogs.mjs'
import path from 'node:path'
import { open, readFile, mkdir, writeFile } from 'node:fs/promises'
import { readNativeIndex, readNativeEntry, nativePath } from './native-vn-archives.mjs'
import { decodeNekoScript } from './nekosdk.mjs'
import { decodeBsx } from './bishop.mjs'
import {
  yurisCommands,
  yurisEncoding,
  yurisExpr,
  yurisScriptNames,
  yurisLabels,
  decodeYurisScript,
  yurisKeyCandidates,
  intersectYurisKeys,
  yurisVariables,
} from './yuris.mjs'
import { bsgMetadata, bsgPng } from './bishop-graphics.mjs'
import { nekoBitmapPng } from './nekosdk-graphics.mjs'
export const NATIVE_FORMATS = ['nekopack', 'nekopack1', 'ypf', 'bishop']
const extension = { nekopack: 'neko', ypf: 'yuris', bishop: 'bishop' },
  image = /\.(?:png|jpe?g|webp|bmp|bsg)$/i,
  audio = /\.(?:ogg|wav|mp3)$/i
const resource = (name, format) =>
  image.test(name) || audio.test(name) || /\.link$/i.test(name) || (format === 'bishop' && /\.txt$/i.test(name))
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
// ERIS projects use both userscript/story/... and flat userscript/*.txt.
// Definitions/macros and engine UI are not narrative candidates.
export const yurisStorySource = (name = '') =>
  /(?:^|\/)userscript\//i.test(name) &&
  !/(?:^|\/)userscript\/(?:macro|system|eris|userdefine|userdesign)(?:\/|\.)/i.test(name)
export async function expandNative({ file, arcName, rule, cfg, outRoot, budget }) {
  if (cfg.format === 'nekopack1') return expandNeko1({ file, arcName, rule, cfg, outRoot, budget })
  const { entries } = await nativeIndex(file, cfg.format),
    stem = arcName.replace(/\.[^.]+$/, ''),
    ext = extension[cfg.format],
    result = { entries: entries.length, scripts: 0, res: 0, skipped: 0, bad: [] }
  if (entries.length > cfg.maxEntries) throw Error('Native archive entry limit exceeded')
  result.res = rule.kinds.has('res')
    ? entries.filter((e) => allowed(e, rule) && resource(e.name, cfg.format)).length
    : 0
  if (!rule.kinds.has('script')) return result
  if(cfg.format==='ypf' && entries.some(e=>yurisTextLanguage(e.name.replaceAll('\\','/'))&&/\.txt$/i.test(e.name)))return expandYurisText({file,arcName,entries,cfg,outRoot,budget})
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
      encoding = yurisEncoding(await read('yst_list')),
      names = yurisScriptNames(await read('yst_list'),encoding),
      labels = yurisLabels(await read('ysl'),encoding),
      config = await read('yscfg')
    tables = {
      encoding,
      defs,
      names,
      labels,
      initialVariables: yurisVariables(await read('ysv')),
      stage: [config.readUInt32LE(16), config.readUInt32LE(20)],
    }
    const candidates = entries.filter(
      (e) =>
        /yst\d+\.ybn$/i.test(e.name) &&
        names.find((n) => n.id === Number(/yst(\d+)\.ybn$/i.exec(e.name)?.[1]) && (yurisStorySource(n.name) || cfg.nativeOptions?.runtime==='eris-text')),
    )
    let common = null,
      sampleBytes = 0
    const samples = [],
      labelNames = labels.map((l) => l.name)
    for (const candidate of candidates.slice(0, 16)) {
      const bytes = await readNativeEntry(file, candidate)
      sampleBytes += bytes.length
      if (sampleBytes > 32 * 1024 * 1024) throw Error('YU-RIS key sample byte limit exceeded')
      if (bytes.length < 32 || !bytes.readUInt32LE(8) || !bytes.readUInt32LE(16)) continue
      const next=yurisKeyCandidates(bytes,defs,labelNames)
      if(!next.length && cfg.nativeOptions?.runtime==='eris-text')continue
      common = intersectYurisKeys(common, next)
      samples.push(candidate.name)
      if (common.length === 1 && samples.length >= 2) break
    }
    if (common?.length !== 1)
      throw Error(`YU-RIS XOR key ambiguous (${common?.length || 0}) after ${samples.length} script samples`)
    key = common[0]
    result.keySamples = samples
  }
  const metadata = { format: cfg.format === 'ypf' ? 'yuris-catalog/1' : 'nekosdk-catalog/1', programs: [], replay: [] }
  let nekoCatalog = null
  const replayPrograms = []
  if (tables) {
    metadata.initialVariables = tables.initialVariables
    metadata.stage = tables.stage
    const definitions = []
    for (const e of entries.filter((e) => /yst\d+\.ybn$/i.test(e.name))) {
      const id = Number(/yst(\d+)\.ybn$/i.exec(e.name)[1]),
        source = tables.names.find((n) => n.id === id)
      if (!source || !/\/(?:userdefine|userscript\/macro)\//i.test(source.name)) continue
      definitions.push(
        decodeYurisScript(await readNativeEntry(file, e), tables.defs, {
          id,
          key,
          name: source.name,
          labels: tables.labels,
        }),
      )
    }
    replayPrograms.push(...definitions)
    const faceLabel = tables.labels.find((l) => l.name === 'es.FACE')
    if (faceLabel) {
      try {
        const extras = [],
          faceEntry = entries.find((e) => Number(/yst(\d+)\.ybn$/i.exec(e.name)?.[1]) === faceLabel.script)
        if (faceEntry) {
          for (const e of entries.filter((e) => /yst\d+\.ybn$/i.test(e.name))) {
            const id = Number(/yst(\d+)\.ybn$/i.exec(e.name)[1]),
              source = tables.names.find((n) => n.id === id)
            if (source && /\/puserdefine\//i.test(source.name))
              extras.push(
                decodeYurisScript(await readNativeEntry(file, e), tables.defs, {
                  id,
                  key,
                  name: source.name,
                  labels: tables.labels,
                }),
              )
          }
          const source = tables.names.find((n) => n.id === faceLabel.script),
            program = decodeYurisScript(await readNativeEntry(file, faceEntry), tables.defs, {
              id: faceLabel.script,
              key,
              name: source?.name,
              labels: tables.labels,
            })
          metadata.face = yurisFaceDefinition([...extras, ...definitions], program, faceLabel, tables.initialVariables)
        }
      } catch (error) {
        metadata.faceError = error.message
      }
    }
    metadata.forwarders = yurisForwarders(definitions, tables.labels)
    metadata.replay = yurisReplayRows(definitions, tables.labels, tables.initialVariables)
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
        if (!yurisStorySource(source?.name) || !d.commands.some((c) => c.name === 'WORD' || tables.encoding==='utf-8' && c.name==='_')) {
          result.skipped++
          continue
        }
        name = source?.name?.replace(/^.*?\/userscript\//i, '').replace(/\.[^.]+$/, '') || name
        if(tables.encoding==='utf-8' && !metadata.languageVariables){
          for(let i=0;i+8<d.commands.length;i++){
            const group=[0,3,6].map(n=>d.commands[i+n]);
            if(group.every((c,n)=>c.name==='IF'&&d.commands[i+n*3+1]?.name==='_'&&d.commands[i+n*3+2]?.name==='IFEND'&&c.line===group[0].line)){
              try{const keys=group.map(c=>yurisExpr(c.args[0].hex,{}, {reference:true}));if(keys.every(Boolean)&&new Set(keys).size===3)metadata.languageVariables=Object.fromEntries(['en','zh-TW','zh-CN'].map((n,i)=>[n,keys[i]]))}catch{}
              if(metadata.languageVariables)break
            }
          }
        }
        d.encoding = tables.encoding
        d.stage = tables.stage
        d.labels = tables.labels.filter((l) => l.script === id)
        d.sourceId = id
        // Keep narrative programs for role lookup; do not decode unused engine/UI programs.
        replayPrograms.push({ id, commands: d.commands })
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
  if (tables) metadata.replay = yurisReplayRoles(metadata.replay, replayPrograms)
  if (metadata.programs.length || nekoCatalog || cfg.nativeOptions?.runtime==='eris-text') {
    const dest = path.join(outRoot, 'res', stem, 'native-catalog.json')
    await mkdir(path.dirname(dest), { recursive: true })
    await writeFile(dest, JSON.stringify(metadata))
  }
  return result
}
export async function buildNativeVirtual(cfg, arcs, sig) {
  if (cfg.format === 'nekopack1') return buildNeko1Virtual(cfg, arcs, sig)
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
        version: 'native-vn-v4:' + sig + ':body',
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
      if (resource(e.name, cfg.format)) {
        const name = logical.replace(/\.(?:bmp|bsg|link)$/i, '.png'),
          rel = cfg.dir + '/res/' + name
        add(rel, hit)
        if (/\.(?:bsg|link)$/i.test(e.name))
          add(rel + '.pos.json', { ...hit, metadata: true, version: 'native-vn-v4:' + sig + ':position' })
      }
    }
    if (cfg.format === 'bishop') {
      const handle = await open(file, 'r')
      try {
        const candidates = entries.filter((e) => allowed(e, rule) && /\.bsg$/i.test(e.name))
        let cursor = 0
        await Promise.all(
          Array.from({ length: Math.min(16, candidates.length) }, async () => {
            for (;;) {
              const e = candidates[cursor++]
              if (!e) return
              let frames
              try {
                const indexed = await indexBssImage(handle, e),
                  rel = cfg.dir + '/res/' + e.name.replace(/\.bsg$/i, '.png'),
                  position = map.get((rel + '.pos.json').toLowerCase()),
                  raw = rawByName.get(e.name.toLowerCase())
                frames = indexed.frames
                if (position) {
                  position.inlineMetadata = indexed.metadata
                  position.animationError = indexed.animationError
                }
                if (raw) {
                  raw.inlineMetadata = indexed.metadata
                  raw.animationError = indexed.animationError
                }
              } catch (error) {
                const rel = cfg.dir + '/res/' + e.name.replace(/\.bsg$/i, '.png'),
                  position = map.get((rel + '.pos.json').toLowerCase())
                if (position) position.animationError = error.message
                continue
              }
              if (!frames.length) continue
              const rel = cfg.dir + '/res/' + e.name.replace(/\.bsg$/i, '.png'),
                hit = map.get(rel.toLowerCase()),
                position = map.get((rel + '.pos.json').toLowerCase())
              if (!hit) continue
              const descriptions = frames.map((frame) => {
                const frameRel = rel.replace(/\.png$/i, '.frame-' + String(frame.index).padStart(3, '0') + '.png'),
                  entry = {
                    name: e.name.replace(/\.bsg$/i, '#' + frame.index + '.bsg'),
                    offset: e.offset + frame.offset,
                    size: frame.size,
                  }
                add(frameRel, { ...hit, entry, offset: entry.offset, size: entry.size })
                return { ...frame, src: frameRel.slice((cfg.dir + '/res/').length) }
              })
              hit.bssFrames = descriptions
              const raw = rawByName.get(e.name.toLowerCase())
              if (raw) raw.bssFrames = descriptions
              if (position) position.bssFrames = descriptions
            }
          }),
        )
      } finally {
        await handle.close()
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
    if (hit.inlineMetadata)
      return Buffer.from(
        JSON.stringify({
          ...hit.inlineMetadata,
          ...(hit.bssFrames ? { frames: hit.bssFrames } : {}),
          ...(hit.animationError ? { animationError: hit.animationError } : {}),
        }),
      )
    const f = await open(hit.file, 'r')
    try {
      const b = Buffer.alloc(Math.min(96, hit.entry.size))
      const r = await f.read(b, 0, b.length, hit.entry.offset)
      if (r.bytesRead !== b.length) throw Error('BSG metadata truncated')
      return Buffer.from(
        JSON.stringify({
          ...bsgMetadata(b),
          ...(hit.bssFrames ? { frames: hit.bssFrames } : {}),
          ...(hit.animationError ? { animationError: hit.animationError } : {}),
        }),
      )
    } finally {
      await f.close()
    }
  }
  if (hit.bssFrames?.length) {
    const f = hit.bssFrames[0]
    return readNativeVirtual(
      { ...hit, bssFrames: null, entry: { ...hit.entry, offset: hit.entry.offset + f.offset, size: f.size } },
      depth + 1,
    )
  }
  const b = await readNativeEntry(hit.file, hit.entry)
  if (hit.nativeFormat === 'nekopack1' && !hit.audio) {
    if (b.subarray(0, 8).toString('hex') === '8a4d4e470d0a1a0a') return nekoMngPng(b, hit.selection)
    if (hit.selection?.layers?.length) throw Error('Named layers requested from a non-MNG resource')
    return (await import('sharp')).default(b).png().toBuffer()
  }
  if (hit.nativeFormat === 'ypf' && b.subarray(0, 4).toString('ascii') === 'YCG\0') return ycgPng(b)
  if (/\.bsg$/i.test(name)) return bsgPng(b)
  if (hit.nativeFormat === 'nekopack' && /\.bmp$/i.test(name)) {
    const a = hit.alpha ? await readNativeEntry(hit.alpha.file, hit.alpha.entry) : null
    return nekoBitmapPng(b, a)
  }
  return b
}
