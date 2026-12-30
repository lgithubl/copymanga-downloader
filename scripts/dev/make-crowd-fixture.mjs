// Build a CROWD / ANIM test library from gal-collect 4.82 (publisher:anim-detail) evidence.
//   node scripts/dev/make-crowd-fixture.mjs <extracted 4.82 collection dir> <output dir> [extracted 4.83 media dir]
// The collection dir holds g01/, g02/ with __listing.tsv and __anim/{index.json,files/}. Real game files that were
// collected whole are copied; voice .pck and cg/psbpack.dat are rebuilt with only the sampled entries (original
// names, original bytes). Output: <out>/[G]/ANIM/<game>/… (source evidence is read-only).
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

const [src, out, mediaSrc] = process.argv.slice(2)
if (!src || !out) throw Error('usage: make-crowd-fixture.mjs <collection dir> <output dir>')
const rows = (await readFile(path.join(src, 'games.tsv'), 'utf8')).trim().split('\n').slice(1).map((l) => l.split('\t'))
function pack(entries) {
  const names = Buffer.concat(entries.map((e) => Buffer.concat([Buffer.from(e.nameBytes), Buffer.from([0])])))
  const head = 4 + entries.length * 12 + names.length, idx = Buffer.alloc(4 + entries.length * 12)
  idx.writeUInt32LE(entries.length, 0)
  let off = head
  entries.forEach((e, i) => { idx.writeUInt32LE(0, 4 + i * 12); idx.writeUInt32LE(off, 8 + i * 12); idx.writeUInt32LE(e.data.length, 12 + i * 12); off += e.data.length })
  return Buffer.concat([idx, names, ...entries.map((e) => e.data)])
}
for (const [gid, rel] of rows) {
  const dir = path.join(src, gid), report = JSON.parse(await readFile(path.join(dir, '__anim/index.json'), 'utf8'))
  const game = path.join(out, rel.replace(/^.*?\[G\]/, '[G]'))
  const packs = new Map()
  for (const f of report.files) {
    const data = await readFile(path.join(dir, f.name))
    const kind = f.kind.split(':')[0]
    if (['program', 'emote-driver', 'script', 'image'].includes(kind)) {
      const target = path.join(game, f.source)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, data)
    } else if (kind === 'bgm-head' || kind === 'movie-head') {
      const target = path.join(game, f.source)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, data)
    } else if (/-index$/.test(kind)) {
      const count = data.readUInt32LE(0), first = 4 + count * 12
      const names = data.subarray(first).toString('latin1').split('\0')
      packs.set(f.source, { names, entries: [] })
    } else if (/-entry$/.test(kind)) {
      const index = Number(f.kind.split(':')[1])
      packs.get(f.source).entries.push({ index, data })
    }
  }
  // 4.83 (publisher:anim-media): exact CG files, BGM heads and named pack entries for replay 01 / one model
  if (mediaSrc) {
    const mdir = path.join(mediaSrc, gid), media = JSON.parse(await readFile(path.join(mdir, '__anim_media/index.json'), 'utf8'))
    for (const f of media.files) {
      const data = await readFile(path.join(mdir, f.name))
      if (f.kind === 'entry') {
        const p = packs.get(f.source)
        if (!p) throw Error('media entry for a pack without index: ' + f.source)
        const index = p.names.findIndex((n) => n.toLowerCase() === Buffer.from(f.entry, 'latin1').toString('latin1').toLowerCase() || Buffer.from(n, 'latin1').toString('utf8').toLowerCase() === f.entry.toLowerCase())
        if (index < 0) throw Error('media entry name not in pack index: ' + f.entry)
        if (!p.entries.some((e) => e.index === index)) p.entries.push({ index, data })
      } else {
        const target = path.join(game, f.source)
        await mkdir(path.dirname(target), { recursive: true })
        await writeFile(target, data)
      }
    }
  }
  for (const [source, p] of packs) {
    if (!p.entries.length) continue
    const entries = p.entries.sort((a, b) => a.index - b.index).map((e) => ({ nameBytes: Buffer.from(p.names[e.index], 'latin1'), data: e.data }))
    const target = path.join(game, source)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, pack(entries))
  }
  console.log(gid, '→', game)
}
