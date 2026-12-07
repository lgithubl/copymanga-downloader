import { createOptionsReader } from './options-merge.mjs'
import { contextFiles, contextDirs, contextTextFilter, scriptBuilder } from './jitaku-common.mjs'
import { musicaRun, musicaClean } from '../musica-script.mjs'
export const ADAPTER_ID = 'musica::sc'
export const DEFAULT_OPTIONS = {
  dir: 'arc',
  encoding: 'shift_jis',
  stage: [1280, 720],
  profile: null,
  maxCommands: 200000,
  maxVisits: 32,
  maxBranches: 32,
  maxWait: 3,
  fade: 0.2,
  initialVariables: {},
  followChain: true,
  animation: true,
}
const optionsOf = createOptionsReader(DEFAULT_OPTIONS)
export { contextFiles, contextDirs, contextTextFilter }
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"musica-scene\/1"/.test(t)
export function prepare({ texts = {}, options = {} }) {
  const o = optionsOf(options),
    ctx = JSON.parse(texts[contextFiles(o)[0]] || 'null')
  if (ctx?.format !== 'musica-context/1') throw Error('Musica context missing; run gal-layout')
  return { ...ctx, options: o }
}
export const musicaRecipe = (layers) => Buffer.from(JSON.stringify(layers)).toString('hex')
export function catalog(ctx) {
  const leaf = (s) => ({
      id: s.id,
      title: s.title || s.id,
      script: s.script,
      ...(s.thumbnail ? { thumb: s.thumbnail } : {}),
    }),
    groups = new Map()
  for (const s of ctx.scenes.filter((s) => s.special)) {
    const group = s.group || '回想'
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(leaf(s))
  }
  return {
    children: [
      {
        id: 'special',
        title: '特殊场景',
        children: [...groups].map(([title, children], i) => ({
          id: 'character-' + i,
          title,
          children,
          thumb: children.find((c) => c.thumb)?.thumb || '',
          thumbs: [...new Set(children.map((c) => c.thumb).filter(Boolean))].slice(0, 6),
        })),
      },
      { id: 'story', title: '剧情', children: ctx.scenes.filter((s) => !s.special).map(leaf) },
    ],
  }
}
export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'musica-scene/1') throw Error('Musica scene format')
  const b = scriptBuilder(d, ctx),
    o = ctx.options,
    stage = o.stage,
    forks = [],
    conditions = [],
    selected = meta._choices || []
  let fade = o.fade,
    cut = 0,
    source = { source: d.source, line: 1 },
    lastStage = '',
    movie = false,
    scatter = false,
    total = meta._budget || { commands: 0 }
  const raw = (cmd, r) => {
    source = r
    b.stats.raw[cmd] = (b.stats.raw[cmd] || 0) + 1
    b.emit({
      op: 'raw',
      cmd: 'musica:' + cmd,
      args: { script: r.source, line: r.line, detail: r.detail || '', step: b.steps.length },
    })
    b.stats.partial = true
  }
  const find = (role, name, r) => {
    name = musicaClean(name).replace(/\[.*$/, '')
    const key = (role + '/' + name).replaceAll('\\', '/').toLowerCase(),
      hit = ctx.media[key] || ctx.media[key + '.ogg']
    if (!hit && name && name !== '*') raw('resource:' + key, r)
    return hit || ''
  }
  const executed = musicaRun(
    d,
    { ...ctx, options: { ...o, maxCommands: Math.max(1, o.maxCommands - total.commands) } },
    meta,
    {
      raw,
      message(v) {
        source = v.source
        const voice = v.voice ? find('voice', v.voice, source) : ''
        b.text(v.text, v.speaker, voice, source.line)
      },
      transition(a, r) {
        if (a[0] !== '0') raw('transition-mode:' + a[0], r)
        fade = a[0] === '0' && Number(a[2]) > 0 ? Math.min(3, 25.6 / Number(a[2])) : o.fade
      },
      panel(n) {
        b.emit({ op: 'ui', visible: n !== 0 })
      },
      stage(layers, r) {
        source = r
        const videos = layers
            .filter((l) => l.movie)
            .map((l) => ({ ...l, src: find('mov', l.movie, r) }))
            .filter((l) => l.src),
          valid = []
        for (const original of layers) {
          if (original.movie) continue
          const l = { ...original, name: original.name.replaceAll('\\', '/') }
          if (!l.name || l.name === '*') continue
          let key = (l.role + '/' + l.name).replaceAll('\\', '/').toLowerCase()
          if (!ctx.media[key] && l.role === 'st' && ctx.media['bg/' + l.name.toLowerCase()])
            key = 'bg/' + l.name.toLowerCase()
          if (!ctx.media[key]) {
            raw('resource:' + key, r)
            continue
          }
          valid.push({ ...l, role: key.split('/')[0], name: key.slice(key.indexOf('/') + 1) })
        }
        const staticLayers = videos.length ? valid.filter((l) => l.type !== 'character') : valid
        const animated = o.animation
            ? staticLayers.map((l) => ctx.animations?.[l.role + '/' + l.name]).filter(Boolean)
            : [],
          gcd = (a, b) => (b ? gcd(b, a % b) : a),
          frames = animated.reduce((n, a) => Math.min(512, (n * a.count) / gcd(n, a.count)), 1),
          makeSrc = (frame) =>
            o.dir +
            '/res/Stages/' +
            musicaRecipe({
              stage,
              layers: staticLayers,
              animation: o.animation,
              ...(animated.length ? { frame, frames } : {}),
            }) +
            '.webp',
          src = makeSrc(0)
        const stageKey = src + '|' + JSON.stringify(videos)
        if (stageKey === lastStage) return
        lastStage = stageKey
        if (movie) {
          b.emit({ op: 'movieOff' })
          movie = false
        }
        if (scatter) b.emit({ op: 'overlayOff', prefix: 'musica:char:' })
        scatter = videos.length > 0
        b.emit({
          op: 'overlay',
          slot: 'musica:stage',
          src,
          stage,
          anchor: [0, 0],
          x: -stage[0] / 2,
          y: -stage[1] / 2,
          fit: 'none',
          under: true,
          z: 0,
          kind: valid.some((l) => /(?:^|[\\/])evh?\d|^ev\d/i.test(l.name)) ? 'cg' : 'bg',
          fade,
          crossfade: true,
          ...(animated.length
            ? {
                animation: {
                  key: src,
                  loop: true,
                  frames: Array.from({ length: frames }, (_, i) => ({ src: makeSrc(i), seconds: 2 / frames })),
                },
              }
            : {}),
          _musicaNonempty: valid.some((l) => !/(?:^|\/)(?:black|white)\.png$/i.test(l.name)),
        })
        b.stats.images++
        if (videos.length) {
          for (const layer of [...valid.filter((l) => l.type === 'character'), ...videos].sort(
            (a, b) => (a.z || 0) - (b.z || 0),
          )) {
            const video = videos.find((v) => v.id === layer.id),
              src = video?.src || find(layer.role, layer.name, r)
            if (!src) continue
            b.emit({
              op: 'overlay',
              slot: 'musica:char:' + layer.id,
              src,
              stage,
              anchor: [0.5, 1],
              x: layer.x - stage[0] / 2,
              y: stage[1] / 2 - layer.y,
              fit: 'none',
              under: true,
              z: 1 + (Number(layer.z) || 0) / 10000000,
              alpha: layer.alpha ?? 1,
              fade,
              crossfade: !video,
              ...(video ? { video: true, loop: true } : {}),
            })
          }
        }
      },
      audio(cmd, a, r) {
        const role = cmd.startsWith('playbgm') ? 'bgm' : cmd.startsWith('playse') ? 'se' : 'voice',
          stop = a[0] === '*',
          src = stop ? '' : find(role, a[0], r)
        if (stop) {
          b.emit({
            op: role === 'bgm' ? 'bgmStop' : role === 'voice' ? 'voiceStop' : 'bgvoiceOff',
            ...(role === 'se' ? { slot: cmd } : {}),
          })
          return
        }
        if (src)
          b.emit({
            op: role === 'se' ? 'bgvoice' : role,
            src,
            loop: role === 'bgm' || /^(t|true|1)$/i.test(a[1] || ''),
            slot: cmd,
            volume: Math.max(0, Math.min(1, Number((a[0].match(/\[(\d+)/) || [])[1] ?? 100) / 100)),
          })
      },
      movie(name, loop, r) {
        if (name === '*') {
          b.emit({ op: 'movieOff' })
          movie = false
          return
        }
        const src = find('mov', name, r)
        if (src) {
          b.emit({ op: 'movie', srcs: [src], loop, stage })
          if (!loop) b.flush(r.line)
          movie = true
        }
      },
      wait(seconds) {
        if (seconds) b.emit({ op: 'wait', seconds })
      },
      shake(a, r) {
        raw('shakeScreen', { ...r, detail: a.join(' ') })
      },
      choice(items, level, r) {
        const id = 'musica:' + d.id + ':' + level,
          chosen = Number(selected[level] ?? 0)
        if (items.length > 1) {
          b.emit({
            op: 'choice',
            id,
            var: id,
            options: items.map((v, i) => ({ value: i, segments: [{ text: v.text }] })),
          })
          b.flush(r.line)
        }
        if (level === meta._cutDepth) cut = b.steps.length
        if (items.length > 1) {
          if (selected[level] === undefined)
            for (let i = 1; i < items.length; i++)
              forks.push({ path: [...Array.from({ length: level }, (_, i) => selected[i] ?? 0), i], depth: level })
          conditions.push({ var: id, op: '==', value: chosen })
          b.setWhen(conditions)
        }
        return chosen
      },
    },
  )
  total.commands += executed.commands
  const result = b.result()
  if (meta._internal) {
    result.steps = result.steps.slice(cut)
    result._forks = forks
    return result
  }
  const pending = [...forks],
    seen = new Set()
  let branches = 0
  while (pending.length && branches++ < o.maxBranches && total.commands < o.maxCommands) {
    const f = pending.shift(),
      key = f.path.join(',')
    if (seen.has(key)) continue
    seen.add(key)
    const branch = parse(text, ctx, { ...meta, _internal: true, _budget: total, _choices: f.path, _cutDepth: f.depth })
    result.steps.push(...branch.steps)
    pending.push(...branch._forks)
    for (const [k, v] of Object.entries(branch.stats.raw)) result.stats.raw[k] = (result.stats.raw[k] || 0) + v
    if (branch.stats.partial) result.stats.partial = true
  }
  if (pending.length) {
    result.stats.partial = true
    result.stats.warnings.push('Musica branch budget reached')
  }
  result.steps.forEach((s, i) => (s.index = i))
  return result
}
export const musicaScAdapter = {
  id: ADAPTER_ID,
  label: 'Musica 原生 PAZ / SC（复杂特效保留诊断）',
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
