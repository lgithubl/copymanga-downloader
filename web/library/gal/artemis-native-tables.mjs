// Declarative native configuration only. Never evaluate the game's Lua.
import { LuaTable, parseLua } from './artemis-lua.mjs'
const list = (value) => (value instanceof LuaTable ? value.list : [])
const entries = (value) => (value instanceof LuaTable ? [...value.map, ...value.list.map((v, i) => [i + 1, v])] : [])
export function readArtemisNativeTables(text) {
  if (Buffer.byteLength(text) > 2 * 1024 * 1024) throw Error('Artemis native table exceeds 2 MiB')
  const root = parseLua(text, { longStrings: true }),
    csv = root.get('csv') || root,
    init = root.get('init')
  const scenes = csv.get('extra_scene'),
    music = csv.get('extra_bgm')
  if (!(scenes instanceof LuaTable)) throw Error('Artemis 原生回想表 extra_scene 缺失')
  const replay = entries(scenes).map(([id, row]) => {
    const [page, slot, script, label, thumb] = list(row)
    if (typeof script !== 'string' || typeof label !== 'string') throw Error(`Artemis 回想条目无效: ${id}`)
    return { id: String(id), page, slot, script, label, thumb: typeof thumb === 'string' ? thumb : '' }
  })
  const bgm = Object.fromEntries(
    entries(music).flatMap(([id, row]) => {
      const [, file, variants, first, repeat, fade] = list(row)
      const time = list(row?.get?.('time'))
      // extra/bgm.lua uses initial duration + repeated duration, not absolute seek points.
      const timing = {
        introMilliseconds: time[0] ?? first,
        loopMilliseconds: time[1] ?? repeat,
        fadeMilliseconds: time[2] ?? fade,
      }
      return typeof file === 'string' ? [[String(id), { file, variants, timing }]] : []
    }),
  )
  const scale = list(init?.get?.('game_scale'))
  return {
    format: 'artemis-native/1',
    replay,
    bgm,
    ...(scale.length >= 2 && scale.slice(0, 2).every((n) => Number.isFinite(n) && n > 0 && n <= 16384)
      ? { stage: scale.slice(0, 2) }
      : {}),
  }
}
export function artemisNativeMetadata(texts) {
  const json = Object.entries(texts || {}).find(([name]) =>
    /(?:^|\/)system\/table\/list_windows\.native\.json$/i.test(name),
  )
  if (json) {
    const value = JSON.parse(json[1])
    if (value.format !== 'artemis-native/1' || !Array.isArray(value.replay))
      throw Error('Artemis native metadata invalid')
    return value
  }
  const raw = Object.entries(texts || {}).find(([name]) => /(?:^|\/)system\/table\/list_windows\.tbl$/i.test(name))
  return raw ? readArtemisNativeTables(raw[1]) : null
}
export function artemisNativeCatalog(files, texts, metadata = artemisNativeMetadata(texts)) {
  if (!metadata) return null
  const scripts = files.filter((name) => /\.ast$/i.test(name)),
    stem = (name) =>
      name
        .replace(/\\/g, '/')
        .split('/')
        .at(-1)
        .replace(/\.ast$/i, '')
  const byName = new Map(scripts.map((name) => [stem(name).toLowerCase(), name]))
  const children = metadata.replay.map((row) => {
    let script = byName.get(row.script.toLowerCase()),
      label = row.label
    if (!script) throw Error(`Artemis 回想剧本缺失: ${row.id} → ${row.script}`)
    // Native replay wrappers set selback, then call the actual labelled scene.
    const source = texts?.[script]
    if (source && /\bselback\b/.test(source)) {
      const ast = parseLua(source, { longStrings: true }).get('ast')
      const blocks = [...(ast?.list || []), ...(ast?.map?.values() || [])]
      const calls = blocks
        .flatMap((block) => list(block))
        .filter(
          (c) =>
            c instanceof LuaTable &&
            c.list[0] === 'excall' &&
            typeof c.get('file') === 'string' &&
            (typeof c.get('label') === 'string' || c.get('file').includes('::')),
        )
      if (calls.length === 1) {
        const [file, embeddedLabel] = calls[0].get('file').split('::')
        const target = byName.get(file.toLowerCase())
        if (!target) throw Error(`Artemis 回想目标缺失: ${row.id} → ${calls[0].get('file')}`)
        script = target
        label = calls[0].get('label') || embeddedLabel
      }
    }
    return {
      id: row.id,
      title: stem(script),
      script: script + '::' + label,
      ...(row.thumb ? { thumb: `image/thumb/${row.thumb}.png` } : {}),
    }
  })
  return {
    children: [
      { id: 'special', title: '特殊场景', children },
      {
        id: 'story',
        title: '剧情',
        children: scripts
          .filter((name) => !/\/(?:brandlogo|gamestart|pack|scene\d+)\.ast$/i.test(name))
          .map((script) => ({ id: script, title: stem(script), script })),
      },
    ],
  }
}
