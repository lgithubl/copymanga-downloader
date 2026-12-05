// Native image layouts checked against GARbro (MIT), morkt 2015-2017.
import { inflateSync } from 'node:zlib'
import sharp from 'sharp'
import { qlieAbmp } from './qlie-abmp.mjs'
import { encodePng } from './bgi.mjs'
const cap = (w, h) => {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0 || w * h > 64 * 1024 * 1024)
    throw Error('Native image dimensions limit')
}
export function fvpImageInfo(b) {
  if (b.toString('ascii', 0, 4) !== 'hzc1' || b.toString('ascii', 12, 16) !== 'NVSG') return null
  const type = b.readUInt16LE(18),
    width = b.readUInt16LE(20),
    height = b.readUInt16LE(22),
    x = b.readInt16LE(24),
    y = b.readInt16LE(26),
    u = b.readInt16LE(28),
    v = b.readInt16LE(30),
    header = b.readUInt32LE(8),
    size = b.readUInt32LE(4),
    channels = type === 0 ? 3 : type <= 2 ? 4 : 1
  cap(width, height)
  const frameBytes = width * height * channels,
    frames = size / frameBytes
  if (
    !Number.isInteger(frames) ||
    frames < 1 ||
    frames > 4096 ||
    size > 256 * 1024 * 1024 ||
    header < 16 ||
    12 + header > b.length ||
    type > 4
  )
    throw Error('FVP image header bounds')
  return { width, height, x, y, u, v, type, header, size, channels, frames }
}
export function fvpPng(b, frame = 0) {
  const info = fvpImageInfo(b)
  if (!info) throw Error('FVP image signature')
  if (!Number.isInteger(frame) || frame < 0 || frame >= info.frames) throw Error('FVP image frame bounds')
  const pixels = inflateSync(b.subarray(12 + info.header), { maxOutputLength: info.size })
  if (pixels.length !== info.size) throw Error('FVP image decompressed length mismatch')
  const n = info.width * info.height,
    source = pixels.subarray(frame * n * info.channels, (frame + 1) * n * info.channels),
    out = Buffer.alloc(n * 4)
  for (let i = 0; i < n; i++) {
    if (info.channels >= 3) {
      out[i * 4] = source[i * info.channels + 2]
      out[i * 4 + 1] = source[i * info.channels + 1]
      out[i * 4 + 2] = source[i * info.channels]
      out[i * 4 + 3] = info.channels === 4 ? source[i * 4 + 3] : 255
    } else {
      out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = info.type === 4 ? (source[i] ? 255 : 0) : source[i]
      out[i * 4 + 3] = 255
    }
  }
  return encodePng(info.width, info.height, 4, out)
}
export async function qliePng(b, depth = 0) {
  if (depth > 4) throw Error('QLIE nested ABMP limit')
  if (/^abmp/i.test(b.toString('ascii', 0, 4))) {
    const images = qlieAbmp(b).filter((e) => e.kind === 'image')
    if (images.length !== 1) throw Error('QLIE ABMP multi-object timeline unsupported; images=' + images.length)
    return qliePng(images[0].data, depth + 1)
  }
  const tag = b.toString('ascii', 0, 4)
  if (tag === 'DPNG') {
    const count = b.readUInt32LE(8),
      w = b.readUInt32LE(12),
      h = b.readUInt32LE(16)
    cap(w, h)
    if (count > 20000) throw Error('DPNG tile count limit')
    const out = Buffer.alloc(w * h * 4)
    let p = 20
    for (let i = 0; i < count; i++) {
      const x = b.readInt32LE(p),
        y = b.readInt32LE(p + 4),
        tw = b.readUInt32LE(p + 8),
        th = b.readUInt32LE(p + 12),
        n = b.readUInt32LE(p + 16)
      p += 28
      if (p + n > b.length || x < 0 || y < 0 || x + tw > w || y + th > h) throw Error('DPNG tile bounds')
      if (n) {
        const { data, info } = await sharp(b.subarray(p, p + n), { limitInputPixels: 64 * 1024 * 1024 })
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true })
        if (info.width !== tw || info.height !== th) throw Error('DPNG tile dimensions mismatch')
        for (let row = 0; row < th; row++) data.copy(out, ((y + row) * w + x) * 4, row * tw * 4, (row + 1) * tw * 4)
      }
      p += n
    }
    return encodePng(w, h, 4, out)
  }
  if (b.subarray(0, 13).toString('latin1') === 'ARGBSaveData1\0') {
    if (b[16] !== 3) throw Error('QLIE ARGB image version')
    const len = b.readUInt32LE(17),
      maskLen = b.readUInt32LE(21)
    if (25 + len + maskLen > b.length) throw Error('QLIE ARGB payload bounds')
    const { data, info } = await sharp(b.subarray(25, 25 + len), { limitInputPixels: 64 * 1024 * 1024 })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true }),
      m = await sharp(b.subarray(25 + len, 25 + len + maskLen))
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true })
    if (info.width !== m.info.width || info.height !== m.info.height) throw Error('QLIE ARGB mask dimensions')
    for (let i = 0; i < m.data.length; i++) data[i * 4 + 3] = m.data[i]
    return encodePng(info.width, info.height, 4, data)
  }
  return sharp(b, { limitInputPixels: 64 * 1024 * 1024 })
    .png()
    .toBuffer()
}
