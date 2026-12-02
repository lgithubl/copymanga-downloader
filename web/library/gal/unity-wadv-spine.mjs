import { unityUiImagePrefix } from './unity-scene.mjs'

// Verified against the native Spine.Unity 4.1 / 4.2 SkeletonGraphic fields.
// 4.2 inserts m_SkeletonColor before initialSkinName; reading it in a 4.1
// component consumes skin/animation bytes as floats and loses the model pose.
export function wadvSkeletonSettings(bytes, model) {
  const { r } = unityUiImagePrefix(bytes), version = String(model.version || '')
  if (!/^4\.[12]\./.test(version)) throw Error('WAdv SkeletonGraphic version unsupported: ' + version)
  for (let i = 0; i < 3; i++) r.ptr()
  if (version.startsWith('4.2.')) for (let i = 0; i < 4; i++) r.f()
  const skin = r.str(), flipX = r.bool(), flipY = r.bool(), animation = r.str(), loop = r.bool(), timeScale = r.f()
  if (!Number.isFinite(timeScale) || timeScale < 0 || timeScale > 1000) throw Error('WAdv SkeletonGraphic time scale invalid')
  if (skin && !model.skins.includes(skin)) throw Error('WAdv SkeletonGraphic skin absent: ' + skin)
  if (animation && !model.animations.some(a => a.name === animation)) throw Error('WAdv SkeletonGraphic animation absent: ' + animation)
  return { skin, flipX, flipY, animation, loop, timeScale }
}
