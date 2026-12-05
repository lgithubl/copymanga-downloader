import path from 'node:path'
import { open } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { readPf8Index, pf8Decrypt } from './pf8.mjs'
import { imelConfig, imelScenario, lua51Tables } from './imel-data.mjs'
import { nativeVideoMp4 } from './native-video.mjs'

const safe = (n) => n && !n.startsWith('/') && !n.split(/[\\/]/).some((x) => x === '..')
export async function indexImel(api) {
  const { root, cfg, names, scripts, media, add } = api,
    profile = cfg.imelProfile ?? cfg.nativeOptions?._imel
  if (!['imel-text-v1', 'imel-lua-v1'].includes(profile)) throw Error('iMel profile missing')
  const encoding = profile === 'imel-text-v1' ? 'shift_jis' : 'utf-8',
    entries = new Map()
  for (const archive of names.filter((n) => !n.includes('/') && /\.pfs(?:\.\d+)?$/i.test(n)).sort()) {
    const file = path.join(root, archive),
      index = await readPf8Index(file, { encoding })
    for (const e of index.entries) {
      const name = e.name.replaceAll('\\', '/')
      if (safe(name)) entries.set(name.toLowerCase(), { ...e, name, file, key: index.key })
    }
  }
  const read = async (e) => {
    if (e.size > 64 * 1024 * 1024) throw Error('iMel entry limit')
    const f = await open(e.file, 'r')
    try {
      const b = Buffer.alloc(e.size)
      if ((await f.read(b, 0, b.length, e.offset)).bytesRead !== b.length)
        throw Error('iMel truncated entry: ' + e.name)
      return pf8Decrypt(b, e.key)
    } finally {
      await f.close()
    }
  }
  const get = async (n) => {
    const e = entries.get(n.toLowerCase())
    if (!e) throw Error(`iMel definition absent: ${n} (profile=${profile}; root=${root})`)
    return read(e)
  }
  const data =
    profile === 'imel-text-v1'
      ? lua51Tables(await get('system/adv/csv.lub'), encoding)
      : imelConfig(new TextDecoder(encoding, { fatal: true }).decode(await get('system/csv.lua')))
  const sceneRows = [],
    byId = new Map()
  let total = 0
  for (const e of entries.values()) {
    if (
      /^scenario\//i.test(e.name) &&
      e.name.endsWith(profile === 'imel-text-v1' ? '.txt' : '.lua') &&
      !/\/(?:label|_test[^/]*)\.lua$/i.test(e.name)
    ) {
      if ((total += e.size) > 64 * 1024 * 1024) throw Error('iMel script byte limit')
      const id = e.name.slice(9).replace(/\.(txt|lua)$/i, ''),
        source = new TextDecoder(encoding, { fatal: true }).decode(await read(e))
      // Native Lua uses unique script basenames; TXT uses full relative paths.
      const key = profile === 'imel-lua-v1' ? path.posix.basename(id) : id
      if (byId.has(key)) throw Error('iMel duplicate scenario ' + key)
      const rows = imelScenario(source, key, profile),
        script = cfg.dir + '/script/' + key + '.ast',
        row = {
          id: key,
          title: key,
          script,
          labels: rows.flatMap((r) => r.tags.filter((t) => t.op === 'label').map((t) => t.name || t['0'])),
        }
      byId.set(key, row)
      sceneRows.push(row)
      scripts.push({ name: key + '.ast', data: { format: 'imel-scene/1', id: key, source: e.name, rows } })
    }
  }
  for (const e of entries.values())
    if (/\.(png|jpg|jpeg|ogg|wav|mp3|ogv|mpg|avi|mp4)$/i.test(e.name)) {
      const movie = /\.(ogv|mpg|avi)$/i.test(e.name),
        rel = add(e.name + (movie ? '.mp4' : ''), e.file, e.offset, e.size, async () =>
          movie ? nativeVideoMp4(await read(e)) : read(e),
        )
      media[e.name.toLowerCase()] = rel
      if (movie) media[(e.name + '.mp4').toLowerCase()] = rel
    }
  const specials = Object.entries(data.csv.extra_event || {}).map(([id, r]) => {
    const scene = byId.get(String(r[3]))
    if (!scene) throw Error('iMel replay script missing: ' + r[3])
    if (!scene.labels.includes(r[4])) throw Error('iMel replay label missing: ' + r[3] + '::' + r[4])
    return {
      id,
      title: r[5] || id,
      group: String(r[5] || id).replace(/H\d+.*/i, ''),
      script: scene.script + '::' + r[4],
      thumbnail: (data.init.thumbnail_path || 'image/thumbnail/') + r[6] + '.png',
    }
  })
  const prefix = cfg.dir + '/res/render/'
  api.dynamic = (_key, rel) => {
    if (!rel.startsWith(prefix) || !rel.endsWith('.png')) return null
    const token = rel.slice(prefix.length, -4)
    if (token.length > 10000 || !/^[A-Za-z0-9_-]+$/.test(token)) throw Error('iMel render token')
    const recipe = JSON.parse(Buffer.from(token, 'base64url').toString())
    if (!Array.isArray(recipe.layers) || recipe.layers.length > 32) throw Error('iMel render layers')
    const canonical = JSON.stringify(recipe),
      hash = createHash('sha256').update(canonical).digest('hex')
    const src = recipe.layers[0]?.file,
      e = entries.get(String(src).toLowerCase())
    if (!e) throw Error('iMel render source absent: ' + src)
    return {
      rel,
      file: e.file,
      offset: e.offset,
      size: e.size,
      version: String(api.lookup(media[e.name.toLowerCase()])?.version || '') + '|imel-render-v1|' + hash,
      transform: 'unity-native',
      readNative: () => render(recipe, entries, read),
    }
  }
  return {
    format: 'jitaku-context/1',
    family: 'imel',
    profile,
    dir: cfg.dir,
    media,
    init: data.init,
    csv: data.csv,
    scenes: sceneRows,
    special: specials,
    warnings: [],
    archiveEntries: entries.size,
  }
}
async function render(recipe, entries, read) {
  const sharp = (await import('sharp')).default,
    w = 1280,
    h = 720,
    layers = []
  for (const layer of recipe.layers) {
    const e = entries.get(String(layer.file).toLowerCase())
    if (!e) throw Error('iMel layer absent: ' + layer.file)
    let input = await read(e),
      image = sharp(input).ensureAlpha(),
      info = await image.metadata(),
      x = Number(layer.x) || 0,
      y = Number(layer.y) || 0,
      scale = Number(layer.scale) || 1
    if (scale <= 0 || scale > 10) throw Error('iMel layer scale')
    if (layer.fit) {
      scale = Math.max(w / info.width, h / info.height)
      x = (w - info.width * scale) / 2
      y = (h - info.height * scale) / 2
    }
    if (layer.pngPosition) {
      const pos = pngPosition(input)
      x += pos[0] * scale
      y += pos[1] * scale
    }
    const width = Math.max(1, Math.round(info.width * scale)),
      height = Math.max(1, Math.round(info.height * scale))
    x = Math.round(x)
    y = Math.round(y)
    if (width * height > 64 * 1024 * 1024) throw Error('iMel image bounds')
    if (width !== info.width || height !== info.height) image = image.resize(width, height)
    const left = Math.max(0, x),
      top = Math.max(0, y),
      cw = Math.min(w, x + width) - left,
      ch = Math.min(h, y + height) - top
    if (cw <= 0 || ch <= 0) continue
    image = image.extract({ left: left - x, top: top - y, width: cw, height: ch })
    layers.push({ input: await image.png().toBuffer(), left, top })
  }
  return sharp({ create: { width: w, height: h, channels: 4, background: '#00000000' } })
    .composite(layers)
    .png()
    .toBuffer()
}
function pngPosition(b) {
  if (b.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return [0, 0]
  for (let p = 8; p + 12 <= b.length; ) {
    const n = b.readUInt32BE(p),
      type = b.toString('ascii', p + 4, p + 8)
    if (p + n + 12 > b.length) throw Error('iMel PNG metadata truncated')
    if (type === 'tEXt') {
      const m = /(?:^|\0)pos,(-?\d+),(-?\d+)/.exec(b.toString('utf8', p + 8, p + 8 + n))
      if (m) return [Number(m[1]), Number(m[2])]
    }
    p += n + 12
  }
  return [0, 0]
}
