import { softpalAnimation } from '../softpal-animation.mjs'
import { createOptionsReader } from './options-merge.mjs'
import {
  prepareContext,
  contextFiles,
  contextDirs,
  contextTextFilter,
  catalog as nativeCatalog,
  scriptBuilder,
} from './jitaku-common.mjs'
import { softpalProgram, softpalRun } from '../softpal-vm.mjs'
import {
  SOFTPAL_CALLS,
  SOFTPAL_REGISTERED_CALLS,
  SOFTPAL_ALIASES,
  SOFTPAL_DIALOGUE_CALLS,
} from '../softpal-calls.mjs'
import { kaijuCsv } from '../kaiju-data.mjs'
export const ADAPTER_ID = 'softpal::src'
export const DEFAULT_OPTIONS = {
  dir: 'arc',
  stage: [1280, 720],
  encoding: 'shift_jis',
  profile: 'registered',
  maxCommands: 1000000,
  maxWait: 3,
  standingHeight: 1.5,
}
const optionsOf = createOptionsReader(DEFAULT_OPTIONS),
  programs = new WeakMap()
export { contextFiles, contextDirs, contextTextFilter }
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"softpal-scene\/1"/.test(String(t))
export const prepare = (args) => prepareContext(args, DEFAULT_OPTIONS, 'softpal')
export function catalog(ctx) {
  const tree = nativeCatalog(ctx)
  for (const group of tree.children[0]?.children || []) {
    const thumbs = [...new Set(group.children.map((c) => c.thumb).filter(Boolean))].slice(0, 6)
    if (thumbs.length) Object.assign(group, { thumb: thumbs[0], thumbs })
  }
  return tree
}
export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'softpal-scene/1') throw Error('Softpal scene format')
  const o = optionsOf(ctx.opts),
    stage = ctx.stage || o.stage,
    b = scriptBuilder(d, ctx)
  let p = programs.get(ctx)
  if (!p) {
    p = softpalProgram(
      ...['script.src', 'point.dat', 'file.dat', 'text.dat', 'mem.dat'].map((n) =>
        Buffer.from(ctx.native[n], 'base64'),
      ),
      ctx.encoding || o.encoding,
    )
    programs.set(ctx, p)
  }
  const signatures =
      o.profile === 'registered' ? { ...SOFTPAL_CALLS, ...SOFTPAL_REGISTERED_CALLS } : SOFTPAL_CALLS,
    drawn = new Map(),
    faces = new Map(),
    dynamic = new Map(),
    handles = new Map(),
    soundSlots = new Map(),
    actions = new Map(),
    pendingAnimations = new Map(),
    buttonGroups = new Map()
  let serial = 0,
    profile = 0,
    bgmSlot = 0,
    line = 0,
    lane = 0,
    actionBank = 0,
    messages = 0,
    lastDuration = 0,
    motionDuration = 0,
    clock = 0,
    buttonEvent = null
  const clean = (s) =>
      String(s || '')
        .replace(/<br\s*\/?\s*>/gi, '\n')
        .replace(/<ruby\s+[^>]*>(.*?)<\/ruby>/gi, '$1')
        .replace(/<[^>]+>/g, ''),
    str = (n) =>
      dynamic.has(n) ? dynamic.get(n) : n === 0xfffffff || n < 0 ? '' : (p.names[n] ?? p.text(n)),
    resource = (n) => (dynamic.has(n) ? dynamic.get(n) : p.names[n] || ''),
    stringId = (s) => {
      const id = (0x10000000 + ++serial) | 0
      dynamic.set(id, String(s))
      return id
    },
    find = (name, exts = []) => {
      const key = String(name).toLowerCase()
      for (const n of [key, ...exts.map((e) => key + '.' + e)]) {
        const r = ctx.profiles?.[profile]?.[n] || ctx.media[n]
        if (r) return r
      }
      return ''
    }
  const imageInfo = (src) => ctx.imageInfo?.[src] || { width: stage[0], height: stage[1], x: 0, y: 0 },
    raw = (name, at = line) => b.raw('softpal:' + name, at)
  const emitSprite = (s, motion) => {
    const info = imageInfo(s.src),
      portrait = s.standing && o.standingHeight > 0 && info.height > stage[1] * 1.5,
      scale = s.scale * (portrait ? Math.min(1, (stage[1] * o.standingHeight) / info.height) : 1),
      x =
        portrait && s.modeX !== undefined
          ? (stage[0] * s.modeX) / 20 - (info.width * scale) / 2
          : s.x + (info.width / 2) * (1 - s.scale),
      y =
        portrait && s.modeY !== undefined
          ? Math.max(-info.height * scale * 0.06, stage[1] - info.height * scale)
          : s.y + (info.height / 2) * (1 - s.scale)
    if (s.src)
      b.emit({
        op: 'overlay',
        slot: 'softpal:' + s.slot,
        src: s.src,
        stage,
        fit: 'none',
        anchor: [0, 0],
        ...(s.crop ? { crop: s.crop } : {}),
        x: x - stage[0] / 2,
        y: y - stage[1] / 2,
        z: s.z,
        alpha: s.hidden ? 0 : s.alpha,
        tint: s.tint,
        rotation: s.rotation || 0,
        ...(motion ? { motion } : {}),
        scaleX: scale,
        scaleY: scale,
        kind: s.cg ? 'cg' : 'character',
        cg: s.cg,
        crossfade: true,
        fade: lastDuration || 0.2,
      })
    else if (s.color)
      b.emit({
        op: 'overlay',
        slot: 'softpal:' + s.slot,
        color: s.color,
        stage,
        rect: [0, 0, ...stage],
        fit: 'stretch',
        z: s.z,
        alpha: s.alpha,
      })
  }
  const clear = (slot) => {
    if (slot === -1) {
      for (const id of drawn.keys()) b.emit({ op: 'overlayOff', slot: 'softpal:' + id })
      drawn.clear()
    } else {
      drawn.delete(slot)
      b.emit({ op: 'overlayOff', slot: 'softpal:' + slot })
    }
  }
  const place = (name, slot, x = 0, y = 0, z = 0, absolute = false) => {
    if (!name || name === '********************************') return 0
    if (name === '#') {
      clear(slot)
      return 1
    }
    if (/^ANI_/i.test(name)) {
      animate(slot, name)
      return 1
    }
    const mapped = ctx.graphics?.[name.toLowerCase()],
      actual = mapped?.replacement || name,
      src = find(actual, ['pgd', 'png', 'jpg', 'jpeg', 'bmp', 'tga']),
      info = imageInfo(src)
    if (!src) {
      if (/^#[a-f0-9]{6,8}$/i.test(name)) {
        const c = name.slice(1),
          rgba = c.length === 8 ? '#' + c.slice(2) + c.slice(0, 2) : name
        drawn.set(slot, { slot, color: rgba, x: 0, y: 0, z, alpha: 1, scale: 1 })
        emitSprite(drawn.get(slot))
        return 1
      }
      b.missing(name, line)
      return 0
    }
    const modeX = absolute ? undefined : x,
      modeY = absolute ? undefined : y
    if (absolute && x < -0x40000000) x = (x & 0x7fffffff) - info.width / 2
    if (absolute && y < -0x40000000) y = (y & 0x7fffffff) - info.height / 2
    if (x === 65535 && y === 65535) {
      x = info.x || 0
      y = info.y || 0
    } else if (!absolute) {
      x = x < 0 ? -info.width : x <= 20 ? (stage[0] * x) / 20 - info.width / 2 : stage[0]
      y =
        y === 0
          ? 0
          : y === 1
            ? stage[1] - info.height / 2
            : y === 2
              ? stage[1] - info.height
              : y < 0
                ? -info.height
                : y - 2
    }
    const s = {
      slot,
      src,
      modeX,
      modeY,
      standing: /^(?:st|fa)\d/i.test(actual),
      x: x + (mapped?.x || 0),
      y: y + (mapped?.y || 0),
      z: z + lane + (mapped?.z || 0),
      alpha: mapped?.alpha ?? 1,
      scale: mapped?.scale || 1,
      cg: /^(?:ev|cg)/i.test(actual),
    }
    drawn.set(slot, s)
    emitSprite(s)
    b.stats.images++
    if (mapped?.animation) animate(slot, mapped.animation)
    if (pendingAnimations.has(slot)) {
      const name = pendingAnimations.get(slot)
      pendingAnimations.delete(slot)
      animate(slot, name)
    }
    return 1
  }
  const mutate = (slot, fn) => {
    const targets = slot === -1 ? [...drawn.values()] : [drawn.get(slot)].filter(Boolean)
    for (const s of targets) {
      const old = { ...s }
      fn(s)
      const info = imageInfo(s.src),
        position = (s) => [
          s.x + (info.width / 2) * (1 - s.scale) - stage[0] / 2,
          s.y + (info.height / 2) * (1 - s.scale) - stage[1] / 2,
        ]
      emitSprite(
        s,
        motionDuration > 0
          ? {
              key: 'softpal:' + line + ':' + slot,
              from: position(old),
              to: position(s),
              fromScale: [old.scale, old.scale],
              toScale: [s.scale, s.scale],
              fromAlpha: old.alpha,
              toAlpha: s.alpha,
              seconds: Math.min(120, motionDuration),
            }
          : null,
      )
    }
    return targets.length ? 1 : 0
  }
  function animate(slot, name) {
    const data = ctx.animations?.[name.toLowerCase().replace(/(?:\.ani)?$/, '.ani')],
      animation = data ? softpalAnimation(data) : null
    if (!drawn.has(slot)) {
      pendingAnimations.set(slot, name)
      return 1
    }
    if (!animation) {
      raw('animation:' + name)
      return 0
    }
    motionDuration = animation.seconds
    mutate(slot, (s) => {
      if (animation.kind === 'move') {
        s.x += animation.x
        s.y += animation.y
        s.z += animation.z
      } else if (animation.kind === 'scale') s.scale = Math.max(0.01, s.scale + animation.delta / 100)
      else s.alpha = Math.max(0, Math.min(1, s.alpha + animation.delta / 255))
    })
    motionDuration = 0
    if (animation.compound) raw('animation:compound:' + name)
    return 1
  }
  const iniValue = (section, key, fallback) => {
    let current = ''
    for (const row of (ctx.sources?.['system.ini'] || '').split(/\r?\n/)) {
      const m = /^\s*\[([^\]]+)\]/.exec(row)
      if (m) current = m[1].toLowerCase()
      const pair = /^\s*([^;=]+)\s*=\s*(.*?)\s*$/.exec(row)
      if (pair && current === section.toLowerCase() && pair[1].trim().toLowerCase() === key.toLowerCase())
        return Number.isFinite(Number(pair[2])) ? Number(pair[2]) : fallback
    }
    return fallback
  }
  const uiOnly =
    /^(?:text_(?:init|set_|window_|get_|voice_|hide|n$|clear)|set_voice_|voice_(?:set_|get_|mute|autopan|enable|wait)|bgv_(?:mute|pause)|set_bgv_|get_bgv_|se_(?:set_|get_|mute|enable|wait)|(?:get|set)_(?:se|voice)_|system_btn_|btn_|save|load|thumbnail|history|hist|skip|auto_|cursor|key_|mouse|set_window|debug_|window_|font|load_font|unload_font|time_|get_time|suspend_thread|resume_thread|attach_work|detach_work|process_checkpoint|update_access|set_last_process|is_|check_disc|run_no_wait|run$|action_sync_wait|text_animation_|set_priority|access_clear)/
  const selections = meta._choices || [],
    forks = [],
    conditions = []
  let choiceDepth = 0,
    choiceItems = [],
    branchStart = 0
  let result
  try {
    result = softpalRun(p, {
      entry: d.entry,
      maxCommands: o.maxCommands,
      host: function host(id, vm, ins) {
        line = ins.pc
        const signature = signatures[id]
        if (!signature) {
          raw('unknown-call:0x' + id.toString(16))
          vm.stop('unsupported-call')
          return
        }
        let count = signature[1]
        // Native strlen accepts an eight-operand padded form used by generated helper calls.
        if (
          id === 0x12000c &&
          vm.state.stack.length >= 8 &&
          vm.state.stack.slice(-8, -1).every((v) => v === 0xfffffff)
        )
          count = 8
        const a = Array.from({ length: count }, () => vm.pop())
        if (typeof meta.onCall === 'function') meta.onCall(id, a, ins.pc, p)
        const cat = (SOFTPAL_ALIASES[id] || id) >>> 16,
          index = (SOFTPAL_ALIASES[id] || id) & 65535,
          name = signature[0]
        if (SOFTPAL_DIALOGUE_CALLS.includes(id)) {
          const body = clean(p.text(a[2])),
            speaker = clean(p.text(a[1])),
            voiceName = resource(a[0]),
            names =
              ctx.voiceMix?.[voiceName.toLowerCase().replace(/\.mix$/, '')] || (voiceName ? [voiceName] : []),
            voices = names
              .map((name) => {
                const src = find(name, ['ogg', 'wav', 'mp3'])
                if (!src) b.missing('voice:' + name, line)
                return src
              })
              .filter(Boolean)
          b.emit({ op: 'bgvoiceOff', prefix: 'softpal-mix:' })
          for (let i = 1; i < voices.length; i++)
            b.emit({ op: 'bgvoice', slot: 'softpal-mix:' + i, src: voices[i], loop: false })
          b.text(body, speaker, voices[0] || '', line)
          if (++messages >= Number(o.maxMessages || Infinity)) vm.stop('preview')
          return 1
        }
        // Browser dialogue advancement replaces the native Enter-key wait.
        // Held/released key queries remain zero; native menu choices are handled separately.
        if (id === 0x90022) return 2
        if (cat === 3) {
          switch (index) {
            case 2:
            case 3:
              return place(resource(a[0]), a[1], a[2], a[3], a[4] || 0, index === 3)
            case 4:
              return mutate(a[0], (s) => {
                s.x = a[1]
                s.y = a[2]
                s.z = a[3] + lane
              })
            case 5:
            case 13:
              clear(a[0])
              return 1
            case 11:
              for (let n = a[0]; n <= a[1] && n < a[0] + 1024; n++) clear(n)
              return 1
            case 6:
              return mutate(a[0], (s) => (s.alpha = Math.max(0, Math.min(1, a[1] / 255))))
            case 7:
              lane += 134 * a[0]
              return lane
            case 8:
              return stringId(drawn.get(a[0])?.src || '')
            case 9:
              return 1
            case 18:
              return mutate(a[0], (s) => (s.rotation = a[1]))
            case 17:
              return mutate(a[0], (s) => (s.scale = a[1] / 100))
            case 19:
              faces.set(a[0], { slot: a[1], x: a[2], y: a[3], z: -134 * a[4] })
              return 1
            case 20: {
              const f = faces.get(a[1]) || { slot: a[1], x: -1, y: -1, z: 1 },
                n = resource(a[0])
              if (a[0] === 0xfffffff) {
                clear(f.slot)
                return 1
              }
              const info = imageInfo(find(n, ['pgd', 'png', 'jpg']))
              return place(
                n,
                f.slot,
                (f.x === -1 ? info.x : f.x) + a[2],
                (f.y === -1 ? info.y : f.y) + a[3],
                f.z,
                true,
              )
            }
            case 23:
              clear(faces.get(a[0])?.slot ?? a[0])
              return 1
            case 25:
              return mutate(a[0], (s) => {
                s.x += a[1]
                s.y += a[2]
                s.z += a[3]
              })
            case 26:
              return Math.round((drawn.get(a[0])?.alpha || 0) * 255)
            case 28: {
              const s = drawn.get(a[0])
              if (s) {
                vm.state.temp[a[1]] = s.x
                vm.state.temp[a[2]] = s.y
                vm.state.temp[a[3]] = s.z
              }
              return +!!s
            }
            case 29:
            case 30: {
              const s = drawn.get(a[0])
              return s ? imageInfo(s.src)[index === 29 ? 'width' : 'height'] : 0
            }
            case 32:
              raw('0x30020:sp_create')
              return 1
            case 37:
              return mutate(
                a[0],
                (s) => (s.tint = '#' + ((a[1] >>> 0) & 0xffffff).toString(16).padStart(6, '0')),
              )
            case 41:
            case 57:
              return animate(a[0], resource(a[1]))
            case 44:
              return 1
            case 46:
              return mutate(a[0], (s) => (s.hidden = false))
            case 47:
              return mutate(a[0], (s) => (s.hidden = true))
            case 51:
              return 1
            case 52:
              lastDuration = Math.min(o.maxWait, a[2] / 1000)
              return 1
            case 36:
              return Math.round((drawn.get(a[0])?.scale || 1) * 100)
            case 48:
              return +drawn.has(a[0])
            case 50:
              lastDuration = Math.min(o.maxWait, Math.max(0, a[3] / 1000))
              return place(resource(a[0]), a[1], 65535, 65535, a[2], true)
            case 49:
              return mutate(a[1], (s) => {
                const parent = drawn.get(a[0])
                if (parent) {
                  s.x = parent.x + a[2]
                  s.y = parent.y + a[3]
                  s.z = parent.z + a[4] + 1
                }
              })
            default:
              raw('0x' + id.toString(16) + ':' + name)
              return 0
          }
        }
        if (cat === 17) {
          const key = actionBank + ':' + a[0]
          if (index === 23) {
            actionBank = a[0]
            return 1
          }
          if (index === 24) return actionBank
          if (index === 3) {
            if (a[0] === -1) actions.clear()
            else actions.delete(key)
            return 1
          }
          if ([5, 7, 8, 10, 11, 14, 15, 17, 20, 29].includes(index)) {
            if (!actions.has(actionBank)) actions.set(actionBank, [])
            actions.get(actionBank).push({ index, args: a, line })
            return 1
          }
          if ([0, 1, 2, 25, 26, 27].includes(index)) {
            lastDuration = Math.min(o.maxWait, Math.max(0, (a[1] || 0) / 1000))
            const banks = a[0] === -1 ? [...actions.keys()] : [actionBank]
            for (const bank of banks) {
              for (const action of actions.get(bank) || []) {
                const t = action.args,
                  slot = t[1]
                motionDuration = Math.max(0, (t.at(-1) || 0) / 1000)
                if ([5, 14, 15].includes(action.index))
                  mutate(slot, (s) => {
                    s.x += t[2]
                    s.y += t[3]
                    s.z += t[4]
                  })
                else if (action.index === 8)
                  mutate(slot, (s) => (s.alpha = Math.max(0, Math.min(1, s.alpha + t[2] / 255))))
                else if (action.index === 11) mutate(slot, (s) => (s.scale += t[2] / 100))
                else raw('action:' + action.index, action.line)
              }
              actions.delete(bank)
            }
            motionDuration = 0
            return 1
          }
          if (index === 4) return 0
          raw('0x' + id.toString(16) + ':' + name)
          return 0
        }
        if (cat === 4) {
          if (index === 0) {
            const src = find(resource(a[1]), ['ogg', 'wav', 'mp3'])
            if (src) b.emit({ op: 'bgm', src, loop: !!(a[2] & 1) })
            else b.missing('bgm:' + resource(a[1]), line)
            bgmSlot = a[0]
            return a[0]
          }
          if (index === 1) {
            b.emit({ op: 'bgmStop' })
            return 1
          }
          if (index === 7) {
            if (a[0] === -1 || a[0] === bgmSlot) b.emit({ op: 'bgmPause', paused: !!a[1] })
            else raw('bgm-pause-other-slot:' + a[0])
            if (a[2]) raw('bgm-pause-fade:' + a[2])
            return 1
          }
          return 0
        }
        if (cat === 5) {
          if (index === 0) {
            const slot = o.profile === 'registered' ? a[1] : a[0],
              filename = o.profile === 'registered' ? a[0] : a[1]
            soundSlots.set(slot, resource(filename))
            return slot
          }
          if ([1, 2, 6, 7, 17].includes(index)) {
            const n = [2, 17].includes(index) ? resource(a[1]) : soundSlots.get(a[0]),
              src = find(n, ['ogg', 'wav', 'mp3'])
            if (src) b.emit({ op: 'se', src, loop: index === 17 && !!(a[2] & 1), slot: 'softpal-se:' + a[0] })
            else if (n) b.missing('se:' + n, line)
            return 1
          }
          if ([3, 7, 9, 11, 12].includes(index)) {
            b.emit({ op: 'seStop', slot: 'softpal-se:' + a[0] })
            return 1
          }
          return 0
        }
        if (cat === 13) {
          if (index === 0) {
            const n = resource(a[1]),
              src = find(n, ['ogg', 'wav', 'mp3'])
            if (src) b.emit({ op: 'voice', src })
            else if (n) b.missing('voice:' + n, line)
            return 1
          }
          if (index === 1) {
            b.emit({ op: 'voiceStop' })
            return 1
          }
          if (index === 8) {
            const n = resource(a[1]),
              src = find(n, ['ogg', 'wav', 'mp3'])
            if (src)
              b.emit({ op: 'bgvoice', slot: 'softpal-bgv:' + Math.max(0, a[0]), src, loop: !!(a[2] & 1) })
            else if (n) b.missing('bgv:' + n, line)
            return a[0]
          }
          if (index === 9) {
            b.emit({
              op: 'bgvoiceOff',
              ...(a[0] === -1 ? { prefix: 'softpal-bgv:' } : { slot: 'softpal-bgv:' + a[0] }),
            })
            return 1
          }
          return 0
        }
        if (cat === 6) {
          if (index === 1) {
            choiceItems = []
            return 0
          }
          if (index === 2) {
            if ((a[4] & 3) === 3) choiceItems.push({ label: clean(p.text(a[0])), target: a[1] })
            return 0
          }
          if (index === 3) {
            if (!choiceItems.length) {
              raw('empty-choice')
              return 0
            }
            const depth = choiceDepth++,
              key = 'softpal:choice:' + line + ':' + depth,
              selected = Math.max(0, Math.min(choiceItems.length - 1, selections[depth] ?? 0)),
              options = choiceItems.map((item, i) => ({ value: i, segments: [{ text: item.label }] }))
            if (choiceItems.length > 1) {
              b.emit({ op: 'choice', id: key, var: key, options })
              b.flush(line)
            }
            if (depth === meta._cutDepth) branchStart = b.steps.length
            if (selections[depth] === undefined && choiceItems.length > 1) {
              for (let i = 1; i < choiceItems.length; i++)
                forks.push({
                  path: [
                    ...selections.slice(0, depth),
                    ...Array(Math.max(0, depth - selections.length)).fill(0),
                    i,
                  ],
                  depth,
                })
            }
            if (choiceItems.length > 1) {
              conditions.push({ var: key, op: '==', value: selected })
              b.setWhen(conditions)
            }
            vm.jump(choiceItems[selected].target)
            choiceItems = []
            return 0
          }
          return 0
        }
        // Script-defined picture choices use native button callbacks and set_point,
        // rather than the standard select_* calls. Only accept callbacks that explicitly
        // resume the parent script; ordinary save/settings buttons remain UI-only.
        if (cat === 8) {
          if (index === 0) {
            buttonGroups.delete(a[0])
            return 0
          }
          if (index === 3 && dynamic.has(a[2]) && find(resource(a[2]), ['pgd', 'png', 'jpg'])) {
            const start = p.points[a[3] - 1]
            let resume = false
            if (Number.isInteger(start))
              for (let at = start, n = 0; n < 500; n++) {
                const r = p.instructions.get(at)
                if (!r || r.op === 24) break
                if (r.op === 23 && r.args[0] === 0x90017) resume = true
                at = r.next
              }
            if (resume) {
              let group = buttonGroups.get(a[0])
              if (!group) {
                group = new Map()
                buttonGroups.set(a[0], group)
              }
              const slot = 100000 + a[0] * 1024 + a[1]
              place(resource(a[2]), slot, 65535, 65535, 0, true)
              const sprite = drawn.get(slot),
                info = imageInfo(sprite?.src)
              if (
                sprite &&
                info.cellWidth > 0 &&
                info.cellWidth <= info.width &&
                info.cellHeight > 0 &&
                info.cellHeight <= info.height
              )
                mutate(slot, (s) => {
                  s.crop = [0, 0, info.cellWidth, info.cellHeight]
                })
              group.set(a[1], { index: a[1], slot, callback: a[3], name: resource(a[2]) })
            }
            return 0
          }
          if (index === 6) {
            const item = buttonGroups.get(a[0])?.get(a[1])
            if (item)
              mutate(item.slot, (s) => {
                s.x = a[2]
                s.y = a[3]
              })
            return 0
          }
          if (index === 1 || index === 8) {
            const group = buttonGroups.get(a[0])
            if (group)
              for (const [k, item] of group)
                if (index === 1 || a[1] === -1 || a[1] === k) {
                  clear(item.slot)
                  group.delete(k)
                }
            if (!group?.size) buttonGroups.delete(a[0])
            return 0
          }
          if (buttonEvent && a[0] === buttonEvent.group && [17, 23, 25].includes(index))
            return buttonEvent.index
          return 0
        }
        if (id === 0x90017 && buttonEvent) {
          buttonEvent.resume = a[0]
          return 0
        }
        if (id === 0x70005 && !buttonEvent && buttonGroups.size) {
          const [groupId, group] = [...buttonGroups].find(([, g]) => g.size) || []
          if (group) {
            const items = [...group.values()],
              depth = choiceDepth++,
              key = 'softpal:picture-choice:' + line + ':' + depth,
              selected = Math.min(items.length - 1, Math.max(0, selections[depth] ?? 0))
            b.emit({
              op: 'choice',
              id: key,
              var: key,
              pictureOnly: true,
              options: items.map((item, i) => ({
                value: i,
                pictureSlot: 'softpal:' + item.slot,
                segments: [{ text: '选项 ' + (i + 1) }],
              })),
            })
            b.flush(line)
            if (depth === meta._cutDepth) branchStart = b.steps.length
            if (selections[depth] === undefined)
              for (let i = 1; i < items.length; i++)
                forks.push({
                  path: [...Array.from({ length: depth }, (_, n) => selections[n] ?? 0), i],
                  depth,
                })
            conditions.push({ var: key, op: '==', value: selected })
            b.setWhen(conditions)
            const oldLine = line
            buttonEvent = { group: groupId, index: items[selected].index, resume: 0 }
            let eventResult
            try {
              eventResult = softpalRun(p, {
                entry: p.points[items[selected].callback - 1],
                maxCommands: 20000,
                host,
                initialState: { ...vm.state, stack: [], arguments: [], vars: [], temp: [], base: 0 },
              })
            } finally {
              line = oldLine
            }
            const target = buttonEvent.resume
            buttonEvent = null
            if (!target) throw Error('Softpal picture choice callback did not resume parent')
            for (const bank of ['memory', 'user', 'system']) vm.state[bank] = eventResult.state[bank]
            vm.jump(target)
            return 0
          }
        }
        if (cat === 7) {
          clock += Math.max(16, a[0] || 0)
          if (index === 8) return clock
          if ((index === 0 && a[0] > 0) || index === 1) {
            b.emit({ op: 'wait', seconds: Math.min(o.maxWait, Math.max(0, a[0] / 1000)) })
            b.flush(line)
          }
          return 0
        }
        if (id === 0x9002c) {
          profile = a[0]
          if (!ctx.profiles?.[profile]) {
            raw('archive-profile:' + profile)
            profile = 0
          }
          return 1
        }
        if (cat === 18) {
          switch (index) {
            case 119: {
              // Native destination/source/byte-offset/count; -1 means the entire suffix.
              // Shift-JIS strings were already decoded strictly by softpalProgram.
              const source = str(a[1]),
                encoding = ctx.encoding || o.encoding,
                boundaries = new Map([[0, 0]])
              let bytes = 0,
                units = 0
              for (const ch of source) {
                bytes += /utf-?8/i.test(encoding)
                  ? new TextEncoder().encode(ch).length
                  : /utf-?16/i.test(encoding)
                    ? ch.length * 2
                    : /^(?:shift[_-]?jis|sjis|cp932|windows-31j)$/i.test(encoding)
                      ? ch.codePointAt(0) < 128 || /^[\uff61-\uff9f]$/.test(ch)
                        ? 1
                        : 2
                      : (() => {
                          throw Error('Softpal byte substring encoding unsupported: ' + encoding)
                        })()
                units += ch.length
                boundaries.set(bytes, units)
              }
              const end = a[3] === -1 ? bytes : Math.min(bytes, a[2] + a[3])
              if (a[2] < 0 || a[3] < -1 || !boundaries.has(a[2]) || !boundaries.has(end)) {
                raw('byte-substring-invalid-boundary')
                return 0
              }
              dynamic.set(a[0], source.slice(boundaries.get(a[2]), boundaries.get(end)))
              return 1
            }
            case 9: {
              let next = 2
              const fmt = str(a[1])
              let unsupported = false
              const out = fmt.replace(/%%|%([0 ]?)(\d{0,3})([diuxXs])/g, (token, pad, width, kind) => {
                if (token === '%%') return '%'
                if (next >= a.length) {
                  unsupported = true
                  return ''
                }
                const value = a[next++]
                let text =
                  kind === 's'
                    ? str(value)
                    : kind === 'x' || kind === 'X'
                      ? (value >>> 0).toString(16)
                      : kind === 'u'
                        ? String(value >>> 0)
                        : String(value | 0)
                if (kind === 'X') text = text.toUpperCase()
                return text.padStart(Math.min(128, Number(width) || 0), pad === '0' ? '0' : ' ')
              })
              if (unsupported || out.length > 16384) throw Error('Softpal wsprint bounds')
              dynamic.set(a[0], out)
              return out.length
            }
            case 3:
              return o.profile === 'registered'
                ? +str(a[0]).toLowerCase().includes(str(a[1]).toLowerCase())
                : +(str(a[0]) !== str(a[1]))
            case 4:
              dynamic.set(a[0], str(a[0]) + str(a[1]))
              return 1
            case 6:
              return stringId('')
            case 7:
              dynamic.set(a[0], a[2] < 0 ? str(a[1]) : str(a[1]).slice(0, a[2]))
              return 1
            case 8:
              return +(
                !!find(resource(a[0]), ['pgd', 'ogg']) ||
                Object.hasOwn(ctx.sources || {}, resource(a[0]).toLowerCase())
              )
            case 10:
              return 1
            case 12:
            case 21:
            case 107:
              return str(a[0]).length
            case 13:
              return 1
            case 19:
              return Math.floor((clock += 16) / 10)
            case 18:
              dynamic.set(a[0], str(a[0]).replaceAll(str(a[1]), str(a[2])))
              return 1
            case 30: {
              const n = resource(a[0]) || str(a[0]),
                src = ctx.sources?.[n.toLowerCase()]
              if (src === undefined) return 0
              const values = []
              for (const row of kaijuCsv(src)) {
                if (
                  String(row[0] || '')
                    .trim()
                    .startsWith('//')
                )
                  continue
                for (const value of row) values.push(/^-?\d+$/.test(value) ? Number(value) : stringId(value))
              }
              const id = ++serial
              handles.set(id, { values, cursor: 0 })
              return id
            }
            case 31: {
              const f = handles.get(a[0])
              if (!f) return 0
              const values = f.values.slice(f.cursor, f.cursor + a[2])
              f.cursor += values.length
              for (let i = 0; i < values.length; i++) vm.state.temp[a[1] + i] = values[i]
              return +(values.length === a[2])
            }
            case 32:
              handles.delete(a[0])
              return 1
            case 33: {
              const f = handles.get(a[0])
              if (!f) return 0
              f.cursor = (a[2] === 0 ? 0 : a[2] === 2 ? f.values.length : f.cursor) + Math.trunc(a[1] / 4)
              return 1
            }
            case 34: {
              const f = handles.get(a[0])
              if (!f) return 0
              const value = dynamic.has(a[1])
                ? dynamic.get(a[1])
                : str(f.values[a[1] & 0x7fffffff] || 0xfffffff)
              dynamic.set(a[2], value)
              return 1
            }
            case 108:
              raw('0x12006c:native_status')
              return 0
            case 109:
              return +(str(a[0]).toLowerCase() !== str(a[1]).toLowerCase())
            case 120: {
              const c = str(a[0]).charCodeAt(a[1])
              return Number.isNaN(c) ? 0 : c > 127 ? (raw('string-byte:non-ascii'), 0) : c
            }
            case 37:
              return iniValue(str(a[0]), str(a[1]), a[2])
            case 121:
              return (clock += 16)
          }
        }
        if (uiOnly.test(name) || [2, 9, 10, 12, 14, 15, 19, 20, 21, 22].includes(cat)) return 0
        raw('0x' + id.toString(16) + ':' + name)
        return 0
      },
    })
  } catch (error) {
    raw('halt:' + error.message)
    b.stats.warnings.push(error.message + ' @' + line)
    b.stats.incomplete = true
  }
  if (result?.halt === 'unsupported-call') b.stats.incomplete = true
  b.stats.native = {
    entry: d.entry,
    executed: result?.executed || 0,
    halt: result?.halt || 'error',
    messages,
  }
  if (!messages && !b.stats.images)
    throw Error('Softpal scene has no text; ' + (b.stats.warnings.at(-1) || 'entry ' + d.entry))
  const output = b.result()
  if (meta._internal) {
    output.steps = output.steps.slice(branchStart)
    output._forks = forks
    return output
  }
  const pending = [...forks],
    seen = new Set()
  let branches = 0
  while (pending.length) {
    const next = pending.shift(),
      key = next.path.join(',')
    if (seen.has(key)) continue
    seen.add(key)
    if (++branches > 32 || next.path.length > 16) {
      b.stats.warnings.push('Softpal choice expansion budget')
      b.stats.incomplete = true
      break
    }
    const branch = parse(text, ctx, { _choices: next.path, _cutDepth: next.depth, _internal: true })
    output.steps.push(...branch.steps)
    pending.push(...branch._forks)
    for (const [k, v] of Object.entries(branch.stats.raw)) b.stats.raw[k] = (b.stats.raw[k] || 0) + v
    for (const [k, v] of Object.entries(branch.stats.unresolved))
      b.stats.unresolved[k] = (b.stats.unresolved[k] || 0) + v
    if (branch.stats.incomplete) b.stats.incomplete = true
  }
  output.steps.forEach((step, index) => (step.index = index))
  return output
}

export const softpalSrcAdapter = {
  id: ADAPTER_ID,
  DEFAULT_OPTIONS,
  label: 'Softpal / Sv20',
  sniff,
  prepare,
  parse,
  contextFiles,
  contextDirs,
  contextTextFilter,
  catalog,
  sceneInPath: true,
}
