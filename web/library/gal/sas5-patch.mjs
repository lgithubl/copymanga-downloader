// SEP5 110000: independently reconstructed from the engine's data-only reader.
// Each patch references an original SEC5, not the preceding numbered patch.
import { sasSections, SasReader } from './sas5-data.mjs'
import { sasUnpack } from './sas5-archive.mjs'
const MAX = 64 * 1024 * 1024
export function sasCrypt(data, encrypt = false) {
  const out = Buffer.alloc(data.length)
  let key = 0
  for (let i = 0; i < data.length; i++) {
    const input = data[i],
      cipher = encrypt ? input ^ key : input
    out[i] = input ^ key
    key = (key + cipher + 18) & 255
  }
  return out
}
export function sasDelta(old, raw) {
  const r = new SasReader(raw),
    flags = r.byte(),
    sizes = Array.from({ length: 7 }, () => r.u32()),
    streams = []
  if (flags & ~7 || sizes.some((n) => n > MAX) || sizes[3] % 12) throw Error('SEP5 delta header bounds')
  for (let i = 0; i < 3; i++) {
    const packed = r.take(sizes[i]),
      decoded = flags & (1 << i) ? sasUnpack(packed, sizes[i + 3], true) : packed
    if (decoded.length !== sizes[i + 3]) throw Error('SEP5 stream length mismatch')
    streams.push(decoded)
  }
  if (r.p !== r.b.length) throw Error('SEP5 trailing delta bytes')
  const [control, diff, extra] = streams,
    out = Buffer.alloc(sizes[6])
  let oldPos = 0,
    newPos = 0,
    d = 0,
    e = 0
  for (let p = 0; p < control.length; p += 12) {
    const x = control.readInt32LE(p),
      y = control.readInt32LE(p + 4),
      z = control.readInt32LE(p + 8)
    if (x < 0 || y < 0 || newPos + x + y > out.length || d + x > diff.length || e + y > extra.length)
      throw Error('SEP5 delta span bounds')
    for (let i = 0; i < x; i++)
      out[newPos + i] =
        (diff[d + i] + (oldPos + i >= 0 && oldPos + i < old.length ? old[oldPos + i] : 0)) & 255
    newPos += x
    oldPos += x
    d += x
    extra.copy(out, newPos, e, e + y)
    newPos += y
    e += y
    oldPos += z
    if (!Number.isSafeInteger(oldPos) || Math.abs(oldPos) > MAX * 4) throw Error('SEP5 old position bounds')
  }
  if (newPos !== out.length || d !== diff.length || e !== extra.length)
    throw Error('SEP5 unconsumed delta data')
  return out
}
export function sasApplyPatch(base, patch, baseName) {
  const original = sasSections(base),
    delta = sasSections(patch, 'SEP5'),
    header = new SasReader(delta.sections.OLDF),
    oldSize = header.u32(),
    fingerprint = header.take(16).toString('hex'),
    name = header.str()
  if (
    header.p !== header.b.length ||
    oldSize !== base.length ||
    name.toLowerCase() !== baseName.toLowerCase()
  )
    throw Error('SEP5 original file identity/size mismatch')
  for (const tag of Object.keys(delta.sections))
    if (tag !== 'OLDF' && !(tag in original.sections)) throw Error('SEP5 unknown section: ' + tag)
  // OLDF's opaque 16 bytes are retained for diagnostics, not mislabeled as MD5.
  const chunks = [Buffer.from('SEC5'), Buffer.alloc(4)]
  chunks[1].writeUInt32LE(original.version)
  for (const [tag, oldRaw] of Object.entries(original.sections)) {
    let data = oldRaw
    if (tag !== 'ENDS') {
      const change = delta.sections[tag]
      if (!change?.length) throw Error('SEP5 section absent: ' + tag)
      const mode = change[0]
      if (mode > 2) throw Error('SEP5 section mode ' + mode)
      if (mode === 0) {
        if (change.length !== 1) throw Error('SEP5 unchanged payload')
      } else {
        const old = tag === 'CODE' ? sasCrypt(oldRaw) : oldRaw,
          payload = tag === 'CODE' ? sasCrypt(change.subarray(1)) : change.subarray(1)
        data = mode === 1 ? payload : sasDelta(old, payload)
        if (tag === 'CODE') data = sasCrypt(data, true)
      }
    }
    if (data.length > MAX) throw Error('SEP5 section output limit')
    const h = Buffer.alloc(8)
    h.write(tag)
    h.writeUInt32LE(data.length, 4)
    chunks.push(h, data)
  }
  return { data: Buffer.concat(chunks), originalName: name, oldSize, fingerprint }
}
