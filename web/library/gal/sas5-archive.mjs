// SAS5 archive format research: GARbro/ArcFormats/Sas5 (MIT, morkt 2015).
// See sas5-NOTICE.txt. Originals are read-only; all entry reads are bounded.
import { open } from 'node:fs/promises'
import { encodePng } from './bgi.mjs'
import { SasReader } from './sas5-data.mjs'
const MAX = 256 * 1024 * 1024
export async function sasRange(file, offset, size) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(size) || offset < 0 || size < 0 || size > MAX)
    throw Error('SAS5 range bounds')
  const f = await open(file, 'r')
  try {
    if (offset + size > (await f.stat()).size) throw Error('SAS5 range outside archive')
    const b = Buffer.alloc(size)
    if ((await f.read(b, 0, size, offset)).bytesRead !== size) throw Error('SAS5 entry truncated')
    return b
  } finally {
    await f.close()
  }
}
export async function sasArchive(file) {
  const h = await sasRange(file, 0, 32),
    magic = h.toString('ascii', 0, 4),
    f = await open(file, 'r')
  let size
  try {
    size = (await f.stat()).size
  } finally {
    await f.close()
  }
  const rows = [],
    check = (offset, n) => {
      if (!Number.isSafeInteger(offset) || offset < 0 || n < 0 || offset + n > size)
        throw Error('SAS5 archive index bounds')
      return { file, offset, size: n }
    }
  if (magic === 'iar ' || magic === 'war2') {
    const version = magic === 'iar ' ? h.readUInt16LE(4) : 0,
      count = h.readUInt32LE(magic === 'iar ' ? 28 : 12),
      step = magic === 'iar ' && version >= 3 ? 8 : 4,
      at = magic === 'iar ' ? 32 : h.readUInt32LE(4) + 8
    if (!count || count > 500000 || (magic === 'iar ' && (version < 1 || version > 4)))
      throw Error('SAS5 archive count/version')
    const b = await sasRange(file, at, (count + (magic === 'war2' ? 1 : 0)) * step),
      off = (i) => (step === 8 ? Number(b.readBigUInt64LE(i * step)) : b.readUInt32LE(i * step))
    for (let i = 0; i < count; i++) {
      const offset = off(i),
        end = i + 1 < count || magic === 'war2' ? off(i + 1) : size
      if (offset < at + b.length) throw Error('SAS5 entry overlaps index')
      rows.push({ ...check(offset, end - offset), id: i, version, magic })
    }
  } else if (magic === 'war ') {
    const count = h.readUInt32LE(8),
      step = h.readUInt32LE(12)
    if (!count || count > 500000 || step < 24 || step > 256) throw Error('SAS5 WAR layout')
    const b = await sasRange(file, 16, count * step)
    for (let i = 0; i < count; i++)
      rows.push({
        ...check(b.readUInt32LE(i * step), b.readUInt32LE(i * step + 4)),
        id: i,
        format: b[i * step + 20],
        magic,
      })
  } else if (magic === 'GAR ') {
    const at = Number(h.readBigUInt64LE(8)),
      n = (await sasRange(file, at, 12)).readUInt32LE(),
      table = await sasRange(file, at, 12 + n * 20),
      blocks = new Map()
    if (!n || n > 200000) throw Error('SAS5 GAR block count')
    for (let i = 0; i < n; i++) {
      const p = 12 + i * 20,
        id = table.readInt32LE(p),
        offset = Number(table.readBigUInt64LE(p + 4)),
        len = Number(table.readBigUInt64LE(p + 12))
      blocks.set(id, { file, offset, size: len })
    }
    const col = blocks.get(1)
    if (!col) throw Error('SAS5 GAR collection absent')
    const r = new SasReader(await sasRange(file, col.offset, col.size))
    r.u32()
    r.take(r.count(4 * 1024 * 1024))
    r.u32()
    const count = r.count()
    for (let i = 0; i < count; i++) {
      const props = {},
        len = r.count(1000)
      for (let j = 0; j < len; j++) {
        const id = r.u32(),
          b = r.take(r.count(1024 * 1024))
        props[id] = b[0] === 5 ? b.readInt32LE(1) : r.decoder.decode(b.subarray(1))
      }
      const e = blocks.get(props[0])
      if (!e || typeof props[4] !== 'string') throw Error('SAS5 GAR file entry')
      rows.push({ ...check(e.offset, e.size), id: props[0], name: props[4], magic })
    }
    if (r.p !== r.b.length) throw Error('SAS5 GAR directory trailing data')
  } else throw Error('SAS5 unknown archive ' + magic)
  return rows
}
export function sasUnpack(b, size, terminated = false) {
  if (size < 0 || size > MAX) throw Error('IAR unpack limit')
  const r = new SasReader(b),
    out = Buffer.alloc(size)
  let bits = 1,
    p = 0
  const bit = () => {
    if (bits === 1) bits = r.u16() | 0x10000
    const v = bits & 1
    bits >>>= 1
    return v
  }
  while (terminated || p < size) {
    if (bit()) {
      if (p >= size) throw Error('IAR literal output bounds')
      out[p++] = r.byte()
      continue
    }
    let distance, count
    if (bit()) {
      let tmp = bit()
      if (bit()) distance = 1
      else if (bit()) distance = 0x201
      else {
        tmp = (tmp << 1) | bit()
        if (bit()) distance = 0x401
        else {
          tmp = (tmp << 1) | bit()
          if (bit()) distance = 0x801
          else {
            distance = 0x1001
            tmp = (tmp << 1) | bit()
          }
        }
      }
      distance += (tmp << 8) | r.byte()
      if (bit()) count = 3
      else if (bit()) count = 4
      else if (bit()) count = 5
      else if (bit()) count = 6
      else if (bit()) count = 7 + bit()
      else if (bit()) count = 17 + r.byte()
      else count = 9 + (bit() << 2) + (bit() << 1) + bit()
    } else {
      count = 2
      if (bit()) distance = 0x100 + ((bit() << 10) | (bit() << 9) | (bit() << 8) | r.byte())
      else {
        distance = 1 + r.byte()
        if (distance === 256) {
          if (!terminated || p !== size || r.p !== b.length) throw Error('IAR compressed terminator/length mismatch')
          break
        }
      }
    }
    if (distance > p || p + count > size) throw Error('IAR backreference bounds')
    for (let i = 0; i < count; i++) {
      out[p] = out[p - distance]
      p++
    }
  }
  return out
}
export function sasImageHeader(b, version) {
  const flags = b.readUInt16LE(),
    bpp = { 2: 8, 28: 24, 60: 32 }[flags & 62],
    width = b.readUInt32LE(32),
    height = b.readUInt32LE(36),
    stride = b.readInt32LE(40),
    unpacked = b.readUInt32LE(8),
    paletteBytes = b.readUInt32LE(12),
    header = version === 1 ? 48 : version < 4 ? 64 : 72
  if (
    !bpp ||
    !width ||
    !height ||
    width * height > 32 * 1024 * 1024 ||
    (!(flags & 0x1000) && stride < Math.ceil((width * bpp) / 8)) ||
    stride * height > MAX ||
    unpacked > MAX ||
    paletteBytes > 1024 ||
    b.length < header
  )
    throw Error('IAR pixel/header bounds')
  return {
    flags,
    bpp,
    width,
    height,
    stride,
    unpacked,
    paletteBytes,
    header,
    x: -b.readInt32LE(24),
    y: -b.readInt32LE(28),
    compressed: !!b[3],
  }
}
export async function sasImage(entries, id, seen = new Set()) {
  if (seen.has(id) || seen.size >= 32 || !entries[id]) throw Error('IAR base image cycle or absent: ' + id)
  seen = new Set(seen).add(id)
  const e = entries[id],
    raw = await sasRange(e.file, e.offset, e.size),
    h = sasImageHeader(raw, e.version),
    palette = raw.subarray(h.header, h.header + h.paletteBytes),
    packed = raw.subarray(h.header + h.paletteBytes),
    data = h.compressed ? sasUnpack(packed, h.unpacked) : packed.subarray(0, h.unpacked)
  if (data.length !== h.unpacked) throw Error('IAR pixels truncated')
  let pixels = data
  if (h.flags & 0x800 && !(h.flags & 0x1000)) {
    const r = new SasReader(data),
      base = await sasImage(entries, r.u32(), seen),
      y = r.i32(),
      lines = r.count(h.height)
    pixels = Buffer.alloc(h.stride * h.height)
    if (base.bpp !== h.bpp) throw Error('IAR diff base BPP')
    const bytes = h.bpp / 8
    for (let yy = 0; yy < base.height; yy++) {
      const dy = yy + base.y - h.y
      if (dy < 0 || dy >= h.height) continue
      const dx = base.x - h.x,
        start = Math.max(0, -dx),
        end = Math.min(base.width, h.width - dx)
      if (end > start)
        base.pixels.copy(
          pixels,
          dy * h.stride + (dx + start) * bytes,
          yy * base.stride + start * bytes,
          yy * base.stride + end * bytes,
        )
    }
    if (y < 0 || y + lines > h.height) throw Error('IAR diff rows')
    for (let yy = 0; yy < lines; yy++) {
      const chunks = r.u16()
      let x = 0
      for (let j = 0; j < chunks; j++) {
        x += r.u16()
        const n = r.u16()
        if (x + n > h.width) throw Error('IAR diff span')
        r.take(n * bytes).copy(pixels, (y + yy) * h.stride + x * bytes)
        x += n
      }
    }
    if (r.p !== data.length) throw Error('IAR diff trailing bytes')
  } else if (h.flags & 0x1000) {
    const r = new SasReader(data),
      out = Buffer.alloc(h.width * h.height * 4)
    let dx = 0,
      dy = 0
    while (r.p < data.length) {
      const cmd = r.byte()
      if (cmd === 33) {
        dx += r.take(2).readInt16LE()
        dy += r.take(2).readInt16LE()
        continue
      }
      if (cmd !== 0 && cmd !== 32) throw Error('IAR composite opcode ' + cmd)
      const src = await sasImage(entries, r.u32(), seen),
        rgba = sasRgba(src)
      for (let yy = 0; yy < src.height; yy++)
        for (let xx = 0; xx < src.width; xx++) {
          const x = src.x + dx - h.x + xx,
            y = src.y + dy - h.y + yy
          if (x < 0 || y < 0 || x >= h.width || y >= h.height) continue
          const t = (y * h.width + x) * 4,
            s = (yy * src.width + xx) * 4
          if (cmd === 32) {
            out[t + 3] = rgba[s]
            continue
          }
          const a = rgba[s + 3] / 255,
            da = out[t + 3] / 255,
            alpha = a + da * (1 - a)
          for (let c = 0; c < 3; c++)
            out[t + c] = alpha ? Math.round((rgba[s + c] * a + out[t + c] * da * (1 - a)) / alpha) : 0
          out[t + 3] = Math.round(alpha * 255)
        }
    }
    return { ...h, bpp: 32, stride: h.width * 4, pixels: out, rgba: true, palette }
  }
  return { ...h, pixels, palette }
}
export function sasRgba(image) {
  const { width, height, stride, bpp, palette, pixels } = image
  if (image.rgba) return pixels
  const out = Buffer.alloc(width * height * 4),
    bytes = bpp / 8
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = y * stride + x * bytes,
        q = (y * width + x) * 4
      if (bpp === 8) {
        const v = pixels[p],
          step = palette.length / 256
        if (palette.length) {
          out[q] = palette[v * step + 2]
          out[q + 1] = palette[v * step + 1]
          out[q + 2] = palette[v * step]
        } else out.fill(v, q, q + 3)
        out[q + 3] = 255
      } else {
        out[q] = pixels[p + 2]
        out[q + 1] = pixels[p + 1]
        out[q + 2] = pixels[p]
        out[q + 3] = bpp === 32 ? pixels[p + 3] : 255
      }
    }
  return out
}
export async function sasImagePng(entries, id) {
  const im = await sasImage(entries, id)
  return encodePng(im.width, im.height, 4, sasRgba(im))
}
export function sasAudioBytes(raw, magic, format) {
  let b = raw
  if (magic === 'war2') {
    const id = b[0]
    format = id & 15
    b = b.subarray(id & 64 ? 13 : 1)
  }
  if (format === 2) {
    if (b.toString('ascii', 0, 4) !== 'OggS') throw Error('SAS5 Ogg header')
    return b
  }
  if (format !== 0) throw Error('SAS5 audio format ' + format)
  if (b.toString('ascii', 0, 4) === 'RIFF') return b
  if (b.length < 8) throw Error('SAS5 WAV truncated')
  const fmt = b.readUInt32LE(),
    data = b.readUInt32LE(4)
  if (fmt < 16 || fmt > 256 || 8 + fmt + data > b.length) throw Error('SAS5 WAV sizes')
  const out = Buffer.alloc(28 + fmt + data)
  out.write('RIFF')
  out.writeUInt32LE(out.length - 8, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(fmt, 16)
  b.copy(out, 20, 8, 8 + fmt)
  out.write('data', 20 + fmt)
  out.writeUInt32LE(data, 24 + fmt)
  b.copy(out, 28 + fmt, 8 + fmt, 8 + fmt + data)
  return out
}
