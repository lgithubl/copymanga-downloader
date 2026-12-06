import {
  prepare as prepareCat,
  parse as renderCat,
  contextDirs,
  contextTextFilter,
} from './catsystem-cstx.mjs'
import { createOptionsReader } from './options-merge.mjs'
import { catSceneRecords } from '../catsystem2-assets.mjs'
import { executeCatScene } from '../catsystem2-script.mjs'
export const ADAPTER_ID = 'catsystem2::cst',
  DEFAULT_OPTIONS = {
    dir: 'arc',
    keySources: [],
    patches: null,
    encoding: 'shift_jis',
    maxCommands: 300000,
    maxVisits: 128,
    initialVariables: {},
    initialStrings: {},
    stage: [],
  }
const optionsOf = createOptionsReader(DEFAULT_OPTIONS)
export const sniff = (text) => /^\s*\{\s*"format"\s*:\s*"catsystem2-scene\/1"/.test(text),
  contextFiles = (o) => [(o?.dir || 'arc') + '/native.json']
export { contextDirs, contextTextFilter }
export function prepare(args) {
  const options = optionsOf(args.options),
    ctx = prepareCat({ ...args, options }),
    programs = ctx.programs || {},
    cache = new Map()
  if (ctx.family !== 'catsystem2') throw Error('Native CatSystem2 context missing; run gal-layout')
  ctx.options = options
  ctx.native = true
  ctx.sceneIds = new Set(ctx.scenes.filter((s) => !s.special).map((s) => s.id.toLowerCase()))
  ctx.hasProgram = (name) => Object.hasOwn(programs, name.replace(/\.cst$/i, '').toLowerCase())
  ctx.program = (name) => {
    const n = name.replace(/\.cst$/i, '').toLowerCase()
    if (!programs[n]) return null
    if (!cache.has(n)) {
      cache.set(n, catSceneRecords(Buffer.from(programs[n], 'base64'), n + '.cst', options.encoding))
      if (cache.size > 256) cache.delete(cache.keys().next().value)
    }
    return cache.get(n)
  }
  ctx.imageRecipe = (parts) => {
    if (parts.length === 1) return ctx.media[parts[0] + (/\.hg3$/i.test(parts[0]) ? '' : '.hg3')] || ''
    const base = parts[0],
      selectors = parts.slice(1)
    if (!/^[\w.-]+$/.test(base) || selectors.length > 32 || selectors.some((s) => !/^\w{1,16}$/.test(s)))
      return ''
    const components = selectors.flatMap((s, i) =>
      s === '0' ? [] : [base + '_' + '0'.repeat(i) + s + '.hg3'],
    )
    if (components.some((n) => !ctx.media[n])) return ''
    return options.dir + '/res/Composites/' + parts.join(',') + '.png'
  }
  return ctx
}
export function parse(text, ctx, meta = {}) {
  const entry = JSON.parse(text)
  if (entry.format !== 'catsystem2-scene/1') throw Error('Native CatSystem2 scene signature')
  const rows = executeCatScene(entry, ctx, { maxMessages: ctx.options.previewMessages || 0 }),
    result = renderCat(
      JSON.stringify({ format: 'catsystem-scene/1', id: entry.id, source: entry.source + '.cst', rows }),
      ctx,
      meta,
    )
  result.stats.native = { source: entry.source, records: rows.length, patches: ctx.patches || [] }
  return result
}
export function catalog(ctx) {
  const leaf = (s) => ({
      id: s.id,
      script: s.script,
      title: s.title || s.id,
      ...(s.thumbnail ? { thumb: s.thumbnail } : {}),
    }),
    special = ctx.scenes.filter((s) => s.special),
    groups = new Map()
  for (const s of special) {
    const group = s.character || '回想'
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(leaf(s))
  }
  return {
    title: 'CatSystem2',
    children: [
      {
        id: 'special',
        title: '特殊场景',
        children: [...groups].map(([title, children], i) => ({ id: 'character-' + i, title, children })),
      },
      { id: 'story', title: '剧情', children: ctx.scenes.filter((s) => !s.special && !s.internal).map(leaf) },
    ],
  }
}
export const catsystem2CstAdapter = {
  id: ADAPTER_ID,
  label: 'CatSystem2 原生 INT / CST / HG3 / E-mote',
  sniff,
  prepare,
  parse,
  catalog,
  contextFiles,
  contextDirs,
  contextTextFilter,
  sceneInPath: true,
  sceneThumbs: true,
}
