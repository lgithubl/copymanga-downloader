// Data-only MNG image collections used by NEKOPACK/1. No executable codecs.
const signature = Buffer.from('89504e470d0a1a0a', 'hex'),
  sjis = new TextDecoder('shift-jis')
export function nekoMng(raw, { names = null } = {}) {
  if (raw.length < 48 || raw.subarray(0, 8).toString('hex') !== '8a4d4e470d0a1a0a')
    throw Error('NEKOPACK/1 not a MNG collection')
  const layers = []
  let width = 0,
    height = 0,
    p = 8,
    current = null,
    position = [0, 0],
    delta = false,
    ended = false
  while (p + 12 <= raw.length) {
    const size = raw.readUInt32BE(p),
      type = raw.toString('ascii', p + 4, p + 8)
    if (size > 128 * 1024 * 1024 || p + 12 + size > raw.length) throw Error('MNG chunk outside file: ' + type)
    const data = raw.subarray(p + 8, p + 8 + size),
      chunk = raw.subarray(p, p + 12 + size)
    if (type === 'MHDR') {
      if (size !== 28) throw Error('MNG MHDR size')
      width = data.readUInt32BE()
      height = data.readUInt32BE(4)
      if (!width || !height || width * height > 32 * 1024 * 1024) throw Error('MNG canvas bounds')
      if (data.readUInt32BE(8) || data.readUInt32BE(16) || data.readUInt32BE(20))
        throw Error('Timed MNG animation not supported by image collection decoder')
    } else if (type === 'TERM') {
      if (size !== 1 && size !== 10) throw Error('MNG TERM size')
      // Native mng_in::iteration_max == 9999 selects byte deltas. This is
      // distinct from ordinary transparent PNG layers or timed animation.
      delta = size === 10 && data.readUInt32BE(6) === 9999
    } else if (type === 'DEFI') {
      if (size >= 12) position = [data.readInt32BE(4), data.readInt32BE(8)]
    } else if (type === 'IHDR') {
      if (current || size !== 13) throw Error('MNG nested PNG')
      current = {
        x: position[0],
        y: position[1],
        width: data.readUInt32BE(),
        height: data.readUInt32BE(4),
        meta: {},
        chunks: [],
      }
      if (!current.width || !current.height || current.width * current.height > 32 * 1024 * 1024)
        throw Error('MNG layer bounds')
    } else if (type === 'MEND') {
      ended = true
      break
    }
    if (current) {
      current.chunks.push(chunk)
      if (type === 'oFFs' && size === 9) {
        if (data[8] !== 0) throw Error('MNG nonpixel offsets')
        current.x = data.readInt32BE()
        current.y = data.readInt32BE(4)
      }
      if (type === 'tEXt') {
        const z = data.indexOf(0)
        if (z >= 0) current.meta[data.subarray(0, z).toString('ascii')] = sjis.decode(data.subarray(z + 1))
      }
      if (type === 'IEND') {
        if (layers.length >= 4096) throw Error('MNG layer count limit')
        layers.push({
          ...current,
          ...(names && layers.length && !names.has(current.meta.Title)
            ? {}
            : { png: Buffer.concat([signature, ...current.chunks]) }),
        })
        delete layers.at(-1).chunks
        current = null
      }
    }
    p += size + 12
  }
  if (!ended || current || !layers.length || !width) throw Error('MNG incomplete image collection')
  return { width, height, layers, delta }
}
export async function nekoMngPng(raw, { layers: selected = [], trim = false } = {}) {
  const names = new Set(selected.map(String)),
    { width, height, layers, delta } = nekoMng(raw, { names: selected.length ? names : null }),
    chosen = selected.length
      ? layers.filter((l) => names.has(l.meta.Title))
      : layers.filter((l) => l.meta.Visible === '1')
  if (selected.some((n) => !chosen.some((l) => l.meta.Title === String(n))))
    throw Error('MNG named layer missing: ' + selected.join('&'))
  if (!chosen.length) throw Error('MNG image selection is empty; explicit native layer required')
  for (const l of chosen)
    if ((l.meta.Group && l.meta.Group !== '0') || (l.meta.Mode && !l.meta.Mode.startsWith('norm')))
      throw Error('MNG unsupported group/blend: ' + JSON.stringify(l.meta))
  const sharp = (await import('sharp')).default,
    base = layers[0],
    left = trim ? Math.max(0, Math.min(...chosen.map((l) => l.x))) : 0,
    top = trim ? Math.max(0, Math.min(...chosen.map((l) => l.y))) : 0,
    right = trim ? Math.min(width, Math.max(...chosen.map((l) => l.x + l.width))) : width,
    bottom = trim ? Math.min(height, Math.max(...chosen.map((l) => l.y + l.height))) : height,
    composite = []
  if (right <= left || bottom <= top) throw Error('MNG selected layers outside canvas')
  let basePixels
  for (const layer of chosen) {
    const x = Math.max(left, layer.x),
      y = Math.max(top, layer.y),
      w = Math.min(right, layer.x + layer.width) - x,
      h = Math.min(bottom, layer.y + layer.height) - y
    if (w <= 0 || h <= 0) continue
    let input = sharp(layer.png)
    if (delta && layer !== base) {
      if (layer.width !== base.width || layer.height !== base.height) throw Error('MNG delta/base geometry mismatch')
      const { data, info } = await input.raw().toBuffer({ resolveWithObject: true })
      basePixels ??= await sharp(base.png).raw().toBuffer({ resolveWithObject: true })
      if (basePixels.data.length !== data.length || basePixels.info.channels !== info.channels)
        throw Error('MNG delta/base pixel format mismatch')
      // Native Undiff (goshimei.exe 0x68a014) uses MMX paddb, not XOR,
      // saturating addition or a delta chain: every variant adds frame zero.
      for (let p = 0; p < data.length; p++) data[p] = (data[p] + basePixels.data[p]) & 255
      input = sharp(data, { raw: info })
    }
    input = input.ensureAlpha().extract({ left: x - layer.x, top: y - layer.y, width: w, height: h })
    const opacity = Number.parseInt(layer.meta.Opacity ?? '255', 10)
    if (!Number.isFinite(opacity) || opacity < 0 || opacity > 255) throw Error('MNG invalid opacity')
    if (opacity !== 255) {
      const { data, info } = await input.raw().toBuffer({ resolveWithObject: true })
      for (let p = 3; p < data.length; p += 4) data[p] = Math.round((data[p] * opacity) / 255)
      input = sharp(data, { raw: info })
    }
    composite.push({ input: await input.png().toBuffer(), left: x - left, top: y - top })
  }
  return sharp({
    create: { width: right - left, height: bottom - top, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(composite)
    .png()
    .toBuffer()
}
