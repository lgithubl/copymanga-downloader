import {initialState,applyCommand} from '../../../static/gal-engine.js'
import {capturePresentation} from '../../../static/gal-entry-presentation.js'
import { wadvPresentationRows } from './wadv-flow.mjs'
import { wadvInteraction } from './wadv-interaction.mjs'
import { createOptionsReader } from './options-merge.mjs'
export const ADAPTER_ID = 'wadv::table',
  DEFAULT_OPTIONS = { dir: 'arc', maxRows: 20000 }
const optionsOf = createOptionsReader(DEFAULT_OPTIONS),
  lower = (v) => String(v || '').toLowerCase(),
  plain = (v) =>
    String(v || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"wadv-table\/1"/.test(String(t).slice(0, 128))
export const contextFiles = (o) => [(o?.dir || 'arc') + '/native.json'],
  contextDirs = (o) => [(o?.dir || 'arc') + '/res'],
  contextTextFilter = () => () => false
export function prepare({ texts = {}, options }) {
  const o = optionsOf(options),
    d = JSON.parse(texts[contextFiles(o)[0]] || 'null')
  if (d?.format !== 'wadv-context/1') throw Error('WAdvSystem context missing; run gal-layout')
  return { ...d, options: o, byId: Object.fromEntries(d.scenes.map((s) => [lower(s.id), s])) }
}
export function catalog(ctx) {
  const node = (s) => ({ id: s.script, script: s.script, title: s.id }),
    special = new Set(ctx.recall.map(lower))
  return {
    title: 'WAdvSystem',
    children: [
      {
        id: 'special',
        title: '特殊场景',
        children: ctx.recall
          .map((id) => ctx.byId[lower(id)])
          .filter(Boolean)
          .map(node),
      },
      {
        id: 'story',
        title: '剧情',
        children: ctx.scenes.filter((s) => !special.has(lower(s.id)) && s.kind !== 'interaction').map(node),
      },
      ...(ctx.scenes.some((s) => s.kind === 'interaction')
        ? [
            {
              id: 'interaction',
              title: '角色互动',
              children: ctx.scenes.filter((s) => s.kind === 'interaction').map(node),
            },
          ]
        : []),
    ],
  }
}
export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'wadv-table/1') throw Error('WAdvSystem table format invalid')
  if (d.kind === 'interaction') return wadvInteraction(d, ctx, meta, parseTable)
  return parseTable(d, ctx, meta)
}
export function parseTable(d, ctx, meta = {}) {
  const t = d.table,
    steps = [],
    stats = { messages: 0, voices: 0, raw: {}, unresolved: {}, warnings: [] },
    emit = (c) => commands.push(c),
    value = (k, i) => String(t[k]?.[i] || ''),
    warn = (i, field, v) => {
      const key = field + ':' + v
      stats.raw[key] = (stats.raw[key] || 0) + 1
      const w = { script: d.id, row: i + 1, field, value: v, step: steps.length }
      if (stats.warnings.length < 200) stats.warnings.push(w)
      emit({ op: 'raw', cmd: 'wadv:' + field, args: w })
    },
    imageSlots = new Map()
  let commands = []
  const media = (folder, v, i) => {
    const key = lower(folder + '/' + v),
      hit = ctx.media[key]
    if (!hit) {
      stats.unresolved[key] = (stats.unresolved[key] || 0) + 1
      warn(i, 'resource', key)
    }
    return hit || ''
  }
  const target = (v) => {
    const [id, label] = v.split(':'),
      s = ctx.byId[lower(id)]
    return s ? s.script + (label ? '::' + label : '') : ''
  }
  const jump = (v, i, when) => {
    const script = target(v)
    if (script) emit({ op: 'goto', script, node: 's:' + script.replace(ctx.options.dir + '/script/', ''), preservePresentation: true, ...(when ? { when } : {}) })
    else warn(i, 'jump', v)
    return !!script
  }
  const showActor = (v, face, index, i) => {
    const slot = 'wadv:actor:' + index,
      old = imageSlots.get(index),
      parts = v ? v.split(':') : [],
      prefabName = parts[0] || old?.name
    if (v === 'off') {
      emit({ op: 'spineOff', prefix: slot })
      imageSlots.delete(index)
      return
    }
    if (!prefabName) return
    const entries = ctx.prefabs[lower(prefabName)]?.[index - 1]
    if (!entries?.length) {
      warn(i, 'prefab', prefabName)
      return
    }
    const isNew = lower(old?.name) !== lower(prefabName)
    if (isNew) emit({ op: 'spineOff', prefix: slot })
    for (const [n, p] of entries.entries()) {
      const m = ctx.models[p.model],
        anim = face || old?.face || p.animation || m.animations[0]?.name
      if (anim && !m.animations.some((a) => a.name === anim)) {
        warn(i, 'animation', prefabName + ':' + anim)
        continue
      }
      emit({
        op: 'spine',
        slot: slot + ':' + n,
        kind: /^ev\d/i.test(prefabName) ? 'still' : 'actor',
        skel: m.skel,
        atlas: m.atlas,
        textureMap: m.textureMap,
        skin: p.skin || 'default',
        anim,
        loop: true,
        speed: p.timeScale,
        nativePlace: true,
        stage: p.stage,
        place: p.place,
        order: index,
      })
    }
    imageSlots.set(index, { name: prefabName, face: face || old?.face || '', touch: parts[1] || old?.touch })
  }
  const labels = new Map((t.f_label || []).map((s, i) => [s, i]).filter(([s]) => s)),
    start = /^row-\d+$/.test(meta.scene || '')
      ? Number(meta.scene.slice(4))
      : meta.scene && meta.scene !== 'cover'
        ? labels.get(meta.scene)
        : 0
  if (start === undefined || start < 0 || start > t.message.length)
    throw Error('WAdvSystem label missing: ' + meta.scene)
  const reachable = wadvPresentationRows(d, ctx, start)
  const prefix = reachable || Array.from({length:start},(_,i)=>i)
  if (reachable === null) warn(start, 'entry-path', 'No reachable native predecessor; linear presentation fallback')
  const rows = [...prefix,...Array.from({length:Math.max(0,Math.min(t.message.length,ctx.options.maxRows)-start)},(_,i)=>start+i)]
  for (const [at,i] of rows.entries()) {
    // Earlier branches are silent; never inherit an unreachable branch's fade.
    const before = at < prefix.length
    if (at === prefix.length) {
      const presentation=initialState()
      for(const command of commands)applyCommand(presentation,command)
      commands=[...commands.filter(c=>c.op==='raw'),{op:'entryPresentation',state:capturePresentation(presentation)}]
    }
    const bg = value('f_bg', i)
    if (bg) {
      if (bg === 'off') {
        emit({ op: 'bgoff' })
      } else if (['black', 'white'].includes(bg)) {
        emit({ op: 'bg', color: bg === 'white' ? [255, 255, 255] : [0, 0, 0] })
      } else {
        const src = media('bg', bg, i)
        if (src) emit({ op: 'bg', src, cg: /^ev/i.test(bg) })
      }
    }
    for (let n = 1; n <= 3; n++) {
      const s = n === 1 ? '' : String(n),
        v = value('f_bustup' + s, i),
        face = value('f_bustup_face' + s, i)
      const effect = value('f_bustup_effect' + s, i)
      if (effect === 'off') showActor('off', '', n, i)
      else if (v || face) showActor(v, face, n, i)
    }
    if (bg && bg !== 'off') {
      const effect = value('f_bg_effect', i)
      if (['', 'now', 'feed_in', 'white_in'].includes(effect))
        emit({ op: 'fade', to: 'clear', seconds: effect === 'now' ? 0 : 0.3 })
      else warn(i, 'f_bg_effect', effect)
    }
    const movie = value('f_movie', i)
    if (movie === 'off') emit({ op: 'movieOff' })
    else if (movie) {
      const src = media('movie', movie, i)
      if (src) emit({ op: 'movie', srcs: [src], loop: true })
    }
    if (!before) {
      const bgm = value('f_bgm', i)
      if (bgm === 'stop' || bgm === 'off') emit({ op: 'bgmStop' })
      else if (bgm) {
        const src = media('bgm', bgm, i)
        if (src) emit({ op: 'bgm', src })
      }
      for (let n = 1; n <= 3; n++) {
        const s = n === 1 ? '' : String(n),
          se = value('f_se' + s, i)
        if (!se) continue
        const effect = value('f_se_effect' + s, i)
        if (se === 'stop' || se === 'off') emit({ op: 'bgseStop', slot: 'wadv:se' + n })
        else {
          const src = media('se', se, i)
          if (src) emit({ op: effect === 'loop' ? 'bgse' : 'se', slot: 'wadv:se' + n, src })
        }
      }
      const voice = value('f_voice', i)
      if (voice && voice !== 'stop' && voice !== 'off') {
        const src = media('voice', voice, i)
        if (src) {
          emit({ op: 'voice', src })
          stats.voices++
        }
      } else if (voice) emit({ op: 'voiceStop' })
      const effect = value('f_effect', i)
      if (effect === 'flash' || effect === 'flash2')
        emit({ op: 'flash', color: [255, 255, 255], count: effect === 'flash2' ? 2 : 1, seconds: 0.15 })
      else if (effect === 'shake') emit({ op: 'shake', axis: 'overall', strength: 4, seconds: 0.3 })
      else if (effect) warn(i, 'effect', effect)
      for (const field of ['f_extra', 'b_extra']) {
        const v = value(field, i)
        if (v === 'extraButton off' || v === 'extraButton nonactive')
          emit({ op: 'set', var: 'wadv:finish-enabled', value: 0 })
        else if (v === 'extraTitle') emit({ op: 'label', name: '结束' })
        else if (v.startsWith('extraButton active'))
          emit({ op: 'set', var: 'wadv:finish-enabled', value: v.split(':').slice(1).join(':') || 1 })
        else if (v.startsWith('extraJump2:')) warn(i, field + ' (native save/recall flags not imported)', v)
        else if (v) warn(i, field, v)
      }
    }
    const body = value('message', i),
      choices = [1, 2, 3]
        .map((n) => ({ text: value('select_message' + n, i), target: value('select_destination' + n, i) }))
        .filter((o) => o.text)
    if ((body || choices.length) && !before) {
      emit({ op: 'speaker', segments: [{ text: plain(value('name_text', i)) }] })
      emit({ op: 'text', segments: [{ text: plain(body) }] })
      stats.messages++
      if (choices.length) {
        const variable = 'wadv-choice:' + i
        emit({
          op: 'choice',
          autoSingle: true,
          id: variable,
          var: variable,
          options: choices.map((o, n) => ({ value: n + 1, segments: [{ text: plain(o.text) }] })),
        })
        choices.forEach((o, n) => jump(o.target, i, [{ var: variable, op: '==', value: n + 1 }]))
      }
      steps.push({ index: steps.length, sourceRow: i + 1, commands })
      commands = []
    }
    if (!before && !meta.noInteraction && meta.stopRow === undefined)
      for (let slot = 1; slot <= 3; slot++) {
        const entry = ctx.scenes.find(
          (s) => s.kind === 'interaction' && s.sourceId === d.id && s.row === i && s.slot === slot,
        )
        if (entry) {
          if (commands.length) {
            steps.push({ index: steps.length, sourceRow: i + 1, commands })
            commands = []
          }
          if (meta.config?.player?.interactionMode === 'choices') {
            const inline = wadvInteraction(entry, ctx, { ...meta, inlineCall: true }, parseTable)
            for (const step of inline.steps) steps.push({ ...step, index: steps.length, sourceRow: i + 1 })
          } else steps.push({
            index: steps.length,
            sourceRow: i + 1,
            commands: [{ op: 'interaction', node: 's:' + entry.script.replace(ctx.options.dir + '/script/', '') }],
          })
        }
      }
    for (let n = 1; n <= 3; n++) {
      const v = value('b_bustup_effect' + (n === 1 ? '' : n), i)
      if (['off', 'left_out', 'right_out'].includes(v)) showActor('off', '', n, i)
      else if (v) warn(i, 'b_bustup_effect' + n, v)
    }
    const bgEnd = value('b_bg_effect', i)
    if (bgEnd === 'off') emit({ op: 'bgoff' })
    else if (bgEnd === 'feed_out' || bgEnd === 'white_out')
      emit({ op: 'fade', to: bgEnd === 'white_out' ? 'white' : 'black', seconds: 0.3 })
    else if (bgEnd) warn(i, 'b_bg_effect', bgEnd)
    const next = value('next_scene', i)
    if (next && !before) {
      jump(next, i)
      if (commands.length) {
        steps.push({ index: steps.length, sourceRow: i + 1, commands })
        commands = []
      }
      break
    }
    if (meta.stopRow !== undefined && i >= meta.stopRow) break
  }
  if (commands.length) steps.push({ index: steps.length, commands })
  if (!steps.length) steps.push({ index: 0, commands: [] })
  return { steps, stats }
}
export const wadvTableAdapter = {
  id: ADAPTER_ID,
  label: 'WAdvSystem Unity 剧情 / Spine',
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
