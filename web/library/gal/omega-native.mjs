import path from 'node:path'
import { nativeVideoMp4 } from './native-video.mjs'
import { astAnimation, astFramePng } from './ast-animation.mjs'
import { readFile, stat } from 'node:fs/promises'
import {
  qlieOpen,
  qlieKeys,
  astIndex,
  astUnpack,
  fvpIndex,
  omegaRead,
  omegaName,
  omegaHeaders,
} from './omega-archives.mjs'
import { qliePng, fvpPng, fvpImageInfo } from './omega-images.mjs'
import { qlieAbmp } from './qlie-abmp.mjs'
import { fvpCatalog } from './fvp-catalog.mjs'
import { fvpProgram } from './fvp-bytecode.mjs'
import { kaijuCsv } from './kaiju-data.mjs'
const decode = (b, encoding = 'shift_jis') =>
  b[0] === 255 && b[1] === 254
    ? b.toString('utf16le').replace(/^\ufeff/, '')
    : new TextDecoder(b[0] === 239 && b[1] === 187 && b[2] === 191 ? 'utf-8' : encoding, { fatal: true })
        .decode(b)
        .replace(/^\ufeff/, '')
const safe = (n) => n && !n.startsWith('/') && !n.split('/').some((s) => s === '..')
const AST_MOUNTS = ['adv', 'bg', 'bgm', 'effect', 'ev', 'eyecatch', 'face', 'obj', 'se', 'tobasicg', 'voice']
export async function indexOmega(api) {
  const { root, cfg, names, scripts, media, add } = api,
    family = cfg.format,
    opts = cfg.nativeOptions || {},
    encoding = cfg.encoding && cfg.encoding !== 'auto' ? cfg.encoding : opts.encoding || 'shift_jis',
    dir = cfg.dir,
    entries = new Map(),
    sources = {},
    scenes = [],
    special = [],
    warnings = [],
    imageInfo = {},
    animations = {},
    raw = []
  let textBytes = 0
  const remember = (name, rel) => {
      media[name.toLowerCase()] = rel
      if (name.toLowerCase().startsWith('tobasicg/'))
        media['飛ばしcg/' + name.slice('tobasicg/'.length).toLowerCase()] = rel
    },
    register = (name, e, reader, archive) => {
      name = omegaName(name)
      if (!safe(name)) throw Error('Native unsafe resource path')
      entries.set(name.toLowerCase(), { ...e, name, reader, archive })
    }
  if (family === 'qlie') {
    const keys = await qlieKeys(root, names)
    for (const n of names
      .filter((n) => /\.pack$/i.test(n) && !/(?:^|\/)(?:uninstall|patch)/i.test(n))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
      const arc = await qlieOpen(path.join(root, n), { keys, encoding })
      for (const e of arc.entries) if (!e.name.includes('pack_keyfile')) register(e.name, e, () => arc.read(e), n)
    }
  } else if (family === 'ast') {
    for (const n of names
      .filter((n) => !n.includes('/') && (n.toLowerCase() === 'system' || !path.extname(n)))
      .sort()) {
      const magic = (await omegaRead(path.join(root, n), 0, 4)).toString('ascii')
      if (!['ARC1', 'ARC2'].includes(magic)) continue
      const arc = await astIndex(path.join(root, n), { encoding }),
        number = Number(/_(\d+)$/.exec(n)?.[1] || 0),
        mount = opts.mounts?.[n] ?? (n.toLowerCase() === 'system' ? 'system' : AST_MOUNTS[number - 1])
      if (!mount) throw Error('AST archive mount not configured: ' + n)
      for (const e of arc.entries)
        register(
          mount + '/' + e.name,
          e,
          async () => astUnpack(await omegaRead(e.file, e.offset, e.size), e.originalSize, arc.version),
          n,
        )
    }
  } else if (family === 'fvp') {
    for (const n of names.filter((n) => !n.includes('/') && /\.bin$/i.test(n)).sort()) {
      const arc = await fvpIndex(path.join(root, n), { encoding })
      for (const e of arc.entries)
        register(path.posix.basename(n, '.bin') + '/' + e.name, e, () => omegaRead(e.file, e.offset, e.size), n)
    }
  }
  const headers = new Map()
  if (family === 'fvp')
    for (const file of new Set([...entries.values()].map((e) => e.file))) {
      headers.set(
        file,
        await omegaHeaders(
          file,
          [...entries.values()].filter((e) => e.file === file),
        ),
      )
    }
  if (!entries.size) throw Error(family + ' native archive index empty')
  for (const e of entries.values()) {
    const name = e.name,
      low = name.toLowerCase(),
      ext = path.posix.extname(low)
    const isText =
      family === 'qlie'
        ? /\.(s|txt|csv|ini|cfg)$/i.test(name)
        : family === 'ast'
          ? /\.(adv|scn|anm|csv|ini|cfg)$/i.test(name)
          : false
    if (isText) {
      if (e.size > 16 * 1024 * 1024 || (textBytes += e.originalSize || e.size) > 96 * 1024 * 1024)
        throw Error('Native script byte limit: ' + name)
      sources[low] = decode(await e.reader(), encoding)
      continue
    }
    if (family === 'fvp') {
      const head = headers.get(e.file).get(e.offset),
        info = head.length >= 44 && head.toString('ascii', 0, 4) === 'hzc1' ? fvpImageInfoHeader(head, e.size) : null
      if (info) {
        imageInfo[low] = info
        const rel = add(name + '.png', e.file, e.offset, e.size, async () => fvpPng(await e.reader()))
        remember(name, rel)
        remember(name + '.png', rel)
        for (let frame = 1; frame < Math.min(info.frames, 512); frame++) {
          const frameName = name + '~' + frame + '.png',
            r = add(frameName, e.file, e.offset, e.size, async () => fvpPng(await e.reader(), frame))
          remember(frameName, r)
        }
      } else if (head.toString('ascii', 0, 4) === 'OggS' || head.toString('ascii', 0, 4) === 'RIFF') {
        remember(
          name,
          add(
            name + (ext ? '' : head.toString('ascii', 0, 4) === 'OggS' ? '.ogg' : '.wav'),
            e.file,
            e.offset,
            e.size,
            e.reader,
          ),
        )
      } else if (e.size)
        raw.push({ source: name, reason: 'fvp-resource-format', signature: head.subarray(0, 16).toString('hex') })
      continue
    }
    if (ext === '.b') {
      let pieces
      try {
        pieces = qlieAbmp(await e.reader()).filter((p) => p.kind === 'image')
      } catch (error) {
        raw.push({ source: name, reason: 'qlie-object-format', detail: error.message })
        continue
      }
      if (pieces.length === 0) continue // Motion/object definitions contain no bitmap surface.
      if (pieces.length > 1) {
        raw.push({ source: name, reason: 'qlie-multi-object-animation', images: pieces.length })
        continue
      }
    }
    if (['.png', '.jpg', '.jpeg', '.bmp', '.b'].includes(ext)) {
      const output = ext === '.b' ? name + '.png' : name
      remember(
        name,
        add(output, e.file, e.offset, e.size, async () => (family === 'qlie' ? qliePng(await e.reader()) : e.reader())),
      )
      continue
    }
    if (['.ogg', '.wav', '.mp3', '.mp4', '.ogv', '.mpg', '.wmv'].includes(ext)) {
      const video = ['.ogv', '.mpg', '.wmv'].includes(ext)
      remember(
        name,
        add(
          video ? name + '.mp4' : name,
          e.file,
          e.offset,
          e.size,
          video ? async () => nativeVideoMp4(await e.reader()) : e.reader,
        ),
      )
      continue
    }
  }
  if (family === 'ast')
    for (const [id, text] of Object.entries(sources))
      if (id.endsWith('.anm')) {
        const animation = astAnimation(text)
        if (!animation) {
          warnings.push('AST animation definition empty: ' + id)
          continue
        }
        const frames = animation.frames.map((frame, i) => {
          const rel = add(
            id + '/' + i + '.png',
            entries.get(id).file,
            entries.get(id).offset,
            entries.get(id).size,
            () =>
              astFramePng(animation, frame, async (name) => {
                const key = path.posix
                    .normalize(path.posix.join(path.posix.dirname(id), omegaName(name)))
                    .toLowerCase(),
                  entry = entries.get(key)
                if (!entry) throw Error('AST animation image absent: ' + key)
                return entry.reader()
              }),
          )
          return { src: rel, seconds: frame.ticks / 60 }
        })
        animations[id] = { key: id, loop: animation.loop, loopStart: animation.loopStart, frames }
        remember(id, frames[0].src)
      }
  for (const name of names.filter((n) => /\.(?:ogg|wav|mp3|mp4|ogv|mpg|wmv)$/i.test(n))) {
    if (entries.has(name.toLowerCase())) continue
    const file = path.join(root, name),
      size = (await stat(file)).size,
      video = /\.(?:ogv|mpg|wmv)$/i.test(name)
    remember(
      name,
      add(
        video ? name + '.mp4' : name,
        file,
        0,
        size,
        video ? () => nativeVideoMp4(file) : () => omegaRead(file, 0, size),
      ),
    )
  }
  let stage = opts.stage || [1280, 720],
    hcb
  if (family === 'ast') {
    const csv = kaijuCsv(sources['system/setting.csv'] || ''),
      size = csv.find((r) => r[0] === '画面解像度')
    if (size) stage = [Number(size[1]), Number(size[2])]
    for (const [id, text] of Object.entries(sources))
      if (id.startsWith('adv/') && id.endsWith('.adv')) {
        const name = id.slice(4) + '.ast',
          script = dir + '/script/' + name
        scenes.push({ id, title: path.posix.basename(id, '.adv'), script })
        scripts.push({ name, data: { format: 'ast-adv/1', id, source: id, text } })
      }
    const replay = kaijuCsv(sources['system/flashback/list.csv'] || '').slice(1)
    for (let i = 0; i < replay.length; i++) {
      const r = replay[i],
        target = omegaName(r[2] || '').toLowerCase(),
        scene = scenes.find((s) => s.id === target)
      if (!scene) {
        warnings.push('AST replay target missing: ' + target)
        continue
      }
      const base = path.posix.basename(target, '.adv'),
        character = /^＠?([^\dA-Za-z_]+)/.exec(base)?.[1] || String(r[0] || '其他')
      special.push({
        id: 'replay:' + i,
        title: base,
        script: scene.script,
        group: character,
        thumbnail: omegaName(r[1] || ''),
      })
      const item = scripts.find((s) => s.name === scene.script.slice((dir + '/script/').length))
      if (item) item.data.special = true
    }
  } else if (family === 'qlie') {
    const setting = sources['avg/projectsetting.txt'] || '',
      width = Number(/ScreenWidth\s*=\s*(\d+)/i.exec(setting)?.[1]),
      height = Number(/ScreenHeight\s*=\s*(\d+)/i.exec(setting)?.[1])
    if (width > 0 && height > 0 && width * height <= 32 * 1024 * 1024) stage = [width, height]
    for (const [id, text] of Object.entries(sources))
      if (
        /^(scenario|シナリオ)\/(?!name\/)/i.test(id) &&
        id.endsWith('.s') &&
        !/\/(root|value|select|scenereplay|replayinclude|eyetest|test|start)\.s$/i.test(id)
      ) {
        const name = id + '.qlie',
          script = dir + '/script/' + name,
          title = path.posix.basename(id, '.s')
        scenes.push({ id, title, script })
        scripts.push({ name, data: { format: 'qlie-scene/1', id, source: id, text } })
        if (/_replay\d+\.s$/i.test(id)) special.push({ id: 'replay:' + id, title, script, group: '回想' })
      }
    for (const [id, text] of Object.entries(sources))
      if (
        /(?:mlist|replaylist)[^/]*\.txt$/i.test(id) ||
        ['script/memorymode/list.txt', 'script/replaymode/list.txt'].includes(id)
      )
        for (const line of text.split(/\r?\n/)) {
          const columns = line.trim().split(','),
            [thumb, label, target] = columns[1]?.startsWith('@@') ? columns : [columns[0], columns[2], columns[1]]
          if (!target || !label?.startsWith('@@')) continue
          const scene = scenes.find(
            (s) =>
              s.id ===
              (
                'scenario/' +
                (target.includes('\\') || target.includes('/') ? '' : '本編/') +
                omegaName(target) +
                '.s'
              ).toLowerCase(),
          )
          if (!scene) {
            warnings.push('QLIE replay scene absent: ' + target)
            continue
          }
          special.push({
            id: 'replay:' + special.length,
            title: target,
            script: scene.script + '::' + label.slice(2),
            group: '回想',
            thumbnail: path.posix.dirname(id) + '/' + thumb + '.png',
          })
        }
  } else {
    const name = names.find((n) => !n.includes('/') && /\.hcb$/i.test(n))
    if (!name) throw Error('FVP HCB script absent')
    const data = await readFile(path.join(root, name))
    if (data.length > 32 * 1024 * 1024) throw Error('FVP HCB size limit')
    const program = fvpProgram(data, { encoding })
    hcb = data.toString('base64')
    stage = program.stage
    const nativeCatalog = fvpCatalog(program)
    for (const fn of nativeCatalog.scenes) {
      const messages = fn.strings.filter(
        (s) => /[\p{Script=Hiragana}\p{Script=Han}]/u.test(s.text) && s.text.length > 4,
      )
      const id = 'fn_' + fn.at,
        title = messages.find((s) => s.text.length > 8)?.text.slice(0, 48) || id,
        script = dir + '/script/' + id + '.fvp'
      scenes.push({ id, title, script, entry: fn.at })
      scripts.push({ name: id + '.fvp', data: { format: 'fvp-scene/1', id, source: name, entry: fn.at } })
      if (nativeCatalog.replay.has(fn.at)) special.push({ id: 'replay:' + id, title, script, group: '回想' })
    }
  }
  // Replay lists use engine-specific thumbnail roots rather than their own
  // list directory. Prefer the native memory gallery, never an unrelated CG
  // with the same basename.
  if (family === 'qlie')
    for (const scene of special) {
      if (!scene.thumbnail || media[scene.thumbnail.toLowerCase()]) continue
      const base = path.posix.basename(scene.thumbnail),
        parent = path.posix.dirname(scene.thumbnail)
      scene.thumbnail =
        [parent + '/thumimage/' + base, 'thumbnail/memory/' + base].find((n) => media[n.toLowerCase()]) ||
        scene.thumbnail
    }
  if (!scenes.length) throw Error(family + ' native scenes empty')
  if (raw.length) warnings.push(raw.length + ' native resource kinds need verification; see unsupportedResources')
  return {
    format: 'jitaku-context/1',
    family,
    dir,
    stage,
    media,
    scenes,
    special,
    sources,
    imageInfo,
    animations,
    ...(hcb ? { hcb } : {}),
    warnings,
    unsupportedResources: raw,
  }
}
function fvpImageInfoHeader(b, sourceSize) {
  const size = b.readUInt32LE(8)
  if (size < 16 || size > 4096 || 12 + size > sourceSize) throw Error('FVP header limit')
  const header = Buffer.alloc(Math.max(44, 12 + size))
  b.copy(header)
  const info = fvpImageInfo(header)
  if (info && sourceSize < 12 + info.header) throw Error('FVP compressed image bounds')
  return info
}
