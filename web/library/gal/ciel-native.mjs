import path from 'node:path'
import { stat } from 'node:fs/promises'
import {
  cielIndex,
  cielRead,
  cielBitmapInfo,
  cielBitmapPng,
  cielMovie,
  cielAnimation,
} from './ciel-assets.mjs'
import { softpalRead } from './softpal-assets.mjs'
import { lzssDecode } from './tomoe.mjs'
import { omegaHeaders } from './omega-archives.mjs'
import { kaijuCsv } from './kaiju-data.mjs'
import { nativeVideoMp4 } from './native-video.mjs'
import { cielProgram } from './ciel-script.mjs'
import { parse as parseScene } from './adapters/ciel-txt.mjs'
export async function indexCiel({ root, cfg, names, scripts, media, add }) {
  const opts = cfg.nativeOptions || {},
    encoding = cfg.encoding && cfg.encoding !== 'auto' ? cfg.encoding : opts.encoding || 'shift_jis',
    decoder = new TextDecoder(encoding, { fatal: true }),
    dirs = [
      ...new Set(
        names
          .filter((n) => /(^|\/)msg\.arc$/i.test(n))
          .map((n) => (path.posix.dirname(n) === '.' ? '' : path.posix.dirname(n))),
      ),
    ].sort()
  if (!dirs.length) throw Error('Ciel msg.arc absent in game root')
  const context = {
      format: 'jitaku-context/1',
      family: 'ciel',
      stage: opts.stage || [1024, 768],
      sources: {},
      profiles: [],
      media,
      videos: {},
      animations: {},
      imageInfo: {},
      audioKinds: {},
      scenes: [],
      special: [],
      movies: [],
      cinematics: [],
      girls: [],
      warnings: [],
    },
    own = new Map(),
    videoMaps = new Map(),
    animationMaps = new Map()
  for (const [i, dir] of dirs.entries()) {
    const profile = { id: 'p' + (i + 1), dir, title: dir ? path.posix.basename(dir) : path.basename(root) },
      map = {},
      videos = {},
      animations = {}
    context.profiles.push(profile)
    own.set(profile.id, map)
    videoMaps.set(profile.id, videos)
    animationMaps.set(profile.id, animations)
    for (const name of names.filter(
      (n) => path.posix.dirname(n) === (dir || '.') && /\.arc$/i.test(n) && !/instdata/i.test(n),
    )) {
      const entries = await cielIndex(path.join(root, name), { encoding, keys: opts.indexKeys }),
        archive = path.posix.basename(name).toLowerCase(),
        visual = entries.filter((e) => /\.bmp$/i.test(e.name)),
        headers = await omegaHeaders(path.join(root, name), visual)
      for (const e of entries) {
        const key = e.name.toLowerCase()
        if (archive === 'msg.arc') context.sources[profile.id + '/' + key] = decoder.decode(await cielRead(e))
        else if (archive === 'dat.arc' && /\.(?:csv|ani)$/i.test(key)) {
          const b = await cielRead(e)
          if (key.endsWith('.csv')) context.sources[profile.id + '/' + key] = decoder.decode(b)
          else {
            try {
              animations[key] = cielAnimation(b, opts.animationFps || 60)
            } catch (error) {
              context.warnings.push(dir + '/' + e.name + ': ' + error.message)
            }
          }
        }
        if (key.endsWith('.bmp')) {
          const head = e.packed ? lzssDecode(headers.get(e.offset), 64) : headers.get(e.offset),
            info = cielBitmapInfo(head),
            transparent = /^(?:std|effect)\.arc$/i.test(archive),
            pixel =
              info.offset + 3 <= head.length
                ? (head[info.offset + 2] << 16) | (head[info.offset + 1] << 8) | head[info.offset]
                : null,
            colorKey = transparent && [0x00ff00, 0xff00ff].includes(pixel) ? pixel : null
          const rel = add(
            profile.id + '/' + archive + '/' + e.name + '.png',
            e.file,
            e.offset,
            e.size,
            async () => cielBitmapPng(await cielRead(e), { colorKey }),
          )
          map[key] = rel
          context.imageInfo[rel] = info
        } else if (/\.(?:ogg|wav|mp3)$/i.test(key)) {
          const rel = add(profile.id + '/' + archive + '/' + e.name, e.file, e.offset, e.size, () =>
            cielRead(e),
          )
          map[key] = rel
          context.audioKinds[profile.id + '/' + key] = /^vo/i.test(archive)
            ? 'voice'
            : /^bgm/i.test(archive)
              ? 'bgm'
              : 'se'
        }
      }
    }
    const movieNames = names.filter(
      (n) => path.posix.dirname(n) === (dir ? dir + '/Movie' : 'Movie') && /\.bmp$/i.test(n),
    )
    for (const name of movieNames) {
      const file = path.join(root, name),
        size = (await stat(file)).size,
        key = path.posix.basename(name).toLowerCase()
      videos[key] = add(
        profile.id + '/movies/' + path.posix.basename(name) + '.mp4',
        file,
        0,
        size,
        async () => nativeVideoMp4(cielMovie(await softpalRead(file, 0, size))),
      )
    }
  }
  // Cross-profile resources are enabled only by this game's explicit layout/options.
  const profileFor = (dir) => context.profiles.find((p) => p.dir === dir),
    resolved = new Map(context.profiles.map((p) => [p.id, { ...own.get(p.id) }]))
  for (const p of context.profiles)
    for (const share of opts.sharedResources?.[p.dir] || []) {
      const entry = typeof share === 'string' ? { dir: share } : share,
        target = profileFor(entry.dir)
      if (!target) throw Error('Ciel shared resource directory absent: ' + entry.dir)
      const prefix = (entry.prefix || '').toLowerCase()
      for (const [k, v] of Object.entries(resolved.get(target.id))) {
        if (!/\.(?:bmp|png|jpe?g)$/i.test(k)) continue
        resolved.get(p.id)[prefix + k] ??= v
      }
      for (const [k, v] of Object.entries(videoMaps.get(target.id))) videoMaps.get(p.id)[prefix + k] ??= v
      for (const [k, v] of Object.entries(animationMaps.get(target.id)))
        animationMaps.get(p.id)[prefix + k] ??= v
    }
  for (const p of context.profiles) {
    for (const [k, v] of Object.entries(resolved.get(p.id))) media[p.id + '/' + k] = v
    for (const [k, v] of Object.entries(videoMaps.get(p.id))) context.videos[p.id + '/' + k] = v
    for (const [k, v] of Object.entries(animationMaps.get(p.id))) context.animations[p.id + '/' + k] = v
  }
  const addScene = (profile, file, kind, label = '') => {
    const source = profile.id + '/' + file.toLowerCase(),
      text = context.sources[source]
    if (text === undefined) throw Error('Ciel catalog script absent: ' + source)
    const id = profile.id + '_' + kind + '_' + file.replace(/\.txt$/i, ''),
      title = /<sceneset\s+([^>]+)>/i.exec(text)?.[1] || file.replace(/\.txt$/i, ''),
      data = { format: 'ciel-scene/1', id, profile: profile.id, source, label, replay: kind !== 'story' },
      name = id + '.ciel'
    if (scripts.some((s) => s.name === name)) return null
    scripts.push({ name, data })
    return { id, profile: profile.id, title: file + ' · ' + title, script: cfg.dir + '/script/' + name, data }
  }
  for (const p of context.profiles) {
    const sourceFiles = Object.keys(context.sources).filter(
      (n) => n.startsWith(p.id + '/') && n.toLowerCase().endsWith('.txt'),
    )
    for (const source of sourceFiles) {
      // Native menus, placeholders and movie-only wrappers are not narrative cards.
      if (!cielProgram(context.sources[source], source).rows.some((r) => r.op === 'text')) continue
      const row = addScene(p, source.slice(p.id.length + 1), 'story')
      if (row) context.scenes.push(row)
    }
    for (const [table, target, kind] of [
      ['回想リストグループ1.csv', 'special', 'replay'],
      ['GirlsSideリストグループ.csv', 'girls', 'girls'],
      ['CGリストグループ1.csv', 'movies', 'movie'],
      ['アニメリストグループ1.csv', 'movies', 'movie'],
    ]) {
      for (const cells of kaijuCsv(context.sources[p.id + '/' + table.toLowerCase()] || '')) {
        const file = cells[2]
        if (!file || !file.toLowerCase().endsWith('.txt')) continue
        if (kind === 'movie' && !/M_CGH|EXANIME/i.test(file)) continue
        const row = addScene(p, file, kind)
        if (row) {
          const cinematic =
            kind === 'movie' &&
            !cielProgram(context.sources[row.data.source]).rows.some(
              (r) => r.op === 'imagemovieload' && /^LOOP$/i.test(r.args[1] || ''),
            )
          context[cinematic ? 'cinematics' : target].push(row)
        }
      }
    }
  }
  for (const row of [
    ...context.scenes,
    ...context.special,
    ...context.movies,
    ...context.cinematics,
    ...context.girls,
  ]) {
    const result = parseScene(JSON.stringify(row.data), { ...context, opts: { ...opts, maxMessages: 80 } }),
      images = result.steps
        .flatMap((s) => s.commands)
        .filter((c) => c.op === 'overlay' && c.src && !/(?:^|\/)(?:black|white)\.bmp\.png$/i.test(c.src)),
      first = images.find((c) => c.cg) || images.find((c) => /\/(?:bg|ev)/i.test(c.src)) || images[0]
    if (first) row.thumbnail = first.src
    else {
      const native = cielProgram(context.sources[row.data.source], row.data.source).rows.find(
        (r) => r.op === 'imagemovieload' && r.args[2],
      )
      if (native) row.thumbnail = media[row.profile + '/' + native.args[2].toLowerCase()] || ''
    }
    delete row.data
  }
  return context
}
