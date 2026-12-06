// First native ANI track. Compound/looped bytecode is retained as an explicit diagnostic.
export function softpalAnimation(input) {
  const b = Buffer.from(input, 'base64')
  if (b.length >= 26 && b[0] === 252 && b[1] === 19 && b[2] === 253) {
    const property = b[3]
    if (property === 0)
      return {
        kind: 'move',
        x: b.readInt32LE(4),
        y: b.readInt32LE(8),
        z: b.readInt32LE(12),
        seconds: Math.max(0.001, b.readInt32LE(16) / 1000),
        compound: b[20] !== 254 || b[25] !== 255,
      }
    if (property === 2 || property === 3)
      return {
        kind: property === 2 ? 'scale' : 'alpha',
        delta: b.readInt32LE(4),
        seconds: Math.max(0.001, b.readInt32LE(8) / 1000),
        compound: b[12] !== 254 || b[17] !== 255,
      }
  }
  return null
}
