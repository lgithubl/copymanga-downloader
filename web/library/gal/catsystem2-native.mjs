import path from 'node:path'
import sharp from 'sharp'
import { kifIndex, kifEntry, kifExeKey, catSceneRecords, catFesText } from './catsystem2-assets.mjs'
import { hg3Png } from './catsystem2-hg3.mjs'
import { readCatPsz } from './catsystem-psb.mjs'
import { convertEmotePsb } from './emote-psb.mjs'
import { catSections, catText } from './catsystem-native.mjs'
import { nativeVideoMp4 } from './native-video.mjs'
import { prepare, parse } from './adapters/catsystem2-cst.mjs'
const safe = (n) =>
  typeof n === 'string' &&
  n &&
  !path.isAbsolute(n) &&
  !n.includes('\\') &&
  !n.split('/').some((s) => !s || s === '.' || s === '..')
export async function indexCatSystem2(api) {
  const { root, cfg, names, scripts, media, add } = api,
    opts = cfg.nativeOptions || {},
    encoding = opts.encoding || cfg.encoding || 'shift_jis',
    base = names.filter((n) => !n.includes('/') && /\.int$/i.test(n) && !/^update/i.test(n)),
    autoPatches = names
      .filter((n) => !n.includes('/') && /^update\d+\.int$/i.test(n))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
    patches = opts.patches ?? autoPatches,
    candidates = opts.keySources?.length
      ? opts.keySources
      : names
          .filter(
            (n) =>
              n.split('/').length <= 2 &&
              /\.exe$/i.test(n) &&
              !/(?:^|\/)(?:bootmenu|unins|setup|config)/i.test(n),
          )
          .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
  if (!base.some((n) => /^scene\.int$/i.test(n))) throw Error('Native CatSystem2 scene.int absent')
  if (!Array.isArray(patches) || patches.length > 64 || patches.some((n) => !safe(n) || !names.includes(n)))
    throw Error('CatSystem2 patch source invalid/missing')
  const probe = base.find((n) => /^scene\.int$/i.test(n))
  let key = null,
    keySource = '',
    errors = []
  for (const n of candidates.slice(0, 24)) {
    if (!safe(n) || !names.includes(n)) throw Error('CatSystem2 key source invalid/missing: ' + n)
    try {
      const k = await kifExeKey(path.join(root, n))
      if (k === null) continue
      await kifIndex(path.join(root, probe), k, encoding)
      key = k
      keySource = n
      break
    } catch (e) {
      errors.push(n + ': ' + e.message)
    }
  }
  if (key === null)
    throw Error('CatSystem2 verified native key source absent; configure keySources. ' + errors.join('; '))
  const entries = new Map(),
    archiveInfo = []
  for (const n of [...base.sort(), ...patches]) {
    const rows = await kifIndex(path.join(root, n), key, encoding)
    archiveInfo.push({ name: n, entries: rows.length, patch: patches.includes(n) })
    for (const e of rows) entries.set(e.name.toLowerCase(), { ...e, archive: n })
  }
  const read = async (n) => {
      const e = entries.get(n.toLowerCase())
      if (!e) throw Error('CatSystem2 original resource absent: ' + n)
      return kifEntry(e)
    },
    profiles = {},
    programs = {},
    facts = {},
    fes = {},
    context = {
      format: 'catsystem-context/1',
      family: 'catsystem2',
      media,
      programs,
      profiles,
      scenes: [],
      patches,
      archiveInfo,
      keySource,
      modelDefaults: {},
      imagePlanes: {},
      initialStrings: {},
      stage: [],
    }
  const converted = new Map()
  const cached = (key, fn) => {
    if (!converted.has(key)) {
      const p = fn()
      converted.set(key, p)
      p.catch(() => converted.delete(key))
      while (converted.size > 4) converted.delete(converted.keys().next().value)
    }
    return converted.get(key)
  }
  for (const [n, e] of entries) {
    if (n.endsWith('.cst')) {
      const data = await kifEntry(e),
        rows = catSceneRecords(data, n, encoding),
        id = n.slice(0, -4)
      programs[id] = data.toString('base64')
      facts[id] = {
        messages: rows.filter((r) => r.type === 32).length,
        firstText: rows.find((r) => r.type === 32)?.text || '',
        next: rows
          .filter((r) => r.type === 48 && /^next\s/i.test(r.text))
          .map((r) => r.text.trim().split(/\s+/)[1]),
      }
    } else if (/\.(?:pfl|dif|inc|cnf)$/.test(n))
      profiles[n] = catSections(new TextDecoder(encoding, { fatal: true }).decode(await kifEntry(e)))
    else if (n === 'ex_replaymode.fes') fes[n] = catFesText(await kifEntry(e), encoding)
    else if (n.endsWith('.hg3'))
      media[n] = add('Images/' + e.name + '.png', e.file, e.offset, e.size, () =>
        cached(n, async () => hg3Png(await read(n))),
      )
    else if (/\.(?:ogg|wav|mp3)$/.test(n))
      media[n] = add('Audio/' + e.name, e.file, e.offset, e.size, () => read(n))
    else if (n.endsWith('.psz'))
      media[n] = add('Models/' + e.name + '.psb', e.file, e.offset, e.size, () =>
        cached(n, async () =>
          convertEmotePsb(readCatPsz(await read(n), { specs: ['common', 'win'], maxDepth: 128 }).raw, {
            maxDepth: 128,
          }),
        ),
      )
    else if (/\.(?:mpg|wmv|avi|mp4)$/.test(n))
      media[n] = add('Movies/' + e.name + '.mp4', e.file, e.offset, e.size, () =>
        cached(n, async () => nativeVideoMp4(await read(n))),
      )
  }
  const wnd = profiles['m2view.cnf']?.wndsize?.[0]?.split(/\s+/).map(Number)
  if (opts.stage?.length === 2) context.stage = opts.stage
  else if (wnd?.length === 2 && wnd.every((n) => n > 0 && n <= 8192)) context.stage = wnd
  else throw Error('CatSystem2 native stage absent; configure stage')
  if (entries.has('vram.xml')) {
    const xml = catText(await read('vram.xml'))
    for (const m of xml.matchAll(/<(bg|cg|fg|eg)(\d+)>([\s\S]*?)<\/\1\2>/g)) {
      const plane = m[3].match(/<pl>(\d+)<\/pl>/)
      if (plane) context.imagePlanes[m[1] + ':' + Number(m[2])] = Number(plane[1])
    }
    for (const m of xml.matchAll(/<mpl(\d+)>([\s\S]*?)<\/mpl\d+>/g)) {
      const p = m[2].match(/<pos>([\s\S]*?)<\/pos>/)?.[1] || ''
      context.modelDefaults[+m[1]] = ['x', 'y'].map((k) =>
        Number(p.match(new RegExp('<' + k + '>([^<]+)'))?.[1] || 0),
      )
    }
  }
  const headers = profiles['m2view.cnf']?.chheader || [],
    characterLabels = []
  if (entries.has('charlist.cl')) {
    const text = new TextDecoder(encoding, { fatal: true }).decode(await read('charlist.cl'))
    for (const m of text.matchAll(/^@\s+pose1@\d+_([^\r\n]+)\.txt\s*$/gm))
      if (!characterLabels.includes(m[1])) characterLabels.push(m[1])
  }
  const character = (id) => {
    const stem =
      id
        .replace(/^\d+_/, '')
        .match(/^[a-z]+/i)?.[0]
        ?.toLowerCase() || ''
    const found = headers.findIndex(
      (h) =>
        h.replace(/^st/i, '').toLowerCase().startsWith(stem.slice(0, 3)) ||
        (stem.length >= 2 && h.replace(/^st/i, '').toLowerCase().startsWith(stem.slice(0, 2))),
    )
    return found >= 0 ? characterLabels[found] || headers[found].replace(/^st/i, '') : stem || '回想'
  }
  const replayTargets = [],
    replayText = fes['ex_replaymode.fes'] || ''
  for (const m of replayText.matchAll(/if\s*\(\s*\$900\s*==\s*(\d+)\s*\)\s*\r?\nstrvar\s+200\s+(\S+)/gi))
    replayTargets.push({ recall: +m[1], source: m[2].toLowerCase() })
  const addScene = (id, source, special = false, recall = 0) => {
    if (!programs[source]) throw Error('CatSystem2 native replay target absent: ' + source)
    const data = { format: 'catsystem2-scene/1', id, source, replay: special, recall },
      name = id + '.catsystem2',
      row = {
        id,
        source,
        title: source,
        script: cfg.dir + '/script/' + name,
        special,
        character: character(source),
      }
    scripts.push({ name, data })
    context.scenes.push(row)
    return row
  }
  for (const [id, f] of Object.entries(facts))
    if (
      !/^(?:sw_|e_|sub_|test|debug)|(?:test|debug|face_test)/i.test(id) &&
      !/_replay$/i.test(id) &&
      (f.messages || f.next.some((n) => /^sw_/i.test(n)))
    )
      addScene(id, id)
  for (const t of replayTargets) addScene('replay_' + t.recall, t.source, true, t.recall)
  if (!replayTargets.length)
    context.warnings = ['Native replay menu not recognized; no guessed special scenes']
  // One bounded preview per entry; no image/audio payload is decoded during indexing.
  const ctx = prepare({
    texts: { [cfg.dir + '/native.json']: JSON.stringify(context) },
    options: { ...opts, dir: cfg.dir, encoding, previewMessages: 32 },
  })
  for (let i = 0; i < scripts.length; i++) {
    const result = parse(JSON.stringify(scripts[i].data), ctx),
      images = result.steps
        .flatMap((s) => s.commands)
        .filter((c) => c.op === 'overlay' && c.src && !/bg_?(?:white|black)\b/i.test(c.src)),
      first = images.find((c) => c.kind === 'cg') || images[0]
    if (first) context.scenes[i].thumbnail = first.src
  }
  api.dynamic = (key) => {
    const prefix = (cfg.dir + '/res/Composites/').toLowerCase()
    if (!key.startsWith(prefix)) return null
    const recipe = key.slice(prefix.length).replace(/\.png$/, ''),
      parts = recipe.split(',')
    if (parts.length < 2 || parts.length > 33 || parts.some((p) => !/^\w[\w.-]{0,63}$/.test(p))) return null
    const base = parts[0],
      selectors = parts.slice(1),
      names = selectors.flatMap((s, i) => (s === '0' ? [] : [base + '_' + '0'.repeat(i) + s + '.hg3'])),
      source = entries.get(names[0])
    if (!source || names.some((n) => !entries.has(n))) return null
    const rel = add('Composites/' + recipe + '.png', source.file, source.offset, source.size, () =>
      cached(recipe, async () => {
        const images = await Promise.all(names.map(async (n) => hg3Png(await read(n)))),
          meta = await sharp(images[0]).metadata()
        for (const b of images.slice(1)) {
          const m = await sharp(b).metadata()
          if (m.width !== meta.width || m.height !== meta.height)
            throw Error('CatSystem2 composite canvas mismatch')
        }
        return sharp(images[0])
          .composite(images.slice(1).map((input) => ({ input, left: 0, top: 0 })))
          .png()
          .toBuffer()
      }),
    )
    return api.lookup(rel)
  }
  return context
}
