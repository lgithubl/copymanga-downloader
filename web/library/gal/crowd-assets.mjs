// CROWD / ANIM engine data (アニム, hs-crowd). Data only: no native program execution.
// Formats verified on two retail ANIM titles (2017-era exe + 2020-era exe):
//   *_sce.dat / *_define.dat / *_system.dat / *.gax: u32 0x01000000 (BE 00 00 00 01) + 16-byte key + rolling XOR
//     (same transform as GARbro ArcFormats/Crowd/ImageGAX.cs, MIT). .gax decrypts to PNG.
//   *_wave.pck / cg/psbpack.dat: u32 count + count × {u32 0, u32 offset, u32 size} + NUL-separated names.
//   .eog: 'CRM\0' + u32 + Ogg stream.
//   *_sce.dat body: u32 labelTableOffset, u32 stringPoolOffset, bytecode, {name\0 u32 offset}*, string pool
//     (indexed, deduplicated; first empty string terminates).
// Opcode numbers move between engine builds, so the keyword → opcode table is read from the game's own exe
// (compiler: push keyword; call stricmp; ...; push opcode; call emit). Operand layouts are per keyword and
// were taken from the runtime interpreter of the same exe (readers u8 / u16 / u32 / typed value).
import { inflateSync } from 'node:zlib'
import { encodePng } from './bgi.mjs'

export const CROWD_RESOURCE_VERSION = 'crowd-v1'
const MAX = 512 * 1024 * 1024
const sjis = new TextDecoder('shift_jis')

export const isCrowdEncrypted = (b) => b?.length >= 20 && b[0] === 0 && b[1] === 0 && b[2] === 0 && b[3] === 1

export function crowdDecrypt(input) {
  const b = Buffer.isBuffer(input) ? input : Buffer.from(input)
  if (!isCrowdEncrypted(b)) throw Error('CROWD encrypted header missing')
  if (b.length > MAX) throw Error('CROWD encrypted size limit')
  const k = Buffer.from(b.subarray(4, 20)), src = b.subarray(20), out = Buffer.alloc(src.length)
  for (let blk = 0; blk < src.length; blk += 16) {
    const n = Math.min(16, src.length - blk)
    for (let i = 0; i < n; i++) out[blk + i] = src[blk + i] ^ k[i]
    if (n < 16) break
    const m = out[blk + 14]
    switch (m & 7) {
      case 0: k[0] += m; k[3] += m + 2; k[4] = k[2] + m + 11; k[8] = k[6] + 7; break
      case 1: k[2] = k[9] + k[10]; k[6] = k[7] + k[15]; k[8] += k[1]; k[15] = k[3] + k[5]; break
      case 2: k[1] += k[2]; k[5] += k[6]; k[7] += k[8]; k[10] += k[11]; break
      case 3: k[9] = k[1] + k[2]; k[11] = k[5] + k[6]; k[12] = k[7] + k[8]; k[13] = k[10] + k[11]; break
      case 4: k[0] = k[1] + 0x6f; k[3] = k[4] + 0x47; k[4] = k[5] + 0x11; k[14] = k[15] + 0x40; break
      case 5: k[2] += k[10]; k[4] = k[5] + k[12]; k[6] = k[8] + k[14]; k[8] = k[0] + k[11]; break
      case 6: k[9] = k[1] + k[11]; k[11] = k[3] + k[13]; k[13] = k[5] + k[15]; k[15] = k[7] + k[9]
      // falls through
      case 7: k[1] = k[5] + k[9]; k[2] = k[6] + k[10]; k[3] = k[7] + k[11]; k[4] = k[8] + k[12]; break
    }
  }
  return out
}

// count + entries + names. `head` must contain the whole index (up to the first payload offset).
export function crowdPackIndex(head, fileSize = Infinity) {
  if (head.length < 4) throw Error('CROWD pack header truncated')
  const count = head.readUInt32LE(0), end = 4 + count * 12
  if (!count || count > 200000 || end > head.length) throw Error('CROWD pack index bounds')
  const entries = []
  let first = Infinity
  for (let i = 0; i < count; i++) {
    const offset = head.readUInt32LE(4 + i * 12 + 4), size = head.readUInt32LE(4 + i * 12 + 8)
    if (offset + size > fileSize) throw Error('CROWD pack entry outside file')
    first = Math.min(first, offset)
    entries.push({ index: i, offset, size, name: '' })
  }
  if (first < end || first > head.length) throw Error('CROWD pack name table bounds')
  const names = head.subarray(end, first).toString('latin1').split('\0')
  for (const e of entries) {
    const raw = names[e.index]
    if (raw === undefined) throw Error('CROWD pack name missing')
    e.name = sjis.decode(Buffer.from(raw, 'latin1'))
    if (!e.name || /[\\/]|^\.\.?$/.test(e.name)) throw Error('CROWD pack name invalid: ' + e.name)
  }
  return { count, indexBytes: first, entries }
}
export const crowdPackIndexBytes = (head) => {
  const count = head.readUInt32LE(0)
  if (!count || count > 200000 || head.length < 4 + count * 12) throw Error('CROWD pack header invalid')
  let first = Infinity
  for (let i = 0; i < count; i++) first = Math.min(first, head.readUInt32LE(4 + i * 12 + 4))
  return first
}

export function eogOgg(b) {
  if (b.length < 12 || b.toString('latin1', 0, 4) !== 'CRM\0' || b.toString('latin1', 8, 12) !== 'OggS') throw Error('CROWD EOG header invalid')
  return b.subarray(8)
}

// 8-bit RGBA PNG → raw pixels (non-interlaced). Other PNG kinds return null (served unchanged).
export function pngRgba(png) {
  if (png.length < 33 || png.readUInt32BE(0) !== 0x89504e47) return null
  let pos = 8, width = 0, height = 0
  const idat = []
  while (pos + 8 <= png.length) {
    const n = png.readUInt32BE(pos), type = png.toString('latin1', pos + 4, pos + 8), data = png.subarray(pos + 8, pos + 8 + n)
    if (pos + 12 + n > png.length) return null
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4)
      if (data[8] !== 8 || data[9] !== 6 || data[12] !== 0 || !width || !height || width * height > 64 * 1024 * 1024) return null
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    pos += 12 + n
  }
  if (!width || !idat.length) return null
  const raw = inflateSync(Buffer.concat(idat)), stride = width * 4
  if (raw.length !== (stride + 1) * height) return null
  const out = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const t = raw[y * (stride + 1)], s = y * (stride + 1) + 1, d = y * stride
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? out[d + x - 4] : 0, up = y ? out[d - stride + x] : 0, c = y && x >= 4 ? out[d - stride + x - 4] : 0
      let v = raw[s + x]
      if (t === 1) v += a
      else if (t === 2) v += up
      else if (t === 3) v += (a + up) >> 1
      else if (t === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c } else if (t !== 0) return null
      out[d + x] = v & 255
    }
  }
  return { width, height, pixels: out }
}
const pngSize = (png) => (png.length >= 24 && png.readUInt32BE(0) === 0x89504e47 ? [png.readUInt32BE(16), png.readUInt32BE(20)] : null)

// Native textures are power-of-two canvases with the picture at the top-left (1280×720 inside 2048×2048).
// Crop to the stage only when everything outside it is fully transparent; anything else is served unchanged.
export function gaxPng(b, { stage = [1280, 720] } = {}) {
  const png = crowdDecrypt(b)
  const size = pngSize(png)
  if (!size) throw Error('CROWD GAX is not PNG')
  const [w, h] = stage
  if (size[0] <= w && size[1] <= h) return png
  const img = pngRgba(png)
  if (!img || img.width < w || img.height < h) return png
  const { width, pixels } = img
  for (let y = 0; y < img.height; y++) for (let x = y < h ? w : 0; x < width; x++) if (pixels[(y * width + x) * 4 + 3]) return png
  const out = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++) pixels.copy(out, y * w * 4, y * width * 4, y * width * 4 + w * 4)
  return encodePng(w, h, 4, out)
}

// ---------- keyword → opcode from the game exe ----------
function peSections(b) {
  if (b.length < 0x40 || b.toString('latin1', 0, 2) !== 'MZ') throw Error('CROWD exe is not PE')
  const pe = b.readUInt32LE(0x3c)
  if (pe + 24 > b.length || b.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw Error('CROWD exe PE header invalid')
  const n = b.readUInt16LE(pe + 6), opt = b.readUInt16LE(pe + 20), base = b.readUInt32LE(pe + 24 + 28), secs = []
  for (let i = 0; i < n; i++) {
    const o = pe + 24 + opt + i * 40
    secs.push({ name: b.toString('latin1', o, o + 8).split('\0', 1)[0].trimEnd(), va: b.readUInt32LE(o + 12), size: b.readUInt32LE(o + 16), raw: b.readUInt32LE(o + 20), vsize: b.readUInt32LE(o + 8), flags: b.readUInt32LE(o + 36) })
  }
  return { base, secs }
}
const KEYWORDS = ['OsawariLoad', 'MapLoad', 'VideoStart', 'VideoEnd', 'EndingEnd', 'FlowChartEnd', 'Label', 'Goto', 'Gosub', 'Return', 'SkipStop', 'AutoStop', 'SaveStatus', 'AutoSave', 'FlowAutoSave', 'FlagAdd', 'FlagSub', 'FlagMul', 'FlagDiv', 'FlagExc', 'FlagSet', 'FlagCg', 'FlagDic', 'FlagAnime', 'FlagGetMovie', 'FlagRand', 'F2FRand', 'FlagListOn', 'CgFull', 'CgFullRep', 'CgFullMove', 'CgFullAxeMove', 'CgFullBokashi', 'CgFullLoop', 'CgFullLoopStop', 'CgMidAuto', 'CgMidPos', 'EmoteCgMidPos', 'CgMidRow', 'CgMidReplace', 'CgMidClear', 'CgMidShow', 'CgMidMove', 'CgMidAxeMove', 'EmoteCgMidMove', 'CgMidMoveBR', 'ColorFilter', 'ColorFilterColor', 'EmoteRotSet', 'ColorLayerChange', 'ColorLayerChangeMid', 'CgEmoteUnion', 'CgEmoteUnionMove', 'CgEmoteUnionAnimSet', 'CgEmoteUnionSize', 'EMOTESizeSetLocal', 'CgMidBokashi', 'CutIn', 'CutOut', 'EffectNowait', 'EffectBokashi', 'EffectShakeStop', 'EFENV', 'EFENVSTOP', 'EFENVSTOPNR', 'ColorFill', 'Dark', 'Light', 'Zoom', 'CgMidSizeChange', 'EmoteSizeChange', 'MoveAll', 'ZoomIn', 'MoveAllEnd', 'CFSC', 'CgEmoteAnimSet', 'CgEmoteWaitAnimSet', 'EmoteStack', 'EmoteStop', 'EmoteWaitTime', 'MusicPlay', 'MusicStop', 'MusicStopFade', 'SoundEffectPlayLoopStop', 'SoundEffectPlayLoopABCD', 'SEPLADTalk', 'SoundEffectPlayLoopStopABCD', 'SoundEffectPlayLoopStopABCDALL', 'WPD', 'WS', 'VOICEPLAY', 'VOICESTOP', 'MoviePlay', 'MoviePlayLoop', 'MoviePlayLoopFade', 'MovieStop', 'MovieStopFade', 'Wait', 'WordInit', 'AnimeStartBack', 'AnimeStartNR', 'AnimeStopClear', 'ScriptChange', 'ClearT', 'ShowWindow', 'MessageWindowChange', 'SelectThumbOn', 'SelectThumbOff', 'AnimeStage', 'AnimeStageEnd', 'TimeGet', 'GSEPN', 'SkipGet', 'CtrlGet', 'MemoryGet', 'EndingListNoGet', 'ScriptFind', 'ClickGet', 'SelectSwitch', 'DicwordButton', 'CycloneSet', 'CycloneGet', 'CycloneStop', 'DebugCgListOn', 'DebugMovieListOn', 'DebugMemoryListOn', 'StackCommand', 'StackCommandSingle', 'StackCommandLoopCount', 'StackCommandStop', 'StackCommandLoopStop', 'StackCommandPlayStop', 'MovieBlendMode', 'CgMidBlendMode', 'AnimeBlendMode', 'AnimeBlendModeWide', 'SelectPrint', 'SelectDefault', 'KeyWait', 'KeyWaitMovie', 'CSL', 'PrincessSelect', 'SaiminPartLoad', 'SelectMinigame', 'SelectCustomOn', 'SelectCustomOff', 'SelectCustomParts', 'SelectCustomItem', 'SelectCustomTextColor', 'TextSet', 'TextEnd', 'TST', 'Program', 'AnimeStart', 'AnimeStop']
export function crowdOpcodes(exe) {
  const b = Buffer.isBuffer(exe) ? exe : Buffer.from(exe)
  try { return crowdImageOpcodes(b) } catch (original) {
    // Some launchers append a stored, ordinary PE image. Read that image as
    // data; compressed/encrypted program bodies are not unpacked here.
    let at = 0, candidates = 0
    while ((at = b.indexOf('MZ', at + 1, 'latin1')) >= 0 && candidates++ < 8192) {
      if (at + 64 > b.length) break
      const pe = b.readUInt32LE(at + 60)
      if (pe < 64 || pe > 65536 || at + pe + 24 > b.length || b.toString('latin1', at + pe, at + pe + 4) !== 'PE\0\0') continue
      try { return crowdImageOpcodes(b.subarray(at)) } catch {}
    }
    throw original
  }
}
function crowdImageOpcodes(b) {
  const { secs } = peSections(b)
  const sections = secs.filter(s => s.name === '.text' || (s.flags & 0x20000000))
  if (!sections.length && secs[0]) sections.push(secs[0])
  let error
  for (const section of sections) {
    try { return crowdOpcodeTable(b, section) } catch (e) { error = e }
  }
  throw error || Error('CROWD exe code section absent')
}
function crowdOpcodeTable(exe, text) {
  const b = Buffer.isBuffer(exe) ? exe : Buffer.from(exe), { base, secs } = peSections(b)
  const vaOf = (off) => { for (const s of secs) if (off >= s.raw && off < s.raw + s.size) return base + s.va + off - s.raw; return -1 }
  const want = new Map()
  const compilerNames = [...KEYWORDS.map(kw => [kw, kw]), ['select', 'SelectPrint'], ['case', 'SelectDefault'], ['SP', 'SelectPrint'], ['SD', 'SelectDefault']]
  for (const [literal, kw] of compilerNames) {
    for (const encoding of ['latin1', 'utf16le']) {
      const pat = Buffer.from(literal + '\0', encoding)
      for (let i = b.indexOf(pat); i >= 0; i = b.indexOf(pat, i + 1)) {
      const va = vaOf(i)
      if (va > 0) want.set(va, kw)
      }
    }
  }
  const code = b.subarray(text.raw, text.raw + text.size), codeVa = base + text.va
  const isCode = (target) => target >= codeVa && target < codeVa + code.length || secs.some(s => (s.flags & 0x20000000) && target >= base + s.va && target < base + s.va + s.size)
  // pass 1: the compare call that follows a keyword push (call [iat] / call rel32)
  const callAt = (p) => {
    for (let q = p; q < p + 64 && q + 6 <= code.length; q++) {
      let target = '', end = q
      if (code[q] === 0xff && code[q + 1] === 0x15) { target = 'i' + code.readUInt32LE(q + 2); end = q + 6 }
      else if (code[q] === 0xe8) { target = 'r' + ((codeVa + q + 5 + code.readInt32LE(q + 1)) >>> 0); end = q + 5 }
      if (!target) continue
      if (target[0] === 'r' && !isCode(Number(target.slice(1)))) continue
      let test = end
      if (code[test] === 0x83 && code[test + 1] === 0xc4) test += 3
      if (code[test] === 0x85 && code[test + 1] === 0xc0) return [target, end]
    }
    return ['', p]
  }
  const callAfter = (p) => callAt(p)[0]
  // after the compare: skip "add esp, n" / "test eax, eax" and the jne that leaves for the next keyword
  const bodyAfter = (p) => {
    let q = callAt(p)[1]
    if (code[q] === 0x83 && code[q + 1] === 0xc4) q += 3
    if (code[q] === 0x85 && code[q + 1] === 0xc0) q += 2
    if (code[q] === 0x75) q += 2
    else if (code[q] === 0x0f && code[q + 1] === 0x85) q += 6
    return q
  }
  const pushes = []
  for (let p = 0; p + 5 <= code.length; p++) if (code[p] === 0x68) { const kw = want.get(code.readUInt32LE(p + 1)); if (kw) pushes.push([p, kw]) }
  const cmpVotes = new Map()
  for (const [p] of pushes) { const c = callAfter(p + 5); if (c) cmpVotes.set(c, (cmpVotes.get(c) || 0) + 1) }
  const cmp = [...cmpVotes].sort((a, b) => b[1] - a[1])[0]?.[0]
  if (!cmp) throw Error('CROWD exe compiler keyword table not found')
  // pass 2: every "push imm8; call rel32" between this keyword and the next one; the emit function is the
  // most common call target, and a keyword's opcode is the first pair that calls it (argument emitters such as
  // "push 0; call label" can come first).
  const pairs = []
  for (let i = 0; i < pushes.length; i++) {
    const [p, kw] = pushes[i]
    if (callAfter(p + 5) !== cmp) continue
    const stop = Math.min(p + 512, pushes[i + 1]?.[0] ?? Infinity, code.length - 2)
    const found = []
    for (let q = bodyAfter(p + 5); q < stop; q++) {
      let op = -1, len = 0
      if (code[q] === 0x6a) { op = code[q + 1]; len = 2 } else if (code[q] === 0x68 && q + 5 <= code.length && code.readUInt32LE(q + 1) < 256) { op = code[q + 1]; len = 5 }
      if (op < 0) continue
      for (let r = q + len; r < q + len + 12 && r + 5 <= code.length; r++) if (code[r] === 0xe8) { const target=(codeVa+r+5+code.readInt32LE(r+1))>>>0; if(isCode(target)){found.push([op,target]);break} }
    }
    pairs.push([kw, found])
  }
  const votes = new Map()
  for (const [, found] of pairs) for (const t of new Set(found.map((f) => f[1]))) votes.set(t, (votes.get(t) || 0) + 1)
  const emit = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0]
  const table = {}
  // A keyword can be compiled again later (StackCommand sub-operations 0xbc..0xca); the main compiler switch
  // comes first in the binary, so the first occurrence wins.
  for (const [kw, found] of pairs) {
    const hit = found.find((f) => f[1] === emit)
    if (hit && !(kw in table)) table[kw] = hit[0]
  }
  // Some compilers put the intrinsic Label marker in a helper instead of an
  // immediate push. Its fixed marker is checked against the SCE label records.
  if (table.Label === undefined && table.Goto === 11 && table.Gosub === 12) table.Label = 10
  if (table.SelectPrint === undefined && table.SelectDefault !== undefined) table.SelectPrint = table.SelectDefault - 1
  for (const need of ['Label', 'Goto', 'Gosub', 'TextSet', 'CgFull'])
    if (!(need in table)) throw Error('CROWD exe opcode missing: ' + need)
  return table
}

// ---------- bytecode ----------
const A = {
  OsawariLoad: ['str', 'str', 'str'],
  VideoStart: ['u8'], Goto: ['label'], Gosub: ['label'], SaveStatus: ['str'], FlowAutoSave: ['u32'],
  FlagAdd: ['val', 'val'], FlagSub: ['val', 'val'], FlagMul: ['val', 'val'], FlagDiv: ['val', 'val'], FlagExc: ['val', 'val'], FlagSet: ['val', 'val'],
  FlagCg: ['str'], FlagDic: ['str'], FlagAnime: ['str'], FlagGetMovie: ['val'], FlagRand: ['val', 'u32', 'u32'], F2FRand: ['val', 'u32', 'val'], FlagListOn: ['val'],
  CgFull: ['str'], CgFullRep: ['str'], CgFullMove: ['val', 'val', 'val'], CgFullAxeMove: ['val', 'val'], CgFullBokashi: ['str', ...Array(8).fill('val')], CgFullLoop: ['val', 'val'],
  CgMidAuto: ['val', 'str'], CgMidPos: ['u8', 'val', 'val'], EmoteCgMidPos: ['u8', 'val', 'val'], CgMidRow: ['u8', 'u8', 'u8', 'u8', 'u8'], CgMidReplace: ['u8', 'str'], CgMidClear: ['val'],
  CgMidMove: ['val', 'val', 'val', 'u8', 'val'], CgMidAxeMove: ['val', 'val', 'val'], EmoteCgMidMove: ['val', 'val', 'val', 'u8', 'val'], CgMidMoveBR: ['u8', 'val', 'val', 'u8', 'u32'],
  ColorFilter: ['u32'], EmoteRotSet: ['val', 'val', 'val'], ColorLayerChange: Array(22).fill('u32'), ColorLayerChangeMid: ['val', ...Array(22).fill('u32')],
  CgEmoteUnion: ['val', 'str'], CgEmoteUnionMove: ['val', 'val', 'val', 'u8', 'val'], CgEmoteUnionAnimSet: ['val', 'str', 'u32'], CgEmoteUnionSize: ['val', 'val', 'val'], EMOTESizeSetLocal: ['f64'],
  CgMidBokashi: ['u8', 'str', 'val', 'val', 'val', 'val', 'val', 'val', 'val', 'val'], CutIn: ['u8', 'u16', 'u16', 'val', 'val', 'val', 'val', 'val', 'u8', 'str'], CutOut: ['u8', 'val', 'val', 'val', 'u8'],
  EffectBokashi: ['u32', 'u32', 'u32'], EFENV: ['u32'], ColorFill: ['u8', 'u8', 'u8'], Dark: ['u8', 'u8', 'u8'], Light: ['u8', 'u8', 'u8'], Zoom: ['u32', 'u32'],
  CgMidSizeChange: ['val', 'val', 'val', 'val', 'val'], EmoteSizeChange: ['val', 'val', 'val'], MoveAll: ['u32', 'u32', 'u32', 'u32'], ZoomIn: ['val', 'val', 'val', 'val'], MoveAllEnd: ['u32', 'u32', 'u32', 'u32'], CFSC: ['val', 'val', 'val', 'val'],
  CgEmoteAnimSet: ['val', 'str', 'u32'], CgEmoteWaitAnimSet: ['val', 'str'], EmoteStack: ['val', 'u32'], EmoteStop: ['val'], EmoteWaitTime: ['val', 'u32'],
  MusicPlay: ['u8'], MusicStopFade: ['u16'], SoundEffectPlayLoopABCD: ['u16', 'str'], SEPLADTalk: ['u16', 'str', 'str'], SoundEffectPlayLoopStopABCD: ['u16'], WPD: ['u16', 'str'], WS: ['u16'], VOICEPLAY: ['str'],
  MoviePlay: ['u32', 'str'], MoviePlayLoop: ['u32', 'str'], MoviePlayLoopFade: ['u32', 'str', 'val'], MovieStopFade: ['val'], Wait: ['u32'], WordInit: ['val', 'str'],
  AnimeStart: ['str', ...Array(7).fill('val')], AnimeStartBack: ['str', ...Array(7).fill('val')], AnimeStartNR: ['str', ...Array(7).fill('val')], AnimeStop: ['val'], AnimeStopClear: ['val'],
  ScriptChange: ['u32'], ClearT: ['f32', 'u8', 'u8', 'u8'], ShowWindow: ['u8'], MessageWindowChange: ['u32'], TimeGet: ['val'], GSEPN: ['u16', 'val'], SkipGet: ['val'], CtrlGet: ['val'], MemoryGet: ['val'], EndingListNoGet: ['val'],
  ScriptFind: ['u32', 'val'], ClickGet: ['val'], SelectSwitch: ['u8', 'u8'], DicwordButton: ['u32'], CycloneSet: ['val', 'val'], CycloneGet: ['val', 'val'],
  StackCommandLoopCount: ['val'], StackCommandStop: ['val'], StackCommandLoopStop: ['val'], StackCommandPlayStop: ['val'],
  MovieBlendMode: ['u32'], CgMidBlendMode: ['u32', 'u32'], AnimeBlendMode: ['u32', 'u32'], AnimeBlendModeWide: ['u32', 'u32', 'u32'], SelectDefault: ['u8'],
  SaiminPartLoad: ['u32', 'u32', 'u32', 'u32', 'str', 'str'], SelectCustomParts: ['str'], SelectCustomItem: Array(12).fill('val'), SelectCustomTextColor: ['str', 'str'],
  TST: ['u32', 'str', 'str', 'str', 'str', 'str', 'str', 'str', 'val', 'val', 'val', 'val', 'val'], Program: ['u32', 'u32'],
}
const NOARGS = ['MapLoad', 'VideoEnd', 'EndingEnd', 'FlowChartEnd', 'Return', 'SkipStop', 'AutoStop', 'AutoSave', 'CgFullLoopStop', 'CgMidShow', 'ColorFilterColor', 'EffectShakeStop', 'EFENVSTOP', 'EFENVSTOPNR', 'MusicStop', 'SoundEffectPlayLoopStop', 'SoundEffectPlayLoopStopABCDALL', 'VOICESTOP', 'MovieStop', 'SelectThumbOn', 'SelectThumbOff', 'AnimeStage', 'AnimeStageEnd', 'CycloneStop', 'DebugCgListOn', 'DebugMovieListOn', 'DebugMemoryListOn', 'KeyWait', 'KeyWaitMovie', 'CSL', 'PrincessSelect', 'SelectCustomOn', 'SelectCustomOff', 'TextEnd']
const COMPARE = ['==', '!=', '<', '>', '<=', '>=']
// StackCommand sub-operations (stable 0xbc..0xca across the verified builds), each preceded by a delay value.
// keyed by offset from the first StackCommand sub-operation (0xbc in the 2017/2020 builds)
const SUB = { 0: ['cmm', ['val', 'val', 'val', 'u8', 'val']], 1: ['sleep', []], 2: ['EMT', ['val', 'str', 'u32']], 3: ['EfShake', ['u32', 'u32', 'u32', 'u32']], 4: ['EmoteSizeChange', ['val', 'val', 'val']], 5: ['CMC', ['val']], 6: ['FlagSet', ['val', 'val']], 7: ['sep', ['u16', 'str']], 12: ['AnimeStart', ['str', ...Array(7).fill('val')]], 13: ['AnimeStop', ['val']], 14: ['EmoteRotSet', ['val', 'val', 'val']] }
const STACK_END = 8

export function crowdSpec(table, { valueTypeBase = 0x40, stackLayout = 'classic' } = {}) {
  if (![0x3f, 0x40].includes(valueTypeBase)) throw Error('CROWD value tag layout unsupported')
  if (!['classic', 'union'].includes(stackLayout)) throw Error('CROWD Stack layout unsupported')
  const spec = new Map([[0, ['Nop', []]], [1, ['Nop', []]]])
  for (const [kw, op] of Object.entries(table)) {
    if (spec.has(op) && spec.get(op)[0] !== 'Nop') continue
    if (A[kw]) spec.set(op, [kw, A[kw]])
    else if (NOARGS.includes(kw)) spec.set(op, [kw, []])
  }
  // Opcodes without their own keyword are placed relative to neighbours (numbering shifts between builds):
  // conditional jumps follow FlagRand (three groups ==,!=,<,>,<=,>= at +1, +7, +20 — 0x27/0x2d/0x3a when FlagRand=0x26).
  const cond = (table.FlagRand ?? 0x26) + 1
  for (let i = 0; i < 6; i++) for (const g of [0, 6, 19]) spec.set(cond + g + i, ['If', ['val', 'val', 'label'], COMPARE[i]])
  spec.set(table.Label, ['Label', []]); spec.set(table.Goto, ['Goto', ['label']]); spec.set(table.FlagSet ?? 0x1e, ['FlagSet', ['val', 'val']])
  const t = table.TextSet
  spec.set(t - 4, ['Text', ['str', 'str', 'str', 'u32'], 'voice']); spec.set(t - 3, ['Text', ['str', 'str', 'u32'], 'name']); spec.set(t - 2, ['Text', ['str', 'str', 'u32'], 'name2']); spec.set(t - 1, ['Text', ['str', 'u32'], 'plain'])
  spec.set(table.StackCommandSingle, ['Stack', []]); spec.set(table.StackCommandSingle + 1, ['Stack', []]); if (table.StackCommand !== undefined) spec.set(table.StackCommand, ['Stack', []])
  // Effect is compiled as KeyEventCheck, a pause marker, then the effect: EffectNowait-2 .. EffectNowait+1
  const nowait = table.EffectNowait ?? 0x6c
  spec.set(nowait - 2, ['Nop', []]); spec.set(nowait - 1, ['Nop', []]); spec.set(nowait, ['Effect', [], 'nowait']); spec.set(nowait + 1, ['Effect', []])
  spec.valueTypeBase = valueTypeBase
  spec.stackLayout = stackLayout
  const union = stackLayout === 'union'
  spec.subOps = Object.fromEntries(Object.entries(SUB).map(([n, def]) => [Number(n) + (union && Number(n) >= 3 ? 1 : 0), def]))
  if (union) spec.subOps[3] = ['CEUEMT', ['val', 'str', 'u32']]
  spec.stackEnd = STACK_END + Number(union)
  spec.subBase = (table.StackCommandLoopCount ?? 0xbb) + 1
  if (table.SelectPrint !== undefined) spec.set(table.SelectPrint, ['Select', []])
  if (table.SelectMinigame !== undefined) spec.set(table.SelectMinigame, ['Select', []])
  return spec
}

function sceHeaderLabels(d, labelAt, poolAt) {
  // Early builds serialized a native label structure instead of name/offset
  // records. Its first target still points at an inline Label instruction.
  if (poolAt - labelAt >= 12) {
    const a = d.readUInt32LE(labelAt), b = d.readUInt32LE(labelAt + 4), target = d.readUInt32LE(labelAt + 8)
    if (a > poolAt && b > poolAt && a % 4 === 0 && b % 4 === 0 && target >= 8 && target < labelAt && d[target] === 10) return null
  }
  const labels = {}
  for (let p=labelAt; p<poolAt;) {
    if (poolAt - p < 5 && d.subarray(p, poolAt).every(v => v === 0)) break
    const e=d.indexOf(0,p)
    if(e<0||e+5>poolAt||e-p>256) throw Error(`CROWD sce label table truncated @${p}`)
    const name=sjis.decode(d.subarray(p,e)),at=d.readUInt32LE(e+1)
    if(!name || /[\x00-\x1f\ufffd]/.test(name) || at<8 || at>labelAt) throw Error(`CROWD sce label table invalid @${p}`)
    labels[name]=at; p=e+5
  }
  return labels
}

function sceStrings(d, poolAt, textEncoding) {
  // Labels remain narrow in Unicode builds; only the indexed dialogue/resource
  // string pool changes width. First entries are ordinary ASCII resource names.
  const wide = textEncoding ? /^utf-?16/i.test(textEncoding) : d[poolAt] >= 0x20 && d[poolAt] < 0x7f && d[poolAt + 1] === 0 && d[poolAt + 2] >= 0x20 && d[poolAt + 2] < 0x7f && d[poolAt + 3] === 0
  const encoding = textEncoding || (wide ? 'utf-16le' : 'shift_jis'), decoder = new TextDecoder(encoding), strings = []
  for (let p = poolAt; p < d.length;) {
    let e = p
    if (wide) { while (e + 1 < d.length && (d[e] || d[e + 1])) e += 2; if (e + 1 >= d.length) throw Error('CROWD sce UTF-16 pool unterminated') }
    else { e = d.indexOf(0, p); if (e < 0) throw Error('CROWD sce string pool unterminated') }
    if (e === p) break
    strings.push(decoder.decode(d.subarray(p, e))); p = e + (wide ? 2 : 1)
  }
  return { strings, textEncoding: encoding }
}

// Returns {ops:[[at, name, args, extra?]], strings, labels:{name: at}, codeEnd}. Values: ['v', kind, index] | number.
export function decodeSce(plain, table, { maxOps = 400000, valueTypeBase = 0x40, stackLayout = 'classic', textEncoding } = {}) {
  const d = plain
  if (d.length < 8) throw Error('CROWD sce truncated')
  const labelAt = d.readUInt32LE(0), poolAt = d.readUInt32LE(4)
  if (labelAt < 8 || poolAt < labelAt || poolAt > d.length) throw Error('CROWD sce header offsets invalid')
  const pool = sceStrings(d, poolAt, textEncoding), { strings } = pool
  const headerLabels = sceHeaderLabels(d, labelAt, poolAt)
  const labels = headerLabels || {}
  const ops = []
  const spec = crowdSpec(table, { valueTypeBase, stackLayout }); spec.labels = headerLabels; spec.boundaries = [...new Set(Object.values(labels))].sort((a,b)=>a-b)
  walkSce(d, spec, strings.length, labelAt, 8, ops, maxOps)
  if (!headerLabels) for (const [at,name,args] of ops) if (name === 'Label') labels[args[0]] = at
  const starts = new Set(ops.map((o) => o[0]))
  for (const o of ops) {
    if ((o[1] === 'Goto' || o[1] === 'Gosub') && !starts.has(o[2][0]) && o[2][0] !== labelAt) throw Error(`CROWD sce jump @${o[0]} to non-instruction ${o[2][0]}`)
    if (o[1] === 'If' && !starts.has(o[2][2]) && o[2][2] !== labelAt) throw Error(`CROWD sce branch @${o[0]} to non-instruction ${o[2][2]}`)
  }
  return { ops, strings, labels, codeEnd: labelAt, ...(!headerLabels ? {labelFormat:'inline'} : {}), ...(pool.textEncoding !== 'shift_jis' ? {textEncoding:pool.textEncoding} : {}) }
}

// Decode instructions from `start` to the label table into `ops` (throws with @offset on the first mismatch).
function walkSce(d, spec, nStrings, labelAt, start, ops, maxOps = 400000) {
  let p = start, boundary = 0
  const boundaries = spec.boundaries || []
  while (boundary < boundaries.length && boundaries[boundary] <= start) boundary++
  const val = () => {
    const t = d[p]
    if (t === spec.valueTypeBase || t === spec.valueTypeBase + 1) { const v = ['v', t === spec.valueTypeBase ? 'S' : 'F', d.readUInt16LE(p + 1)]; p += 3; return v }
    if (t === spec.valueTypeBase + 3) { const v = d.readInt32LE(p + 1); p += 5; return v }
    throw Error(`CROWD sce value type 0x${t.toString(16)} @${p}`)
  }
  const read = (kinds) => kinds.map((k) => {
    if (k === 'u8') return d[p++]
    if (k === 'u16') { const v = d.readUInt16LE(p); p += 2; return v }
    if (k === 'u32' || k === 'label') { const v = d.readUInt32LE(p); p += 4; return v }
    if (k === 'str') { const v = d.readUInt32LE(p); p += 4; if (v >= nStrings) throw Error(`CROWD sce string #${v} outside pool @${p - 4}`); return v }
    if (k === 'val') return val()
    if (k === 'f64') { const v = d.readDoubleLE(p); p += 8; return v }
    if (k === 'f32') { const v = d.readFloatLE(p); p += 4; return v }
    throw Error('CROWD arg kind ' + k)
  })
  while (p < labelAt) {
    const at = p, op = d[p++], s = spec.get(op)
    ops.current = at
    if (!s) throw Error(`CROWD sce unknown opcode 0x${op.toString(16)} @${at}`)
    const [name, kinds, extra] = s
    let args
    if (name === 'Label') { const e = d.indexOf(0, p); if (e < 0 || e >= labelAt) throw Error('CROWD sce label unterminated'); args = [sjis.decode(d.subarray(p, e))]; if (!args[0] || /[\x00-\x1f\ufffd]/.test(args[0]) || (spec.labels && spec.labels[args[0]] !== at)) throw Error(`CROWD sce label differs from header @${at}`); p = e + 1 }
    else if (name === 'Effect') { const t = d[p], ms = d.readUInt32LE(p + 1); p += 5; args = [t, ms, ...read({ 0x28: Array(5).fill('u8'), 0x46: ['u32'], 0x47: Array(4).fill('u32') }[t] || [])] }
    else if (name === 'Select') { const n = d[p++]; args = []; for (let i = 0; i < n; i++) { args.push([d.readUInt32LE(p), d.readUInt32LE(p + 4)]); p += 8 } }
    else if (name === 'Stack') {
      const slot = val(), subs = []
      for (;;) {
        if (d[p] === spec.subBase + spec.stackEnd) { if (d[p + 1] !== 0 || d[p + 2] !== 0) throw Error(`CROWD sce Stack terminator invalid @${p}`); p += 3; break }
        const delay = val(), sub = d[p++], def = spec.subOps[sub - spec.subBase]
        if (!def) throw Error(`CROWD sce stack sub-op 0x${sub.toString(16)} @${p - 1}`)
        subs.push([delay, def[0], read(def[1])])
      }
      args = [slot, subs]
    } else args = read(kinds)
    if (boundary < boundaries.length && p > boundaries[boundary]) throw Error(`CROWD sce instruction crosses label target @${at}`)
    while (boundary < boundaries.length && boundaries[boundary] <= p) boundary++
    if (p > labelAt) throw Error(`CROWD sce instruction crosses label table @${at}`)
    ops.push(extra === undefined ? [at, name, args] : [at, name, args, extra])
    if (ops.length > maxOps) throw Error('CROWD sce instruction limit')
  }
  return ops
}

// *_define.dat: recollection titles are type-8 records {u32 8, u32 number, u32 1, text\0}.
export function crowdRecollections(plain) {
  const out = []
  for (let p = 0; p + 13 < plain.length; p++) {
    if (plain.readUInt32LE(p) !== 8 || plain.readUInt32LE(p + 8) !== 1) continue
    const n = plain.readUInt32LE(p + 4), e = plain.indexOf(0, p + 12)
    if (!n || n > 999 || e < 0 || e - p > 2048) continue
    const text = sjis.decode(plain.subarray(p + 12, e))
    if (!/^【[^】]+】/.test(text)) continue
    const [, title, rest = ''] = /^【([^】]+)】(?:@n)?([\s\S]*)$/.exec(text) || []
    if (out.some((r) => r.number === n)) continue
    out.push({ number: n, title, summary: rest.replaceAll('@n', '\n').trim() })
    p = e
  }
  return out.sort((a, b) => a.number - b.number)
}

// ---------- opcode table without a readable exe ----------
// Protected (packed) exes hide the compiler table. Engine builds differ by a few contiguous renumbered runs, so
// start from the known build profiles and repair: move one run of opcodes so that the instruction where decoding
// stopped becomes valid, keep the variant that decodes furthest, and repeat until the whole program decodes with
// every jump on an instruction. Each attempt re-decodes only from the first instruction whose opcode changed meaning.
// Semantic check for inferred tables: the string pool is built from the script (deduplicated), so a correct decode
// references every string (0 unreferenced on all verified builds); misaligned decodes that still parse leave some unreferenced.
// string-argument positions per command, from the operand layouts (Text / Select handled separately)
const STR_ARGS = Object.assign(Object.fromEntries(Object.entries(A).map(([k, kinds]) => [k, kinds.flatMap((x, i) => (x === 'str' ? [i] : []))]).filter(([, v]) => v.length)), { Text: 'text', Select: 'select' })
export function crowdStringCoverage(program) {
  const used = new Set()
  for (const [, name, args] of program.ops) {
    const how = STR_ARGS[name]
    if (how === 'text') args.slice(0, -1).forEach((i) => used.add(i))
    else if (how === 'select') args.forEach(([, i]) => used.add(i))
    else if (how) for (const i of how) used.add(args[i])
    else if (name === 'Stack') for (const [, sub, a] of args[1]) { if (sub === 'EMT' || sub === 'CEUEMT') used.add(a[1]); else if (sub === 'AnimeStart') used.add(a[0]); else if (sub === 'sep') used.add(a[1]) }
  }
  let firstGap = -1
  for (let i = 0; i < program.strings.length; i++) if (!used.has(i)) { firstGap = i; break }
  return { strings: program.strings.length, unreferenced: program.strings.length - used.size, firstGap, used }
}
const coverageOk = (program) => { const c = crowdStringCoverage(program); return c.unreferenced === 0 }
const specKey = (spec, op) => { const s = spec.get(op); return s ? s[0] + '|' + (s[2] || '') + '|' + s[1].join(',') + (s[0] === 'Stack' ? '|' + spec.subBase + '|' + spec.stackLayout : '') : '' }
export function crowdInferTable(plain, profiles, { rounds = 14, maxDelta = 10, beam = 4, budgetMs = 180000 } = {}) {
  const d = plain, labelAt = d.readUInt32LE(0), poolAt = d.readUInt32LE(4)
  if (labelAt < 8 || poolAt < labelAt || poolAt > d.length) throw Error('CROWD sce header offsets invalid')
  const nStrings = sceStrings(d, poolAt).strings.length
  const labels = sceHeaderLabels(d,labelAt,poolAt)
  const boundaries = [...new Set(Object.values(labels||{}))].sort((a,b)=>a-b)
  const t0 = Date.now()
  const attempt = (table, base, valueTypeBase = base?.spec.valueTypeBase ?? 0x40, stackLayout = base?.spec.stackLayout ?? 'classic') => {
    const spec = crowdSpec(table, { valueTypeBase, stackLayout }), ops = []
    spec.labels = labels; spec.boundaries = boundaries
    let from = 0
    if (base) {
      from = base.trace.length
      for (let i = 0; i < base.trace.length; i++) { const op = d[base.trace[i]]; if (specKey(spec, op) !== specKey(base.spec, op)) { from = i; break } }
      for (let i = 0; i < from; i++) ops.push([base.trace[i]])
    }
    const start = from < (base?.trace.length ?? 0) ? base.trace[from] : base ? base.resume : 8
    try {
      walkSce(d, spec, nStrings, labelAt, start, ops)
      // parsed to the end: accept only if every pool string is referenced; otherwise the pool order (strings are
      // numbered by first use) locates the first misdecoded region, which becomes the next repair point
      let program
      try { program = decodeSce(d, table, { valueTypeBase, stackLayout }) } catch { return { ok: false, table, spec, at: 0, insn: 8, trace: [], resume: 8 } }
      const c = crowdStringCoverage(program)
      if (c.unreferenced === 0) return { ok: true, table, spec, program }
      let first = program.ops.length - 1
      for (let i = 0; i < program.ops.length; i++) {
        const [, name, args] = program.ops[i], how = STR_ARGS[name]
        const refs = how === 'text' ? args.slice(0, -1) : how === 'select' ? args.map((x) => x[1]) : Array.isArray(how) ? how.map((k) => args[k]) : []
        if (refs.some((r) => r > c.firstGap)) { first = i; break }
      }
      const insnIndex = Math.max(0, first - 1), insn = program.ops[insnIndex][0]
      return { ok: false, table, spec, at: insn, insn, trace: program.ops.slice(0, insnIndex).map((o) => o[0]), resume: insn }
    } catch (e) {
      const m = /@(\d+)/.exec(e.message), at = m ? Number(m[1]) : (ops.current ?? start)
      return { ok: false, table, spec, at, insn: ops.current ?? start, trace: ops.map((o) => o[0]), resume: ops.current ?? start }
    }
  }
  const done = (r, profile, repairs) => ({ table: r.table, program: r.program, profile, repairs, valueTypeBase: r.spec.valueTypeBase, stackLayout: r.spec.stackLayout })
  let states = []
  for (const p of profiles) for (const valueTypeBase of (p.valueTypeBase ? [p.valueTypeBase] : labels ? [0x40] : [0x40, 0x3f])) for (const stackLayout of (p.stackLayout ? [p.stackLayout] : ['classic', 'union'])) {
    const r = attempt(p.table, null, valueTypeBase, stackLayout)
    if (r.ok) return done(r, p.id, [])
    states.push({ ...r, profile: p.id, repairs: [] })
  }
  const tableKey = (t) => Object.entries(t).sort().map((x) => x.join('=')).join(',')
  if (!states.length) throw Error('CROWD no known opcode profiles')
  let best = states.reduce((a,b)=>a.at>b.at?a:b)
  const stateKey = (spec, table) => spec.valueTypeBase + '/' + spec.stackLayout + '/' + tableKey(table)
  const visited = new Set(states.map((s) => stateKey(s.spec, s.table)))
  states = states.sort((a, b) => b.at - a.at).slice(0, beam)
  for (let round = 0; round < rounds && states.length; round++) {
    const children = [], roundStop = {}, roundStart = Date.now(), roundBudget = Math.max(250,Math.min(2000,budgetMs/rounds))
    const push = (state, t, repair) => {
      if (Date.now() - t0 > budgetMs) throw Error(`CROWD opcode table inference timed out (best ${best.profile} @${best.at})`)
      if (['Label','Goto','Gosub','Return'].some(k=>state.table[k] !== undefined && t[k] !== state.table[k])) return null
      if (Object.values(t).some((x) => x < 2 || x > 255) || new Set(Object.values(t)).size !== Object.keys(t).length) return null
      if (children.length && Date.now() - roundStart > roundBudget) throw roundStop
      const key = stateKey(state.spec, t)
      if (visited.has(key)) return null
      visited.add(key)
      const r = attempt(t, state), repairs = [...state.repairs, repair]
      if (r.ok) return done(r, state.profile, repairs)
      if(r.at>best.at)best={...r,profile:state.profile,repairs}
      if (r.at > state.at) children.push({ ...r, profile: state.profile, repairs })
      return null
    }
    try { for (const state of states) {
      const failing = d[state.insn]
      for (const kw of KEYWORDS) {
        if (kw in state.table || !(A[kw] || NOARGS.includes(kw) || kw === 'SelectMinigame')) continue
        if (!profiles.some(p => p.table[kw] !== undefined && Math.abs(p.table[kw] - failing) <= 12)) continue
        const t = Object.fromEntries(Object.entries(state.table).filter(([,op]) => op !== failing))
        const replaced = Object.keys(state.table).filter(k => state.table[k] === failing)
        const f = push(state, {...t,[kw]:failing}, {add:kw,op:failing,replaced}); if(f)return f
      }
      const ops = [...new Set(Object.values(state.table))].sort((a, b) => a - b)
      const shifted = (b, e, delta) => { const t = {}; for (const [k, x] of Object.entries(state.table)) { if (e === Infinity && delta < 0 && x >= b + delta && x < b) continue; t[k] = x >= b && x < e ? x + delta : x } return t }
      // 1) everything from a breakpoint upward (an inserted / removed command)
      for (const b of ops) for (let delta = -maxDelta; delta <= maxDelta; delta++) if (delta) { const f = push(state, shifted(b, Infinity, delta), { from: b, to: null, delta }); if (f) return f }
      // 2) one run near the failing instruction (a block moved)
      const targets = [...new Set([d[state.insn], d[state.at], state.trace.length ? d[state.trace.at(-1)] : -1].filter((v) => v >= 0))]
      for (const v of targets) for (const w of ops) {
        const delta = v - w
        if (!delta || Math.abs(delta) > maxDelta) continue
        const wi = ops.indexOf(w)
        for (const b of ops.slice(Math.max(0, wi - 12), wi + 1)) for (const e of [...ops.slice(wi + 1, wi + 26), Infinity]) { const f = push(state, shifted(b, e, delta), { from: b, to: e === Infinity ? null : e, delta }); if (f) return f }
      }
      // 3) an opcode no command maps to: a command this build has but the profile's build lacked (placed near it
      //    in some known build)
      const v = d[state.insn]
      if (!state.spec.get(v)) for (const kw of KEYWORDS) {
        if (kw in state.table || !(A[kw] || NOARGS.includes(kw) || kw === 'SelectMinigame')) continue
        if (!profiles.some((p) => p.table[kw] !== undefined && Math.abs(p.table[kw] - v) <= 12)) continue
        const f = push(state, { ...state.table, [kw]: v }, { add: kw, op: v }); if (f) return f
      }
    }
    } catch(e) { if(e!==roundStop)throw e }
    if (process.env.CROWD_INFER_DEBUG) console.error('round', round, 'children', children.length, 'best', children.length ? Math.max(...children.map((c) => c.at)) : '-')
    if (!children.length) break
    children.sort((a, b) => b.at - a.at)
    states = []
    for (const c of children) { if (states.length >= beam) break; states.push(c) }
  }
  throw Error(`CROWD opcode table not inferable (best ${best?.profile} reached @${best?.at} of ${labelAt})`)
}
