// ExHIBIT AiFS TOC -> sparse audio data archives (format reference GARbro ArcGRP.cs, MIT).
export function exhibitGrpIndex(b) {
  if (b.length < 16 || b.subarray(0, 4).toString() !== 'AiFS') throw Error('ExHIBIT GRP TOC signature')
  const groups = b.readUInt32LE(12)
  if (groups > 4096) throw Error('ExHIBIT GRP group count')
  let p = 16
  const out = []
  for (let g = 0; g < groups; g++) {
    if (p + 4 > b.length) throw Error('ExHIBIT GRP group truncated')
    if (b.readUInt32LE(p) === 0x1000000) p += 4
    if (p + 16 > b.length) throw Error('ExHIBIT GRP header truncated')
    const archive = b.readUInt32LE(p),
      start = b.readUInt32LE(p + 4),
      count = b.readUInt32LE(p + 12)
    p += 16
    if (!archive || count > 1000000 || p + count * 8 > b.length) throw Error('ExHIBIT GRP entry bounds')
    for (let i = 0; i < count; i++) {
      const offset = b.readUInt32LE(p + i * 8),
        size = b.readUInt32LE(p + i * 8 + 4)
      if (size) out.push({ archive, id: start + i, offset, size })
    }
    p += count * 8
  }
  if (p !== b.length) throw Error('ExHIBIT GRP trailing bytes')
  return out
}
