// Playback preferences only. Never rewrite the adapter's cached scene/timeline.
export function cleanNekoShake(value = {}) {
  const percent = (v, fallback, min) =>
    v !== '' && v != null && Number.isFinite(Number(v)) ? Math.max(min, Math.min(400, Number(v))) : fallback
  return {
    enabled: value?.enabled !== false,
    frequency: percent(value?.frequency, 100, 1),
    amplitude: percent(value?.amplitude, 100, 0),
  }
}
export function isNekoShake(cycle) {
  return !!(
    cycle?.loop &&
    Array.isArray(cycle.tracks) &&
    cycle.tracks.length &&
    (cycle.control === 'neko-shake' || String(cycle.key || '').startsWith('neko:')) &&
    cycle.tracks.every((t) => ['x', 'y'].includes(t.property))
  )
}
export function withNekoShake(spec, preferences) {
  if (!isNekoShake(spec?.cycle)) return spec
  const p = cleanNekoShake(preferences)
  if (!p.enabled || p.amplitude === 0) return { ...spec, cycle: null }
  if (p.frequency === 100 && p.amplitude === 100) return spec
  const frequency = p.frequency / 100,
    amplitude = p.amplitude / 100
  return {
    ...spec,
    cycle: {
      ...spec.cycle,
      period: spec.cycle.period / frequency,
      tracks: spec.cycle.tracks.map((t) => ({
        ...t,
        from: t.from * amplitude,
        to: t.to * amplitude,
        at: t.at / frequency,
        seconds: t.seconds / frequency,
      })),
    },
  }
}
