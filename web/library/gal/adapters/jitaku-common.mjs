export const contextFiles = (o) => [(o?.dir || 'arc') + '/native.json']
export const contextDirs = (o) => [(o?.dir || 'arc') + '/res']
export const contextTextFilter = () => () => false
export function prepareContext({ texts = {}, options = {} }, defaults, family) {
  const opts = { ...defaults, ...options },
    data = JSON.parse(texts[contextFiles(opts)[0]] || 'null')
  if (data?.format !== 'jitaku-context/1' || data.family !== family)
    throw Error(family + ' context missing; run gal-layout')
  return { ...data, opts }
}
export function catalog(ctx) {
  const groups = new Map(),
    find = (name) =>
      ctx.media?.[String(name).toLowerCase()] ||
      Object.entries(ctx.media || {}).find(([key]) => key === String(name).toLowerCase() + '.png')?.[1] ||
      ''
  for (const scene of ctx.special || []) {
    const group = scene.group || '其他'
    if (!groups.has(group)) groups.set(group, [])
    groups
      .get(group)
      .push({
        id: scene.id,
        title: scene.title,
        script: scene.script,
        ...(scene.thumbnail && find(scene.thumbnail) ? { thumb: find(scene.thumbnail) } : {}),
      })
  }
  return {
    children: [
      {
        id: 'special',
        title: '特殊场景',
        children: [...groups].map(([title, children]) => ({ id: 'character:' + title, title, children })),
      },
      { id: 'story', title: '剧情', children: ctx.scenes.map((s) => ({ id: s.id, title: s.title, script: s.script })) },
    ],
  }
}
export function scriptBuilder(data, ctx) {
  const steps = [],
    stats = { messages: 0, voices: 0, images: 0, raw: {}, unresolved: {}, warnings: [...(ctx.warnings || [])] }
  let commands = [],
    conditions = []
  const emit = (command) =>
      commands.push(conditions.length ? { ...command, when: [...conditions, ...(command.when || [])] } : command),
    flush = (line = 0) => {
      if (commands.length) {
        steps.push({ index: steps.length, sourceLine: line, commands })
        commands = []
      }
    },
    raw = (command, line) => {
      stats.raw[command] = (stats.raw[command] || 0) + 1
      emit({ op: 'raw', cmd: command, args: { script: data.source, line, step: steps.length } })
    },
    missing = (name, line) => {
      stats.unresolved[name] = (stats.unresolved[name] || 0) + 1
      raw('resource:' + name, line)
    },
    find = (name, exts = []) => {
      if (!name) return ''
      const key = String(name).replaceAll('\\', '/').toLowerCase()
      for (const n of [key, ...exts.map((e) => key + '.' + e)]) if (ctx.media[n]) return ctx.media[n]
      return ''
    }
  return {
    steps,
    stats,
    emit,
    flush,
    setWhen: (value) => {
      conditions = value || []
    },
    raw,
    missing,
    find,
    text(s, speaker = '', voice = '', line = 0) {
      if (voice) {
        emit({ op: 'voice', src: voice })
        stats.voices++
      } else emit({ op: 'voiceStop' })
      emit({ op: 'speaker', segments: speaker ? [{ text: speaker }] : [] })
      emit({ op: 'text', segments: [{ text: s }] })
      stats.messages++
      flush(line)
    },
    result() {
      flush()
      return { steps, stats }
    },
  }
}
