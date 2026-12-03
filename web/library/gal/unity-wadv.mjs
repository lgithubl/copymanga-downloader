import path from 'node:path'
import { monoHeader, readTextObject } from './unity-io.mjs'
import { decodeWadvControllers } from './unity-wadv-schema.mjs'
import { nativeSpineModels } from './unity-spine-model.mjs'
import { wadvSkeletonSettings } from './unity-wadv-spine.mjs'
import { nativeUiLayout } from './unity-ui-layout.mjs'
import { unityUiImagePrefix, unityTransformPrefix } from './unity-scene.mjs'
export async function indexWadv(api) {
  const { store, scripts, object, add, catalog } = api,
    paths = await store.resourcePaths(),
    tables = {},
    touch = {},
    movieTables = {},
    media = {},
    prefabs = {},
    warnings = [],
    scene = await store.asset('level0'),
    controllerObjects = {}
  const referenceAssets = new Map([[0, scene]])
  for (const [i, external] of scene.externals.entries()) {
    const name = external.replaceAll('\\', '/').split('/').at(-1)
    if (store.files.has(name.toLowerCase()) || store.cabs.has(name.toLowerCase()))
      referenceAssets.set(i + 1, await store.asset(name))
  }
  for (const o of scene.objects.filter((o) => o.classId === 114)) {
    const type = await store.type(o)
    if (['WAdvSystem', 'CGCtrl'].includes(type)) {
      if (controllerObjects[type]) throw Error('Duplicate WAdv controller: ' + type)
      controllerObjects[type] = { bytes: await store.data(o), source: path.basename(o.asset.file) + ':' + o.pathId, asset: scene, referenceAssets }
    }
  }
  const tableRecords = []
  for (const row of paths) {
    if (row.object.classId !== 114) continue
    const type = await store.type(row.object)
    if (['SceneMasterTable', 'BustupMasterTable', 'MovieMasterTable'].includes(type))
      tableRecords.push({ object: row.object, type, source: row.name, bytes: await store.data(row.object) })
  }
  const { controllers, tableData, profile: controllerProfile, tableProfiles } = decodeWadvControllers(controllerObjects, tableRecords)
  const decodedTables = new Map(tableRecords.map((record, i) => [record.object, tableData[i]]))
  let stage = null
  for (const o of scene.objects.filter((o) => o.classId === 114))
    if ((await store.type(o)) === 'CanvasScaler') {
      const r = monoHeader(await store.data(o)).r,
        mode = r.i()
      r.f()
      r.f()
      const size = [r.f(), r.f()]
      if (mode !== 1 || size.some((v) => !Number.isFinite(v) || v <= 0))
        throw Error('WAdvSystem canvas scaling mode unsupported')
      if (stage && stage.some((v, i) => v !== size[i])) throw Error('WAdvSystem multiple canvas scales')
      stage = size
    }
  if (!stage) throw Error('WAdvSystem reference canvas absent')
  const layout = nativeUiLayout(store, stage),
    parents = []
  for (const key of ['bustUpPosObject', 'bustUpPosObject2', 'bustUpPosObject3']) {
    const go = await store.ptr(scene, controllers.WAdvSystem[key])
    parents.push(go ? await layout.read(go) : null)
  }
  for (const row of paths) {
    const o = row.object,
      key = row.name.toLowerCase()
    if (o.classId === 114) {
      const type = await store.type(o)
      if (!['SceneMasterTable', 'BustupMasterTable', 'MovieMasterTable'].includes(type)) continue
      const d = decodedTables.get(o),
        id = row.name.split('/').at(-1)
      if (type === 'SceneMasterTable') {
        const n = d.message.length
        if (!n || Object.entries(d).some(([k, v]) => Array.isArray(v) && v.length > 0 && v.length !== n))
          throw Error('WAdvSystem parallel column lengths differ: ' + id)
        tables[id] = Object.fromEntries(Object.entries(d).filter(([k]) => !['gameObject', 'script'].includes(k)))
      } else (type === 'BustupMasterTable' ? touch : movieTables)[id] = d
    }
    if ([28, 213, 83].includes(o.classId) && !media[key])
      media[key] = object(
        (o.classId === 83 ? 'Audio/' : 'Images/') + row.name + (o.classId === 83 ? '.ogg' : '.png'),
        o,
      )
  }
  const spine = nativeSpineModels(api),
    spineBranches = new Map()
  async function hasSpine(go, seen = new Set()) {
    const key = go.asset.file + ':' + go.pathId
    if (spineBranches.has(key)) return spineBranches.get(key)
    if (seen.has(key) || seen.size > 80) throw Error('WAdvSystem cyclic prefab')
    seen = new Set(seen).add(key)
    const d = await store.decode(go),
      cs = await Promise.all(d.m_Component.map((c) => store.ptr(go.asset, c.component)))
    for (const c of cs)
      if (c?.classId === 114 && (await store.type(c)) === 'SkeletonGraphic') {
        if (unityUiImagePrefix(await store.data(c)).sprite.m_PathID !== '0') {
          spineBranches.set(key, true)
          return true
        }
      }
    for (const c of cs.filter((c) => [4, 224].includes(c?.classId)))
      for (const ref of unityTransformPrefix(await store.data(c)).m_Children) {
        const tr = await store.ptr(c.asset, ref),
          child = tr && (await store.ptr(tr.asset, unityTransformPrefix(await store.data(tr)).m_GameObject))
        if (child && (await hasSpine(child, seen))) {
          spineBranches.set(key, true)
          return true
        }
      }
    spineBranches.set(key, false)
    return false
  }
  async function prefab(go, parent, root = true, seen = new Set()) {
    if (go && !(await hasSpine(go))) return []
    if (!go || seen.size > 80 || seen.has(go.pathId)) throw Error('WAdvSystem prefab hierarchy cycle')
    seen = new Set(seen).add(go.pathId)
    const d = await store.decode(go),
      components = await Promise.all(d.m_Component.map((c) => store.ptr(go.asset, c.component))),
      tr = components.find((c) => [224, 4].includes(c?.classId)),
      t = tr ? (tr.classId === 224 ? await store.decode(tr) : unityTransformPrefix(await store.data(tr))) : null,
      p = t ? layout.place(t, parent, { resetScale: root }) : parent,
      found = []
    for (const c of components) {
      if (c?.classId !== 114 || (await store.type(c)) !== 'SkeletonGraphic') continue
      const ui = unityUiImagePrefix(await store.data(c)),
        asset = await store.ptr(c.asset, ui.sprite)
      if (!asset) continue
      const model = await spine.read(asset),
        { skin, flipX, flipY, animation, loop, timeScale } = wadvSkeletonSettings(await store.data(c), model)
      found.push({
        model: model.id,
        skin,
        animation,
        loop,
        timeScale,
        stage,
        place: {
          x: p.x,
          y: p.y,
          scale: Math.abs(p.sx) * model.scale * 100,
          scaleX: Math.sign(p.sx) * (flipX ? -1 : 1),
          scaleY: (p.sy / Math.abs(p.sx)) * (flipY ? -1 : 1),
        },
      })
    }
    if (tr)
      for (const ref of t.m_Children || []) {
        const child = await store.ptr(tr.asset, ref),
          g = child && (await store.ptr(child.asset, unityTransformPrefix(await store.data(child)).m_GameObject))
        if (g) found.push(...(await prefab(g, p, false, seen)))
      }
    return found
  }
  for (const row of paths.filter((r) => r.object.classId === 1)) {
    const key = row.name.toLowerCase(),
      slots = []
    for (const parent of parents) {
      if (!parent) {
        slots.push([])
        continue
      }
      slots.push(await prefab(row.object, parent))
    }
    if (slots.some((s) => s.length)) prefabs[key] = slots
  }
  // Addressables media remain lazy: indexing a scene never decodes every voice/texture bundle.
  const catalogSeen = new Set()
  for (const location of catalog) {
    if (catalogSeen.has(location.internal)) continue
    catalogSeen.add(location.internal)
    const ext = path.extname(location.internal).toLowerCase(),
      isAudio = ['.wav', '.mp3', '.ogg'].includes(ext),
      isImage = ['.png', '.jpg', '.jpeg'].includes(ext),
      isVideo = ['.mp4', '.webm'].includes(ext)
    if (!isAudio && !isImage && !isVideo) continue
    const stem = path.basename(location.internal, ext),
      name = String(location.internal)
        .replace(/^.*?Original_Resource\//i, '')
        .replace(/\.[^.]+$/, '')
        .toLowerCase(),
      src = add(
        (isAudio ? 'Audio/' : isVideo ? 'Video/' : 'Images/') + name + (isAudio ? '.ogg' : isVideo ? ext : '.png'),
        { file: store.files.get(location.bundles[0]?.toLowerCase()), identity: location.internal },
        async () => {
          const o = await store.catalogAsset(location)
          if (isVideo) {
            const d = await store.decode(o),
              source = d.m_ExternalResources || d.m_Resource
            if (!source) throw Error('WAdvSystem video stream missing')
            return store.stream(o, source)
          }
          return store.media(o)
        },
      )
    media[name] = src
    const alias =
      (isAudio
        ? /bgm/i.test(location.internal)
          ? 'bgm/'
          : /voice/i.test(location.internal)
            ? 'voice/'
            : 'se/'
        : isVideo
          ? 'movie/'
          : 'bg/') + stem.toLowerCase()
    if (!media[alias]) media[alias] = src
  }
  const tableIds = new Map(Object.keys(tables).map((id) => [id.toLowerCase(), id])),
    active = new Set(),
    touchIds = new Set(),
    nativeRecall = controllers.CGCtrl.reCollectionModeExecutionFileName ?? controllers.CGCtrl.reCollectionModeCheckFileName ?? [],
    variants = id => {
      const base = String(id || '').replace(/_(?:en|zh)$/i, '')
      return typeof controllers.WAdvSystem.language === 'string'
        ? [base, base + '_en', base + '_zh'].map(v => tableIds.get(v.toLowerCase())).filter(Boolean)
        : [tableIds.get(String(id || '').toLowerCase())].filter(Boolean)
    },
    recall = [...new Set(nativeRecall.filter(Boolean).flatMap(variants))],
    queue = [...variants(controllers.WAdvSystem.startScript), ...recall]
  while (queue.length) {
    const id = tableIds.get(
      String(queue.shift() || '')
        .split(':')[0]
        .toLowerCase(),
    )
    if (!id || active.has(id)) continue
    active.add(id)
    const table = tables[id]
    for (const key of ['next_scene', 'select_destination1', 'select_destination2', 'select_destination3'])
      for (const target of table[key] || []) if (target) queue.push(target)
    for (const key of ['f_bustup', 'f_bustup2', 'f_bustup3'])
      for (const value of table[key] || []) {
        const tid = value.split(':')[1]
        if (tid && touch[tid]) {
          touchIds.add(tid)
          for (const part of ['head', 'lip', 'bust', 'hip']) queue.push(...(touch[tid][part + '_scene'] || []))
        }
      }
    for (const key of ['f_extra', 'b_extra'])
      for (const value of table[key] || []) {
        const m = /^(extraJump[23]?)([AB]?)$/.exec(value)
        if (m) {
          const prefix = m[1] + m[2]
          for (const [k, v] of Object.entries(controllers.WAdvSystem))
            if (k.startsWith(prefix) && typeof v === 'string') queue.push(v)
        }
      }
  }
  for (const [id, table] of Object.entries(tables).filter(([id]) => active.has(id)))
    scripts.push({ name: id + '.wadv', data: { format: 'wadv-table/1', id, table } })
  for (const source of [...scripts])
    for (let row = 0; row < source.data.table.message.length; row++)
      for (let slot = 1; slot <= 3; slot++) {
        const binding = source.data.table['f_bustup' + (slot === 1 ? '' : slot)]?.[row],
          id = binding?.split(':')[1]
        if (id && touchIds.has(id))
          scripts.push({
            name: 'interaction/' + source.data.id + '-' + row + '-' + slot + '.wadv',
            data: {
              format: 'wadv-table/1',
              kind: 'interaction',
              id: source.data.id + '-' + row + '-' + slot,
              sourceId: source.data.id,
              row,
              slot,
              touchId: id,
            },
          })
      }
  const covers = controllers.CGCtrl.cgModeCheckFileName || []
  api.context = {
    schemaProfiles: { controller: controllerProfile, tables: tableProfiles },
    format: 'wadv-context/1',
    stage,
    sourceTables: Object.fromEntries(Object.entries(tables).filter(([id]) => active.has(id))),
    touch,
    movieTables,
    media,
    prefabs,
    models: spine.models,
    recall,
    covers,
    scenes: scripts.map((s) => ({
      id: s.data.id,
      kind: s.data.kind,
      sourceId: s.data.sourceId,
      row: s.data.row,
      slot: s.data.slot,
      touchId: s.data.touchId,
      script: api.cfg.dir + '/script/' + s.name,
    })),
    warnings,
    excludedTables: Object.keys(tables).filter((id) => !active.has(id)),
    touchIds: [...touchIds],
    controller: controllers.WAdvSystem,
  }
}
