// YCG layout follows GARbro ImageYCG.cs (Copyright 2015 morkt, MIT; licenses/GARbro.txt).
// YU-RIS YCG (including .png entries in YPF 500). Method 1 consists of
// two bounded zlib streams containing one BGRA image, in native row order.
import { inflateSync } from 'node:zlib'
import { encodePng } from './bgi.mjs'
export function ycgPng(b) {
  if (b.length < 56 || b.toString('ascii', 0, 4) !== 'YCG\0') throw Error('Not YCG')
  const width = b.readUInt32LE(4),
    height = b.readUInt32LE(8),
    bpp = b.readUInt32LE(12),
    method = b.readUInt32LE(16),
    first = b.readUInt32LE(32),
    size1 = b.readUInt32LE(36),
    second = b.readUInt32LE(48),
    size2 = b.readUInt32LE(52),
    length = width * height * 4
  if (
    !width ||
    !height ||
    width * height > 32 * 1024 * 1024 ||
    bpp !== 32 ||
    first + second !== length ||
    56 + size1 + size2 > b.length
  )
    throw Error('YCG dimensions/stream bounds')
  if (method !== 1) throw Error('Unsupported YCG compression method: ' + method)
  const a = inflateSync(b.subarray(56, 56 + size1), { maxOutputLength: Math.max(first, 1) }),
    c = inflateSync(b.subarray(56 + size1, 56 + size1 + size2), { maxOutputLength: Math.max(second, 1) })
  if (a.length !== first || c.length !== second) throw Error('YCG decompressed size mismatch')
  const pixels = Buffer.concat([a, c])
  for (let i = 0; i < pixels.length; i += 4) [pixels[i], pixels[i + 2]] = [pixels[i + 2], pixels[i]]
  return encodePng(width, height, 4, pixels)
}
