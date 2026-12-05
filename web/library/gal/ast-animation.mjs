import sharp from 'sharp'
export function astAnimation(text) {
  const size = /^\s*SIZE\s+(\d+)\s+(\d+)/m.exec(text)
  if (!size) return null
  const width = Number(size[1]),
    height = Number(size[2])
  if (width < 1 || height < 1 || width * height > 32 * 1024 * 1024) throw Error('AST animation canvas bounds')
  const frames = []
  let loopStart = 0,
    loop = false
  for (const match of text.matchAll(/(?:^|\n)FRAME\s*\n([\s\S]*?)\nFRAME END/g)) {
    if (frames.length >= 4096) throw Error('AST animation frame limit')
    const body = match[1],
      parts = []
    if (/^\s*LOOP\s*$/m.test(body)) {
      loopStart = frames.length
      loop = true
    }
    for (const sprite of body.matchAll(/(?:^|\n)\s*SPRITE\s*\n([\s\S]*?)\n\s*SPRITE END/g)) {
      const s = sprite[1],
        file = /\bFILE\s+"([^"]+)"/.exec(s)?.[1],
        xy = (k) => {
          const m = new RegExp('\\b' + k + '\\s+(-?\\d+)\\s+(-?\\d+)').exec(s)
          return m ? [Number(m[1]), Number(m[2])] : [0, 0]
        }
      if (!file) throw Error('AST animation sprite file missing')
      parts.push({
        file,
        dest: xy('DEST'),
        src: xy('SRC'),
        size: xy('SIZE'),
        alpha: Number(/\bALPHA\s+(\d+)/.exec(s)?.[1] ?? 100) / 100,
      })
    }
    frames.push({ ticks: Number(/^\s*TIME\s+(\d+)/m.exec(body)?.[1] || 1), parts })
  }
  return frames.length ? { width, height, loop, loopStart, frames } : null
}
export async function astFramePng(animation, frame, read) {
  const layers = []
  for (const part of frame.parts) {
    const b = await read(part.file),
      image = sharp(b, { limitInputPixels: 32 * 1024 * 1024 }),
      metadata = await image.metadata(),
      sx = Math.max(0, part.src[0]),
      sy = Math.max(0, part.src[1]),
      x = Math.max(0, part.dest[0]),
      y = Math.max(0, part.dest[1]),
      w = Math.min(part.size[0] || metadata.width, metadata.width - sx, animation.width - x),
      h = Math.min(part.size[1] || metadata.height, metadata.height - sy, animation.height - y)
    if (w < 1 || h < 1) continue
    let data = await image.extract({ left: sx, top: sy, width: w, height: h }).ensureAlpha().raw().toBuffer()
    if (part.alpha < 1) {
      data = Buffer.from(data)
      for (let p = 3; p < data.length; p += 4) data[p] = Math.round(data[p] * part.alpha)
    }
    layers.push({ input: data, raw: { width: w, height: h, channels: 4 }, left: x, top: y })
  }
  return sharp({
    create: {
      width: animation.width,
      height: animation.height,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(layers)
    .png()
    .toBuffer()
}
