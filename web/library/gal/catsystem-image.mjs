import { spawn } from 'node:child_process'
import { inflateRawSync } from 'node:zlib'
import { catCrc32 } from './catsystem-zip.mjs'
import { encodePng } from './bgi.mjs'
// ATX is an ordinary nested ZIP. Bounds/CRC also apply to its inner members.
export function catAtx(data) {
  let end = -1
  for (let p = data.length - 22; p >= Math.max(0, data.length - 65557); p--)
    if (data.readUInt32LE(p) === 0x06054b50) {
      end = p
      break
    }
  if (end < 0) throw Error('CatSystem ATX directory absent')
  const count = data.readUInt16LE(end + 10),
    files = new Map()
  let p = data.readUInt32LE(end + 16)
  if (count > 10000) throw Error('CatSystem ATX member count')
  for (let i = 0; i < count; i++) {
    if (p + 46 > end || data.readUInt32LE(p) !== 0x02014b50) throw Error('CatSystem ATX directory bounds')
    const packed = data.readUInt32LE(p + 20),
      size = data.readUInt32LE(p + 24),
      n = data.readUInt16LE(p + 28),
      x = data.readUInt16LE(p + 30),
      c = data.readUInt16LE(p + 32),
      off = data.readUInt32LE(p + 42),
      method = data.readUInt16LE(p + 10),
      crc = data.readUInt32LE(p + 16)
    if (
      p + 46 + n + x + c > end ||
      off + 30 > p ||
      size > 128 * 1024 * 1024 ||
      data.readUInt32LE(off) !== 0x04034b50 ||
      data.readUInt16LE(p + 8) & 1
    )
      throw Error('CatSystem ATX member bounds')
    const name = data.toString('utf8', p + 46, p + 46 + n),
      start = off + 30 + data.readUInt16LE(off + 26) + data.readUInt16LE(off + 28)
    if (start + packed > p || ![0, 8].includes(method)) throw Error('CatSystem ATX payload bounds')
    files.set(name, () => {
      const raw = data.subarray(start, start + packed),
        out = method === 8 ? inflateRawSync(raw, { maxOutputLength: size + 1 }) : raw
      if (out.length !== size || catCrc32(out) !== crc) throw Error('CatSystem ATX CRC mismatch')
      return out
    })
    p += 46 + n + x + c
  }
  const meta = files.get('atlas.json')
  if (!meta) throw Error('CatSystem ATX atlas.json absent (protobuf-only ATX unsupported)')
  const atlas = JSON.parse(meta().toString('utf8')),
    w = atlas.Canvas?.Width,
    h = atlas.Canvas?.Height
  if (
    ![w, h].every((n) => Number.isInteger(n) && n > 0 && n <= 16384) ||
    w * h > 32 * 1024 * 1024 ||
    !Array.isArray(atlas.Block) ||
    atlas.Block.length > 4096
  )
    throw Error('CatSystem ATX canvas bounds')
  return { atlas, files }
}
export function catRgba(data, width, height) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width * height > 32 * 1024 * 1024
  )
    throw Error('CatSystem texture dimensions')
  return new Promise((resolve, reject) => {
    const child = spawn(
        'ffmpeg',
        [
          '-v',
          'error',
          '-nostdin',
          '-protocol_whitelist',
          'pipe',
          '-i',
          'pipe:0',
          '-frames:v',
          '1',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgba',
          'pipe:1',
        ],
        { stdio: ['pipe', 'pipe', 'pipe'] },
      ),
      parts = []
    let size = 0,
      error = '',
      failed = false
    const fail = (e) => {
        if (failed) return
        failed = true
        clearTimeout(timer)
        child.kill('SIGTERM')
        reject(e)
      },
      timer = setTimeout(() => fail(Error('CatSystem existing ffmpeg texture timeout')), 60000)
    child.stdout.on('data', (b) => {
      size += b.length
      if (size > width * height * 4) fail(Error('CatSystem texture exceeds declared dimensions'))
      else parts.push(b)
    })
    child.stderr.on('data', (b) => {
      if (error.length < 4096) error += b
    })
    child.on('error', fail)
    child.stdin.on('error', () => {})
    child.on('close', (code) => {
      clearTimeout(timer)
      if (failed) return
      if (code || size !== width * height * 4) reject(Error('CatSystem texture conversion: ' + error))
      else resolve(Buffer.concat(parts))
    })
    child.stdin.end(data)
  })
}
export async function catAtxPng(data, selectors = []) {
  const { atlas, files } = catAtx(data),
    w = atlas.Canvas.Width,
    h = atlas.Canvas.Height,
    out = Buffer.alloc(w * h * 4),
    textures = new Map()
  // Blocks are separate source layers, not all alternative CG expressions at
  // once. First (largest priority) is the default composition.
  const all = [...atlas.Block].sort((a, b) => b.priority - a.priority),
    blocks = selectors.length
      ? all.filter((b) => selectors.some((v, i) => b.filename === i + '_' + v))
      : all.slice(0, 1)
  if (!blocks.length || blocks.some((b) => b.Mesh.length > 200000))
    throw Error('CatSystem ATX requested block absent or out of bounds')
  for (const block of blocks)
    for (const m of block.Mesh) {
      if (!textures.has(m.texNo)) {
        const raw = (files.get('tex' + m.texNo + '.png') || files.get('tex' + m.texNo + '.webp'))?.()
        if (!raw) throw Error('CatSystem ATX texture absent')
        // ATX PNGs carry dimensions directly. WebP uses its VP8X lossless header.
        let tw, th
        if (raw.toString('hex', 0, 8) === '89504e470d0a1a0a') {
          tw = raw.readUInt32BE(16)
          th = raw.readUInt32BE(20)
        } else if (raw.toString('ascii', 12, 16) === 'VP8X') {
          tw = 1 + raw.readUIntLE(24, 3)
          th = 1 + raw.readUIntLE(27, 3)
        } else if (raw.toString('ascii', 12, 16) === 'VP8L') {
          const bits = raw.readUInt32LE(21)
          tw = (bits & 16383) + 1
          th = ((bits >>> 14) & 16383) + 1
        } else if (raw.toString('ascii', 12, 16) === 'VP8 ' && raw.toString('hex', 23, 26) === '9d012a') {
          tw = raw.readUInt16LE(26) & 16383
          th = raw.readUInt16LE(28) & 16383
        } else throw Error('CatSystem ATX texture header unsupported')
        textures.set(m.texNo, { w: tw, h: th, data: await catRgba(raw, tw, th) })
      }
      const tex = textures.get(m.texNo),
        sx = Math.round(m.texU1 * tex.w),
        sy = Math.round(m.texV1 * tex.h),
        mw = Math.round((m.texU2 - m.texU1) * tex.w),
        mh = Math.round((m.texV2 - m.texV1) * tex.h),
        dx = Math.round(m.srcOffsetX + block.offsetX),
        dy = Math.round(m.srcOffsetY + block.offsetY)
      if (
        ![sx, sy, mw, mh, dx, dy].every(Number.isFinite) ||
        sx < 0 ||
        sy < 0 ||
        sx + mw > tex.w ||
        sy + mh > tex.h ||
        mw < 0 ||
        mh < 0
      )
        throw Error('CatSystem ATX mesh bounds')
      for (let y = 0; y < mh; y++) {
        if (dy + y < 0 || dy + y >= h) continue
        const x0 = Math.max(0, -dx),
          x1 = Math.min(mw, w - dx)
        for (let x = x0; x < x1; x++) {
          const from = ((sy + y) * tex.w + sx + x) * 4,
            to = ((dy + y) * w + dx + x) * 4,
            a = tex.data[from + 3] / 255,
            old = out[to + 3] / 255,
            result = a + old * (1 - a)
          if (!result) continue
          for (let c = 0; c < 3; c++)
            out[to + c] = Math.round((tex.data[from + c] * a + out[to + c] * old * (1 - a)) / result)
          out[to + 3] = Math.round(result * 255)
        }
      }
    }
  return encodePng(w, h, 4, out)
}
