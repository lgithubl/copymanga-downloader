import { systemcAudioIndex, systemcVoice } from '../systemc-audio.mjs'
import { createOptionsReader } from './options-merge.mjs'
export const ADAPTER_ID = 'systemc::act',
  DEFAULT_OPTIONS = { dir: 'arc', maxRows: 100000, stage: [1280, 720] }
const optionsOf = createOptionsReader(DEFAULT_OPTIONS),
  norm = (s) => String(s || '').normalize('NFKC'),
  segments = (text) => [{ text }]
export const sniff = (text) => /^\s*\{\s*"format"\s*:\s*"systemc-act\/1"/.test(text),
  contextFiles = (o) => [(o?.dir || 'arc') + '/native.json'],
  contextDirs = (o) => [(o?.dir || 'arc') + '/res'],
  contextTextFilter = () => () => false
export function prepare({ texts = {}, options }) {
  const o = optionsOf(options),
    d = JSON.parse(texts[contextFiles(o)[0]] || 'null')
  if (d?.format !== 'systemc-context/1') throw Error('SystemC context missing; run gal-layout')
  return { ...d, options: o, audioIndex: systemcAudioIndex(d.media, d.cvdiv), byId: Object.fromEntries(d.scenes.map((s) => [s.id, s])) }
}
export function catalog(ctx) {
  const recall = ctx.scenes.filter((s) => /^W\d{4}_\d{3}$/i.test(s.id) && Number(s.id.slice(1, 5)) >= 1000),
    special = new Set(recall.map((s) => s.next)),
    node = (s) => ({
      id: s.script,
      script: s.script,
      title: s.title && s.title !== s.id ? s.id + ' · ' + s.title : s.id,
    }),
    artGroups = new Map()
  let group = ''
  for (const line of (ctx.cgDefinitions || '').split(/\r?\n/)) {
    if (line.trim().startsWith('//')) group = line.trim().slice(2).trim()
    const m = /^(HG[^,.]+)\.png,/i.exec(line.trim())
    if (group && m) artGroups.set(m[1].slice(0, 6), group)
  }
  const groups = new Map()
  for (const s of recall) {
    const target = ctx.byId[s.next],
      art = (ctx.sceneArt?.[s.next] || []).find((a) => artGroups.has(a.slice(0, 6))),
      title = art ? artGroups.get(art.slice(0, 6)) : '其他'
    if (!groups.has(title)) groups.set(title, [])
    groups.get(title).push(target ? { ...node(target), id: s.id } : node(s))
  }
  return {
    title: 'SystemC',
    children: [
      {
        id: 'special',
        title: '特殊场景',
        children: [...groups].map(([title, children]) => ({ id: 'character:' + title, title, children })),
      },
      {
        id: 'story',
        title: '剧情',
        children: ctx.scenes.filter((s) => !/^W/.test(s.id) && !special.has(s.id)).map(node),
      },
    ],
  }
}
export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'systemc-act/1') throw Error('SystemC script format')
  const steps = [],
    stats = { messages: 0, voices: 0, raw: {}, unresolved: {}, warnings: [] },
    flags = {},
    actors = new Map(),
    stage = ctx.options.stage
  let commands = [],
    paragraph = [],
    speaker = '',
    voice = '',
    line = d.sourceLine,
    serial = 0
  const emit = (c) => commands.push(c),
    raw = (cmd, at = line) => {
      stats.raw[cmd] = (stats.raw[cmd] || 0) + 1
      emit({ op: 'raw', cmd: 'systemc:' + cmd, args: { script: d.source, line: at, scene: d.id, step: steps.length } })
    },
    resource = (name) => {
      const src = ctx.media[name.toLowerCase()]
      if (!src) stats.unresolved[name] = (stats.unresolved[name] || 0) + 1
      return src || ''
    },
    flush = () => {
      if (!paragraph.length) return
      if (voice) {
        emit({ op: 'voice', src: voice })
        stats.voices++
      }
      emit({ op: 'speaker', segments: segments(speaker) })
      emit({ op: 'text', segments: segments(paragraph.join('\n')) })
      steps.push({ index: steps.length, sourceLine: line, commands })
      commands = []
      paragraph = []
      speaker = ''
      voice = ''
      stats.messages++
    },
    go = (id, when) => {
      const s = ctx.byId[id]
      if (s) emit({ op: 'goto', script: s.script, ...(when ? { when } : {}) })
      else raw('destination-missing:' + id)
    },
    position = (n) =>
      n >= 900
        ? [Number(flags[n] ?? stage[0] / 2), Number(flags[n + 1] ?? stage[1])]
        : [
            [stage[0] / 4, stage[1]],
            [stage[0] / 2, stage[1]],
            [(stage[0] * 3) / 4, stage[1]],
          ][n] || [stage[0] / 2, stage[1]],
    actor = (name, slot = '1') => {
      const src = resource(name + '.png')
      if (!src) {
        raw('image-missing:' + name)
        return
      }
      const xy = position(Number(slot))
      actors.set(slot, name)
      emit({
        op: 'stand',
        slot: 'systemc:' + slot,
        stage,
        parts: [{ src, x: xy[0] - stage[0] / 2, y: xy[1] - stage[1], scale: 1 }],
      })
    },
    bg = (name) => {
      if (name === 'BG99999' || name === 'BG99998') {
        emit({ op: 'bg', color: name === 'BG99999' ? [255, 255, 255] : [0, 0, 0] })
        emit({ op: 'fade', to: 'clear', seconds: 0.3 })
        return
      }
      const src = resource(name + '.png')
      if (src) emit({ op: 'bg', src, cg: /^(?:HG|EV)/i.test(name) })
      else raw('background-missing:' + name)
      emit({ op: 'fade', to: 'clear', seconds: 0.3 })
    }
  if (d.kind === 'choice') {
    const parts = d.next.split('_'),
      count = Number(parts[0]),
      lines = d.lines.filter((r) => r.text && !r.text.startsWith('EF_'))
    if (!Number.isInteger(count) || count < 1 || count > 10 || parts.length !== count + 1 || lines.length < count)
      throw Error('SystemC choice definition invalid: ' + d.id)
    const variable = 'systemc-choice:' + d.id
    emit({ op: 'speaker', segments: [] })
    emit({
      op: 'text',
      segments: segments(
        lines
          .slice(0, -count)
          .map((r) => r.text)
          .join('\n'),
      ),
    })
    emit({
      op: 'choice',
      id: variable,
      var: variable,
      options: lines.slice(-count).map((r, i) => ({ value: i, segments: segments(r.text) })),
    })
    for (let i = 0; i < count; i++)
      go(d.id.split('_')[0] + '_' + parts[i + 1].padStart(3, '0'), [{ var: variable, op: '===', value: i }])
    return { steps: [{ index: 0, commands }], stats }
  }
  if (d.lines.length > ctx.options.maxRows) throw Error('SystemC source row limit')
  for (const row of d.lines) {
    line = row.line
    const s = row.text
    if (!s) {
      flush()
      continue
    }
    const name = /^(.+?)[ \u3000]+[（(]([０-９\d]+)[)）](?:[ \u3000]+(.+))?$/.exec(s)
    if (name) {
      flush()
      speaker = name[1]
      const requestedSpeaker = name[3] || speaker, result = systemcVoice(ctx, requestedSpeaker, norm(name[2]))
      if (result.status === 'found') voice = result.src
      else if (result.status !== 'silent') {
        const key = 'voice-' + result.status + ':' + requestedSpeaker + ':' + norm(name[2])
        stats.unresolved[key] = (stats.unresolved[key] || 0) + 1
        stats.warnings.push({ script: d.source, scene: d.id, line, step: steps.length, field: 'voice', status: result.status, speaker: requestedSpeaker, id: norm(name[2]), candidates: result.candidates || [] })
        raw(key)
      }
      continue
    }
    if (!/^(?:EF|CG|DG|FCG|KM|BGCV|BG|SE|FC|MV|LB)_/.test(s)) {
      paragraph.push(s)
      continue
    }
    flush()
    const p = s.split('_'),
      op = p[0]
    if (op === 'CG') {
      if (/^(?:BG|HG|EV)/i.test(p[1])) bg(p[1])
      else actor(p[1], p[2] || '1')
    } else if (op === 'DG') {
      for (const [slot, id] of actors)
        if (id === p[1] && (p[2] === undefined || p[2] === slot)) {
          actors.delete(slot)
          emit({ op: 'standOff', slot: 'systemc:' + slot })
        }
    } else if (op === 'FCG') {
      if (p[1] === 'OFF') emit({ op: 'overlayOff', slot: 'systemc:textbox-face' })
      else raw('native-textbox-portrait')
    } else if (op === 'KM') {
      const name = actors.get(p[1])
      if (name) {
        emit({ op: 'standOff', slot: 'systemc:' + p[1] })
        actors.delete(p[1])
        actor(name, p[2])
      } else raw(s)
    } else if (op === 'BG') {
      if (p[2] === 'FOUT') emit({ op: 'bgmStop' })
      else {
        const src = resource('bgm/' + p[1] + '.ogg')
        if (src) emit({ op: 'bgm', src })
      }
    } else if (op === 'SE' || op === 'BGCV') {
      const folder = op === 'SE' ? 'se' : 'bgcv',
        name = p[1]
      if (['OFF', 'FOUT'].includes(name) || p[2] === 'FOUT') emit({ op: 'bgvoiceOff', slot: 'systemc:' + folder })
      else {
        const src = resource(folder + '/' + name + '.ogg')
        if (src) emit({ op: op === 'SE' ? 'se' : 'bgvoice', slot: 'systemc:' + folder, src })
      }
    } else if (op === 'MV') {
      const src = resource('movie/' + p[1])
      if (src) emit({ op: 'movie', srcs: [src], loop: false })
      else raw('movie-missing:' + s)
    } else if (op === 'LB') emit({ op: 'label', name: p[1] })
    else if (op === 'EF') {
      if (p[1] === 'FLAG') flags[Number(p[2])] = Number(p[3])
      else if (/^B\d+$/.test(p[1]) && p[2]) bg(p[2])
      else if (p[1] === 'C0030') {
        emit({ op: 'standOff' })
        actors.clear()
      } else if (p[1] === 'C0031') emit({ op: 'voiceStop' })
      else if (p[1] === 'C0060' || p[1] === 'C0061') emit({ op: 'ui', visible: p[1] === 'C0061' })
      else if (p[1] === 'WAIT') emit({ op: 'wait', seconds: Math.min(10, Math.abs(Number(p[2])) / 1000) })
      else if (p[1] === 'WOUT' || p[1] === 'FOUT' || p[1] === 'BLACK')
        emit({ op: 'fade', to: p[1] === 'WOUT' ? 'white' : 'black', seconds: p[1] === 'BLACK' ? 0 : 0.3 })
      else if (p[1] === 'C0091') break
      else if (['NOP', 'C0074', 'C0090', 'C0065', 'C0011'].includes(p[1])) {
      } else if (p[1] === 'A0001') emit({ op: 'flash', color: [255, 255, 255], seconds: 0.2 })
      else raw(s)
    } else raw(s)
  }
  flush()
  if (d.next && d.kind !== 'choice') go(d.next)
  if (commands.length) steps.push({ index: steps.length, commands })
  if (!steps.length) steps.push({ index: 0, commands: [] })
  return { steps, stats }
}
export const systemcActAdapter = {
  id: ADAPTER_ID,
  label: 'SystemC ACT / FPK',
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
