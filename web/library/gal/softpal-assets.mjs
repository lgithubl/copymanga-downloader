import { open, stat } from 'node:fs/promises'
import { encodePng } from './bgi.mjs'
const MAX_BYTES = 128 * 1024 * 1024
export async function softpalRead(file, offset, size) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(size) || size < 0 || size > MAX_BYTES)
    throw Error('Softpal resource bounds')
  const f = await open(file, 'r')
  try {
    const b = Buffer.alloc(size),
      { bytesRead } = await f.read(b, 0, size, offset)
    if (bytesRead !== size) throw Error('Softpal resource truncated')
    return b
  } finally {
    await f.close()
  }
}
export async function softpalPac(file, encoding = 'shift_jis') {
  const size = (await stat(file)).size,
    head = await softpalRead(file, 0, 12)
  if (head.toString('ascii', 0, 4) !== 'PAC ') throw Error('Softpal PAC header unsupported: ' + file)
  const count = head.readUInt32LE(8),
    end = 0x804 + 40 * count
  if (!count || count > 200000 || end > size) throw Error('Softpal PAC index bounds: ' + file)
  const table = await softpalRead(file, 0, end),
    decode = new TextDecoder(encoding, { fatal: true }),
    entries = []
  for (let i = 0; i < count; i++) {
    const at = 0x804 + 40 * i,
      name = decode
        .decode(table.subarray(at, at + 32))
        .split('\0')[0]
        .replaceAll('\\', '/'),
      length = table.readUInt32LE(at + 32),
      offset = table.readUInt32LE(at + 36)
    if (!name || name.startsWith('/') || name.split('/').includes('..') || offset < end || offset + length > size)
      throw Error('Softpal PAC entry bounds: ' + name)
    entries.push({ name, file, size: length, offset })
  }
  return entries
}
export function softpalDecrypt(input) {
  if (input[0] !== 36 || input.length <= 16) return input
  const b = Buffer.from(input)
  for (let p = 16, i = 4; p + 4 <= b.length; p += 4, i++) {
    const n = i & 7,
      v = b[p]
    b[p] = ((v << n) | (v >> ((8 - n) & 7))) & 255
    b.writeUInt32LE((b.readUInt32LE(p) ^ 0xf7d5859d) >>> 0, p)
  }
  return b
}
export function softpalImageInfo(b) {
  if (b.length >= 40 && b.toString('ascii', 0, 3) === 'GE ')
    return {
      width: b.readUInt32LE(12),
      height: b.readUInt32LE(16),
      cellWidth: b.readUInt32LE(20),
      cellHeight: b.readUInt32LE(24),
      x: b.readInt32LE(4),
      y: b.readInt32LE(8),
      method: b.readUInt16LE(28),
      delta: false,
    }
  if (b.length >= 56 && /^PGD[23]$/.test(b.toString('ascii', 0, 4)))
    return {
      width: b.readUInt16LE(8),
      height: b.readUInt16LE(10),
      x: b.readUInt16LE(4),
      y: b.readUInt16LE(6),
      bits: b.readUInt16LE(12),
      base: new TextDecoder('shift_jis', { fatal: true }).decode(b.subarray(14, 48)).split('\0')[0],
      delta: true,
    }
  return null
}
function unpackGe(b, at, length) {
  if (length <= 0 || length > MAX_BYTES) throw Error('Softpal GE output bounds')
  const out = Buffer.alloc(length)
  let dst = 0,
    control = 2
  const byte = () => {
    if (at >= b.length) throw Error('Softpal GE packed data truncated')
    return b[at++]
  }
  while (dst < length) {
    control >>= 1
    if (control === 1) control = byte() | 256
    if (control & 1) {
      const v = byte() | (byte() << 8)
      let count = v & 7
      if (!(v & 8)) count = (count << 8) | byte()
      count += 4
      const distance = v >>> 4
      if (!distance || distance > dst || dst + count > length) throw Error('Softpal GE back reference')
      for (let i = 0; i < count; i++) out[dst + i] = out[dst - distance + i]
      dst += count
    } else {
      const count = byte()
      if (!count || at + count > b.length || dst + count > length) throw Error('Softpal GE literal bounds')
      b.copy(out, dst, at, at + count)
      at += count
      dst += count
    }
  }
  return out
}
function predictive(input, offset, w, h, channels) {
  const stride = w * channels
  if (offset + h + w * h * channels > input.length) throw Error('Softpal GE pixel data truncated')
  const out = Buffer.alloc(w * h * channels)
  let src = offset + h,
    dst = 0
  for (let y = 0; y < h; y++) {
    const ctl = input[offset + y]
    if (ctl & 1) {
      input.copy(out, dst, src, src + channels)
      src += channels
      dst += channels
      for (let i = channels; i < stride; i++, dst++) out[dst] = out[dst - channels] - input[src++]
    } else if (ctl & 2) {
      if (!y) throw Error('Softpal GE first row predictor')
      for (let i = 0; i < stride; i++, dst++) out[dst] = out[dst - stride] - input[src++]
    } else {
      if (!y) throw Error('Softpal GE first row predictor')
      input.copy(out, dst, src, src + channels)
      src += channels
      dst += channels
      for (let i = channels; i < stride; i++, dst++)
        out[dst] = ((out[dst - stride] + out[dst - channels]) >>> 1) - input[src++]
    }
  }
  return out
}
export async function softpalPixels(b, readBase, depth = 0) {
  const info = softpalImageInfo(b)
  if (!info || depth > 8 || info.width < 1 || info.height < 1 || info.width * info.height > 24e6)
    throw Error('Softpal PGD geometry unsupported')
  let pixels, channels
  if (info.delta) {
    channels = info.bits / 8
    if (![3, 4].includes(channels)) throw Error('Softpal PGD delta channels')
    const patch = predictive(unpackGe(b, 56, b.readUInt32LE(48)), 0, info.width, info.height, channels),
      base = await softpalPixels(await readBase(info.base), readBase, depth + 1)
    if (info.x + info.width > base.width || info.y + info.height > base.height)
      throw Error('Softpal PGD delta outside base')
    for (let y = 0; y < info.height; y++)
      for (let x = 0; x < info.width; x++)
        for (let c = 0; c < Math.min(channels, base.channels); c++)
          base.pixels[((y + info.y) * base.width + x + info.x) * base.channels + c] ^=
            patch[(y * info.width + x) * channels + c]
    return base
  }
  const raw = unpackGe(b, 40, b.readUInt32LE(32)),
    w = info.width,
    h = info.height
  if (info.method === 3) {
    channels = raw.readUInt16LE(2) / 8
    if (![3, 4].includes(channels) || raw.readUInt16LE(4) !== w || raw.readUInt16LE(6) !== h)
      throw Error('Softpal GE3 pixel header')
    pixels = predictive(raw, 8, w, h, channels)
  } else if (info.method === 1) {
    channels = 4
    const n = w * h
    if (raw.length !== n * 4) throw Error('Softpal GE1 planes')
    pixels = Buffer.alloc(n * 4)
    for (let i = 0; i < n; i++) {
      pixels[i * 4] = raw[n * 3 + i]
      pixels[i * 4 + 1] = raw[n * 2 + i]
      pixels[i * 4 + 2] = raw[n + i]
      pixels[i * 4 + 3] = raw[i]
    }
  } else if (info.method === 2) {
    if (w % 2 || h % 2 || raw.length < (w * h * 3) / 2) throw Error('Softpal GE2 planes')
    channels = 3
    pixels = Buffer.alloc(w * h * 3)
    const n = (w * h) / 4,
      clamp = (v) => Math.max(0, Math.min(255, v))
    let at = 0
    for (let y = 0; y < h; y += 2)
      for (let x = 0; x < w; x += 2) {
        const u = raw.readInt8(at),
          v = raw.readInt8(n + at)
        at++
        for (const [dx, dy] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const pos = (y + dy) * w + x + dx,
            luma = raw[n * 2 + pos] << 7
          pixels[pos * 3] = clamp((luma + 226 * u) >> 7)
          pixels[pos * 3 + 1] = clamp((luma - 43 * u - 89 * v) >> 7)
          pixels[pos * 3 + 2] = clamp((luma + 179 * v) >> 7)
        }
      }
  } else throw Error('Softpal GE image method unsupported: ' + info.method)
  return { ...info, channels, pixels }
}
export async function softpalPng(b, readBase) {
  const image = await softpalPixels(b, readBase),
    { pixels, channels } = image
  for (let i = 0; i < pixels.length; i += channels) {
    const blue = pixels[i]
    pixels[i] = pixels[i + 2]
    pixels[i + 2] = blue
  }
  return encodePng(image.width, image.height, channels, pixels)
}
export function softpalTgaPng(b) {
  if (b.length < 18 || b[1] !== 0 || ![2, 3, 10, 11].includes(b[2])) throw Error('Softpal TGA type unsupported')
  const w = b.readUInt16LE(12),
    h = b.readUInt16LE(14),
    channels = b[16] / 8,
    type = b[2],
    out = Buffer.alloc(w * h * 4)
  if (!w || !h || w * h > 24e6 || ![1, 3, 4].includes(channels)) throw Error('Softpal TGA geometry')
  let at = 18 + b[0],
    i = 0
  const pixel = () => {
      if (at + channels > b.length) throw Error('Softpal TGA pixels truncated')
      const c =
        channels === 1 ? [b[at], b[at], b[at], 255] : [b[at + 2], b[at + 1], b[at], channels === 4 ? b[at + 3] : 255]
      at += channels
      return c
    },
    put = (c) => {
      if (i >= w * h) throw Error('Softpal TGA RLE bounds')
      const x = b[17] & 16 ? w - 1 - (i % w) : i % w,
        y = b[17] & 32 ? Math.floor(i / w) : h - 1 - Math.floor(i / w)
      out.set(c, (y * w + x) * 4)
      i++
    }
  while (i < w * h) {
    if (type < 10) put(pixel())
    else {
      if (at >= b.length) throw Error('Softpal TGA RLE truncated')
      const tag = b[at++],
        n = (tag & 127) + 1
      if (tag & 128) {
        const c = pixel()
        for (let j = 0; j < n; j++) put(c)
      } else for (let j = 0; j < n; j++) put(pixel())
    }
  }
  return encodePng(w, h, 4, out)
}
export function softpalJpegInfo(b) {
  if (b[0] !== 255 || b[1] !== 216) return null
  for (let at = 2; at + 4 < b.length; ) {
    if (b[at++] !== 255) continue
    let marker = b[at++]
    while (marker === 255) marker = b[at++]
    if (marker === 217 || marker === 218) break
    const n = b.readUInt16BE(at)
    if (n < 2 || at + n > b.length) break
    if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker))
      return { width: b.readUInt16BE(at + 5), height: b.readUInt16BE(at + 3), x: 0, y: 0 }
    at += n
  }
  return null
}
