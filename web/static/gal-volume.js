// Shared browser-wide Gal audio preferences. `se` is the legacy combined
// voice/effects preference: a fallback, not a master-volume multiplier.
export const GAL_VOLUME_KEYS = Object.freeze({
  bgm: 'copymanga.gal.bgmVolume', se: 'copymanga.gal.seVolume',
  voice: 'copymanga.gal.voiceVolume', tts: 'copymanga.gal.ttsVolume',
  sfx: 'copymanga.gal.sfxVolume', bgse: 'copymanga.gal.bgseVolume',
  bgvoice: 'copymanga.gal.bgvoiceVolume', movie: 'copymanga.gal.movieVolume',
})

export function loadGalVolume(key, fallback = 1) {
  try {
    const raw = globalThis.localStorage?.getItem(GAL_VOLUME_KEYS[key])
    const value = Number(raw)
    return raw != null && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback
  } catch { return fallback }
}

export const loadGalVoiceVolume = () => loadGalVolume('voice', loadGalVolume('se', 1))

// Slider position -> perceptual gain, identical for player and list previews.
export const volumeGain = p => {
  const value = Number(p)
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) ** 2 : 0
}
