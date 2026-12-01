import { unityTransformPrefix } from './unity-scene.mjs'
// Resolve anchored UI geometry in the authored Canvas coordinate system.
export function nativeUiLayout(store, reference) {
  const cache = new Map(),
    identity = (o) => o.asset.file + ':' + o.pathId
  const read = async (go, seen = new Set()) => {
    const key = identity(go)
    if (cache.has(key)) return cache.get(key)
    if (seen.has(key) || seen.size > 100) throw Error('Native UI hierarchy cycle')
    seen = new Set(seen).add(key)
    const d = await store.decode(go),
      components = await Promise.all(d.m_Component.map((c) => store.ptr(go.asset, c.component))),
      tr = components.find((c) => [4, 224].includes(c?.classId))
    if (!tr) throw Error('Native UI transform absent')
    if (components.some((c) => c?.classId === 223)) {
      const v = { x: 0, y: 0, sx: 1, sy: 1, size: reference, pivot: { x: 0.5, y: 0.5 } }
      cache.set(key, v)
      return v
    }
    const t = tr.classId === 224 ? await store.decode(tr) : unityTransformPrefix(await store.data(tr)),
      parent = await store.ptr(tr.asset, t.m_Father || t.parent)
    let p = { x: 0, y: 0, sx: 1, sy: 1, size: reference, pivot: { x: 0.5, y: 0.5 } }
    if (parent) {
      const g = await store.ptr(parent.asset, unityTransformPrefix(await store.data(parent)).m_GameObject)
      if (g) p = await read(g, seen)
    }
    const v = place(t, p)
    cache.set(key, v)
    return v
  }
  const place = (t, p, { resetScale = false } = {}) => {
    const rotation = t.m_LocalRotation || t.rotation
    if (Math.abs(rotation.x) + Math.abs(rotation.y) + Math.abs(rotation.z) > 1e-5)
      throw Error('Native rotated UI layout unsupported')
    const scale = resetScale ? { x: 1, y: 1 } : t.m_LocalScale || t.scale
    if (t.m_AnchorMin) {
      const amin = t.m_AnchorMin,
        amax = t.m_AnchorMax,
        pivot = t.m_Pivot,
        size = [p.size[0] * (amax.x - amin.x) + t.m_SizeDelta.x, p.size[1] * (amax.y - amin.y) + t.m_SizeDelta.y]
      return {
        x: p.x + ((amin.x + (amax.x - amin.x) * pivot.x - p.pivot.x) * p.size[0] + t.m_AnchoredPosition.x) * p.sx,
        y: p.y + ((amin.y + (amax.y - amin.y) * pivot.y - p.pivot.y) * p.size[1] + t.m_AnchoredPosition.y) * p.sy,
        sx: p.sx * scale.x,
        sy: p.sy * scale.y,
        size,
        pivot,
      }
    }
    const pos = t.position
    return { ...p, x: p.x + pos.x * p.sx, y: p.y + pos.y * p.sy, sx: p.sx * scale.x, sy: p.sy * scale.y }
  }
  return { read, place }
}
