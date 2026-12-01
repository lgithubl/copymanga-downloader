// Declarative NekoSDK image-property CSV. No script evaluation or native SDK.
export function nekoMotion(text, base = {}, { loop = true, key = '' } = {}) {
  if (text.length > 1024 * 1024) throw Error('Neko motion definition too large')
  const rows = text
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean),
    tracks = [],
    unsupported = []
  if (rows.length > 4096) throw Error('Neko motion row limit')
  for (const line of rows) {
    const p = line.split(',').map((s) => s.trim()),
      kind = p[0]
    if (!['relative_pos_x', 'relative_pos_y', 'scale'].includes(kind)) {
      unsupported.push(kind)
      continue
    }
    const scale = kind === 'scale',
      at = Number(p[scale ? 4 : 2]) / 1000,
      seconds = Number(p[scale ? 5 : 3]) / 1000,
      target = Number(p[1]),
      easing = p[scale ? 6 : 4]
    if (
      ![at, seconds, target].every(Number.isFinite) ||
      at < 0 ||
      seconds <= 0 ||
      at + seconds > 120 ||
      !['linear', 'liner'].includes(easing) ||
      (scale && (p[2] !== 'center' || p[3] !== 'center'))
    ) {
      unsupported.push(line)
      continue
    }
    for (const property of scale ? ['scaleX', 'scaleY'] : [kind.endsWith('_x') ? 'x' : 'y']) {
      const initial = scale ? 1 : 0,
        previous = tracks.filter((t) => t.property === property).at(-1),
        from = previous?.to ?? initial,
        to = scale ? target / (Number(base[property]) || 1) : from + target
      tracks.push({ property, from, to, at, seconds })
    }
  }
  return {
    cycle: tracks.length
      ? {
          key,
          tracks,
          period: Math.max(...tracks.map((t) => t.at + t.seconds)),
          loop,
          ...(loop && tracks.every((t) => ['x', 'y'].includes(t.property)) ? { control: 'neko-shake' } : {}),
        }
      : null,
    unsupported,
  }
}
