// Native HG-3: bounded frame/tag parsing, zlib + bit-plane/delta image decoding.
// Format reference: GARbro CatSystem/ImageHG3.cs and ArcHG3.cs (MIT, morkt).
import { inflateSync } from 'node:zlib'
import sharp from 'sharp'
const MAX = 128 * 1024 * 1024
export function hg3Frames(b) {
  if (b.length < 76 || b.toString('ascii', 0, 4) !== 'HG-3' || b.readUInt32LE(4) !== 12)
    throw Error('CatSystem2 HG3 header')
  const frames = []
  let p = 12
  while (p + 24 <= b.length) {
    if (frames.length >= 4096) throw Error('CatSystem2 HG3 frame limit')
    const next = b.readUInt32LE(p),
      id = b.readUInt32LE(p + 4),
      end = next ? p + next : b.length
    if (end <= p + 24 || end > b.length) throw Error('CatSystem2 HG3 frame bounds')
    let q = p + 8
    const tags = {}
    for (let n = 0; n < 4096; n++) {
      if (q + 16 > end) throw Error('CatSystem2 HG3 tag header bounds')
      const name = b.toString('ascii', q, q + 8).replace(/\0.*$/, ''),
        jump = b.readUInt32LE(q + 8),
        size = b.readUInt32LE(q + 12)
      if (!name || q + 16 + size > end || tags[name]) throw Error('CatSystem2 HG3 tag payload bounds')
      tags[name] = { start: q + 16, size }
      if (!jump) break
      if (jump < 16 + size || q + jump >= end) throw Error('CatSystem2 HG3 tag link bounds')
      q += jump
      if (n === 4095) throw Error('CatSystem2 HG3 tag limit')
    }
    const tag = tags.stdinfo
    if (!tag || tag.size < 32) throw Error('CatSystem2 HG3 stdinfo absent')
    const o = tag.start,
      width = b.readUInt32LE(o),
      height = b.readUInt32LE(o + 4),
      depth = b.readUInt32LE(o + 8),
      x = b.readInt32LE(o + 12),
      y = b.readInt32LE(o + 16),
      canvasWidth = b.readUInt32LE(o + 20),
      canvasHeight = b.readUInt32LE(o + 24)
    if (
      ![24, 32].includes(depth) ||
      ![width, height, canvasWidth, canvasHeight].every((v) => v > 0 && v <= 16384) ||
      width * height * 4 > MAX ||
      canvasWidth * canvasHeight * 4 > MAX
    )
      throw Error('CatSystem2 HG3 dimensions/depth')
    frames.push({ id, width, height, depth, x, y, canvasWidth, canvasHeight, tags })
    if (!next) break
    p = end
  }
  if (!frames.length) throw Error('CatSystem2 HG3 image absent')
  return frames
}
function inflate(data, n) {
  if (n > MAX) throw Error('CatSystem2 HG3 inflate limit')
  const out = inflateSync(data, { maxOutputLength: n + 1 })
  if (out.length !== n) throw Error('CatSystem2 HG3 inflate size')
  return out
}
function pixels(data, control, width, height, channels) {
  let bit = 0,
    src = 0,
    dst = 0
  const get = () => {
      if (bit >= control.length * 8) throw Error('CatSystem2 HG3 control truncated')
      return (control[bit >>> 3] >>> (bit++ & 7)) & 1
    },
    integer = () => {
      let n = 0
      while (!get()) if (++n >= 31) throw Error('CatSystem2 HG3 control integer')
      let v = 1
      while (n-- > 0) v = v * 2 + get()
      return v
    }
  let copy = !!get()
  const size = integer(),
    expected = width * height * channels
  if (size < expected || size > Math.ceil(expected / 1024) * 1024 || size % 4)
    throw Error(
      'CatSystem2 HG3 bit-plane length ' +
        size +
        ' expected ' +
        expected +
        ' (' +
        width +
        'x' +
        height +
        'x' +
        channels +
        ')',
    )
  const packed = Buffer.alloc(size)
  while (dst < size) {
    const n = integer()
    if (dst + n > size || (copy && src + n > data.length)) throw Error('CatSystem2 HG3 run bounds')
    if (copy) {
      data.copy(packed, dst, src, src + n)
      src += n
    }
    dst += n
    copy = !copy
  }
  const out = Buffer.alloc(size),
    plane = size / 4
  for (let i = 0; i < plane; i++) {
    let v = 0
    for (let k = 0; k < 4; k++) {
      const b = packed[k * plane + i],
        spread = (((b & 192) << 18) | ((b & 48) << 12) | ((b & 12) << 6) | (b & 3)) >>> 0
      v |= spread << ((3 - k) * 2)
    }
    for (let k = 0; k < 4; k++) {
      const b = (v >>> (k * 8)) & 255
      out[i * 4 + k] = b & 1 ? (b >>> 1) ^ 255 : b >>> 1
    }
  }
  const stride = width * channels
  for (let x = channels; x < stride; x++) out[x] = (out[x] + out[x - channels]) & 255
  for (let y = 1; y < height; y++)
    for (let x = 0; x < stride; x++) {
      const p = y * stride + x
      out[p] = (out[p] + out[p - stride]) & 255
    }
  return out.subarray(0, expected)
}
export async function hg3Png(b, frameId = 0, { canvas = true } = {}) {
  const frames = hg3Frames(b),
    f = frames.find((f) => f.id === Number(frameId))
  if (!f) throw Error('CatSystem2 HG3 frame absent: ' + frameId)
  let raw
  if (f.tags.img_jpg || f.tags.img_wbp) {
    const t = f.tags.img_jpg || f.tags.img_wbp
    raw = await sharp(b.subarray(t.start, t.start + t.size), { limitInputPixels: MAX / 4 })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    if (raw.info.width !== f.width || raw.info.height !== f.height)
      throw Error('CatSystem2 HG3 encoded dimensions mismatch')
    raw = raw.data
    if (f.tags.img_al) {
      const t = f.tags.img_al
      if (t.size < 8) throw Error('CatSystem2 HG3 alpha header')
      const n = b.readUInt32LE(t.start),
        size = b.readUInt32LE(t.start + 4)
      if (n + 8 > t.size || size !== f.width * f.height) throw Error('CatSystem2 HG3 alpha bounds')
      const a = inflate(b.subarray(t.start + 8, t.start + 8 + n), size)
      for (let i = 0; i < a.length; i++) raw[i * 4 + 3] = a[i]
    }
    if (f.tags.imgmode)
      for (let i = 0; i < raw.length; i += 4) {
        const c = raw[i]
        raw[i] = raw[i + 2]
        raw[i + 2] = c
      }
  } else {
    const tags = Object.entries(f.tags).filter(([n]) => /^img\d{4}$/.test(n))
    if (!tags.length) throw Error('CatSystem2 HG3 image codec unsupported: ' + Object.keys(f.tags).join(','))
    const channels = f.depth / 8
    raw = Buffer.alloc(f.width * f.height * 4)
    const covered = new Uint8Array(f.height)
    for (const [, t] of tags) {
      if (t.size < 24) throw Error('CatSystem2 HG3 strip header')
      const p = t.start,
        y = b.readUInt32LE(p),
        h = b.readUInt32LE(p + 4),
        dp = b.readUInt32LE(p + 8),
        dn = b.readUInt32LE(p + 12),
        cp = b.readUInt32LE(p + 16),
        cn = b.readUInt32LE(p + 20)
      if (!h || y + h > f.height || 24 + dp + cp > t.size) throw Error('CatSystem2 HG3 strip bounds')
      const image = pixels(
        inflate(b.subarray(p + 24, p + 24 + dp), dn),
        inflate(b.subarray(p + 24 + dp, p + 24 + dp + cp), cn),
        f.width,
        h,
        channels,
      )
      for (let row = 0; row < h; row++) {
        if (covered[y + row]++) throw Error('CatSystem2 HG3 overlapping strips')
        for (let x = 0; x < f.width; x++) {
          const src = (row * f.width + x) * channels,
            dst = ((f.height - 1 - y - row) * f.width + x) * 4
          raw[dst] = image[src + 2]
          raw[dst + 1] = image[src + 1]
          raw[dst + 2] = image[src]
          raw[dst + 3] = channels === 4 ? image[src + 3] : 255
        }
      }
    }
    if (covered.some((n) => !n)) throw Error('CatSystem2 HG3 incomplete strips')
  }
  let image = sharp(raw, { raw: { width: f.width, height: f.height, channels: 4 } })
  if (canvas && (f.x || f.y || f.canvasWidth !== f.width || f.canvasHeight !== f.height)) {
    const left = Math.max(0, f.x),
      top = Math.max(0, f.y),
      sx = Math.max(0, -f.x),
      sy = Math.max(0, -f.y),
      width = Math.min(f.width - sx, f.canvasWidth - left),
      height = Math.min(f.height - sy, f.canvasHeight - top)
    if (width <= 0 || height <= 0) throw Error('CatSystem2 HG3 crop outside canvas')
    image = sharp({
      create: { width: f.canvasWidth, height: f.canvasHeight, channels: 4, background: '#00000000' },
    }).composite([
      { input: await image.extract({ left: sx, top: sy, width, height }).png().toBuffer(), left, top },
    ])
  }
  return image.png().toBuffer()
}
