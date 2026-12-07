import { musicaPaz, musicaName, musicaSafe } from './musica-paz.mjs'
import { musicaComposite } from './musica-image.mjs'
import { nativeVideoMp4 } from './native-video.mjs'
import { musicaExpand, musicaToken } from './musica-script.mjs'
import { parse, prepare, DEFAULT_OPTIONS } from './adapters/musica-sc.mjs'
export async function indexMusica(api) {
  const { root, cfg, names, scripts, media, add } = api,
    o = {
      ...DEFAULT_OPTIONS,
      ...cfg.nativeOptions,
      ...(cfg.encoding && cfg.encoding !== 'shift_jis' ? { encoding: cfg.encoding } : {}),
    },
    programs = {},
    archives = [],
    entries = new Map(),
    scenes = [],
    context = {
      format: 'musica-context/1',
      programs,
      scenes,
      media,
      archives,
      signature: '',
      animations: {},
      warnings: ['ANI 当前使用 PNG 基态及开眼补丁；原生随机眨眼、对白口型时序尚未接入。'],
    },
    cache = new Map()
  const sizes = new Map(),
    drop = (key) => {
      cache.delete(key)
      sizes.delete(key)
    }
  const cached = (key, fn) => {
    if (cache.has(key)) {
      const value = cache.get(key)
      cache.delete(key)
      cache.set(key, value)
      return value
    }
    const p = Promise.resolve()
      .then(fn)
      .then((value) => {
        if (cache.get(key) === p) {
          sizes.set(key, Buffer.isBuffer(value) ? value.length : 0)
          while ([...sizes.values()].reduce((a, b) => a + b, 0) > 64 * 1024 * 1024 && cache.size)
            drop(cache.keys().next().value)
        }
        return value
      })
      .catch((error) => {
        if (cache.get(key) === p) drop(key)
        throw error
      })
    cache.set(key, p)
    while (cache.size > 8) drop(cache.keys().next().value)
    return p
  }
  for (const name of names.filter((n) => !n.includes('/') && /\.paz$/i.test(n)).sort()) {
    const a = await musicaPaz(root, name, names, o)
    if (context.signature && context.signature !== a.signature)
      throw Error('Musica archive signature mismatch: ' + name)
    context.signature = a.signature
    archives.push({
      source: name,
      signature: a.signature,
      entries: a.entries.length,
      volumes: a.volumes.map((v) => ({ name: v.name, size: v.size })),
    })
    for (const e of a.entries) {
      const key = a.role + '/' + musicaName(e.name),
        read = () => a.read(e)
      entries.set(key, { e, a, read })
      if (/\.sqz$/i.test(e.name)) {
        const header = await a.peekSqz(e),
          count = header.readUInt32LE(16) * 2
        if (header.toString('ascii', 0, 4) !== 'SQZ1' || !count || count > 512)
          throw Error('Musica SQZ timing header invalid: ' + key)
        context.animations[key.replace(/\.sqz$/i, '.png')] = {
          count,
          width: header.readUInt32LE(8),
          height: header.readUInt32LE(12),
        }
      }
      if (a.role === 'scr') {
        programs[musicaName(e.name)] = new TextDecoder(o.encoding, { fatal: true }).decode(await read())
        continue
      }
      const source = a.volumes[0].file
      if (/\.png$/i.test(e.name))
        media[key] = add('Images/' + a.role + '/' + e.name.replaceAll('\\', '/'), source, e.offset, e.aligned, read)
      else if (['voice', 'bgm', 'se'].includes(a.role))
        media[key] = add(
          'Audio/' + a.role + '/' + e.name + (/\.(ogg|wav|mp3)$/i.test(e.name) ? '' : '.ogg'),
          source,
          e.offset,
          e.aligned,
          read,
        )
      else if (a.role === 'mov' && /\.(avi|mpg|mpeg|wmv|mp4)$/i.test(e.name) && e.size > 16)
        media[key] = add('Movies/' + e.name + '.mp4', source, e.offset, e.aligned, () =>
          cached('movie:' + key, async () => nativeVideoMp4(await read())),
        )
    }
  }
  if (!Object.keys(programs).length) throw Error('Musica script archive absent')
  const groups = new Map()
  for (const [filename, text] of Object.entries(programs))
    for (const row of text.split(/\r?\n/)) {
      const m = /^\.message[ \t]+(.*)/i.exec(row)
      if (!m) continue
      const t = musicaToken(m[1])
      if (t[1] && t[2]) {
        const key = t[1].split('-')[0].toLowerCase()
        if (!groups.has(key)) groups.set(key, new Map())
        const map = groups.get(key),
          speaker = t[2].replace(/　/g, '').trim()
        map.set(speaker, (map.get(speaker) || 0) + 1)
      }
    }
  const groupOf = (source) => {
    const counts = new Map()
    for (const r of musicaExpand(programs, source)) {
      const m = /^\.message[ \t]+(.*)/i.exec(r.text)
      if (!m) continue
      const t = musicaToken(m[1])
      if (t[1]) {
        const prefix = t[1].split('-')[0].toLowerCase()
        counts.set(prefix, (counts.get(prefix) || 0) + 1)
      }
    }
    const prefix = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
    return [...(groups.get(prefix) || [])].sort((a, b) => b[1] - a[1])[0]?.[0] || '回想'
  }
  const addScene = (source, special = false, label = '') => {
    const base = source.replace(/\.sc$/i, ''),
      id = (special ? 'replay_' : '') + base + (label ? '__' + label : ''),
      name = id + '.musica',
      s = {
        id,
        source,
        title: base + (label ? ' · ' + label : ''),
        script: cfg.dir + '/script/' + name,
        special,
        label,
        ...(special ? { group: groupOf(source) } : {}),
      }
    scripts.push({ name, data: { format: 'musica-scene/1', id, source, label, replay: special } })
    scenes.push(s)
  }
  const nativeReplays = Object.keys(programs).filter(
    (n) =>
      /\.sc$/i.test(n) &&
      /^\s*#include\s+/im.test(programs[n]) &&
      (/^mem/i.test(n) || /\.set\s+prohibitSaveLoad\s*=\s*1/i.test(programs[n])),
  )
  for (const source of Object.keys(programs).sort()) {
    if (
      !/\.sc$/i.test(source) ||
      /^(?:mem|recall|test|debug)/i.test(source) ||
      !/^\s*\.message\s+/im.test(programs[source])
    )
      continue
    addScene(source, false)
  }
  for (const source of nativeReplays) {
    addScene(source, true)
    for (const m of programs[source].matchAll(/^\s*\.label\s+(\S+)/gim)) addScene(source, true, m[1])
  }
  // Standalone append has no native memory wrapper. Expose the actual chain target
  // as a replay only when its source explicitly disables save and CG registration.
  if (!nativeReplays.length) {
    const start = programs['test.sc']?.trim().match(/^\.chain\s+([^\s]+)\s*$/i)
    if (start && programs[start[1].toLowerCase()] && /^\s*\.message\s/im.test(programs[start[1].toLowerCase()]))
      addScene(start[1].toLowerCase(), true)
  }
  const preview = prepare({
    texts: { [cfg.dir + '/native.json']: JSON.stringify(context) },
    options: { ...o, dir: cfg.dir, previewMessages: 48, followChain: false, animation: false },
  })
  for (let i = 0; i < scripts.length; i++) {
    const p = parse(JSON.stringify(scripts[i].data), preview),
      images = p.steps
        .flatMap((s) => s.commands)
        .filter((c) => c.op === 'overlay' && c.src && c._musicaNonempty !== false),
      image = images.find((c) => c.kind === 'cg') || images[0]
    if (image) scenes[i].thumbnail = image.src
  }
  api.dynamic = (key) => {
    const prefix = (cfg.dir + '/res/Stages/').toLowerCase()
    if (!key.startsWith(prefix) || !key.endsWith('.webp')) return null
    const token = key.slice(prefix.length, -5)
    if (token.length > 32768 || !/^[a-z0-9_-]+$/i.test(token)) return null
    // Lookup keys are lowercased by the bridge; preserve the original encoded recipe
    // through a hex alphabet rather than case-sensitive base64 on disk.
    let recipe
    try {
      recipe = JSON.parse(Buffer.from(token, 'hex').toString('utf8'))
    } catch {
      return null
    }
    if (!Array.isArray(recipe.layers) || recipe.layers.length > 84) return null
    for (const l of recipe.layers)
      if (!['bg', 'st'].includes(l.role) || !musicaSafe(l.name) || !entries.has(l.role + '/' + musicaName(l.name)))
        return null
    const src = entries.get('scr/' + Object.keys(programs)[0]),
      rel = cfg.dir + '/res/Stages/' + token + '.webp'
    add('Stages/' + token + '.webp', src.a.volumes[0].file, 0, 1, () =>
      cached(token, () =>
        musicaComposite(recipe, async (role, name, optional = false) => {
          const e = entries.get(role + '/' + musicaName(name))
          if (!e) {
            if (optional) return null
            throw Error('Musica image absent: ' + role + '/' + name)
          }
          return cached('asset:' + role + '/' + musicaName(name), () => e.read())
        }),
      ),
    )
    return api.lookup(rel)
  }
  return context
}
