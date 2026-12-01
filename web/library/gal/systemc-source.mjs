// SystemC author ACT sources retained alongside compiled SPT bytecode.
// Split on native scene boundaries; preserve source line numbers for diagnostics.
export function systemcScenes(text, source = '') {
  const scenes = []
  let current = null
  for (const [line, raw] of String(text)
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .entries()) {
    const s = raw.split('//')[0].trim(),
      m = /^\*\*\*(SC|SS)_([A-Z]\d+_\d+)(?:_(.*))?$/.exec(s)
    if (m) {
      current = {
        id: m[2],
        kind: m[1] === 'SS' ? 'choice' : 'scene',
        next: m[3] || '',
        source,
        title: raw.includes('//') ? raw.slice(raw.indexOf('//') + 2).trim() : m[2],
        sourceLine: line + 1,
        lines: [],
      }
      scenes.push(current)
      continue
    }
    if (current)
      current.lines.push({
        line: line + 1,
        text: s,
        comment: raw.includes('//') ? raw.slice(raw.indexOf('//') + 2).trim() : '',
      })
  }
  const seen = new Set()
  for (const s of scenes) {
    if (seen.has(s.id)) throw Error('SystemC duplicate author scene: ' + s.id)
    seen.add(s.id)
  }
  return scenes
}
export function systemcSpt(data) {
  const b = Buffer.from(data)
  if (b.length < 4) throw Error('SystemC SPT header truncated')
  const n = b.readUInt32LE()
  if (n > 200000 || 4 + n * 32 !== b.length) throw Error('SystemC SPT record bounds')
  return Array.from({ length: n }, (_, i) => Array.from({ length: 8 }, (_, j) => b.readInt32LE(4 + i * 32 + j * 4)))
}
