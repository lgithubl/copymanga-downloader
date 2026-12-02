import { monoHeader } from './unity-io.mjs'

// Spine 3.x/4.1 stores atlasFile + materials. Newer builds prepend the
// texture-loading mode and loader reference. Read complete objects so the
// first bytes of an old pointer cannot masquerade as a new mode/loader.
export function readNativeSpineAtlas(bytes) {
  const matches = [], errors = []
  for (const layout of ['loader', 'direct']) {
    try {
      const r = monoHeader(bytes).r
      if (layout === 'loader') {
        const mode = r.i()
        r.ptr()
        if (mode !== 0) throw Error('Spine on-demand atlas textures unsupported: ' + mode)
      }
      const atlasFile = r.ptr(), materials = r.list(() => r.ptr(), 256)
      r.end()
      if (atlasFile.m_PathID === '0' || !materials.length || materials.some(p => p.m_PathID === '0')) throw Error('Spine atlas references missing')
      matches.push({ layout, atlasFile, materials })
    } catch (e) { errors.push(layout + ': ' + e.message) }
  }
  if (matches.length !== 1) throw Error('Native Spine atlas layout ' + (matches.length ? 'ambiguous' : 'unsupported') + '; ' + errors.join('; '))
  return matches[0]
}
