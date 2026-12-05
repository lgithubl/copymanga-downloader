import { catalog, scriptBuilder } from './jitaku-common.mjs'
export const imelContextFile = (o) => (o.resDir || 'arc/res').replace(/\/res\/?$/, '') + '/native.json'
export function prepareImel({ options, texts }) {
  const d = JSON.parse(texts?.[imelContextFile(options)] || 'null')
  if (d?.family !== 'imel') throw Error('iMel context missing; run gal-layout')
  return { ...d, opts: options, _imel: true, catalogTree: catalog(d) }
}
const num = (v, d = 0) => (v !== '' && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : d)
export function parseImel(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'imel-scene/1') throw Error('iMel scene package invalid')
  const b = scriptBuilder(d, ctx),
    { emit, raw, missing, find } = b,
    { csv, init } = ctx,
    actors = new Map(),
    clothes = new Map(),
    decorations = new Map(),
    views = new Map(),
    stage = [1280, 720]
  let speaker = '',
    voice = '',
    selected = !meta.scene,
    line = 0,
    bgName = '黒',
    bgTime = '昼',
    choices = [],
    nextScript = '',
    stopped = false,
    camera = { x: 0, y: 0, zoom: 100, r: 0 }
  const resolve = (file, exts = ['png', 'jpg', 'jpeg']) => find(file, exts)
  const recipe = (layers) =>
    ctx.dir + '/res/render/' + Buffer.from(JSON.stringify({ layers })).toString('base64url') + '.png'
  const visual = (spec) => {
    views.set(spec.slot, spec)
    emit(spec)
  }
  const fileOf = (rel) => {
    const prefix = ctx.dir + '/res/'
    return rel.startsWith(prefix) ? rel.slice(prefix.length) : rel
  }
  function params(t) {
    const p = { ...t }
    for (const [k, v] of Object.entries(t))
      if (/^\d+$/.test(k) && csv.pmacro?.[v]) {
        const r = csv.pmacro[v]
        p[r[1]] = r[2]
      }
    return p
  }
  function clearActors() {
    emit({ op: 'standOff' })
    for (const ch of actors.keys()) emit({ op: 'overlayOff', slot: 'imel:fg:' + ch })
    actors.clear()
  }
  function clearCg() {
    views.clear()
    camera = { x: 0, y: 0, zoom: 100, r: 0 }
    for (const slot of decorations.keys()) emit({ op: 'overlayOff', slot })
    decorations.clear()
    emit({ op: 'overlayOff', slot: 'imel:ev' })
    emit({ op: 'overlayOff', slot: 'imel:movie' })
    emit({ op: 'movieOff' })
  }
  function image(p, isBg = false) {
    let name = String(p.file || p['0'] || ''),
      folder = '',
      base = '',
      def
    if (isBg) {
      bgName = p.stage || name || bgName
      bgTime = p.stime || bgTime
      def = csv.bg?.[bgName]
      if (['黒', '白', '赤'].includes(bgName)) {
        clearActors()
        clearCg()
        emit({ op: 'overlayOff', slot: 'imel:bg' })
        emit({ op: 'bg', color: bgName === '白' ? [255, 255, 255] : bgName === '赤' ? [255, 0, 0] : [0, 0, 0] })
        return
      }
      if (!def) {
        missing('stage:' + bgName, line)
        return
      }
      folder = init.bg_path || 'image/bg/'
      name = def.file + (csv.bgtime?.[bgTime]?.time || '')
    } else {
      const a = name.split('_'),
        head =
          a[0] === 'sd'
            ? a.slice(0, 2).join('_') + (ctx.profile === 'imel-lua-v1' ? '_' + a[2]?.slice(0, 2) : '')
            : ctx.profile === 'imel-lua-v1'
              ? a.slice(0, 2).join('_') + '_' + a[2]?.slice(0, 2)
              : a.slice(0, 3).join('_')
      def = csv.ev?.[head]
      if (!def) {
        missing('ev:' + head, line)
        return
      }
      if (a[0] === 'sd') {
        folder = (init.ev_path || 'image/') + 'sd/' + a[1] + '/'
        name = a[2]
        if (ctx.profile === 'imel-lua-v1') {
          folder += a[2]?.slice(0, 2) + '/'
          name = a.slice(0, 3).join('_')
        }
      } else if (ctx.profile === 'imel-lua-v1') {
        folder = (init.ev_path || 'image/') + a[0] + '/' + a[1] + '/' + a[2].slice(0, 2) + '/'
        base = a.slice(0, 2).join('_') + '_' + a[2].slice(0, 3) + '1'
        name = a.slice(0, 3).join('_')
        if (a[4]) {
          folder += a[3] + '/'
          name = a[4]
          base = ''
        }
      } else {
        folder = (init.ev_path || 'image/') + a.slice(0, 3).join('/') + '/'
        name = a[3]
        if (a[4]) {
          folder += a[3] + '/'
          name = a[4]
        }
      }
    }
    const up = p.size === '大'
    if (up) {
      name = 'up/' + name
      if (base) base = 'up/' + base
    }
    const hit = resolve(folder + name) || (!up ? resolve(folder + 'up/' + name) : '')
    if (!hit) {
      missing('image:' + folder + name, line)
      return
    }
    const scale = num(p.zoom, 100) / 100,
      x = num(up ? def.lx : def.x) - num(p.x),
      y = num(up ? def.ly : def.y) - num(p.y),
      layers = []
    const make = (file) => ({ file: fileOf(file), x, y, scale, pngPosition: true })
    const baseHit = base && resolve(folder + base)
    if (baseHit && baseHit !== hit) layers.push(make(baseHit))
    layers.push(make(hit))
    if (String(p.file || p['0'] || '').startsWith('sd_')) {
      emit({ op: 'overlay', slot: 'imel:sd', src: recipe(layers), fit: 'contain', stage, z: 8 })
      b.stats.images++
      return
    }
    emit({ op: 'overlayOff', slot: 'imel:sd' })
    if (p.time !== 'face') {
      clearActors()
    }
    clearCg()
    emit({ op: 'bg', color: [0, 0, 0] })
    visual({
      op: 'overlay',
      slot: isBg ? 'imel:bg' : 'imel:ev',
      src: recipe(layers),
      fit: 'contain',
      stage,
      under: true,
      cg: !isBg,
      kind: isBg ? 'background' : 'still',
      fade: 0.25,
      crossfade: true,
      z: isBg ? 0 : 1,
    })
    if (!isBg) emit({ op: 'overlayOff', slot: 'imel:bg' })
    else emit({ op: 'overlayOff', slot: 'imel:ev' })
    const movie = resolve((folder + name).replace('/ev/', '/mv/'), ['ogv.mp4', 'mp4'])
    if (movie && !isBg) {
      visual({
        op: 'overlay',
        slot: 'imel:movie',
        src: movie,
        video: true,
        fade: 0.25,
        crossfade: true,
        loop: p.loop !== '0',
        fit: 'none',
        stage,
        anchor: [0, 0],
        x: x - stage[0] / 2,
        y: y - stage[1] / 2,
        z: 2,
        cg: true,
        kind: 'still',
      })
      b.stats.videos = (b.stats.videos || 0) + 1
    }
    if (p.locate) raw('camera-locate:' + p.locate, line)
    b.stats.images++
  }
  function portrait(ch, p) {
    const def = csv.fg?.[ch]
    if (!def) return false
    if (String(p.disp || '').startsWith('消')) {
      actors.delete(ch)
      emit({ op: 'overlayOff', slot: 'imel:fg:' + ch })
      return true
    }
    const standSuffix = ['大', '小'].includes(p.size) ? (p.size === '大' ? '大' : '') : undefined
    if (standSuffix !== undefined) {
      p = { ...p }
      delete p.size
    }
    const old = actors.get(ch) || {},
      s = {
        pose: ctx.profile === 'imel-lua-v1' ? 'A' : '正面',
        size: '前',
        face: ctx.profile === 'imel-lua-v1' ? '基本' : '通常',
        fuku: clothes.get(ch) || '私服',
        pos: '中',
        ...old,
        ...(standSuffix !== undefined ? { standSuffix } : {}),
        ...p,
      }
    if (!def[s.pose]) s.pose = Object.keys(def).find((k) => def[k]?.[s.size]) || s.pose
    const place = def[s.pose]?.[s.size]
    if (!place) {
      missing('pose:' + ch + '/' + s.pose + '/' + s.size, line)
      return true
    }
    const folder = (init.fg_path || 'image/fg/') + def.path + s.pose + '/' + s.size + '/',
      body = resolve(folder + s.fuku + (s.standSuffix || ''))
    if (!body) {
      missing('outfit:' + folder + s.fuku, line)
      return true
    }
    const pos = csv.fgpos?.[s.pos] || {},
      scale = num(s.zoom, 100) / 100,
      x = 640 + num(pos[2]) + num(place.x) + num(s.x),
      y = num(pos[3]) + num(place.y) + num(s.y),
      layers = [{ file: fileOf(body), x, y, scale }]
    const face = resolve(folder + 'face/' + (def.face?.[s.fuku] || '') + s.face)
    if (face)
      layers.push({
        file: fileOf(face),
        x: x + num(place.fx) * scale,
        y: y + num(place.fy) * scale,
        scale,
        pngPosition: true,
      })
    else missing('face:' + folder + s.face, line)
    emit({
      op: 'overlay',
      slot: 'imel:fg:' + ch,
      src: recipe(layers),
      fit: 'contain',
      stage,
      fade: 0.12,
      z: 10,
      cg: false,
      kind: 'character',
    })
    actors.set(ch, s)
    clothes.set(ch, s.fuku)
    b.stats.images++
    return true
  }
  function audio(kind, file, p = {}) {
    if (!file || /^(?:stop|停止)$/.test(file)) {
      emit({ op: kind === 'voice' ? 'voiceStop' : kind === 'bgm' ? 'bgmStop' : 'seStop' })
      return
    }
    let name = file
    if (kind === 'voice') {
      const key = ctx.profile === 'imel-lua-v1' ? file.slice(4, 7) : file.slice(0, 3),
        v = csv.voice?.[key]
      if (ctx.profile === 'imel-text-v1' && key === 'kaz') return
      if (!v) {
        missing('voice-key:' + key, line)
        return
      }
      name =
        (init.voice_path || 'voice/') +
        v.path +
        (ctx.profile === 'imel-text-v1' && v.etc !== '0' ? v.etc + '_' : '') +
        file
    } else if (kind === 'bgm') {
      const row = csv.bgm?.[file]
      name = (init.bgm_path || 'bgm/') + (typeof row === 'object' ? row.file || row[1] || file : row || file)
    } else {
      const v = csv.voice?.[String(file).slice(0, 3)]
      name =
        (p.bgv
          ? (init.bgv_path || 'se/bgv/') +
            (ctx.profile === 'imel-text-v1' && v ? String(v.id - 1).padStart(2, '0') + '/' : '')
          : init.se_path || 'se/') + file
    }
    const src = resolve(name, ['ogg', 'wav', 'mp3'])
    if (!src) {
      missing(kind + ':' + name, line)
      return
    }
    if (kind === 'voice') voice = src
    else emit(p.bgv ? { op: 'bgvoice', id: 'imel:bgv', src, loop: true } : { op: kind, src, loop: p.loop === '1' })
  }
  const knownNoVisual = new Set([
    '&autoinsert',
    '行末',
    '空行',
    'origline',
    'title',
    'evflag',
    'sceneflag',
    'clearflag',
    '回想ｉｎ',
    '回想ｏｕｔ',
    'bt',
    'et',
    'msgoff',
    'msgon',
    'msgrst',
    'r',
    'l',
    'p',
    'waittrans',
    'cache',
    'readcache',
    'skipout',
    'skipdisable',
    'oriline',
    'start',
    'selectskip',
    'nameoff',
  ])
  for (const row of d.rows) {
    line = row.line
    for (const t0 of row.tags) {
      const t = params(t0),
        op = t.op
      if (op === 'label') {
        if (t.name === meta.scene || t['0'] === meta.scene) selected = true
        if (selected) emit({ op: 'label', name: t.name || t['0'] || '' })
        continue
      }
      if (!selected) continue
      if (op === 'name') {
        speaker = t['0'] || t.name || ''
        if (t['1']) audio('voice', String(t['1']))
        continue
      }
      if (op === 'bg' || csv.bg?.[op] || ['黒', '白', '赤'].includes(op)) {
        image(op === 'bg' ? t : { ...t, stage: op }, true)
        continue
      }
      if (op === 'ev') {
        image(t)
        continue
      }
      if (portrait(op, t)) continue
      if (['立ち絵消去', 'fgdelall'].includes(op)) {
        clearActors()
        continue
      }
      if (['cgdel', 'evdel'].includes(op)) {
        clearCg()
        continue
      }
      if (csv.bgm?.[op] || /^bgm\d+$/.test(op)) {
        audio('bgm', op, t)
        continue
      }
      if (op === 'bgm') {
        audio('bgm', t.file || t['0'], t)
        continue
      }
      if (op === 'bgmstop') {
        emit({ op: 'bgmStop' })
        continue
      }
      if (op === 'se' || op === 'bgv') {
        audio('se', t.file || t['0'], { ...t, bgv: op === 'bgv' })
        continue
      }
      if (op === 'sestop' || op === 'bgvstop') {
        emit(op === 'bgvstop' ? { op: 'bgvoiceOff', id: 'imel:bgv' } : { op: 'seStop' })
        continue
      }
      if (op === 'vo' || op === 'voice') {
        audio('voice', t.file || t['0'], t)
        continue
      }
      if (op === 'wait') {
        emit({ op: 'wait', seconds: Math.min(5, num(t.time || t['0']) / 1000) })
        continue
      }
      if (['endscene', 'sceneend', '終端', 'return'].includes(op)) {
        if (meta.scene) {
          stopped = true
          break
        }
        continue
      }
      if (['jump', 'goto', 'scenejump', 'script'].includes(op)) {
        const id = String(t.file || t.storage || t['0'] || d.id).replace(/\.(lua|txt)$/i, ''),
          target = ctx.scenes.find(
            (s) => s.id === id || (ctx.profile === 'imel-lua-v1' && s.id === id.split('/').at(-1)),
          )
        if (target) {
          nextScript = target.script + (t.label ? '::' + t.label : '')
          emit({ op: 'goto', script: nextScript })
          stopped = true
          break
        }
        raw('jump:' + id, line)
        continue
      }
      if (op === 'sel_init') {
        choices = []
        continue
      }
      if (['seladd', 'selectadd', 'sel_text'].includes(op)) {
        choices.push({ text: t.text || t['0'] || '选项', target: t.file || t.label || t['1'] || '' })
        continue
      }
      if (op === 'select' && choices.length) {
        const variable = 'imel:choice:' + line
        emit({
          op: 'choice',
          var: variable,
          options: choices.map((x, i) => ({ value: i + 1, segments: [{ text: x.text }] })),
        })
        for (const [i, x] of choices.entries()) {
          const id = String(x.target).replace(/\.(lua|txt)$/i, '')
          const target = ctx.scenes.find(
            (s) => s.id === id || (ctx.profile === 'imel-lua-v1' && s.id === id.split('/').at(-1)),
          )
          if (target)
            emit({
              op: 'goto',
              script: target.script + (x.label ? '::' + x.label : ''),
              when: [{ var: variable, op: '==', value: i + 1 }],
            })
          else raw('choice-target:' + id, line)
        }
        b.stats.choices = (b.stats.choices || 0) + 1
        choices = []
        continue
      }
      if (op === 'camera') {
        const old = camera
        camera = t.reset
          ? { x: 0, y: 0, zoom: 100, r: 0 }
          : { x: num(t.x, old.x), y: num(t.y, old.y), zoom: num(t.zoom, old.zoom), r: num(t.r, old.r) }
        for (const spec of views.values()) {
          const z = camera.zoom / 100,
            px = ((num(spec.x) + old.x) * old.zoom) / 100,
            py = ((num(spec.y) + old.y) * old.zoom) / 100,
            x = (num(spec.x) + camera.x) * z,
            y = (num(spec.y) + camera.y) * z
          emit({
            ...spec,
            x,
            y,
            scaleX: z,
            scaleY: z,
            rotation: camera.r,
            motion: {
              key: d.id + ':camera:' + line + ':' + spec.slot,
              seconds: Math.min(10, num(t.time, 500) / 1000),
              from: [px, py],
              to: [x, y],
              fromScale: [old.zoom / 100, old.zoom / 100],
              toScale: [z, z],
              fromRotation: old.r,
              toRotation: camera.r,
            },
          })
        }
        continue
      }
      if (op === 'imitat_load') {
        const hit = resolve('image/imitation/' + t.file)
        if (hit) {
          const slot = 'imel:imit:' + String(t.id || '0'),
            spec = {
              op: 'overlay',
              slot,
              src: hit,
              fit: 'none',
              stage,
              anchor: [0, 0],
              x: num(t.x) - 640,
              y: num(t.y) - 360,
              z: 30,
            }
          decorations.set(slot, spec)
          emit(spec)
        } else missing('imitation:' + t.file, line)
        continue
      }
      if (op === 'imitat_del') {
        for (const slot of decorations.keys()) emit({ op: 'overlayOff', slot })
        decorations.clear()
        continue
      }
      if (op === 'imitat_tween') {
        const slot = 'imel:imit:' + String(t.id || '0'),
          old = decorations.get(slot)
        if (old) {
          const spec = { ...old, scaleX: num(t.zoom, 100) / 100, scaleY: num(t.zoom, 100) / 100, rotation: num(t.r) }
          decorations.set(slot, spec)
          emit(spec)
        }
        continue
      }
      if (knownNoVisual.has(op)) continue
      raw(op, line)
    }
    if (stopped) break
    if (selected && row.text) {
      b.text(row.text, speaker, voice, line)
      voice = ''
    }
  }
  const result = b.result()
  return {
    ...result,
    nextScript,
    stats: { ...result.stats, events: result.steps.reduce((n, s) => n + s.commands.length, 0) },
  }
}
