import path from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { readNativeIndex, readNativeEntry } from './native-vn-archives.mjs'
import { neko1Hash } from './nekopack1.mjs'
const sjis = new TextDecoder('shift-jis', { fatal: true }),
  hex = (n) => (n >>> 0).toString(16).padStart(8, '0')
export const neko1Priority = (name) => {
  const p = /(?:^|\/)patch(\d*)\.dat$/i.exec(name)
  return p ? Number(p[1] || 1) + 1 : 0
}
const allowed = (e, rule) =>
  (!rule.include.length || rule.include.some((r) => r.test(e.name))) && !rule.exclude.some((r) => r.test(e.name))
const tables = [
  'voicemap.txt',
  'list_bg.txt',
  'list_se.txt',
  'list_bgm.txt',
  'list_act.txt',
  'x_scene_list.txt',
  'x_cg_list.txt',
]
export async function expandNeko1({ file, arcName, rule, cfg, outRoot, budget }) {
  const index = await readNativeIndex(file, 'nekopack1'),
    stem = arcName.replace(/\.[^.]+$/, ''),
    result = { entries: index.entries.length, scripts: 0, res: 0, skipped: 0, bad: [] },
    metadata = {
      format: 'nekopack1-catalog/1',
      archive: path.basename(file),
      seed: index.seed,
      programs: [],
      tables: {},
    }
  if (index.entries.length > cfg.maxEntries) throw Error('NEKOPACK/1 entry limit')
  for (const e of index.entries) {
    if (!allowed(e, rule)) {
      result.skipped++
      continue
    }
    if (rule.kinds.has('res') && e.directory !== 'script') result.res++
    const table = e.directory === 'system' && tables.find((n) => neko1Hash(index.seed, n) === e.nameHash)
    if (e.directory !== 'script' && !table) continue
    if (e.directory === 'script' && !rule.kinds.has('script')) continue
    try {
      const raw = await readNativeEntry(file, e)
      budget.bytes += raw.length
      if (budget.bytes > budget.limit) throw Error('NEKOPACK/1 expanded byte limit')
      const text = sjis.decode(raw).replace(/^\uFEFF/, '')
      if (table) {
        metadata.tables[table] = text
        continue
      }
      const source = hex(e.nameHash),
        d = { format: 'nekopack1-text/1', source, seed: index.seed, text },
        rel = `${cfg.dir}/script/${stem}/${source}.nekt`,
        dest = path.join(outRoot, 'script', stem, source + '.nekt')
      await mkdir(path.dirname(dest), { recursive: true })
      await writeFile(dest, JSON.stringify(d))
      metadata.programs.push({ ...d, rel })
      result.scripts++
    } catch (error) {
      result.bad.push({ name: e.name, error: error.message })
      if (/byte limit/.test(error.message)) throw error
    }
  }
  const dest = path.join(outRoot, 'res', stem, 'native-catalog.json')
  await mkdir(path.dirname(dest), { recursive: true })
  const text = JSON.stringify(metadata)
  budget.bytes += Buffer.byteLength(text)
  if (budget.bytes > budget.limit) throw Error('NEKOPACK/1 metadata byte limit')
  await writeFile(dest, text)
  return result
}
export async function buildNeko1Virtual(cfg, arcs, sig) {
  const map = new Map(),
    files = []
  for (const { file, rule } of [...arcs].sort(
    (a, b) => neko1Priority(a.file) - neko1Priority(b.file) || a.file.localeCompare(b.file),
  )) {
    if (!rule.kinds.has('res')) continue
    const index = await readNativeIndex(file, 'nekopack1')
    if (index.entries.length > cfg.maxEntries) throw Error('NEKOPACK/1 entry limit')
    for (const entry of index.entries) {
      if (!allowed(entry, rule) || entry.directory === 'script' || entry.directory === 'count') continue
      const audio = entry.directory === 'voice' || entry.directory.startsWith('sound/'),
        rel = `${cfg.dir}/res/${entry.name}.${audio ? 'ogg' : 'png'}`,
        key = rel.toLowerCase()
      if (!map.has(key)) files.push(rel)
      map.set(key, {
        file,
        entry,
        rel,
        offset: entry.offset,
        size: entry.size,
        nativeFormat: 'nekopack1',
        transform: 'native-vn',
        version: 'neko1-v2:' + sig,
        audio,
      })
    }
  }
  const dynamic = (key, rel) => {
    const match = /^(.*)\.sel-([a-f0-9]{2,4096})\.png$/.exec(key)
    if (!match) return null
    const base = map.get(match[1] + '.png')
    if (!base || base.audio) return null
    try {
      const selection = JSON.parse(Buffer.from(match[2], 'hex').toString('utf8'))
      if (
        !Array.isArray(selection.layers) ||
        selection.layers.length > 32 ||
        selection.layers.some((n) => typeof n !== 'string' || n.length > 128) ||
        typeof selection.trim !== 'boolean'
      )
        return null
      return { ...base, rel, selection, version: base.version + ':' + match[2] }
    } catch {
      return null
    }
  }
  return { map, files, sig, dynamic }
}
