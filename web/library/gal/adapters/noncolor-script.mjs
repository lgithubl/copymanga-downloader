import { createOptionsReader } from './options-merge.mjs'
import {
  contextFiles,
  contextDirs,
  contextTextFilter,
  prepareContext,
  catalog,
  scriptBuilder,
} from './jitaku-common.mjs'
export const ADAPTER_ID = 'noncolor::script'
export const DEFAULT_OPTIONS = { dir: 'arc', archiveTitle: '', stage: [1920, 1080], maxWait: 5 }
const optionsOf = createOptionsReader(DEFAULT_OPTIONS)
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"noncolor-script\/1"/.test(String(t))
export const prepare = (args) => prepareContext(args, DEFAULT_OPTIONS, 'noncolor')
export { contextFiles, contextDirs, contextTextFilter, catalog }
export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'noncolor-script/1') throw Error('NonColor script format')
  const b = scriptBuilder(d, ctx),
    { emit, raw, find, missing } = b,
    o = optionsOf(ctx.opts),
    stage = ctx.stage || o.stage,
    actors = new Map(),
    lines = d.text.split(/\r?\n/)
  let selected = !meta.scene,
    lastSpeaker = '',
    line = 0,
    branch = false
  const branches = new Map()
  const image = (name, bg = true) => {
    const src = find(name)
    if (!src) {
      missing(name, line)
      return
    }
    emit({ op: 'movieOff' })
    emit(bg ? { op: 'bg', src, fade: 0.25 } : { op: 'overlay', slot: 'noncolor:cg', src, fit: 'contain', stage, fade: 0.25, crossfade: true })
    emit({ op: 'fade', to: 'clear', seconds: 0.2 })
    b.stats.images++
  }
  for (const original of lines) {
    line++
    const s = original.trim()
    if (!s || s.startsWith(';')) continue
    if (s.startsWith('*')) {
      if (!selected && s.slice(1) === meta.scene) selected = true
      if (branches.has(s.slice(1))) {
        b.setWhen(branches.get(s.slice(1)))
        branch = true
      }
      continue
    }
    if (!selected) continue
    if (/^goto\s+\*/.test(s)) {
      const target = s.replace(/^goto\s+\*/, ''),
        owner = ctx.scenes.find((s) => s.labels.includes(target))
      if (owner) {
        if (meta.scene && owner.id !== d.id) break
        emit({ op: 'goto', script: owner.script + (owner.id === target ? '' : '::' + target) })
        b.flush(line)
        if (!branch) break
      } else raw('goto:' + target, line)
      continue
    }
    const m = /^([A-Z][A-Z0-9_.]*)\s*(.*)$/.exec(s)
    if (!m) {
      const voice = /^【([^】,]+)(?:,([A-Za-z0-9_]+))?】(.*)$/.exec(s)
      if (voice) {
        lastSpeaker = voice[1]
        const src = voice[2] ? find('vo/' + voice[2].slice(1, 4) + '/' + voice[2] + '.ogg') : ''
        if (voice[2] && !src) missing('voice:' + voice[2], line)
        b.text(voice[3], lastSpeaker, src, line)
      } else if (!/^(?:return|goto|gosub|cal|int|string|if|else|end|defsub)\b/i.test(s)) b.text(s, '', '', line)
      else raw(s.split(/\s/)[0], line)
      continue
    }
    const [, cmd, body] = m,
      args = body.split(',').map((s) => s.trim()),
      name = args[0].split('@')[0]
    if (cmd === 'SELECT') {
      const choices = [...body.matchAll(/"([^"]+),\*([^"]+)"/g)],
        variable = 'noncolor:choice:' + line
      emit({
        op: 'choice',
        var: variable,
        options: choices.map((m, i) => ({ value: i + 1, segments: [{ text: m[1] }] })),
      })
      choices.forEach((m, i) => branches.set(m[2], [{ var: variable, op: '==', value: i + 1 }]))
      b.flush(line)
    } else if (cmd === 'BG') {
      image('bg/' + name + '.tlg')
      emit({ op: 'overlayOff' })
      emit({ op: 'standOff' })
      actors.clear()
    } else if (cmd === 'EV' || cmd === 'EV.C') {
      image('ev/' + name + '.tlg')
      emit({ op: 'overlayOff' })
      emit({ op: 'standOff' })
      actors.clear()
    } else if (cmd === 'BGM') {
      if (!name || /^(?:STOP|OFF|0)$/i.test(name)) emit({ op: 'bgmStop' })
      else {
        const src = find('bgm/' + name + '.ogg')
        if (src) emit({ op: 'bgm', src })
        else missing('bgm/' + name, line)
      }
    } else if (/^SE\d*$/.test(cmd)) {
      if (!name) {
        emit({ op: 'seStop' })
        continue
      }
      const src = find('se/' + name + '.ogg')
      if (src) emit({ op: 'se', src })
      else missing('se/' + name, line)
    } else if (cmd === 'ST' || cmd === 'ST0') {
      const model = cmd === 'ST0' ? args[1]?.split('@')[0] : name,
        char = /^S(\d{3})_/.exec(model || '')?.[1],
        slot = 'noncolor:' + char,
        src = find('stand/' + model)
      if (!src) {
        missing('stand/' + model, line)
        continue
      }
      const xy = (args[cmd === 'ST0' ? 3 : 2] || '').split('@').map((v) => (v.trim() === '' ? NaN : Number(v))),
        old = actors.get(char),
        x = Number.isFinite(xy[0]) && xy[0] !== -999 ? xy[0] - stage[0] / 2 : old?.x || 0,
        y = Number.isFinite(xy[1]) && xy[1] !== -999 ? xy[1] : old?.y || 0
      actors.set(char, { x, y })
      emit({ op: 'stand', slot, stage, fade: 0.25, parts: [{ src, x, y, scale: 1 }] })
      b.stats.images++
    } else if (cmd === 'ST.DEL') {
      if (!name || name === '99') {
        emit({ op: 'standOff' })
        actors.clear()
      } else {
        const char = name.replace(/^S/, '').padStart(3, '0')
        emit({ op: 'standOff', slot: 'noncolor:' + char })
        actors.delete(char)
      }
    } else if (cmd === 'CG' || cmd === 'CGS') {
      const src = find(args[1]?.split('@')[0] + '.tlg'),
        xy = (args[3] || '').split('@'),
        x = xy[0] !== undefined && xy[0] !== '' ? Number(xy[0]) - stage[0] / 2 : 0,
        y = xy[1] !== undefined && xy[1] !== '' ? Number(xy[1]) - stage[1] / 2 : 0
      if (src) {
        emit({ op: 'overlay', slot: 'noncolor:cg:' + name, src, stage, fit: cmd === 'CGS' ? 'contain' : 'none', x, y, fade: 0.25, crossfade: true })
        b.stats.images++
      } else missing('CG:' + args[1], line)
    } else if (cmd === 'CG.WH')
      emit({
        op: 'overlay',
        slot: 'noncolor:cg:' + name,
        scaleX: (Number(args[2]) || 100) / 100,
        scaleY: (Number(args[3]) || 100) / 100,
      })
    else if (cmd === 'CG.DEL')
      emit(name === '99' ? { op: 'overlayOff' } : { op: 'overlayOff', slot: 'noncolor:cg:' + name })
    else if (cmd === 'WA') {
      const seconds = Math.min(o.maxWait, Math.max(0, Number(name) / 1000))
      if (seconds) emit({ op: 'wait', seconds })
    } else if (cmd === 'RM.E' || cmd === 'RM.S' || cmd === 'TL') {
    } else if (cmd === 'SC.FD') {
      emit({ op: 'fade', to: 'black', seconds: Math.min(o.maxWait, (Number(name) || 250) / 1000) })
    } else if (cmd === 'VO') {
      if (!name) {
        emit({ op: 'voiceStop' })
        continue
      }
      const src = find('vo/' + name.slice(1, 4) + '/' + name + '.ogg')
      if (src) emit({ op: 'voice', src })
      else missing('voice:' + name, line)
    } else raw(cmd, line)
  }
  if (meta.scene && !selected) throw Error('NonColor label missing: ' + meta.scene)
  return b.result()
}
export const noncolorScriptAdapter = {
  id: ADAPTER_ID,
  label: 'NonColor ACV1 script',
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
