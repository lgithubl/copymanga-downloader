// ABMP6 and ABMP10-12 containers, checked against GARbro ArcABMP (MIT).
import { qlieUnpack } from './omega-archives.mjs'
export function qlieAbmp(input) {
  const b = input,
    entries = []
  let p = 0
  const need = (n) => {
      if (!Number.isSafeInteger(n) || n < 0 || p + n > b.length) throw Error('QLIE ABMP truncated @' + p)
    },
    u8 = () => {
      need(1)
      return b[p++]
    },
    u16 = () => {
      need(2)
      const v = b.readUInt16LE(p)
      p += 2
      return v
    },
    u32 = () => {
      need(4)
      const v = b.readUInt32LE(p)
      p += 4
      return v
    },
    skip = (n) => {
      need(n)
      p += n
    },
    tag = () => {
      need(16)
      const s = b.toString('ascii', p, p + 16).replace(/\0.*$/s, '')
      p += 16
      return s
    },
    str = (n, unicode = false) => {
      need(n)
      const s = unicode ? b.toString('utf16le', p, p + n) : new TextDecoder('shift_jis').decode(b.subarray(p, p + n))
      p += n
      return s.replace(/\0.*$/s, '')
    },
    add = (name, kind, n) => {
      need(n)
      if (n) entries.push({ name, kind, data: qlieUnpack(b.subarray(p, p + n)) })
      p += n
    }
  if (b.toString('ascii', 0, 6) === 'ABMP6\0') {
    p = 12
    const n = u32()
    p = 16
    skip(n)
    add('image', 'image', u32())
    return entries
  }
  if (!/^abmp1[012]\0/.test(b.toString('ascii', 0, 7))) throw Error('QLIE ABMP version unsupported')
  p = 16
  while (p < b.length) {
    const block = tag()
    if (block.startsWith('abdata')) {
      skip(u32())
      continue
    }
    if (!['abimage10', 'absound10'].includes(block)) throw Error('QLIE ABMP block unsupported: ' + block)
    const count = u8()
    for (let i = 0; i < count; i++) {
      const type = tag()
      let name = ''
      if (type === 'abimgdat15') {
        const version = u32(),
          n = u16()
        name = str(n * 2, true)
        const m = u16(),
          fallback = str(m)
        name ||= fallback
        u8()
        skip(version === 2 ? 29 : 17)
      } else if (type === 'absnddat12') {
        u32()
        name = str(u16() * 2, true)
        skip(7)
      } else {
        if (!/^ab(?:img|snd)dat1[0-4]$/.test(type)) throw Error('QLIE ABMP entry unsupported: ' + type)
        name = str(u16())
        if (!['abimgdat10', 'absnddat10'].includes(type)) {
          skip(u16())
          if (type === 'abimgdat13') skip(12)
          else if (type === 'abimgdat14') skip(76)
        }
        u8()
      }
      add(name || String(entries.length), type.startsWith('abimg') ? 'image' : 'audio', u32())
      if (entries.length > 4096) throw Error('QLIE ABMP count limit')
    }
  }
  return entries
}
