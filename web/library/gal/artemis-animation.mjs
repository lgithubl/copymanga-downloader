// Original Artemis PNG comment format: vertically stacked cells with a one-pixel gap.
export function artemisStripAnimation(info, src, { key = '', interval = 3, frameSeconds = 0.035 } = {}) {
  const a = info.animation
  if (!a) return null
  if (
    ![a.width, a.height, a.frames].every(Number.isSafeInteger) ||
    a.width < 1 ||
    a.height < 1 ||
    a.frames < 1 ||
    a.frames > 512 ||
    a.width > info.width ||
    a.height * a.frames + a.frames - 1 > info.height
  )
    throw Error('Artemis animation cells outside PNG')
  if (a.frames === 1) return null
  const order = Array.from({ length: a.frames }, (_, i) => i)
  if ((a.mode || 'ani') === 'ani') for (let i = a.frames - 2; i > 0; i--) order.push(i)
  return {
    key,
    loop: true,
    frames: order.map((n, i) => ({
      src,
      seconds: i === 0 ? Math.max(0.1, Math.min(60, interval)) : Math.max(1 / 60, Math.min(1, frameSeconds)),
      placement: { crop: [0, n * (a.height + 1), a.width, a.height] },
    })),
  }
}
