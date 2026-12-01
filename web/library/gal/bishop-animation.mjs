// BSS-Composition contains independent BSS-Graphics frames, not a video codec.
import { bsgMetadata } from './bishop-graphics.mjs'
export async function bssFrames(handle, entry, initialHeader = null) {
  const read = async (offset, size) => {
    if (offset < 0 || offset + size > entry.size) throw Error('BSS frame outside entry')
    const b = Buffer.alloc(size)
    const r = await handle.read(b, 0, size, entry.offset + offset)
    if (r.bytesRead !== size) throw Error('BSS frame header truncated')
    return b
  }
  if (entry.size < 32) return []
  const header = initialHeader ? initialHeader.subarray(0, 32) : await read(0, 32)
  if (header.toString('ascii', 0, 16) !== 'BSS-Composition\0') return []
  const count = header[17]
  if (count <= 1) return []
  const frames = []
  let offset = 32
  for (let i = 0; i < count; i++) {
    const h = i === 0 && initialHeader?.length >= 96 ? initialHeader.subarray(32, 96) : await read(offset, 64),
      meta = bsgMetadata(h),
      size = 64 + h.readUInt32LE(54)
    if (offset + size > entry.size || meta.offset < 64 || meta.offset + meta.size > size)
      throw Error('BSS frame data outside composition')
    frames.push({ index: i, offset, size, width: meta.width, height: meta.height, x: meta.x, y: meta.y })
    offset += size
  }
  return frames
}
export async function indexBssImage(handle, entry) {
  const header = Buffer.alloc(Math.min(96, entry.size))
  let p = 0
  while (p < header.length) {
    const r = await handle.read(header, p, header.length - p, entry.offset + p)
    if (!r.bytesRead) throw Error('BSS image header truncated')
    p += r.bytesRead
  }
  const metadata = bsgMetadata(header)
  try {
    return { metadata, frames: await bssFrames(handle, entry, header) }
  } catch (error) {
    return { metadata, frames: [], animationError: error.message }
  }
}
const attributes = (s) => Object.fromEntries([...s.matchAll(/([a-z]+)\s*=\s*"([^"]*)"/gi)].map((m) => [m[1], m[2]]))
export function bishopTimeline(text, frames) {
  if (text.length > 1024 * 1024) throw Error('BISHOP animation definition too large')
  const root = /<layer\b([^>]*)>/i.exec(text)
  if (!root) throw Error('BISHOP animation layer missing')
  const a = attributes(root[1]),
    fps = Number(a.fps),
    begin = Number(a.begin),
    end = Number(a.end)
  if (
    !(fps >= 1 && fps <= 240) ||
    !Number.isInteger(begin) ||
    !Number.isInteger(end) ||
    begin < 0 ||
    end < begin ||
    end - begin > 10000
  )
    throw Error('BISHOP animation range/fps invalid')
  const keys = [...text.matchAll(/<frame\b([^>]*)\/?\s*>/gi)]
    .map((m) => attributes(m[1]))
    .map((a) => ({ no: Number(a.no), layer: Number(a.layer) }))
    .sort((a, b) => a.no - b.no)
  if (
    !keys.length ||
    keys.some(
      (k) => !Number.isInteger(k.no) || !Number.isInteger(k.layer) || k.layer < 0 || k.layer >= frames.length,
    ) ||
    new Set(keys.map((k) => k.no)).size !== keys.length
  )
    throw Error('BISHOP animation frame reference invalid')
  const timeline = []
  let active
  for (let n = begin; n <= end; n++) {
    const key = keys.find((k) => k.no === n)
    if (key) active = frames[key.layer]
    if (!active) throw Error('BISHOP animation initial frame missing')
    const previous = timeline.at(-1)
    if (previous?.src === active.src) previous.seconds += 1 / fps
    else timeline.push({ src: active.src, seconds: 1 / fps, placement: { x: active.x, y: active.y, anchor: [0, 0] } })
  }
  const count = Number(a.count || 0)
  if (!Number.isSafeInteger(count) || count < 0 || count > 10000) throw Error('BISHOP animation repeat count invalid')
  return {
    frames: timeline,
    minFrameSeconds: 1 / 240,
    loop: a.continue === 'true',
    ...(count ? { iterations: count } : {}),
  }
}
