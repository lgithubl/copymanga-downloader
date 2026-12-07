import sharp from 'sharp'
import { inflateSync } from 'node:zlib'
const MAX_PIXELS = 32 * 1024 * 1024
export function musicaPngInfo(b) {
  if (b.length < 33 || b.toString('hex', 0, 8) !== '89504e470d0a1a0a') throw Error('Musica PNG signature')
  const width = b.readUInt32BE(16),
    height = b.readUInt32BE(20),
    offsets = { ol: 0, ot: 0, or: 0, ob: 0 }
  if (!width || !height || width * height > MAX_PIXELS) throw Error('Musica PNG dimensions')
  for (let p = 8; p + 12 <= b.length; ) {
    const n = b.readUInt32BE(p),
      type = b.toString('ascii', p + 4, p + 8)
    if (p + n + 12 > b.length) throw Error('Musica PNG chunk bounds')
    if (['tEXt', 'zTXt'].includes(type) && n <= 4096) {
      const d = b.subarray(p + 8, p + 8 + n),
        zero = d.indexOf(0),
        key = d.toString('ascii', 0, zero)
      if (Object.hasOwn(offsets, key)) {
        const text =
          type === 'tEXt'
            ? d.subarray(zero + 1).toString()
            : inflateSync(d.subarray(zero + 2), { maxOutputLength: 64 }).toString()
        if (!/^[+-]?\d+\s*$/.test(text)) throw Error('Musica PNG origin invalid')
        offsets[key] = Number(text)
      }
    }
    p += n + 12
  }
  return { width, height, ...offsets }
}
export function musicaAni(b) {
  if (b.length < 8 || b.readUInt16LE(0) !== 256 || b.readUInt32LE(4) !== 0) throw Error('Musica ANI signature')
  const count = b.readUInt16LE(2),
    frames = []
  if (!count || count > 1024) throw Error('Musica ANI frame count')
  let p = 8
  for (let i = 0; i < count; i++) {
    const end = b.indexOf(0, p)
    if (end < 0 || end - p > 1024 || end + 11 > b.length) throw Error('Musica ANI name bounds')
    const name = new TextDecoder('shift_jis', { fatal: true }).decode(b.subarray(p, end))
    p = end + 1
    const width = b.readUInt16LE(p),
      height = b.readUInt16LE(p + 2),
      bpp = b.readUInt16LE(p + 4),
      x = b.readInt16LE(p + 6),
      y = b.readInt16LE(p + 8),
      size = (width * height * bpp) / 8
    p += 10
    if (!width || !height || width * height > MAX_PIXELS || ![8, 16, 24, 32].includes(bpp) || p + size > b.length)
      throw Error('Musica ANI pixel bounds')
    frames.push({ name, width, height, bpp, x, y, data: b.subarray(p, p + size) })
    p += size
  }
  return frames
}
export function musicaPixels(data, bpp) {
  const channels = bpp / 8,
    out = Buffer.alloc((data.length / channels) * 4)
  for (let p = 0, q = 0; p < data.length; p += channels, q += 4) {
    if (bpp === 8) {
      out[q] = out[q + 1] = out[q + 2] = data[p]
      out[q + 3] = 255
    } else if (bpp === 16) {
      const v = data.readUInt16LE(p)
      out[q] = Math.round((((v >> 11) & 31) * 255) / 31)
      out[q + 1] = Math.round((((v >> 5) & 63) * 255) / 63)
      out[q + 2] = Math.round(((v & 31) * 255) / 31)
      out[q + 3] = 255
    } else {
      out[q] = data[p + 2]
      out[q + 1] = data[p + 1]
      out[q + 2] = data[p]
      out[q + 3] = bpp === 32 ? data[p + 3] : 255
    }
  }
  return out
}
export function musicaSqz(b) {
  if (b.length < 20 || b.toString('ascii', 0, 4) !== 'SQZ1') throw Error('Musica SQZ signature')
  const width = b.readUInt32LE(8),
    height = b.readUInt32LE(12),
    pairs = b.readUInt32LE(16),
    count = pairs * 2
  if (!width || !height || width * height > MAX_PIXELS || !pairs || count > 512 || 20 + count * 8 > b.length)
    throw Error('Musica SQZ bounds')
  const frames = []
  for (let i = 0; i < count; i++) {
    const p = 20 + i * 8,
      at = b.readUInt32LE(p),
      size = b.readUInt32LE(p + 4)
    if (at < 20 + count * 8 || at + size > b.length) throw Error('Musica SQZ frame bounds')
    frames.push(() => {
      const raw = inflateSync(b.subarray(at, at + size), { maxOutputLength: width * height * 4 + 1 })
      if (raw.length !== width * height * 4) throw Error('Musica SQZ pixel size')
      return musicaPixels(raw, 32)
    })
  }
  return { width, height, frames, delay: Math.max(1, Math.round(1000 / pairs)) }
}
// Native stages are flattened at logical resolution; this also gives complete thumbnails.
export async function musicaComposite(recipe, load) {
  const [w, h] = recipe.stage
  if (
    ![w, h].every((n) => Number.isInteger(n) && n > 0 && n <= 4096) ||
    w * h > 16 * 1024 * 1024 ||
    !Array.isArray(recipe.layers) ||
    recipe.layers.length > 84
  )
    throw Error('Musica stage recipe bounds')
  const data = []
  for (const l of recipe.layers) {
    let b = await load(l.role, l.name),
      info = musicaPngInfo(b),
      x = Number(l.x) || 0,
      y = Number(l.y) || 0,
      crop = info.height
    if (l.type === 'stand') {
      const full = info.width + info.ol + info.or,
        removed = Math.max(0, y - info.ob)
      crop = info.height - removed
      if (full <= 0 || crop <= 0) throw Error('Musica native stand clipping bounds')
      x = x - Math.trunc(full / 2) + info.ol
      y = h - crop
    } else if (l.type === 'character') {
      x -= Math.trunc(info.width / 2)
      y = h - info.height - y
    }
    const blend =
        l.type === 'base' ? 'over' : /_sc\.png$/i.test(l.name) ? 'screen' : /_ad\.png$/i.test(l.name) ? 'add' : 'over',
      item = { b, info, x: Math.trunc(x), y: Math.trunc(y), crop, blend, alpha: l.alpha ?? 1 }
    const ani = await load(l.role, l.name.replace(/\.png$/i, '.ani'), true)
    if (ani) {
      const frames = musicaAni(ani),
        open = frames.filter((f) => / 開き目$/.test(f.name))
      for (const f of open) {
        const rgba = musicaPixels(f.data, f.bpp)
        item.b = await sharp(item.b)
          .composite([{ input: rgba, raw: { width: f.width, height: f.height, channels: 4 }, left: f.x, top: f.y }])
          .png()
          .toBuffer()
      }
    }
    if (recipe.animation && /\.png$/i.test(l.name)) {
      const sqz = await load(l.role, l.name.replace(/\.png$/i, '.sqz'), true)
      if (sqz) {
        const parsed = musicaSqz(sqz)
        if (parsed.width !== info.width || parsed.height !== info.height) throw Error('Musica SQZ companion dimensions')
        item.animation = parsed
      }
    }
    data.push(item)
  }
  const frame = async (index) => {
    const overlays = []
    for (const item of data) {
      const { x, y, info, crop, blend, alpha } = item,
        left = Math.max(0, x),
        top = Math.max(0, y),
        ix = Math.max(0, -x),
        iy = Math.max(0, -y),
        width = Math.min(info.width - ix, w - left),
        height = Math.min(crop - iy, h - top)
      if (width <= 0 || height <= 0 || alpha <= 0) continue
      let img = item.animation
        ? sharp(
            item.animation.frames[
              Math.floor(
                ((recipe.frame || 0) * item.animation.frames.length) / (recipe.frames || item.animation.frames.length),
              ) % item.animation.frames.length
            ](),
            { raw: { width: info.width, height: info.height, channels: 4 } },
          )
        : sharp(item.b)
      if (item === data[0] && recipe.layers[0].type === 'base') img = img.removeAlpha()
      const rgba = await img.ensureAlpha().extract({ left: ix, top: iy, width, height }).raw().toBuffer()
      if (alpha !== 1)
        for (let p = 3; p < rgba.length; p += 4) rgba[p] = Math.round(rgba[p] * Math.max(0, Math.min(1, alpha)))
      overlays.push({ input: rgba, raw: { width, height, channels: 4 }, left, top, blend })
    }
    return sharp({ create: { width: w, height: h, channels: 4, background: '#000' } })
      .composite(overlays)
      .raw()
      .toBuffer()
  }
  if (
    !Number.isInteger(recipe.frame || 0) ||
    !Number.isInteger(recipe.frames || 1) ||
    (recipe.frame || 0) < 0 ||
    (recipe.frame || 0) > 511 ||
    (recipe.frames || 1) > 512
  )
    throw Error('Musica stage animation index bounds')
  return sharp(await frame(recipe.frame || 0), { raw: { width: w, height: h, channels: 4 } })
    .webp({ lossless: true })
    .toBuffer()
}
