// Shared native SkeletonDataAsset -> Spine resources. No scene/game naming rules.
import path from 'node:path'
import { monoHeader, readTextObject } from './unity-io.mjs'
import { spineJsonInfo } from './kaiju-data.mjs'
import { spineMetadata } from './spine-metadata.mjs'
export function nativeSpineModels({ store, add, object }) {
  const models = {},
    cache = new Map()
  const read = async (o) => {
    const id = path.basename(o.asset.entry?.name || o.asset.file) + ':' + o.pathId
    if (cache.has(id)) return cache.get(id)
    if ((await store.type(o)) !== 'SkeletonDataAsset') throw Error('Native Spine data asset type mismatch')
    const h = monoHeader(await store.data(o)),
      r = h.r,
      refs = r.list(() => r.ptr(), 64),
      scale = r.f(),
      data = await store.ptr(o.asset, r.ptr())
    if (!refs.length || data?.classId !== 49) throw Error('Native Spine skeleton or atlas absent')
    const text = readTextObject(await store.data(data)),
      base = 'Spine/' + id.replace(/[^\w.-]/g, '_') + '/',
      skel = add(
        base + 'skeleton.skel',
        { file: data.asset.file, offset: data.offset, size: data.size },
        async () => text.bytes,
      ),
      atlases = [],
      textureMap = {}
    for (const ref of refs) {
      const atlasObject = await store.ptr(o.asset, ref)
      if (!atlasObject) throw Error('Native Spine atlas absent')
      const ar = monoHeader(await store.data(atlasObject)).r,
        mode = ar.i()
      ar.ptr()
      const at = await store.ptr(atlasObject.asset, ar.ptr()),
        materials = ar.list(() => ar.ptr(), 256)
      ar.end()
      if (mode !== 0 || at?.classId !== 49) throw Error('Native Spine atlas layout unsupported')
      const atlas = readTextObject(await store.data(at)).text,
        names = [...atlas.replace(/\r/g, '').matchAll(/(?:^|\n\n)([^\n]+\.png)\n/g)].map((m) => m[1])
      if (names.length !== materials.length) throw Error('Native Spine page/material count mismatch')
      for (const [i, name] of names.entries()) {
        const material = await store.ptr(atlasObject.asset, materials[i])
        if (material?.classId !== 21) throw Error('Native Spine material absent')
        const d = await store.decode(material),
          ptr = d.m_SavedProperties?.m_TexEnvs?.find((t) => t.first === '_MainTex')?.second?.m_Texture,
          texture = ptr && (await store.ptr(material.asset, ptr))
        if (texture?.classId !== 28 || textureMap[name])
          throw Error('Native Spine texture absent or duplicate: ' + name)
        textureMap[name] = object(base + 'Textures/' + name, texture)
      }
      atlases.push(atlas)
    }
    const atlasText = atlases.join('\n\n'),
      atlas = add(
        base + 'skeleton.atlas',
        { file: o.asset.file, offset: o.offset, size: o.size, identity: id + ':atlas' },
        async () => Buffer.from(atlasText),
      ),
      info = text.bytes[0] === 123 ? spineJsonInfo(text.bytes) : await spineMetadata(text.bytes, atlasText),
      model = { id, name: h.name, scale, skel, atlas, textureMap, ...info }
    cache.set(id, model)
    models[id] = model
    return model
  }
  return { models, read }
}
