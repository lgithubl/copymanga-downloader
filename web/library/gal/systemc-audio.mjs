const norm = value => String(value ?? '').normalize('NFKC').trim()
const voiceId = value => {
  const match = /^(\d+)([a-z]?)$/i.exec(norm(value))
  return match && Number.isSafeInteger(Number(match[1])) ? { key: String(Number(match[1])) + match[2].toLowerCase(), number: Number(match[1]) } : null
}
// Character numbers are native row slots. In particular, an empty row zero is
// not a separator: dropping it makes every following speaker use another CV.
export function systemcCharacterRows(text) {
  return String(text || '').replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).map(row => row.trim().split(/\s+/)[0] || '')
}
export function systemcAudioIndex(media = {}, cvdiv = '') {
  const files = new Map(), divisions = new Map()
  for (const [key, src] of Object.entries(media)) {
    const match = /^cv(\d+)(?:_([^/]+))?\/(?:.*\/)?(\d+[a-z]?)\.(ogg|wav|mp3|opus)$/i.exec(norm(key))
    if (!match) continue
    const id = voiceId(match[3]), role = Number(match[1]), mapKey = role + ':' + id.key
    if (!files.has(mapKey)) files.set(mapKey, [])
    files.get(mapKey).push({ key, src, part: match[2] === undefined ? 0 : /^\d+$/.test(match[2]) ? Number(match[2]) : null, ext: match[4].toLowerCase() })
  }
  for (const raw of String(cvdiv).split(/\r\n|\n|\r/)) {
    const line = norm(raw)
    if (!line || /^(?:\/\/|#|;)/.test(line)) continue
    const match = /^(\d+)\s*:\s*([\d,\s]*)$/.exec(line)
    if (!match) throw Error('SystemC cvdiv row unsupported: ' + line)
    const boundaries = match[2].trim() ? match[2].split(',').map(s => Number(s.trim())) : []
    if (boundaries.some((v, i) => !Number.isSafeInteger(v) || v < 0 || i > 0 && v <= boundaries[i - 1]) || divisions.has(Number(match[1]))) throw Error('SystemC cvdiv boundaries invalid: ' + line)
    divisions.set(Number(match[1]), boundaries)
  }
  return { files, divisions }
}
export function systemcVoice(ctx, speaker, value) {
  const id = voiceId(value)
  if (!id) return { status: 'invalid-number' }
  if (id.number === 0) return { status: 'silent' }
  const role = (ctx.characters || []).findIndex(name => norm(name) === norm(speaker))
  if (role < 0) return { status: 'speaker-missing' }
  const index = ctx.audioIndex, candidates = index.files.get(role + ':' + id.key) || [], boundaries = index.divisions.get(role)
  const expectedPart = boundaries ? boundaries.filter(n => id.number >= n).length : 0
  const preferred = candidates.filter(c => c.part === expectedPart)
  let pool = preferred.length ? preferred : candidates
  // Prefer a playable original Ogg over an alternate encoding of the same CV.
  // Never choose the first archive when different partitions remain ambiguous.
  if (pool.length > 1 && new Set(pool.map(c => c.part)).size === 1) {
    const rank = ext => ['ogg', 'wav', 'mp3', 'opus'].indexOf(ext)
    const best = Math.min(...pool.map(c => rank(c.ext)))
    pool = pool.filter(c => rank(c.ext) === best)
  }
  if (pool.length === 1) return { status: 'found', role, expectedPart, ...pool[0] }
  return { status: pool.length ? 'ambiguous' : 'missing', role, expectedPart, candidates: pool.map(c => c.key) }
}
