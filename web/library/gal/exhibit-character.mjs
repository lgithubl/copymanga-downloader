// Character pose geometry is defined by cmdDefCharacter, not guessed from filenames.
export function exhibitCharacters(records) {
  const names = {},
    poses = {}
  for (const r of records) {
    if (r.op === 48) {
      const p = r.strings[0]?.split(',')
      if (p && /^\d+$/.test(p[0])) names[p[0]] = p[3] || p[0]
    }
    if (r.op !== 49) continue
    const p = r.strings[0]?.split(',')
    if (!p) throw Error('ExHIBIT character definition absent')
    const base = r.flags >= 1 ? 8 : 6,
      id = Number(p[0]),
      pose = Number(p[1]),
      count = Number(p[base + 12])
    if (
      !Number.isInteger(id) ||
      id < 0 ||
      !Number.isInteger(pose) ||
      pose < 0 ||
      !Number.isInteger(count) ||
      count < 0 ||
      count > 256
    )
      throw Error('ExHIBIT character definition bounds')
    poses[id + ':' + pose] = {
      id,
      pose,
      correctX: Number(p[4]),
      correctY: Number(p[5]),
      faceCount: count,
      faceX: Number(p[base + 13]),
      faceY: Number(p[base + 14]),
      bodyCount: Number(p[base]),
      hairCount: Number(p[base + 4]),
      otherCount: Number(p[base + 8]),
      faceOverrides: Array.from({ length: count }, (_, i) => p.slice(base + 15 + i * 8, base + 23 + i * 8)),
    }
  }
  return { names, poses }
}
export function exhibitCharacterPaths(id, pose) {
  const ch = String(id).padStart(4, '0'),
    folder = ch + String(Math.floor(pose / 10) * 10).padStart(4, '0'),
    base = 'res/g/ch/' + folder + '/' + ch + String(pose).padStart(4, '0')
  return { body: base + 'P000.gyu', face: base + 'F.gyu', hair: base + 'P001.gyu', other: base + 'P002.gyu' }
}
export function exhibitCharacterPosition(pose, image, position, stage = [1920, 1080]) {
  let x, y
  const hi = position >>> 16,
    lo = (position << 16) >> 16
  if (hi !== 0 && hi !== 65535) {
    const vertical = hi & 96,
      horizontal = hi & 12
    if (vertical === 0) y = stage[1] - image.h + pose.correctY
    else if (vertical === 64) y = -image.h
    else if (vertical === 32) y = stage[1]
    else y = 0
    if (horizontal === 0) x = stage[0] / 2 - image.w / 2 + lo + pose.correctX
    else if (horizontal === 4) x = stage[0] - image.w / 2 + lo + pose.correctX
    else if (horizontal === 8) x = -image.w / 2 + lo + pose.correctX
    else throw Error('ExHIBIT proportional character position unsupported')
  } else if (position >= 0 && position <= 39) {
    x = (position % 20) * 100 - image.w / 2 + pose.correctX
    y = position < 20 ? stage[1] - image.h + pose.correctY : stage[1]
  } else if (position === -1) {
    x = -image.w
    y = stage[1] - image.h + pose.correctY
  } else if (position === -2) {
    x = stage[0]
    y = stage[1] - image.h + pose.correctY
  } else throw Error('ExHIBIT character position unsupported: ' + position)
  return { x, y }
}
