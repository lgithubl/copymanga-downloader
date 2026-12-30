import { readArtemisNativeTables } from './artemis-native-tables.mjs'
import {classicNativeIndex,expandClassicNative,invalidateClassicNative} from './classic-native.mjs'
import { NATIVE_FORMATS, expandNative, buildNativeVirtual, readNativeVirtual } from './native-vn-containers.mjs'
import {silkyNativeCatalog} from './silky-catalog.mjs'
import {nativeVideoMp4} from './native-video.mjs'
import{SILKY_RESOURCE_VERSION,silkyPayload,decodeMes,akbInfo,decodeAkb,akbPng,akbFacePng}from './silky.mjs'
import {unityNativeIndex,expandUnityNative,invalidateUnityNative} from './unity-native.mjs'
import {readSakanaIndex,readSakanaEntry,decodeSxEntry,sakanaMetadata,fafaValue,sakanaStorageSig} from './sakana.mjs'
import { encodeAgeScriptPackage } from './adapters/age-sys4.mjs'
import { readAgeCatalog, expandAgeScripts, ageRuleFilter } from './age-archive.mjs'
import { decodeAgeImage } from './age.mjs'
import {readPbd} from './krkr-pbd.mjs'
import {parseStandVariants} from './krkr-pimg.mjs'
import { readEdoIndex, edoPayload } from './edo.mjs'
// 容器（打包格式）读取：服务端自己读 .arc，把里面的剧情脚本 / 图片 / 音频展开到媒体目录下的一个缓存目录（config.containers.dir，默认 arc/），
// 之后引擎、适配器、资源解析都按普通文件工作（不用用户在本机解包）。
//   arc/script/<容器名>/<脚本名>.<scriptExt>     脚本：二进制脚本按 config.containers.scriptDecoder 解成 JSON 文本（适配器吃文本）
//   arc/res/<容器名>/<条目名>                      图片 / 音频 / 视频：原样
//   arc/res/<容器名>/<条目名>.pna/{index.json,<帧序号>.png}   PNA 动画包：按帧拆成 PNG + 一份帧索引（位置 / 尺寸）
//   arc/.stamp.json                                每个容器的 大小 + mtime + 规则指纹：没变就不重新展开
// 什么容器、哪些条目要展开，全部由 config.containers 控制（rules：容器名正则 → skip / kinds / include / exclude / pna），见 config.mjs。
// WillPlus ARC（见 advhd-willplus/ARC_FORMAT.md）：u32 条目数、u32 目录大小、条目 { u32 大小, u32 相对偏移, UTF-16LE 名字 + NUL }，数据在 8 + 目录大小 + 相对偏移；不加密。
// 容器是外来的二进制：所有长度 / 偏移都要对着文件大小校验，条目名只认安全的相对路径，展开的数量 / 总大小有上限。
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, open, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { decodeWs2Auto, ror2 } from './adapters/advhd-ws2-decode.mjs'
import { bwToOgg, cbgToPng, dscDecode, encodePng, isBurikoScript, parseBgiFaceSet, readBurikoArcIndex, runBurikoScript, sniffEntry } from './bgi.mjs'
import { decodeScre } from './arcfam-decode.mjs'
import { runCbg, runKtx, runWcg } from './decode-pool.mjs'
import { readPacIndex } from './pac.mjs'
import { readArcfamIndex } from './arcfam.mjs'
import { isVorbisRiff, parseGsc, readXflIndex, riffVorbisToOgg } from './rscript-gsc.mjs'
import { decodeGscScript, runGsc } from './rscript-run.mjs'
import { wcgToPng } from './rscript-wcg.mjs'
import { imysDecrypt, readTextAssets } from './unity-bundle.mjs'
import { readAcb, readAcbCues } from './cri-acb.mjs'
import { backgroundPng, tatiComposePng } from './unity-assets.mjs'
import { IMYS_HCA_KEY, decodeHca, pcmToWav } from './cri-hca.mjs'
import { decodeArc, parseDrawImageKeys, parseDrawTables, parseImageIndex, parseSoundTable, probeImage, splitChapters, tinkDecrypt, tomoeImageTransform } from './tomoe.mjs'
import { DSM_MAX_BYTES, decryptDsm, isPsm, psmToPng, splitDsm } from './unity-dsm.mjs'
import { normalizeKeyBundles } from './config.mjs'
import { Hxv4Filter, adler32, applyState, decodeKirikiriText, nameHash, openHxv4Archive } from './krkr-hxv4.mjs'
import { parseSinfo, parseStandInfo, pimgInfo } from './krkr-pimg.mjs'
import { decodeTlg, isTlg, tlgToPng } from './tlg.mjs'
import { inflateRawSync, inflateSync } from 'node:zlib'
import { openZip } from '../zip-reader.mjs'
import { DEFAULT_LANGUAGES, buildDramas, buildLineDramas, dramaGroup, mergeDramas, parseCameraClip, parseText } from './arcrecord-dialog.mjs'
import { decodeKrkrScnBuffer } from './krkr-scn.mjs'
import { extractZipMember, parseZipCentral, parseZipEnd } from './l2d-zip.mjs'
import { Psb, isPsb } from './psb.mjs'
import { readArtemisPngInfo } from './artemis-png.mjs'
import { pf8Decrypt, readPf8Index } from './pf8.mjs'
import { convertReaani2Ast } from './artemis-reaani2.mjs'
import { convertEmotePsb, findEmoteSeed } from './emote-psb.mjs'
import { unpremultiplyPng } from './png-unpremultiply.mjs'
import { compileSafeRegex } from './voice.mjs'

async function archiveContainerPath(target) {
  try { await stat(target) } catch (error) { if (error.code === 'ENOENT') return; throw error }
  const archive = await mkdtemp(path.join(os.tmpdir(), 'gal-container-archive-'))
  // mv handles separate mounts; never remove a user's old generated files.
  await execFileP('mv', [target, path.join(archive, path.basename(target))])
}


// 展开结果的格式版本（进缓存签名）：脚本解码器 / index.json / 文件命名一变就加一，否则已展开过的游戏会一直用旧结果（2→3：解码器改成引擎自己的操作数表、PNA 帧按序号命名并带 kind / alpha；3→4：展开方式 mode（hybrid / files）进签名；4→5：PNAP 的帧还原成直通 alpha、WebP 帧也认、index.json 带 format / premultiplied；6→7：BGI 剧本的执行结果变了（jump_scenario 目标取 set_label 的字符串、事件数上限），已展开的要重新展开）
export const CONTAINER_FORMAT_VERSION = 22
const MAX_DIR_BYTES = 64 * 1024 * 1024
const MAX_ENTRY_BYTES = 1024 * 1024 * 1024
const MAX_NAME_CHARS = 200
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'])
const AUDIO_EXTS = new Set(['ogg', 'flac', 'wav', 'mp3', 'opus', 'm4a'])
const VIDEO_EXTS = new Set(['mp4', 'webm', 'm4v', 'mov'])
const SCRIPT_EXTS = new Set(['ws2'])
const ARCFAM_RES_EXTS = new Set(['png', 'jpg', 'jpeg', 'ogg', 'wav', 'mp3', 'char', 'json'])   // char / json：eomaia 立绘的描述（.CHAR = 角色定义 JSON，部件图集的 JSON），适配器要读，都很小
const PF8_RES_EXTS = new Set([...IMAGE_EXTS, ...AUDIO_EXTS, 'ogv', 'ipt'])   // ogv：动态事件图；ipt：底图 / 差分与切块的声明式合成配方

// BGI（BURIKO ARC20 里的 DSC 压缩剧本）：解压 → 把 token 流「执行」一遍 → 事件流（bgi-bs/1，适配器 bgi::bs 吃它）。不是剧本的 DSC（动画表之类）抛错，调用方当跳过
const compactEvent = (ev) => {
  const trim = (args) => { const list = args.map((v) => (typeof v === 'number' || typeof v === 'string' ? v : null)); let end = list.length; while (end > 0 && (list[end - 1] === 0 || list[end - 1] === null)) end--; return list.slice(0, end) }
  if (ev.k === 'call') return ['c', ev.name, ev.at, trim(ev.args)]
  if (ev.k === 'cmd') return ev.token === 0x140 ? ['k', ev.token, ev.at, trim(ev.args)] : null
  if (ev.k === 'sys') return ev.name === 'call_scenario' || ev.name === 'jump_scenario' ? ['s', ev.name, ev.at, trim(ev.args)] : null
  if (ev.k === 'choice') return ev.branches ? ['x', ev.at, ev.name, ev.options, ev.branches.map((b) => b.map(compactEvent).filter(Boolean)), ev.merge ?? null] : null
  return null
}
const MAX_BGI_EVENTS = 100000
const BGI_BS_DECODER = {
  ext: 'bgi',
  decode(buffer, { arc, name }) {
    const raw = sniffEntry(buffer.subarray(0, 16)) === 'dsc' ? dscDecode(buffer) : buffer
    if (!isBurikoScript(raw)) throw new Error('不是 BurikoCompiledScript')
    const run = runBurikoScript(raw)
    const events = run.events.map(compactEvent).filter(Boolean)
    // 系统 / 库脚本（菜单循环之类）可能一跑就是几十万个事件：只留前 MAX_BGI_EVENTS 个，标 truncated（剧情脚本远远不到）
    let truncated = run.truncated
    if (events.length > MAX_BGI_EVENTS) { events.length = MAX_BGI_EVENTS; truncated = true }
    return JSON.stringify({ format: 'bgi-bs/1', arc, name, size: raw.length, imports: run.imports, run: { steps: run.steps, choices: run.choices, merged: run.merged, unmerged: run.unmerged, truncated }, events })
  },
}
// Artemis（pf8 里的 .ast = Lua 表脚本）：调用方已经把条目解密成明文，这里只检查是不是 ast 并原样输出（适配器 artemis::ast 吃文本）
const ARTEMIS_AST_DECODER = {
  ext: 'ast',
  decode(buffer, context = {}) {
    if (context.reaani2 === true) return convertReaani2Ast(buffer, context)
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '')
    if (!/^\s*astver\s*=/.test(text.slice(0, 64))) throw new Error('不是 Artemis ast')
    return text
  },
}
// 自有 arc（eomaia 的 SCRE 剧本）：认字节模式抽出事件流（arcfam-scre/1，适配器 arcfam::scre 吃它）
const ARCFAM_SCRE_DECODER = {
  ext: 'arcfam',
  decode(buffer, { arc, name }) {
    const events = decodeScre(buffer)
    return JSON.stringify({ format: 'arcfam-scre/1', arc, name, size: buffer.length, events })
  },
}
// KiriKiri Z（Hxv4 加密 xp3 里的 PSB 场景脚本）：调用方已经解密成明文 PSB，这里压成 krkr-scn/1（适配器 krkr::scn 吃它）
const KRKR_SCN_DECODER = {
  ext: 'krkr',
  decode(buffer, { arc }) { return decodeKrkrScnBuffer(buffer, { arc }).text },
}
// Liar-soft codeX RScript（.xfl 里的 GSC 字节码）：「执行」一遍 → 事件流（rscript-gsc/1，适配器 rscript::gsc 吃它）。
//   siblings = { load(脚本号) → 解析好的 GSC | null, bootstrap: { dirs, anchors } }：调用别的脚本（0x0f）时内联执行被调用的；bootstrap = 引擎启动时（初始化脚本）设好的各层资源目录 / 锚点
const RSCRIPT_GSC_DECODER = {
  ext: 'rscript',
  decode(buffer, { arc, name, siblings }) {
    return decodeGscScript(buffer, { arc, name, loadProgram: siblings?.load || null, initial: siblings?.bootstrap || null })
  },
}
// Unity GameMaterial（data.dsm）：加密 + base64 的 KAG 风格脚本。展开时由 expandDsm 解密并按章节切开（见 unity-dsm.mjs）；这里的解码器只用来校验 config.containers.scriptDecoder，decode = 解密成整份明文
const UNITY_DSM_DECODER = {
  ext: 'dsm',
  decode(buffer) { return decryptDsm(buffer) },
}
// MahotanArchive（まほろば妖女奇譚；.mhp = ZIP，data/scripts/ 下是明文 JSON 剧情）：展开时由 expandMhp 原样写出；这里的解码器只用来校验 config.containers.scriptDecoder
const MAHOTAN_JSON_DECODER = {
  ext: 'json',
  decode(buffer) { return buffer.toString('utf8').replace(/^\uFEFF/, '') },
}
// ArcRecord_D（Dialog.txt + Text/<语言>.txt）：展开时由 expandArcdrama 切成每段剧情一个 JSON；这里的解码器只用来校验 config.containers.scriptDecoder
const ARCRECORD_DIALOG_DECODER = {
  ext: 'arcdrama',
  decode(buffer) { return buffer.toString('utf8') },
}
// 友恵の探偵物語（TinkerBell，Arc04.dat 剧本字节码）：展开时由 expandTomoe 按章节切成 tomoe-arc04/1 JSON；这里的解码器只用来校验 config.containers.scriptDecoder
// Imys：展开时由 runImys 逐个 .encrypted bundle 解密 → UnityFS → TextAsset → imys-adv/1 JSON；这里的解码器只用来校验 config.containers.scriptDecoder
const EDO_LUA_DECODER = { ext: 'edo', decode(buffer, {name}) { return JSON.stringify({format:'edo-lua/1',name,text:edoPayload(buffer,{text:true})}) } }
const IMYS_ADV_DECODER = {
  ext: 'imys',
  decode(buffer, { arc, name }) { const t = readTextAssets(imysDecrypt(buffer))[0]; return JSON.stringify({ format: 'imys-adv/1', arc, name, text: t?.text || '' }) },
}
const TOMOE_ARC04_DECODER = {
  ext: 'tomoe',
  decode(buffer, { arc, name }) { return JSON.stringify({ format: 'tomoe-arc04/1', arc, name, chapters: splitChapters(buffer).chapters.length }) },
}
// 脚本解码器：id → { ext 的默认值, decode(buffer, { arc, name }) → 文本 }
export const SCRIPT_DECODERS = Object.freeze({
  'sas5-sec5':{ext:'sas5',decode(){throw Error('SAS5 requires native archive pipeline')}},
  'softpal-src': {ext:'softpal',decode(){throw Error('softpal requires native archive pipeline')}},
  'ciel-txt': {ext:'ciel',decode(){throw Error('ciel requires native archive pipeline')}},
  'crowd-sce': {ext:'crowd',decode(){throw Error('crowd requires native archive pipeline')}},
  'qlie-scene': {ext:'qlie',decode(){throw Error('qlie requires native archive pipeline')}},
  'fvp-hcb': {ext:'fvp',decode(){throw Error('fvp requires native archive pipeline')}},
  'ast-adv': {ext:'ast',decode(){throw Error('ast requires native archive pipeline')}},
  'nekopack-text':{ext:'nekt',decode(){throw Error('NEKOPACK/1 requires native archive pipeline')}},
  'nekosdk-advscript2':{ext:'neko',decode(){throw Error('Neko requires its native archive pipeline')}},
  'yuris-ystb':{ext:'yuris',decode(){throw Error('YU-RIS requires YSCM and YSTL metadata')}},
  'bishop-bsx':{ext:'bishop',decode(){throw Error('BSX requires its native pipeline')}},
  'age-sys4': { ext: 'age', decode: encodeAgeScriptPackage },
  'noncolor-script': {ext:'noncolor',decode(){throw Error('ACV requires its native archive pipeline')}},
  'kag-ks': {ext:'kag',decode(){throw Error('KAG requires its named XP3 pipeline')}},
  'bgi-bs': BGI_BS_DECODER,
  'bgi-native': { ext:'bgi', decode(){throw Error('BGI native profile requires complete archive pipeline')} },
  'artemis-ast': ARTEMIS_AST_DECODER,
  'arcfam-scre': ARCFAM_SCRE_DECODER,
  'krkr-scn': KRKR_SCN_DECODER,
  'edo-lua': EDO_LUA_DECODER,
  'silky-mes': {ext:'smes',decode(buffer,{name}){return JSON.stringify(decodeMes(buffer,name))}},
  'sakana': {ext:'sakana',decode(){throw Error('SX独立展开器处理')}},
  'rscript-gsc': RSCRIPT_GSC_DECODER,
  'unity-dsm': UNITY_DSM_DECODER,
  'mahotan-json': MAHOTAN_JSON_DECODER,
  'arcrecord-dialog': ARCRECORD_DIALOG_DECODER,
  'tomoe-arc04': TOMOE_ARC04_DECODER,
  'imys-adv': IMYS_ADV_DECODER,
  'advhd-ws2': {
    ext: 'advhd',
    decode(buffer, { arc, name, encoding }) {
      const ins = decodeWs2Auto(ror2(buffer), { tolerant: true, encoding })
      const rows = ins.map((i) => JSON.stringify(i.choices ? [i.at, i.name, i.args, i.choices] : [i.at, i.name, i.args]))
      return `{"format":"advhd-ws2/1","arc":${JSON.stringify(arc)},"name":${JSON.stringify(name)},"size":${buffer.length},"encoding":${JSON.stringify(ins.encoding)}${ins.truncated ? `,"truncated":${JSON.stringify(ins.truncated)}` : ''},"ins":[\n${rows.join(',\n')}\n]}\n`
    },
    // 画廊页（一长串 ExecuteFunction openCgBrowser(图)）按图名前缀拆成几组：组名 = 第一张图的名字（无扩展名）去掉 group 正则（默认末尾 _数字）之后的部分；
    // 每组一个脚本文件（只留这一组的 openCgBrowser 和它们前面的页码标记，适配器按画廊读，见 advhd-ws2.mjs 的 data.gallery）。不是画廊页（调用不够 minCalls）= 不拆
    split(buffer, { arc, name, encoding }, gallery) {
      const ins = decodeWs2Auto(ror2(buffer), { tolerant: true, encoding })
      const fns = new Set(gallery.functions)
      const isCall = (i) => i.name === 'ExecuteFunction' && fns.has(String(i.args[0]))
      if (ins.filter(isCall).length < gallery.minCalls) return []
      const re = compileSafeRegex(gallery.group, { flags: 'i', label: 'containers.rules.gallery.group' })
      const flags = new Set(gallery.pageFlags)
      const groups = new Map()
      let marker = null
      let markerUsed = null
      for (const i of ins) {
        if (i.name === 'Condition' && i.args.length >= 5 && i.args[0] === 130 && flags.has(i.args[1])) { marker = i; continue }
        if (!isCall(i)) continue
        const first = String(i.args[1] || '').replace(/\\/g, '/').split('/').filter(Boolean)[0] || ''
        const stem = first.replace(/^.*\//, '').replace(/\.[^.]+$/, '')
        const key = (re ? stem.replace(re, '') : stem).replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^[._-]+|[._-]+$/g, '') || 'other'
        if (!groups.has(key)) groups.set(key, [])
        const rows = groups.get(key)
        if (marker && markerUsed !== marker) rows.push(marker)
        markerUsed = marker
        rows.push(i)
      }
      const rowOf = (i) => JSON.stringify([i.at, i.name, i.args])
      return [...groups].map(([key, list]) => ({ name: key, text: `{"format":"advhd-ws2/1","arc":${JSON.stringify(arc)},"name":${JSON.stringify(`${name}/${key}`)},"size":${buffer.length},"encoding":${JSON.stringify(ins.encoding)},"gallery":${JSON.stringify({ group: key })},"ins":[\n${[...new Set(list)].map(rowOf).join(',\n')}\n]}\n` }))
    },
  },
})
export const SCRIPT_DECODER_IDS = Object.freeze([...Object.keys(SCRIPT_DECODERS),'musica','catsystem2','catsystem','wadv','naninovel','unity-utage','rpgmaker-unite','resister','celltalk','rexex','orcx','catpaw','unity-spine-gallery','kaiju'])

// 各格式的「容器文件」文件名：dsm 里 .dsm = 脚本、.psm = 图（一个文件一个条目）
const arcRegex = (cfg) => (cfg.format === 'nekopack1' ? /^(?!unins).*\.dat$/i : cfg.format === 'nekopack' ? /\.pak$/i : cfg.format === 'ypf' ? /\.ypf$/i : cfg.format === 'bishop' ? /(?:\.bsa$|^bsxx\.dat$)/i : cfg.format === 'sakana' ? /\.sx$/i : cfg.format === 'pac' ? /\.pac$/i : cfg.format === 'pf8' ? /\.pfs(\.\d+)?$/i : cfg.format === 'krkr' ? /\.xp3$/i : cfg.format === 'xfl' ? /\.xfl$/i : cfg.format === 'dsm' ? /\.(dsm|psm)$/i : cfg.format === 'mhp' ? /\.mhp$/i : cfg.format === 'tomoe' ? /^(Arc0\d|Data\d+)\.dat$/i : cfg.format === 'imys' ? /\.encrypted$/i : cfg.format === 'arcdrama' ? /\.txt$/i : /\.arc$/i)
// ---------- ARC 读取 ----------
// 按 config.containers.format：willplus（默认）/ buriko（BGI 的 BURIKO ARC20）。两种都返回 { size, entries: [{ name, offset, size }] }
const readIndexFor = (file, cfg) => (cfg?.format === 'edo' ? readEdoIndex(file) : cfg?.format === 'pac' ? readPacIndex(file) : cfg?.format === 'buriko' ? readBurikoArcIndex(file) : cfg?.format === 'pf8' ? readPf8Index(file) : ['arcfam','silky'].includes(cfg?.format) ? readArcfamIndex(file) : cfg?.format === 'xfl' ? readXflIndex(file) : readArcIndex(file))
// pf8（Artemis）：按扩展名分——.ast = 脚本（解密后交给解码器），图 / 声音 = 资源（取出来时解密），别的（lua / csv / psb …）跳过
function classifyPf8(name, cfg = {}) {
  if ((cfg._nativeArtemis || cfg._reaani2) && /^system\/table\/list_windows\.tbl$/i.test(name)) return { kind: 'res', transform: 'pf8' }
  const ext = extOf(name)
  if (ext === 'ast') return { kind: 'script' }
  if (PF8_RES_EXTS.has(ext)) return { kind: 'res', transform: 'pf8' }
  return { kind: '' }
}
// 自有 arc：名字（大写）按扩展名分——.SCRIPT = 剧本，图 / 声音 = 资源；大小 ≠ 原大小 = 压缩（算法没识别）跳过；别的（json / lib / bin / mes …）跳过
function classifyArcfam(name, entry) {
  if (entry.origSize !== entry.size) return { kind: '', compressed: true }
  const ext = extOf(name)
  if (ext === 'script') return { kind: 'script' }
  if (ARCFAM_RES_EXTS.has(ext)) return { kind: 'res' }
  return { kind: '' }
}
// XFL 的条目有扩展名：.gsc = 剧本；.wcg（图）/ .wav（声音）= 资源（取出来时才转：wcg → png，Vorbis ACM 的 wav → ogg）；.lwg / .msk / .fsc 这些界面 / 过场用的不管
function classifyXfl(name) {
  const ext = extOf(name)
  if (ext === 'gsc') return { kind: 'script' }
  if (ext === 'wcg') return { kind: 'res', ext: 'png', transform: 'wcg-png' }
  if (ext === 'wav') return { kind: 'res', ext: 'wav' }
  return { kind: '' }
}
// E-mote 的 PSB（Artemis）：pf8 解密 → 头解密 + 规格改 common + 贴图字节序（见 emote-psb.mjs）。种子：config.containers.emote.seed（数字）或 'auto' = 在游戏目录的 driver（emotedriver.dll）里找
const emoteSeeds = new Map()   // dll 路径|大小|mtime → 种子（找不到 = null）
function emotePsbTransform(psb, hit) {
  const emote = hit.emote || {}
  let seed = Number.isFinite(Number(emote.seed)) && emote.seed !== 'auto' && emote.seed !== null ? Number(emote.seed) : null
  if (seed === null && psb.readUInt16LE(6) !== 0) {
    const dll = path.join(path.dirname(hit.file), emote.driver || 'emotedriver.dll')
    let info
    try { info = statSync(dll) } catch { throw new Error(`头是加密的，但没有配 seed，游戏目录里也没有 ${emote.driver || 'emotedriver.dll'}`) }
    const key = `${dll}|${info.size}|${Math.floor(info.mtimeMs)}`
    if (!emoteSeeds.has(key)) emoteSeeds.set(key, findEmoteSeed(readFileSync(dll), psb.subarray(0, 4096)))
    seed = emoteSeeds.get(key)
    if (seed === null) throw new Error(`在 ${emote.driver || 'emotedriver.dll'} 里没找到头加密的种子，请在 config.containers.emote.seed 里写`)
  }
  return convertEmotePsb(psb, { seed, order: emote.textureOrder || 'auto', stencilFallback: Boolean(emote.stencilFallback) })
}
// pf8 容器的名字：.pfs / .pfs.000 → pfs 的主名（脚本展开到 script/<主名>/…）
const pf8Stem = (arcName) => arcName.replace(/\.pfs(?:\.(\d+))?$/i, (_m, n) => (n ? `_${n}` : ''))   // yugamase.pfs → yugamase，yugamase.pfs.000 → yugamase_000（各自一个目录，互不覆盖）
// buriko 的条目没有扩展名：看内容开头 → { kind, ext, transform }（kind：script / res；''= 不认识，跳过）。res 的 transform 在取出来时做（cbg → png、bw → ogg）
async function classifyBuriko(handle, entry) {
  if (entry.size < 8) return { kind: '' }
  const head = await readRange(handle, entry.offset, Math.min(0x18, entry.size))
  const sniff = sniffEntry(head)
  if (sniff === 'dsc') return /^animationset/i.test(entry.name || '') ? { kind: 'res', ext: 'json', transform: 'bgi-faceset' } : { kind: 'script', ext: '', transform: '' }   // 表情编号表（animationset***）当成资源：虚拟的 <名字>.json
  if (sniff === 'cbg') return { kind: 'res', ext: 'png', transform: 'cbg-png', ...(head.length >= 0x14 ? { w: head.readUInt16LE(0x10), h: head.readUInt16LE(0x12) } : {}) }
  if (sniff === 'bw') return { kind: 'res', ext: 'ogg', transform: 'bw-ogg' }
  return { kind: '' }
}
// 取出来的字节要不要转：cbg-png（CompressedBG → PNG）/ bw-ogg（去掉 BW 头）；PNAP 的预乘 → 直通另算（unpremultiply）
// 异步版：CompressedBG → PNG 放 worker 线程（不卡主线程），别的转换还是同步做
const execFileP = promisify(execFile)
// ogv（Theora）→ mp4（H.264 + AAC）：ffmpeg 转，先写临时文件再读回（ffmpeg 要能 seek；mp4 的 faststart 要二次写）。服务端镜像里有 ffmpeg；没有就抛错（取资源失败，播放器按缺图记）
async function ogvToMp4(ogv, crf) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'gal-ogv-'))
  try {
    const input = path.join(dir, 'in.ogv')
    const output = path.join(dir, 'out.mp4')
    await writeFile(input, ogv)
    await execFileP('ffmpeg', ['-v', 'error', '-y', '-i', input, '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf || 23), '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', output], { timeout: 10 * 60 * 1000, maxBuffer: 1 << 20 })
    return await readFile(output)
  } finally { await archiveContainerPath(dir).catch(() => {}) }
}
async function transformDataAsync(data, hit) {
  if (hit.transform === 'age-audio') {
    if (data.length < 12 || data.toString('ascii', 0, 4) !== 'RIFF' || !['XWMA', 'WAVE'].includes(data.toString('ascii', 8, 12))) throw Error('AGE XWM is not a local RIFF audio stream')
    await mkdir(hit.cacheDir, { recursive: true })
    const tmp = await mkdtemp(path.join(hit.cacheDir, 'work-'))
    const input = path.join(tmp, 'source.xwm'), output = path.join(tmp, 'decoded.wav')
    await writeFile(input, data)
    await execFileP('ffmpeg', ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-i', input, '-vn', '-acodec', 'pcm_s16le', output], { timeout: 120000, maxBuffer: 1024 * 1024 })
    if ((await stat(output)).size > 256 * 1024 * 1024) throw Error('AGE decoded audio exceeds 256 MiB')
    return await readFile(output)
  }
  if (hit.transform === 'silky-akb') return akbPng(await readSilkyAkb(hit))
  if (hit.transform === 'silky-face') return akbFacePng(await readSilkyAkb(hit))
  if (hit.transform === 'silky-ui') {const image=await readSilkyAkb(hit);if(image.width<1536||image.height<1024)throw Error('Silky portrait source rectangle invalid');const rgba=Buffer.alloc(1024*1024*4);for(let y=0;y<1024;y++)image.rgba.copy(rgba,y*1024*4,(y*image.width+512)*4,(y*image.width+1536)*4);return encodePng(1024,1024,4,rgba)}
  if (hit.transform === 'silky-audio') return silkyPayload(data,hit)
  if (hit.transform === 'silky-emote') return emotePsbTransform(silkyPayload(data,hit),hit)
  if (hit.transform === 'silky-vsd') {
    const b=silkyPayload(data,hit),off=b.length>=8&&b.toString('ascii',0,4)==='VSD1'?8+b.readUInt32LE(4):-1
    if(off<8||off+4>b.length||b.readUInt32BE(off)!==0x1ba)throw Error('Silky VSD MPEG payload invalid')
    return nativeVideoMp4(b.subarray(off))
  }
  if (hit.transform === 'tomoe-img' && hit.base) {
    const h = await open(hit.base.file, 'r')
    try { return tomoeImageTransform(data, hit, await readRange(h, hit.base.offset, hit.base.size)) }
    finally { await h.close() }
  }
  if (hit.transform === 'pf8-native-table') return Buffer.from(JSON.stringify(readArtemisNativeTables(pf8Decrypt(data, hit.key).toString('utf8'))))
  if (hit.transform === 'pf8-ogv-mp4') return ogvToMp4(pf8Decrypt(data, hit.key), hit.crf)
  if (hit.transform === 'cbg-png') return runCbg(data, hit.crop ? { cropHeight: hit.crop } : {})
  if (hit.transform === 'wcg-png') return runWcg(data)
  return transformData(data, hit)
}
function transformData(data, hit) {
  if (hit.transform === 'age-agf') { const image = decodeAgeImage(data); return encodePng(image.width, image.height, 4, image.rgba) }
  if (hit.transform === 'cbg-png') return cbgToPng(data, hit.crop ? { cropHeight: hit.crop } : {})
  if (hit.transform === 'bw-ogg') return bwToOgg(data)
  if (hit.transform === 'wcg-png') return wcgToPng(data)
  if (hit.transform === 'psm-png') return psmToPng(data)
  if (hit.transform === 'tomoe-img') return tomoeImageTransform(data, hit)
  if (hit.transform === 'tomoe-snd') return tinkDecrypt(data)
  if (hit.transform === 'riff-ogg') return Buffer.from(riffVorbisToOgg(data))
  if (hit.transform === 'bgi-faceset') return Buffer.from(JSON.stringify(parseBgiFaceSet(dscDecode(data))))
  if (hit.transform === 'pf8') return pf8Decrypt(data, hit.key)
  if (hit.transform === 'pf8-emote') return emotePsbTransform(pf8Decrypt(data, hit.key), hit)
  if (hit.transform === 'imys-hca') return imysAcbToWav(data, hit)
  if (hit.transform === 'imys-bg') return backgroundPng(data)
  if (hit.transform === 'imys-tati') return tatiComposePng(data, hit.expr).png
  return hit.unpremultiply ? unpremultiplyPng(data).buffer : data
}
// 资源（图 / 声音）展开后的相对路径（相对容器目录 cfg.dir）：flat = 所有容器的资源放同一个目录（BGI：脚本按名字引用，不带容器名）
const resRel = (cfg, stem, name) => (cfg.flat ? `res/${name}` : `res/${stem}/${name}`)

// 返回 { size, entries: [{ name, offset, size }] }；格式不对抛 Error（带原因）
export async function readArcIndex(file) {
  const handle = await open(file, 'r')
  try {
    const { size } = await handle.stat()
    if (size < 8) throw new Error('文件太小，不是 ARC')
    const head = Buffer.alloc(8)
    await handle.read(head, 0, 8, 0)
    const count = head.readUInt32LE(0)
    const dirSize = head.readUInt32LE(4)
    if (dirSize > MAX_DIR_BYTES || 8 + dirSize > size) throw new Error(`目录大小 ${dirSize} 不合理（文件 ${size} 字节），不是 ARC`)
    if (count > dirSize / 10) throw new Error(`条目数 ${count} 与目录大小 ${dirSize} 对不上，不是 ARC`)   // 每条至少 10 字节（8 + NUL 的一个字符）
    const dir = Buffer.alloc(dirSize)
    await handle.read(dir, 0, dirSize, 8)
    const entries = []
    let p = 0
    for (let i = 0; i < count; i++) {
      if (p + 8 > dir.length) throw new Error(`第 ${i} 条的记录越过目录末尾`)
      const entrySize = dir.readUInt32LE(p)
      const rel = dir.readUInt32LE(p + 4)
      let end = p + 8
      while (end + 1 < dir.length && !(dir[end] === 0 && dir[end + 1] === 0)) end += 2
      if (end + 1 >= dir.length) throw new Error(`第 ${i} 条的名字没有结束符`)
      const name = dir.subarray(p + 8, end).toString('utf16le')
      p = end + 2
      const offset = 8 + dirSize + rel
      if (offset + entrySize > size) throw new Error(`条目 ${name.slice(0, 40)} 的数据（${offset}+${entrySize}）超出文件 ${size} 字节`)
      entries.push({ name, offset, size: entrySize })
    }
    return { size, entries }
  } finally { await handle.close() }
}

async function readRange(handle, offset, size) {
  const buffer = Buffer.alloc(size)
  let done = 0
  while (done < size) {
    const { bytesRead } = await handle.read(buffer, done, size - done, offset + done)
    if (!bytesRead) throw new Error('读到文件末尾了，数据不完整')
    done += bytesRead
  }
  return buffer
}

// The native layer-order script has many real layer names and is a reliable
// game-level encoding anchor. This also keeps unknown-op partial diagnostics in
// individual story scripts readable without guessing an encoding from damage.
async function advhdGameEncoding(mediaDir, cfg) {
  if (cfg.encoding && cfg.encoding !== 'auto') return cfg.encoding
  const arcs = await listArcs(mediaDir, cfg)
  arcs.sort((a,b) => Number(!/^Rio\.arc$/i.test(a.arcName)) - Number(!/^Rio\.arc$/i.test(b.arcName)))
  for (const arc of arcs) {
    let index
    try { index = await readArcIndex(arc.file) } catch { continue } // Ordinary per-archive reporting handles unrelated bad files.
    const anchor = index.entries.find(e => /(?:^|[/\\])LAYER_ORDER\.ws2$/i.test(e.name))
    if (!anchor || anchor.size > 1024 * 1024) continue
    const handle = await open(arc.file, 'r')
    try { return decodeWs2Auto(ror2(await readRange(handle, anchor.offset, anchor.size))).encoding }
    finally { await handle.close() }
  }
  return ''
}

// ---------- PNA（WillPlus 动画包）----------
// 头：魔数（PNAP / PNAS / WPAP / WPAS）+ u32 + 宽 + 高 + 帧数；每帧 40 字节 { u32 type, i32 id, i32 x, i32 y, u32 w, u32 h, u32 ?, f64 scale, u32 size }，帧的 PNG 数据按顺序紧接在索引后面（size = 0 的帧没有图）。
// type 0 = 图片帧，1 / 2 = 组的开始 / 结束标记（没有图）——类型含义来自样本（SysGraphic 的 UI 包）观察，立绘包没有样本。
const PNA_MAGICS = new Set(['PNAP', 'PNAS', 'WPAP', 'WPAS'])
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
export function parsePna(buffer) {
  if (buffer.length < 20 || !PNA_MAGICS.has(buffer.subarray(0, 4).toString('latin1'))) throw new Error('不是 PNA（魔数不对）')
  const width = buffer.readUInt32LE(8)
  const height = buffer.readUInt32LE(12)
  const count = buffer.readUInt32LE(16)
  if (count > 100000 || 20 + count * 40 > buffer.length) throw new Error(`PNA 帧数 ${count} 不合理`)
  const frames = []
  let pos = 20 + count * 40
  for (let i = 0; i < count; i++) {
    const r = 20 + i * 40
    const frame = { mode: buffer.readUInt32LE(r + 24), type: buffer.readUInt32LE(r), id: buffer.readInt32LE(r + 4), x: buffer.readInt32LE(r + 8), y: buffer.readInt32LE(r + 12), w: buffer.readUInt32LE(r + 16), h: buffer.readUInt32LE(r + 20), scale: buffer.readDoubleLE(r + 28), size: buffer.readUInt32LE(r + 36) }
    if (pos + frame.size > buffer.length) throw new Error(`PNA 第 ${i} 帧的数据超出文件`)
    frame.data = buffer.subarray(pos, pos + frame.size)
    pos += frame.size
    frames.push(frame)
  }
  return { magic: buffer.subarray(0, 4).toString('latin1'), width, height, frames }
}

// ---------- 名字 / 路径 ----------
const extOf = (name) => { const m = /\.([A-Za-z0-9]{1,8})$/.exec(name); return m ? m[1].toLowerCase() : '' }
const safeEntryName = (raw, maxParts = 6) => {
  const name = String(raw).replace(/\\/g, '/').replace(/^\/+/, '')
  if (!name || name.length > MAX_NAME_CHARS || /[\0-\x1f]/.test(name)) return ''
  const parts = name.split('/')
  if (parts.length > maxParts || parts.some((part) => !part || part === '.' || part === '..' || part.startsWith('.') || /[|#]/.test(part))) return ''
  return name
}
const withoutExt = (name) => name.replace(/\.[^./]+$/, '')

// ---------- 规则 ----------
function compileRules(cfg) {
  return (cfg.rules || []).map((rule) => ({
    re: compileSafeRegex(rule.match, { flags: 'i', label: 'containers.rules.match' }),
    skip: rule.skip === true,
    kinds: new Set(rule.kinds?.length ? rule.kinds : ['script', 'res', 'pna']),
    include: (rule.include || []).map((s) => compileSafeRegex(s, { flags: 'i', label: 'containers.rules.include' })).filter(Boolean),
    exclude: (rule.exclude || []).map((s) => compileSafeRegex(s, { flags: 'i', label: 'containers.rules.exclude' })).filter(Boolean),
    pna: rule.pna || 'frames',
    gallery: rule.gallery || null,
  }))
}
const fingerprint = (cfg) => createHash('sha1').update(JSON.stringify([CONTAINER_FORMAT_VERSION, ...(cfg.format==='silky'?['silky-modern-v4',cfg.nativeOptions]:[]), ...(cfg.format==='ypf'?['yuris-text-v3',cfg.nativeOptions]:[]), ...(cfg.scriptDecoder==='bgi-native'?['bgi-native-v4',cfg.nativeOptions]:[]), cfg.rules, cfg.scriptDecoder, cfg.scriptExt, cfg.dir, cfg.mode || 'hybrid', cfg.format || 'willplus', Boolean(cfg.flat), cfg.maxEntries, cfg.maxTotalMB, ...(cfg.scriptDecoder === 'advhd-ws2' ? ['ws2-encoding-v2',cfg.encoding || 'auto',cfg.ws2Encoding || ''] : []), cfg.emote || null, cfg.video || null, ...(['sas5','noncolor','kag','imel','qlie','fvp','ast','softpal','ciel','musica','catsystem2','crowd'].includes(cfg.format)?[['qlie','fvp','ast'].includes(cfg.format)?['omega-native-v2',cfg.encoding||'shift_jis']:cfg.format==='catsystem2'?['catsystem2-native-v2',cfg.encoding||'shift_jis']:cfg.format==='sas5'?['sas5-native-v6',cfg.encoding||'shift_jis']:cfg.format==='crowd'?['crowd-native-v3',cfg.encoding||'shift_jis']:cfg.format==='ciel'?['ciel-native-v3',cfg.encoding||'shift_jis']:cfg.format==='softpal'?['softpal-native-v5',cfg.encoding||'shift_jis']:cfg.format==='imel'?'imel-native-v1':'jitaku-native-v3',cfg.nativeOptions]:[]), createHash('sha1').update(JSON.stringify(effectiveKeys(cfg))).digest('hex'), ...(NATIVE_FORMATS.includes(cfg.format)?['native-vn-v3']:[]), ...(cfg.format === 'pf8' ? ['pfs6-ipt-v1', ...(cfg._nativeArtemis || cfg._reaani2 ? ['native-table-v6', cfg._reaani2 === true] : [])] : []), ...(cfg.format === 'ypf' ? ['yuris-monako-v5'] : []), ...(cfg.format === 'tomoe' ? [3, ...(cfg.drawTables && JSON.stringify(cfg.drawTables) !== '[204]' ? [cfg.drawTables] : []), ...(cfg.tomoeDraw ? ['scene-draw-v1', cfg.tomoeDraw] : [])] : cfg.scriptDecoder === 'arcfam-scre' ? ['scre2'] : cfg.scriptDecoder === 'krkr-scn' ? ['scn-eventx1'] : [])])).digest('hex').slice(0, 16)
const kindOf = (name, scriptKinds) => {
  const ext = extOf(name)
  if (SCRIPT_EXTS.has(ext)) return scriptKinds
  if (ext === 'pna') return 'pna'
  if (IMAGE_EXTS.has(ext) || AUDIO_EXTS.has(ext) || VIDEO_EXTS.has(ext)) return 'res'
  return ''
}

// 帧数据的图片格式：PNG / WebP（WPAP / WPAS 的帧是 WebP）/ 别的（''）
const imageFormatOf = (head) => (head.length >= 8 && head.subarray(0, 8).equals(PNG_MAGIC) ? 'png' : head.length >= 12 && head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP' ? 'webp' : '')
// 魔数 PNAP / PNAS / WPAP / WPAS：第 4 个字母 P = 预乘 alpha（引擎读取函数 FUN_14011bdc0 里 …P → 标志 1，…S → 0），S = 直通；第 1 个字母 P = PNG、W = WebP（标志 +0x7c）
const pnaKind = (magic) => ({ premultiplied: magic[3] === 'P', webp: magic[0] === 'W' })
// PNA 的一帧在 index.json 里的一行（两种展开方式共用）：png = 数据是 PNG；magic = 非 PNG 数据的开头 8 字节（十六进制）
function frameRow(i, f, { fmt, magic }) {
  const row = { n: i, type: f.type, id: f.id, x: f.x, y: f.y, w: f.w, h: f.h, scale: f.scale, alpha: f.scale, ...(f.mode ? { mode: f.mode } : {}) }   // alpha = 记录里的 f64（引擎里是图层 +0x48，着色器的 alpha；以前叫 scale）；mode = 第 7 个 u32（3 / 8 / 10 / 0x15 = 特殊图层，其余 0）
  row.kind = f.type === 1 || f.type === 2 ? 'group' : f.size > 0 ? (fmt ? 'image' : 'unsupported') : 'empty'   // group = 组开始 / 结束标记；empty = 没有图像数据；unsupported = 有数据但不是 PNG / WebP
  if (f.size > 0 && fmt) row.file = `${i}.${fmt}`   // 按帧的序号（文件里的顺序）命名：DisplayCharacterImage 用的是这个序号（引擎里是数组下标，FUN_140115930），不是记录里的 id 字段
  else if (f.size > 0) { row.unsupported = true; row.magic = magic; row.size = f.size }
  return row
}
// 只读 PNA 的头、记录表和每帧开头 8 字节（不读像素数据）：hybrid 方式用它写 index.json、建虚拟索引。返回 { magic, width, height, frames: [{ ...记录, pos（帧数据在 .arc 里的绝对偏移）, png, magic }] }
async function readPnaLayout(handle, offset, size) {
  if (size < 20) throw new Error('PNA 太小')
  const head = await readRange(handle, offset, 20)
  const magic = head.subarray(0, 4).toString('latin1')
  if (!PNA_MAGICS.has(magic)) throw new Error('不是 PNA（魔数不对）')
  const count = head.readUInt32LE(16)
  if (count > 100000 || 20 + count * 40 > size) throw new Error(`PNA 帧数 ${count} 不合理`)
  const recs = await readRange(handle, offset + 20, count * 40)
  const frames = []
  let pos = 20 + count * 40
  for (let i = 0; i < count; i++) {
    const r = i * 40
    const f = { mode: recs.readUInt32LE(r + 24), type: recs.readUInt32LE(r), id: recs.readInt32LE(r + 4), x: recs.readInt32LE(r + 8), y: recs.readInt32LE(r + 12), w: recs.readUInt32LE(r + 16), h: recs.readUInt32LE(r + 20), scale: recs.readDoubleLE(r + 28), size: recs.readUInt32LE(r + 36) }
    if (pos + f.size > size) throw new Error(`PNA 第 ${i} 帧的数据超出文件`)
    f.pos = offset + pos
    pos += f.size
    if (f.size >= 8) { const m = await readRange(handle, f.pos, Math.min(12, f.size)); f.fmt = imageFormatOf(m); f.magic = m.subarray(0, 8).toString('hex') } else { f.fmt = ''; f.magic = '' }
    frames.push(f)
  }
  return { magic, width: head.readUInt32LE(8), height: head.readUInt32LE(12), frames }
}
const pnaIndexJson = (layout, converted = false) => JSON.stringify({ magic: layout.magic, format: pnaKind(layout.magic).webp ? 'webp' : 'png', premultiplied: pnaKind(layout.magic).premultiplied, unpremultiplied: converted, width: layout.width, height: layout.height, frames: layout.frames.map((f, i) => frameRow(i, f, { fmt: f.fmt, magic: f.magic })) })   // premultiplied = 源数据是预乘 alpha；unpremultiplied = 展开出来的 PNG 已经还原成直通 alpha（浏览器直接能用）

// ---------- Unity GameMaterial：data.dsm（脚本）/ .psm（图） ----------
// .dsm：解密 → 按章节切开 → 每段一个脚本文件 script/<容器名>/<段名>.<ext>；.psm：一个文件 = 一张图（PNG 改了第一个字节），只进 hybrid 的虚拟索引，这里什么都不展开
async function expandDsm({ file, arcName, rule, cfg, outRoot, budget }) {
  const stem = withoutExt(arcName)
  const result = { entries: 1, scripts: 0, res: 0, pna: 0, pnaFrames: 0, skipped: 0, excluded: 0, bad: [], truncatedScripts: 0 }
  if (!/\.dsm$/i.test(arcName)) { result.res = 1; result.lazy = 1; return result }
  if (!rule.kinds.has('script')) { result.skipped = 1; return result }
  const info = await stat(file)
  if (info.size > DSM_MAX_BYTES) throw new Error(`${arcName} 太大（${info.size} 字节）`)
  const text = decryptDsm(await readFile(file))
  budget.bytes += text.length
  if (budget.bytes > budget.limit) throw new Error(`展开的总大小超过上限 ${cfg.maxTotalMB} MB（config.containers.maxTotalMB）`)
  const chunks = splitDsm(text)
  result.entries = chunks.length
  for (const chunk of chunks.slice(0, cfg.maxEntries)) {
    const target = path.join(outRoot, 'script', stem, `${chunk.name}.${cfg.scriptExt || 'dsm'}`)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, chunk.text)
    result.scripts += 1
  }
  return result
}

// ---------- 友恵の探偵物語（TinkerBell）：Arc04.dat（剧本）/ Arc03 + Arc06（声音）/ Data00 + DataNNN（图） ----------
// Arc04.dat：按 ML 记录切成章节，每章一个脚本文件 script/Arc04/<序号>.<ext>（tomoe-arc04/1 JSON：events = [['T', 文本] | ['#', 操作号, …] | ['$', 操作号, …]]）；别的文件只进 hybrid 的虚拟索引，这里什么都不展开
// TinkerBell draw tables come from the layout-decided adapter option tomoe::arc04 drawOps ({op: {table?}}); unset = 友恵 f[204].
function tomoeDrawTables(config) {
  const ops = config?.adapterOptions?.['tomoe::arc04']?.drawOps
  if (!ops || typeof ops !== 'object' || Array.isArray(ops)) return [204]
  const tables = [...new Set(Object.entries(ops).map(([op, form]) => Number(form?.table ?? op)).filter(n => Number.isInteger(n) && n >= 0 && n < 4096))].sort((a, b) => a - b)
  return tables.length ? tables : [204]
}
// 切小节 / CG 判定用同一份 drawOps / clearFrom；没配置 = null（tomoe.mjs 默认 $204）
function tomoeSceneDraw(config) {
  const o = config?.adapterOptions?.['tomoe::arc04']
  return o && o.drawOps && typeof o.drawOps === 'object' && !Array.isArray(o.drawOps) ? { drawOps: o.drawOps, clearFrom: o.clearFrom } : null
}
const tomoeImagePath = (table, id) => (table === 204 ? `native/${id}` : `native/${table}/${id}`)
async function selectedDrawTables(cfg, indexTable, script) {
  const wanted = cfg.drawTables || [204]
  if (wanted.length === 1 && wanted[0] === 204) { const keys = parseDrawImageKeys(indexTable, script); return keys.length ? new Map([[204, keys]]) : new Map() }
  const all = parseDrawTables(indexTable, script)
  return new Map(wanted.filter(t => all.has(t)).map(t => [t, all.get(t)]))
}
async function expandTomoe({ file, arcName, rule, cfg, outRoot, budget }) {
  const stem = withoutExt(arcName)
  const result = { entries: 1, scripts: 0, res: 0, pna: 0, pnaFrames: 0, skipped: 0, excluded: 0, bad: [], truncatedScripts: 0 }
  if (!/^Arc04\.dat$/i.test(arcName)) { result.res = 1; result.lazy = 1; return result }
  if (!rule.kinds.has('script')) { result.skipped = 1; return result }
  const info = await stat(file)
  if (info.size > 256 * 1024 * 1024) throw new Error(`${arcName} 太大（${info.size} 字节）`)
  const indexName = (await readdir(path.dirname(file))).find(name => /^arc01\.dat$/i.test(name))
  if (!indexName) throw new Error('缺少 Arc01.dat 剧本索引，拒绝将调试段混入正式剧情')
  const script = await readFile(file), indexTable = decodeArc(await readFile(path.join(path.dirname(file), indexName)))
  const drawTables = await selectedDrawTables(cfg, indexTable, script)
  const { chapters, records, skipped } = splitChapters(script, { indexTable, ...(cfg.tomoeDraw || {}) })
  result.chapterScheme = 'Arc01 resource index'
  result.skippedResources = skipped
  if (!records) throw new Error('不是 TinkerBell 剧本（没有认出任何记录）')
  result.entries = chapters.length
  let written = 0
  for (const chapter of chapters) {
    const chapterName = String(chapter.resource ?? chapter.index + 1).padStart(2, '0')
    for (const scene of chapter.scenes) {
      if (written >= cfg.maxEntries) break
      const name = `${chapterName}/${chapterName}_${String(scene.index + 1).padStart(2, '0')}${scene.cg ? '_cg' : ''}`   // 有 CG 的小节名字带 _cg（虚拟目录「CG 场景」按它收集）； script/Arc04/<章>/<节>.tomoe：章 = Arc01 的正式剧情资源，节 = 章里按场景切开的小节
      const text = JSON.stringify({ format: 'tomoe-arc04/1', arc: arcName, name, resource: chapter.resource, imageMode: 'reconstructed-v3', ...(drawTables.size ? { imageDir: 'img/native' } : {}), chapter: chapter.index + 1, scene: scene.index + 1, record: chapter.start, texts: scene.texts, events: scene.events })
      budget.bytes += text.length
      if (budget.bytes > budget.limit) throw new Error(`展开的总大小超过上限 ${cfg.maxTotalMB} MB（config.containers.maxTotalMB）`)
      const target = path.join(outRoot, 'script', stem, `${name}.${cfg.scriptExt || 'tomoe'}`)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, text)
      result.scripts += 1
      written += 1
    }
  }
  return result
}

// ---------- MahotanArchive：.mhp（ZIP，Store / Deflate） ----------
// 展开：data/scripts/ 下的 JSON 剧情原样写到 script/<mhp 名>/<scripts 之后的路径>（scene/general/avt_00004.json、stories/main/…）；别的条目（图 / 声音 / 视频 / 字体 …）只进 hybrid 的虚拟索引，被请求时才从 ZIP 里读（见 buildVirtual 的 mhp 分支）
async function expandMhp({ file, arcName, rule, cfg, outRoot, budget }) {
  const stem = withoutExt(arcName)
  const result = { entries: 0, scripts: 0, res: 0, pna: 0, pnaFrames: 0, skipped: 0, excluded: 0, bad: [], truncatedScripts: 0 }
  const zip = await openZip(file)
  try {
    result.entries = zip.entries.length
    if (result.entries > cfg.maxEntries) throw new Error(`条目 ${result.entries} 个，超过上限 ${cfg.maxEntries}（config.containers.maxEntries）`)
    for (const entry of zip.entries) {
      if (entry.isDirectory) continue
      const m = /^data\/scripts\/(.+\.json)$/i.exec(entry.name)
      if (!m) { if (/^(images|media|fonts|official-sites|wiki)\//i.test(entry.name)) result.res += 1; continue }
      if (!rule.kinds.has('script')) { result.skipped += 1; continue }
      const name = safeEntryName(m[1], 12)
      if (!name) { result.bad.push(entry.name.slice(0, 60)); continue }
      if ((rule.include.length && !rule.include.some((re) => re.test(name))) || rule.exclude.some((re) => re.test(name))) { result.excluded += 1; continue }
      if (entry.size > MAX_ENTRY_BYTES) { result.bad.push(`${name}（${entry.size} 字节太大）`); continue }
      budget.bytes += entry.size
      if (budget.bytes > budget.limit) throw new Error(`展开的总大小超过上限 ${cfg.maxTotalMB} MB（config.containers.maxTotalMB）`)
      const text = (await zip.read(entry)).toString('utf8').replace(/^\uFEFF/, '')
      const target = path.join(outRoot, 'script', stem, ...name.split('/'))
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, text)
      result.scripts += 1
    }
  } finally { await zip.close() }
  return result
}

// ---------- ArcRecord_D：Dialog.txt（`@` 分隔表）+ 同目录 Text/<语言>.txt ----------
// 展开：每段剧情（DramaID）一个 JSON 写到 script/<表名>/<DramaID>.<ext>；资源（BG / Sound / Hero …）是磁盘上的普通文件，不在这里管
async function expandArcdrama({ file, arcName, rule, cfg, outRoot, budget }) {
  const stem = withoutExt(arcName)
  const result = { entries: 0, scripts: 0, res: 0, pna: 0, pnaFrames: 0, skipped: 0, excluded: 0, bad: [], truncatedScripts: 0 }
  if (!rule.kinds.has('script')) { result.skipped = 1; return result }
  const info = await stat(file)
  if (info.size > 256 * 1024 * 1024) throw new Error(`${arcName} 太大（${info.size} 字节）`)
  const texts = {}
  for (const lang of DEFAULT_LANGUAGES) {
    try { texts[lang] = parseText(await readFile(path.join(path.dirname(file), 'Text', `${lang}.txt`))) } catch { /* 没有这种语言 */ }
  }
  const isLine = /^LineDialog\.txt$/i.test(arcName)
  let roleBuffer = null
  if (isLine) { try { roleBuffer = await readFile(path.join(path.dirname(file), 'Role.txt')) } catch { /* 没有就用角色编号当名字 */ } }
  const built = isLine ? buildLineDramas(await readFile(file), texts, roleBuffer) : buildDramas(await readFile(file), texts)
  // CG 的镜头动作 + 骨架阶段动画名（读 Game/CG/<编号>/ 下的 .anim；没采到就没有）
  const cgRoot = path.join(path.dirname(file), '..', 'CG')
  const cgCache = new Map()
  const cgInfo = async (id) => {
    if (cgCache.has(id)) return cgCache.get(id)
    const info = { clips: {}, stages: [] }
    const walk = async (dir, depth) => {
      let items = []
      try { items = await readdir(dir, { withFileTypes: true }) } catch { return }
      for (const it of items) {
        const full = path.join(dir, it.name)
        if (it.isDirectory()) { if (depth < 2) await walk(full, depth + 1); continue }
        if (!/\.anim$/i.test(it.name)) continue
        const inCamera = /_Controller$|^Controller$/i.test(path.basename(dir))
        const inSkeleton = path.basename(dir) === id
        if (!inCamera && !inSkeleton) continue
        let text
        try { const st = await stat(full); if (st.size > 256 * 1024) continue; text = await readFile(full, 'utf8') } catch { continue }
        const name = it.name.replace(/\.anim$/i, '')
        if (inCamera) info.clips[name] = parseCameraClip(text)
        else info.stages.push(name)
      }
    }
    await walk(path.join(cgRoot, id), 0)
    info.stages.sort()
    // 只留骨架里真有的动画（.anim 目录里还有别的 Animator 剪辑）：骨架二进制里字符串 = 长度 + 1 的一个字节 + 名字
    for (const dir of [path.join(cgRoot, id, id), path.join(cgRoot, id)]) {
      let skel = null
      try { for (const f of await readdir(dir)) if (/\.skel\.(asset|bytes)$/i.test(f) && !/\(\d+\)/.test(f)) { skel = await readFile(path.join(dir, f)); break } } catch { /* 没有 */ }
      if (skel) { info.stages = info.stages.filter((n) => skel.includes(Buffer.concat([Buffer.from([n.length + 1]), Buffer.from(n, 'utf8')]))); break }
    }
    cgCache.set(id, info)
    return info
  }
  for (const drama of built) {
    const ids = [...new Set((drama.rows || []).map((r) => /^CG\/([^/]+)\//i.exec(r.DialogBGPerfab || '')?.[1]).filter(Boolean))]
    if (!ids.length) continue
    const cg = {}
    for (const id of ids) { const info = await cgInfo(id); if (Object.keys(info.clips).length || info.stages.length) cg[id] = info }
    if (Object.keys(cg).length) { const data = JSON.parse(drama.text); data.cg = cg; drama.text = JSON.stringify(data); drama.cgData = cg }
  }
  const dramas = isLine ? built : [...built, ...mergeDramas(built)]   // 短剧情的合并版（同一事件 / 同一章）也各出一份
  result.entries = dramas.length
  for (const drama of dramas.slice(0, cfg.maxEntries)) {
    const leaf = safeEntryName(drama.id)
    if (!leaf) { result.bad.push(drama.id.slice(0, 60)); continue }
    const name = `${safeEntryName(dramaGroup(drama.id)) || 'other'}/${leaf}`   // script/<类别>/<角色或章>/<剧情>.arcdrama：同一个角色 / 同一章的放一起
    budget.bytes += drama.text.length
    if (budget.bytes > budget.limit) throw new Error(`展开的总大小超过上限 ${cfg.maxTotalMB} MB（config.containers.maxTotalMB）`)
    const target = path.join(outRoot, 'script', stem, `${name}.${cfg.scriptExt || 'arcdrama'}`)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, drama.text)
    result.scripts += 1
  }
  return result
}

// ---------- 展开一个容器 ----------
async function expandArc({ file, arcName, rule, cfg, outRoot, budget }) {
  const { entries, key } = await readIndexFor(file, cfg)
  const buriko = cfg.format === 'buriko'
  const pf8 = cfg.format === 'pf8'
  const arcfam = cfg.format === 'arcfam'
  const silky = cfg.format === 'silky'
  const xfl = cfg.format === 'xfl'
  const edo = cfg.format === 'edo'
  const stem = pf8 ? pf8Stem(arcName) : withoutExt(arcName)
  const decoder = SCRIPT_DECODERS[cfg.scriptDecoder]
  const result = { entries: entries.length, scripts: 0, res: 0, pna: 0, pnaFrames: 0, skipped: 0, excluded: 0, bad: [], truncatedScripts: 0 }
  if (entries.length > cfg.maxEntries) throw new Error(`条目 ${entries.length} 个，超过上限 ${cfg.maxEntries}（config.containers.maxEntries）`)
  const handle = await open(file, 'r')
  // XFL 的脚本档案（scr.xfl 才几 MB）：整个读进内存，脚本之间互相调用（0x0f）要内联执行被调用的；bootstrap = 引擎启动时设好的各层资源目录 / 锚点（跑一遍就有 ≥ 10 个目录的那个脚本）
  let siblings = null
  if (xfl && rule.kinds.has('script') && entries.some((e) => /\.gsc$/i.test(e.name)) && (await handle.stat()).size <= 256 * 1024 * 1024) {
    const whole = await readFile(file)
    const byNum = new Map()
    for (const e of entries) { const m = /^(\d+)\.gsc$/i.exec(e.name); if (m) byNum.set(Number(m[1]), e) }
    const programs = new Map()
    const load = (num) => { const e = byNum.get(num); if (!e) return null; if (!programs.has(num)) { let prog = null; try { prog = parseGsc(whole.subarray(e.offset, e.offset + e.size)) } catch { prog = null } programs.set(num, prog) } return programs.get(num) }
    let bootstrap = null
    for (const num of [...byNum.keys()].sort((a, b) => a - b)) {
      const prog = load(num)
      if (!prog) continue
      let r
      try { r = runGsc(prog, { loadProgram: load, maxSteps: 200000 }) } catch { continue }
      if (r.final.dirs.size >= 10) { bootstrap = { dirs: [...r.final.dirs], anchors: [...r.final.anchors] }; break }
    }
    siblings = { load, bootstrap }
    siblings.whole = whole
  }
  try {
    for (const entry of entries) {
      const name = safeEntryName(entry.name, edo ? 12 : 5)
      if (!name) { result.bad.push(entry.name.slice(0, 60)); continue }
      // buriko（BGI）的条目没有扩展名，按内容分：DSC = 剧本、CompressedBG = 图、BW = 声音（图 / 声音只在 hybrid 的虚拟索引里，取出来时才转）
      const cls = buriko ? await classifyBuriko(handle, entry) : pf8 ? classifyPf8(name, cfg) : arcfam ? classifyArcfam(name, entry) : silky ? {kind:/\.(mes|lib)$/i.test(name)?'script':/\.(akb|ogg|wav|mp3)$/i.test(name)?'res':''} : xfl ? classifyXfl(name) : edo ? {kind:entry.kind} : null
      const kind = buriko || pf8 || arcfam || silky || xfl || edo ? cls.kind : kindOf(name, 'script')
      if (arcfam && cls.compressed) { result.unsupported = (result.unsupported || 0) + 1 }
      if (!kind || !rule.kinds.has(kind) || (kind === 'pna' && rule.pna === 'skip')) { result.skipped += 1; continue }
      if ((rule.include.length && !rule.include.some((re) => re.test(name))) || rule.exclude.some((re) => re.test(name))) { result.excluded += 1; continue }
      if (entry.size > MAX_ENTRY_BYTES) { result.bad.push(`${name}（${entry.size} 字节太大）`); continue }
      // hybrid（默认）：图 / 声音 / 视频 / PNA 帧不展开（被请求时才从 .arc 读那一个条目，见 materialize）；PNA 只写 index.json（读头和记录表，不读像素）
      const lazy = (cfg.mode !== 'files' || buriko || pf8 || arcfam || silky || xfl || edo) && (kind === 'res' || kind === 'pna')
      if (lazy && (kind === 'res' || rule.pna === 'raw')) { result.res += 1; result.lazy = (result.lazy || 0) + 1; continue }
      if (lazy) {
        try {
          const layout = await readPnaLayout(handle, entry.offset, entry.size)
          const dir = path.join(outRoot, 'res', stem, ...name.split('/'))
          await mkdir(dir, { recursive: true })
          await writeFile(path.join(dir, 'index.json'), pnaIndexJson(layout, pnaKind(layout.magic).premultiplied))
          result.pna += 1
          result.pnaFrames += layout.frames.filter((f) => f.fmt).length
          result.lazy = (result.lazy || 0) + 1
        } catch (error) { result.bad.push(`${name}（${error.message}）`) }
        continue
      }
      budget.bytes += entry.size
      if (budget.bytes > budget.limit) throw new Error(`展开的总大小超过上限 ${cfg.maxTotalMB} MB（config.containers.maxTotalMB）`)
      let data = siblings?.whole ? siblings.whole.subarray(entry.offset, entry.offset + entry.size) : await readRange(handle, entry.offset, entry.size)
      if (pf8) data = pf8Decrypt(data, key)
      if (silky) data = silkyPayload(data,entry)
      if (kind === 'script') {
        if (!decoder) throw new Error(`没有脚本解码器 ${cfg.scriptDecoder}`)
        const base = buriko ? name : pf8 ? withoutExt(name.replace(/^script\//i, '')) : withoutExt(name)   // arcfam 同 willplus：去扩展名
        let text
        if ((cfg._nativeArtemis || cfg._reaani2) && cfg.reaaniScriptNames && !cfg.reaaniScriptNames.has(name.toLowerCase())) { result.shadowedScripts = (result.shadowedScripts || 0) + 1; continue }
        try { text = decoder.decode(data, { arc: stem, name: base, siblings, encoding: cfg.ws2Encoding || cfg.encoding, reaani2: cfg._reaani2 === true }) } catch (error) {
          if (!buriko && !pf8 && !arcfam && !silky && !xfl && !edo) throw error
          if(edo||silky||cfg._reaani2)result.bad.push(`${name}（${error.message}）`)
          result.skipped += 1; result.notScript = (result.notScript || 0) + 1   // DSC 里不是剧本的（动画表之类）
          continue
        }
        const target = path.join(outRoot, 'script', stem, ...`${base}.${cfg.scriptExt || decoder.ext}`.split('/'))
        await mkdir(path.dirname(target), { recursive: true })
        await writeFile(target, text)
        result.scripts += 1
        if (rule.gallery && decoder.split) {
          const parts = decoder.split(data, { arc: stem, name: base, encoding: cfg.ws2Encoding || cfg.encoding }, rule.gallery)
          for (const part of parts.slice(0, 2000)) {
            const partTarget = path.join(outRoot, 'script', stem, ...`${base}/${part.name}.${cfg.scriptExt || decoder.ext}`.split('/'))
            await mkdir(path.dirname(partTarget), { recursive: true })
            await writeFile(partTarget, part.text)
            result.scripts += 1
          }
          if (parts.length) result.galleryGroups = (result.galleryGroups || 0) + parts.length
        }
        if (text.includes('"truncated"')) result.truncatedScripts += 1
      } else if (kind === 'pna' && rule.pna !== 'raw') {
        const dir = path.join(outRoot, 'res', stem, ...name.split('/'))
        try {
          const pna = parsePna(data)
          await mkdir(dir, { recursive: true })
          const kind = pnaKind(pna.magic)
          const index = { magic: pna.magic, format: kind.webp ? 'webp' : 'png', premultiplied: kind.premultiplied, unpremultiplied: kind.premultiplied && !kind.webp, width: pna.width, height: pna.height, frames: [] }
          for (const [i, frame] of pna.frames.entries()) {
            const fmt = frame.size > 0 ? imageFormatOf(frame.data) : ''
            const row = frameRow(i, frame, { fmt, magic: frame.data.subarray(0, 8).toString('hex') })
            if (fmt) {
              let out = frame.data
              if (kind.premultiplied && fmt === 'png') { const conv = unpremultiplyPng(frame.data); out = conv.buffer; if (!conv.converted) { index.unpremultiplied = false; row.unconverted = conv.reason } }   // 预乘 → 直通（WebP 帧不转：服务端没有 WebP 解码）
              await writeFile(path.join(dir, row.file), out)
              result.pnaFrames += 1
            } else if (frame.size > 0) await writeFile(path.join(dir, `${i}.bin`), frame.data)   // 不是 PNG / WebP（样本里没见过）：原样写成 <序号>.bin
            index.frames.push(row)
          }
          await writeFile(path.join(dir, 'index.json'), JSON.stringify(index))
          result.pna += 1
        } catch (error) { result.bad.push(`${name}（${error.message}）`) }
      } else {
        const target = path.join(outRoot, 'res', stem, ...name.split('/'))
        await mkdir(path.dirname(target), { recursive: true })
        await writeFile(target, data)
        result.res += 1
      }
    }
  } finally { await handle.close() }
  return result
}


// ---------- KiriKiri Z（Hxv4 加密的 xp3）----------
// 文件名是哈希：脚本（scn.xp3 里的 PSB）解密后展开成 script/<容器>/<名字>.krkr，同时把脚本里引用的资源名（图 / bgm / 语音）写进 refs/<容器>.json；
// 虚拟索引 = 这些名字 × 常见扩展名算名字哈希，在每个 xp3 的特殊索引里命中的条目（refs 以外的文件没有名字，列不出来）。取出来时才解密。
const KRKR_IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'bmp']
const KRKR_AUDIO_EXTS = ['ogg', 'opus', 'wav', 'mp3']
const krkrFilters = new Map()   // 密钥包 JSON → Hxv4Filter（128 个小程序，建一次）
const krkrFilterFor = (bundle) => { const k = JSON.stringify(bundle); let f = krkrFilters.get(k); if (!f) { f = Hxv4Filter.fromBundle(bundle); krkrFilters.set(k, f); if (krkrFilters.size > 16) krkrFilters.delete(krkrFilters.keys().next().value) } return f }
// 密钥包：config.containers.keys 优先，没有就用服务端的密钥文件（<DATA_DIR>/gal-krkr-keys.json = 密钥包数组；setKeysFile 指定；按 mtime 重读）。
// 密钥是凭据，放服务端文件里不会被 gal-layout 重跑冲掉、也不跟着条目的配置走
let keysFile = ''
let keysCache = { mtime: -1, list: [] }
export function setKeysFile(file) { keysFile = file || ''; keysCache = { mtime: -1, list: [] } }
function fileKeys() {
  if (!keysFile) return []
  try {
    const mtime = statSync(keysFile).mtimeMs
    if (mtime !== keysCache.mtime) keysCache = { mtime, list: normalizeKeyBundles(JSON.parse(readFileSync(keysFile, 'utf8'))) }
  } catch { keysCache = { mtime: -1, list: [] } }
  return keysCache.list
}
const effectiveKeys = (cfg) => (cfg?.keys?.length ? cfg.keys : fileKeys())
// 用密钥包里第一套能打开这个 xp3 的打开它 → { arc, bundle, index }
async function openKrkr(file, cfg) {
  try{const arc=await openHxv4Archive(file,null,{allowPlain:true});return{arc,bundle:{plain:true},index:-1}}catch{}
  const keys = effectiveKeys(cfg)
  if (!keys.length) throw new Error('没有密钥包（config.containers.keys 或服务端密钥文件 gal-krkr-keys.json）')
  let last = null
  for (const [index, bundle] of keys.entries()) {
    try { return { arc: await openHxv4Archive(file, bundle, { filter: krkrFilterFor(bundle) }), bundle, index } } catch (error) { last = error }
  }
  throw new Error(`密钥包里没有一套能打开 ${path.basename(file)}：${last?.message || last}`)
}
async function expandSakana({file,cfg,outRoot,budget}){
 const index=await readSakanaIndex(file),stem=withoutExt(path.basename(file)),result={entries:index.entries.length,scripts:0,res:0,skipped:0,bad:[]};if(index.entries.length>cfg.maxEntries)throw Error('SX 条目超过上限')
 for(const e of index.entries){const script=/^scenario\/.*\.ks$/i.test(e.name),metadata=/^conf\/(character|cg|scene|bgm)\.conf$/i.test(e.name),ui=/\.ui$/i.test(e.name)&&/^img\//.test(e.name);if(!script&&!metadata&&!ui){result.skipped++;continue}try{const data=await readSakanaEntry(index,e);budget.bytes+=data.length;if(budget.bytes>budget.limit)throw Error('SX 展开超过配置总量');let rel,value;if(script){const text=new TextDecoder('utf-8',{fatal:true}).decode(data);if(!/\[cpg(?:\s|\])/.test(text)||/\[macro\s/.test(text)){result.skipped++;continue}rel=`script/${stem}/${e.name.replace(/\.ks$/i,'.sakana')}`;value={format:'sakana-ks/1',name:e.name,text};result.scripts++}else{rel=`res/${stem}/${e.name}.json`;value=metadata?sakanaMetadata(e.name,data):{format:'sakana-ui/1',data:fafaValue(data)};result.res++}const dest=path.join(outRoot,...rel.split('/'));await mkdir(path.dirname(dest),{recursive:true});await writeFile(dest,JSON.stringify(value))}catch(error){result.bad.push(`${e.name}: ${error.message}`)}}return result
}
async function expandKrkr({ file, arcName, rule, cfg, outRoot, budget }) {
  const stem = withoutExt(arcName)
  const result = { entries: 0, scripts: 0, res: 0, skipped: 0, excluded: 0, bad: [], truncatedScripts: 0 }
  if (!rule.kinds.has('script')) { result.skipped = 1; return result }   // 只有资源的 xp3：虚拟索引里处理
  const { arc } = await openKrkr(file, cfg)
  try {
    result.entries = arc.entries.length
    if (arc.entries.length > cfg.maxEntries) throw new Error(`条目 ${arc.entries.length} 个，超过上限 ${cfg.maxEntries}（config.containers.maxEntries）`)
    const refs = { img: new Set(), bgm: new Set(), voice: new Set() }
    for (const entry of arc.entries) {
      if (!entry.meta || entry.hxv4Id === 0) { result.skipped += 1; continue }   // id 0 = 「禁止解包」的警告占位条目
      let head;try{head=await arc.readEntryRange(entry,0,Math.min(4,entry.originalSize))}catch(error){result.bad.push(`#${entry.hxv4Id}（${error.message}）`);continue}
      if(!['PSB\0','mdf\0'].includes(head.toString('latin1'))){result.skipped++;continue}
      budget.bytes += entry.originalSize
      if (budget.bytes > budget.limit) throw new Error(`展开的总大小超过上限 ${cfg.maxTotalMB} MB（config.containers.maxTotalMB）`)
      let data
      try { data = await arc.readEntry(entry) } catch (error) { result.bad.push(`#${entry.hxv4Id}（${error.message}）`); continue }
      if (!isPsb(data)&&data.toString('latin1',0,4)!=='mdf\0') { result.skipped += 1; result.notScript = (result.notScript || 0) + 1; continue }
      let decoded
      try { decoded = decodeKrkrScnBuffer(data, { arc: stem }) } catch (error) { result.skipped += 1; result.notScript = (result.notScript || 0) + 1; continue }
      const name = safeEntryName(decoded.name)
      if (!name) { result.bad.push(decoded.name.slice(0, 60)); continue }
      const target = path.join(outRoot, 'script', stem, ...`${name}.${cfg.scriptExt || 'krkr'}`.split('/'))
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, decoded.text)
      result.scripts += 1
      for (const kind of Object.keys(refs)) for (const n of decoded.refs[kind]) refs[kind].add(n)
    }
    const refsFile = path.join(outRoot, 'refs', stem, 'names.json')
    await mkdir(path.dirname(refsFile), { recursive: true })
    await writeFile(refsFile, JSON.stringify({ img: [...refs.img], bgm: [...refs.bgm], voice: [...refs.voice] }))
  } finally { await arc.close() }
  return result
}
// refs 目录的状态（进虚拟索引的签名：脚本展开完 / 变了，虚拟索引要重建）
async function krkrRefsSig(mediaDir, cfg) {
  const dir = path.join(mediaDir, ...cfg.dir.split('/'), 'refs')
  let sig = ''
  try { for (const stemDir of (await readdir(dir)).sort()) { const st = await stat(path.join(dir, stemDir, 'names.json')).catch(() => null); if (st) sig += `|${stemDir}:${st.size}:${Math.floor(st.mtimeMs)}` } } catch { /* 还没展开 */ }
  return `|refs${sig}`
}
// 图 / 立绘 / CG 的候选文件名（名字哈希要用）：逻辑名 n →
//   n.<png|jpg|…>（直接是图）、n.tlg（TLG，转成 PNG）、去掉 ev 前缀的 cg…（事件 CG 在 evimage.xp3 里叫 cg001_03u1.tlg，脚本里叫 evcg001_03u1）、
//   n.pimg（立绘：分层 PSB；虚拟成 <n>.pimg.json + <n>.pimg/<层 id>.png + <n>.pimg/canvas.png）
const KRKR_PLAIN_IMAGE = ['png', 'jpg', 'jpeg', 'webp', 'bmp']
const KRKR_REDIRECT_MAX = 2048   // 重定向文本（psb://X.dpak/成员）很小：只读 ≤ 这么大的条目来找
const hashHex = (name) => nameHash(name).toString('hex').toUpperCase()
// Live2D 的 .l2d（ZIP）：只读目录（尾部），每个成员一个虚拟文件 <名字>.l2d/<成员>（纹理 .ktx 虚拟成 .png，model3.json 里写的就是 .png）
async function addL2dMembers({ arc, entry, record, file, bundle, base, add, entryHit, dir }) {
  try {
    const size = entry.originalSize
    const tailLen = Math.min(size, 65536 + 22)
    const tail = await arc.readEntryRange(entry, size - tailLen, tailLen)
    const end = parseZipEnd(tail)
    if (!end || end.cdOffset + end.cdSize > size) return
    const central = end.cdOffset >= size - tailLen ? tail.subarray(end.cdOffset - (size - tailLen), end.cdOffset - (size - tailLen) + end.cdSize) : await arc.readEntryRange(entry, end.cdOffset, end.cdSize)
    for (const member of parseZipCentral(central, end.count)) {
      const texture = /\.ktx$/i.test(member.name)
      const rel = `${dir}/res/${base}/${texture ? member.name.replace(/\.ktx$/i, '.png') : member.name}`
      const hit = entryHit(entry, record, file, { mode: texture ? 'l2d-texture' : 'l2d-member', member: member.name, zip: member })
      hit.bundleJson = bundle
      add(rel, hit)
    }
  } catch { /* 这个包读不了（采集没收全 / 不是 ZIP）：没有这个模型 */ }
}
const l2dZips = new Map()   // 解密好的 .l2d（几十 MB）：同一个模型的 moc3 / 纹理 / 动作连着取，最近 2 个留着
async function buildKrkrVirtual(mediaDir, cfg, arcs, sig) {
  const map = new Map()
  const files = []
  const add = (rel, hit) => { const key = rel.toLowerCase(); if (!map.has(key)) { map.set(key, { rel, ...hit }); files.push(rel) } }
  const names = { img: new Set(), bgm: new Set(), voice: new Set() }
  const refsDir = path.join(mediaDir, ...cfg.dir.split('/'), 'refs')
  try {
    for (const stemDir of await readdir(refsDir)) {
      let data
      try { data = JSON.parse(await readFile(path.join(refsDir, stemDir, 'names.json'), 'utf8')) } catch { continue }
      for (const kind of Object.keys(names)) for (const n of Array.isArray(data[kind]) ? data[kind] : []) if (typeof n === 'string' && n && n.length <= 80) names[kind].add(n)
    }
  } catch { /* 还没展开：没有名字 = 空索引（refs 出现后签名变了会重建） */ }
  // 名字哈希 → [{ rel（虚拟路径里的文件名）, mode }]
  const candidates = new Map()
  const addCandidate = (file, rel, mode, extra = {}) => { const h = hashHex(file); if (!candidates.has(h)) candidates.set(h, []); candidates.get(h).push({ rel, mode, ...extra }) }
  const mvSeen = new Set()
  for (const n of names.img) {
    for (const ext of KRKR_PLAIN_IMAGE) addCandidate(`${n}.${ext}`, `${n}.${ext}`, 'raw')
    addCandidate(`${n}.tlg`, `${n}.png`, 'tlg-png')
    if (/^ev/.test(n)) addCandidate(`${n.replace(/^ev/, '')}.tlg`, `${n}.png`, 'tlg-png')
    addCandidate(`${n}.pimg`, `${n}.pimg.json`, 'pimg-json', { pimg: n })
    addCandidate(`${n}.sinfo`, `${n}.sinfo.json`, 'sinfo-json')
    addCandidate(`${n}.stand`, `${n}.stand.json`, 'stand-json')
    addCandidate(`${n}.l2d`, `${n}.l2d`, 'l2d')   // Live2D 模型包（ZIP）：展开成 <名字>.l2d/<成员>
    // g07：脚本里叫 ev_mv001_02r5s，live2d.xp3 里的包叫 ev_cg001_02.l2d
    // おっぱいバニー学園：脚本里叫 mv002_02_00 / mv001_02r1（没有 ev_ 前缀），包在 data.xp3 里叫 ev_cg002_02s.l2d（带 s）或 ev_cg001_40.l2d（不带）：两种都试
    const mv = /^(?:ev_)?mv(\w+?_\d+)/i.exec(n)
    if (mv && !mvSeen.has(mv[1])) { mvSeen.add(mv[1]); for (const suffix of ['', 's']) addCandidate(`ev_cg${mv[1]}${suffix}.l2d`, `ev_cg${mv[1]}${suffix}.l2d`, 'l2d') }
  }
  for (const kind of ['bgm', 'voice']) for (const n of names[kind]) for (const ext of KRKR_AUDIO_EXTS) addCandidate(`${n}.${ext}`, `${n}.${ext}`, 'raw')
  if (!candidates.size) return { map, files, sig }
  const entryHit = (entry, record, file, extra) => ({ file, offset: 0, size: entry.originalSize, transform: 'krkr', krkr: { plain:Boolean(record.plain), id: entry.hxv4Id, segments: entry.segments, entryKey: record.entryKey.toString(), filterFlag: record.filterFlag, originalSize: entry.originalSize, archiveSize: entry.archiveSize, adler: entry.adler, ...extra } })
  const redirects = new Map()   // 成员名（无扩展名）→ { dpak 文件名, 成员文件名, 所在 xp3 }
  const redirectEntries = []    // 每个重定向条目：{ id, dpak, member（底图 TLG）, overlays（叠加层 PNG 成员名）, … }（变体按 id 顺序对名字用）
  const pending = []            // 稍后处理的 { archive, byName }
  for (const { file, rule } of [...arcs].sort((a,b)=>Number(/^patch/i.test(path.basename(b.file)))-Number(/^patch/i.test(path.basename(a.file))))) {
    if (!rule.kinds.has('res')) continue
    let opened
    try { opened = await openKrkr(file, cfg) } catch { continue }
    try {
      const { arc, bundle } = opened
      const byRecord = new Map(arc.entries.filter((e) => e.meta).map((e) => [e.meta, e]))
      const byHash = new Map()
      for (const record of arc.special) {
        if (record.archiveSlot !== 0) continue
        byHash.set(record.nameHash, record)
        const list = candidates.get(record.nameHash)
        if (!list) continue
        const entry = byRecord.get(record)
        if (!entry || entry.originalSize > MAX_ENTRY_BYTES) continue
        for (const c of list) {
          if (c.mode === 'l2d') { await addL2dMembers({ arc, entry, record, file, bundle, base: c.rel, add, entryHit, dir: cfg.dir }); continue }
          const hit = entryHit(entry, record, file, { mode: c.mode })
          hit.bundleJson = bundle
          add(`${cfg.dir}/res/${c.rel}`, hit)
        }
      }
      // 事件 CG：evimage.xp3 里大部分条目是小文本 psb://<包>.dpak/<成员>.tlg（重定向），真正的图在 .dpak（PSB）里；成员名 = 去掉 ev 的逻辑名
      for (const entry of arc.entries) {
        if (!entry.meta || entry.originalSize > KRKR_REDIRECT_MAX || entry.hxv4Id === 0) continue
        let text = null
        try { text = decodeKirikiriText(await arc.readEntry(entry, { verify: false })) } catch { continue }
        if (!text || !text.includes('psb://')) continue
        let first = null
        const overlays = []
        for (const line of text.split(/\r?\n/)) {
          const m = /^psb:\/\/([^/]+\.dpak)\/(.+\.tlg)$/i.exec(line.trim())
          if (m) {
            redirects.set(m[2].replace(/\.tlg$/i, '').toLowerCase(), { dpak: m[1], member: m[2], file, bundle, byHash, byRecord })
            if (!first) first = { dpak: m[1], member: m[2] }
            continue
          }
          const p = /^psb:\/\/([^/]+\.dpak)\/(.+\.png)$/i.exec(line.trim())
          if (p && first && p[1] === first.dpak) overlays.push(p[2])
        }
        if (first) redirectEntries.push({ id: entry.hxv4Id, dpak: first.dpak, member: first.member, overlays, file, bundle, byHash, byRecord })
      }
      pending.push({ file, bundle, arc })
      opened.keep = true   // 先别关：事件 CG 的 dpak 要在同一个档案里按名字哈希找，最后统一关
    } finally { if (!opened.keep) await opened.arc.close() }
  }
  // dpak 的成员表：每个重定向指向的 dpak 打开头部（PSB 的名字 / 字符串 / 根，不碰资源）列出所有 .tlg 成员（一个 dpak = 一组 CG：cg005_06 / cg005_06r1 / …）；成员名 = 去掉 ev 的逻辑名
  const memberIndex = new Map()   // 成员 stem（小写）→ { member, record, entry, file, bundle }
  try {
    // Stand definitions may name multiple pose files. PBD_2 is the 100% LOD;
    // keep its native layer coordinates and reuse the PIMG selection/player.
    const lookup=(name)=>{for(const p of pending){const entry=p.arc.find('',name);if(entry)return{...p,entry,record:entry.meta}}return null}
    const jsonHit=(base,data)=>({...entryHit(base.entry,base.record,base.file,{mode:'json-data',json:data}),bundleJson:base.bundle})
    for(const n of names.img){const def=lookup(n+'.stand');if(!def)continue
      let variants;try{variants=parseStandVariants(decodeKirikiriText(await def.arc.readEntry(def.entry))||'')}catch{continue}
      if(!variants.length)continue
      // Preserve the original stand metadata and pose-to-file mapping.
      map.set(`${cfg.dir}/res/${n}.stand.json`.toLowerCase(),{rel:`${cfg.dir}/res/${n}.stand.json`,...jsonHit(def,{...variants[0],variants})})
      for(const v of variants){const stem=v.filename,pbd=lookup(stem+'_2.pbd');if(!pbd)continue;let root;try{root=readPbd(await pbd.arc.readEntry(pbd.entry))}catch{continue}
        const dimensions=root[0],layers=root.slice(1),byId=new Map(layers.map(l=>[l.layer_id,l])),full=l=>{const parts=[l.name];let g=l.group_layer_id,seen=new Set();while(g!==undefined&&byId.has(g)&&!seen.has(g)){seen.add(g);const p=byId.get(g);parts.unshift(p.name);g=p.group_layer_id}return parts.join('/')}
        const info={width:dimensions.width,height:dimensions.height,layers:[]}
        for(const l of layers){const texture=l.layer_type===2?null:lookup(`${stem}_2_${l.layer_id}.tlg`);info.layers.push([l.layer_id,full(l),l.group_layer_id??null,l.left||0,l.top||0,l.width||0,l.height||0,l.visible?1:0,l.layer_type===2?'group':'image',texture?0:null]);if(texture){const hit=entryHit(texture.entry,texture.record,texture.file,{mode:'tlg-png'});hit.bundleJson=texture.bundle;add(`${cfg.dir}/res/${stem}.pimg/${l.layer_id}.png`,hit)}}
        add(`${cfg.dir}/res/${stem}.pimg.json`,jsonHit(pbd,info))
      }
    }
    const dpaks = new Map()
    for (const r of redirects.values()) { const record = r.byHash.get(hashHex(r.dpak)); const entry = record && r.byRecord.get(record); if (entry && !dpaks.has(record)) dpaks.set(record, { r, record, entry }) }
    for (const { r, record, entry } of dpaks.values()) {
      const archive = pending.find((p) => p.file === r.file)?.arc
      if (!archive) continue
      try {
        const head = await archive.readEntryRange(entry, 0, 64)
        if (!isPsb(head) || head.length < 44) continue
        const dataStart = head.readUInt32LE(32)   // 资源数据区起点：在它之前的是名字 / 字符串 / 根
        if (!(dataStart > 44 && dataStart <= 1 << 20)) continue
        const prefix = await archive.readEntryRange(entry, 0, dataStart)
        for (const member of Object.keys(new Psb(prefix).root())) if (/\.tlg$/i.test(member)) memberIndex.set(member.replace(/\.tlg$/i, '').toLowerCase(), { member, record, entry, file: r.file, bundle: r.bundle })
      } catch { /* 这个 dpak 读不了：跳过 */ }
    }
    for (const n of names.img) {
      const key = n.replace(/^ev/, '').toLowerCase()
      let hitm = memberIndex.get(key) || memberIndex.get(n.toLowerCase())
      if (!hitm) {   // dpak 头读不出来（档案被截断之类）：用重定向文本里直接写的那一个成员
        const r = redirects.get(key) || redirects.get(n.toLowerCase())
        const record = r && r.byHash.get(hashHex(r.dpak))
        const entry = record && r.byRecord.get(record)
        if (entry) hitm = { member: r.member, record, entry, file: r.file, bundle: r.bundle }
      }
      if (!hitm || map.has(`${cfg.dir}/res/${n}.png`.toLowerCase())) continue
      const hit = entryHit(hitm.entry, hitm.record, hitm.file, { mode: 'dpak-member', member: hitm.member })
      hit.bundleJson = hitm.bundle
      add(`${cfg.dir}/res/${n}.png`, hit)
    }
  } finally { for (const { arc } of pending) await arc.close().catch(() => {}) }
  // 事件 CG 的变体（evcg001_01r1 … r4）：每个变体是 evimage.xp3 里的一个重定向条目（底图 TLG + 0~n 张 PNG 叠加层），条目的名字是哈希猜不出来，
  // 但同一个 dpak 的条目 id 按变体名排序连续排：base（无后缀）、r1、r2…。按「rN = 这一组第一个 id + N」对（有缺号的组用最近的锚点校准：
  // 锚点 = 没有叠加层、底图就是 <组>rN 自己的条目，名字对得上）。真实数据 g07 / g08：174 + 148 个锚点里 170 + 146 个和这个规则一致（其余是组里缺了某个 rN，用最近的锚点校准就对上）
  try {
    const groups = new Map()   // 档案|组（dpak 名去掉 __随机后缀）→ 按 id 排好的条目
    for (const r of redirectEntries) {
      const stem = r.dpak.replace(/\.dpak$/i, '').replace(/__[^_]+$/, '').toLowerCase()
      const key = `${r.file}|${stem}`
      if (!groups.has(key)) groups.set(key, { stem, list: [] })
      groups.get(key).list.push(r)
    }
    const byStem = new Map()
    for (const g of groups.values()) {
      g.list.sort((a, b) => a.id - b.id)
      g.anchors = []
      g.list.forEach((r, index) => {
        if (r.overlays.length) return
        const m = new RegExp(`^${g.stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:r(\\d+))?$`, 'i').exec(r.member.replace(/\.tlg$/i, ''))
        if (m) g.anchors.push({ index, rank: m[1] ? Number(m[1]) : 0 })
      })
      if (!byStem.has(g.stem)) byStem.set(g.stem, [])
      byStem.get(g.stem).push(g)
    }
    for (const n of names.img) {
      const key = `${cfg.dir}/res/${n}.png`.toLowerCase()
      if (map.has(key)) continue
      const m = /^ev(.+?)(?:r(\d+))?$/i.exec(n)
      if (!m) continue
      const g = (byStem.get(m[1].toLowerCase()) || [])[0]
      if (!g) continue
      const rank = m[2] ? Number(m[2]) : 0
      const ref = g.anchors.length ? g.anchors.reduce((best, a) => (Math.abs(a.rank - rank) < Math.abs(best.rank - rank) ? a : best)) : { index: 0, rank: 0 }
      const r = g.list[ref.index + (rank - ref.rank)]
      if (!r) continue
      const record = r.byHash.get(hashHex(r.dpak))
      const entry = record && r.byRecord.get(record)
      if (!entry) continue
      const hit = entryHit(entry, record, r.file, { mode: r.overlays.length ? 'ev-composite' : 'dpak-member', member: r.member, ...(r.overlays.length ? { overlays: r.overlays } : {}), byRank: true })
      hit.bundleJson = r.bundle
      add(`${cfg.dir}/res/${n}.png`, hit)
    }
  } catch { /* 对不上就走下面的顶替 */ }
  // 事件 CG 的变体（evcg001_01r1 … r4 = 同一张底图 + 叠加层的不同阶段；ev_mv001_02… = 同一个 CG 的动态版）：每个变体是一个重定向条目（底图 TLG + 一张 PNG 叠加层），
  // 条目自己的名字猜不出来（只知道 id 按名字排序），所以变体没法一一对上。退一步：找不到的变体用「同一个 CG 编号（001_02）里已经对上的」图顶替（底图，没有叠加层）
  try {
    const groupOf = (n) => /^ev(?:_mv|cg|ed)?(x?\d+_\d+)/.exec(n)?.[1] || ''
    const byGroup = new Map()   // CG 编号 → [已对上的 { n, hit }]，底图（名字没有 r / u / w 后缀）排前面
    for (const n of names.img) {
      const g = groupOf(n)
      const hit = g && map.get(`${cfg.dir}/res/${n}.png`.toLowerCase())
      if (!hit || !hit.krkr || !['tlg-png', 'dpak-member'].includes(hit.krkr.mode)) continue
      if (!byGroup.has(g)) byGroup.set(g, [])
      byGroup.get(g).push({ n, hit })
    }
    for (const list of byGroup.values()) list.sort((a, b) => (/^ev(?:cg)?\d+_\d+$/.test(a.n) ? 0 : 1) - (/^ev(?:cg)?\d+_\d+$/.test(b.n) ? 0 : 1) || a.n.length - b.n.length)
    for (const n of names.img) {
      if (!/^ev(?:_mv|cg)\d+_\d+/.test(n) || map.has(`${cfg.dir}/res/${n}.png`.toLowerCase())) continue
      const stand = byGroup.get(groupOf(n))?.[0]
      if (stand) add(`${cfg.dir}/res/${n}.png`, { ...stand.hit, krkr: { ...stand.hit.krkr, fallbackFor: stand.n } })
    }
  } catch { /* 顶替不了就算了 */ }
  // 立绘的层：<名字>.pimg/<层 id>.png / canvas.png 现算（不列进 files：适配器按 .pimg.json 里的层 id 直接引用）
  const dynamic = (key, rel) => {
    const m = /^(.*\.pimg)\/(canvas|\d+)\.png$/i.exec(key)
    if (!m) return null
    const base = map.get(`${m[1]}.json`)
    if (!base || base.krkr?.mode !== 'pimg-json') return null
    return { ...base, rel, krkr: { ...base.krkr, mode: 'pimg-layer', layer: m[2] } }
  }
  return { map, files, sig, dynamic }
}
async function readKrkrHit(hit) {
  const k = hit.krkr
  if(k.mode==='json-data')return Buffer.from(JSON.stringify(k.json))
  const isL2d = k.mode === 'l2d-member' || k.mode === 'l2d-texture'
  const l2dKey = isL2d ? `${hit.file}:${k.id}` : ''
  let cached = isL2d ? l2dZips.get(l2dKey) : null
  if (cached) { l2dZips.delete(l2dKey); l2dZips.set(l2dKey, cached) }   // 最近用过
  const handle = cached ? null : await open(hit.file, 'r')
  let data = cached
  try {
    if (!cached) {
    const parts = []
    for (const s of k.segments) {
      const raw = await readRange(handle, s.offset, s.archiveSize)
      const method = s.flags & 7
      if (method === 1) parts.push(inflateSync(raw)); else if (method === 0) parts.push(raw); else throw new Error(`不支持的段编码 ${method}`)
    }
    data = Buffer.concat(parts)
    if (data.length !== k.originalSize && data.length === k.archiveSize) data = inflateSync(data)
    if(!k.plain)applyState(krkrFilterFor(hit.bundleJson).stateFor(BigInt(k.entryKey), k.filterFlag), 0, data)
    if(data.length!==k.originalSize||k.adler!==null&&k.adler!==undefined&&adler32(data)!==k.adler)throw Error('XP3资源完整性校验失败，保留原档案')
    }
  } finally { await handle?.close().catch(() => {}) }
  if (isL2d && !cached) { l2dZips.set(l2dKey, data); while (l2dZips.size > 2) l2dZips.delete(l2dZips.keys().next().value) }
  switch (k.mode || 'raw') {
    case 'l2d-member': return Buffer.from(extractZipMember(data, k.zip))
    case 'l2d-texture': return rgbaToPng(await runKtx(Buffer.from(extractZipMember(data, k.zip))))   // BC7 解码在 worker 线程里做（4096² 要 2 秒）
    case 'tlg-png': return tlgToPng(data)
    case 'pimg-json': return Buffer.from(JSON.stringify(pimgInfo(new Psb(data).root())))
    case 'sinfo-json': return Buffer.from(JSON.stringify(parseSinfo(decodeKirikiriText(data) ?? data.toString('utf8'))))
    case 'stand-json': return Buffer.from(JSON.stringify((()=>{const text=decodeKirikiriText(data)??data.toString('utf8');return{...parseStandInfo(text),variants:parseStandVariants(text)}})()))
    case 'pimg-layer': {
      const psb = new Psb(data)
      const root = psb.root()
      if (k.layer === 'canvas') return encodePng(Number(root.width), Number(root.height), 4, Buffer.alloc(Number(root.width) * Number(root.height) * 4), 1)
      const ref = root[`${k.layer}.tlg`]
      if (!ref) throw new Error(`PIMG 里没有层 ${k.layer}`)
      return tlgToPng(psb.resources()[ref.resource])
    }
    case 'dpak-member': {
      const psb = new Psb(data)
      const ref = psb.root()[k.member]
      if (!ref) throw new Error(`dpak 里没有成员 ${k.member}`)
      const bytes = psb.resources()[ref.resource]
      return isTlg(bytes) ? tlgToPng(bytes) : bytes
    }
    case 'ev-composite': return composeEvVariant(new Psb(data), k)
    default: return data
  }
}
// PNG 的 oFFs 块（KiriKiri 的叠加层 PNG 自带摆放位置：x / y 是左上角在 1920×1080 页里的位置，vpAg = 页大小）
function pngOffset(buf) {
  let p = 8
  while (p + 12 <= buf.length) {
    const n = buf.readUInt32BE(p)
    const type = buf.toString('latin1', p + 4, p + 8)
    if (type === 'oFFs' && n >= 8) return { x: buf.readInt32BE(p + 8), y: buf.readInt32BE(p + 12) }
    if (type === 'IDAT' || type === 'IEND') break
    p += 12 + n
  }
  return { x: 0, y: 0 }
}
let sharpPromise = null
const loadSharp = () => (sharpPromise ||= import('sharp').then((m) => m.default || m).catch(() => null))
// RGBA → PNG（大纹理走 sharp，低压缩等级；没有 sharp 退回自带的编码器）
async function rgbaToPng({ width, height, data }) {
  const sharp = await loadSharp()
  if (sharp) return sharp(data, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 2 }).toBuffer()
  return encodePng(width, height, 4, data)
}
// 底图（TLG）+ 叠加层（PNG，按 oFFs 摆）→ 一张 PNG；没有 sharp / 叠加层坏了 = 只返回底图
async function composeEvVariant(psb, k) {
  const root = psb.root()
  const res = psb.resources()
  const baseRef = root[k.member]
  if (!baseRef) throw new Error(`dpak 里没有成员 ${k.member}`)
  const baseBytes = res[baseRef.resource]
  const sharp = isTlg(baseBytes) && k.overlays?.length ? await loadSharp() : null
  if (!sharp) return isTlg(baseBytes) ? tlgToPng(baseBytes) : baseBytes
  const base = decodeTlg(baseBytes)
  const layers = []
  for (const name of k.overlays) {
    const ref = root[name]
    if (!ref) continue
    const buf = res[ref.resource]
    const { x, y } = pngOffset(buf)
    const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    // 叠加层超出底图的部分裁掉（sharp 的 composite 不接受越界）
    const left = Math.max(0, -x)
    const top = Math.max(0, -y)
    const width = Math.min(info.width - left, base.width - Math.max(0, x))
    const height = Math.min(info.height - top, base.height - Math.max(0, y))
    if (width <= 0 || height <= 0) continue
    const cropped = Buffer.alloc(width * height * 4)
    for (let row = 0; row < height; row++) data.copy(cropped, row * width * 4, ((top + row) * info.width + left) * 4, ((top + row) * info.width + left + width) * 4)
    layers.push({ input: cropped, raw: { width, height, channels: 4 }, left: Math.max(0, x), top: Math.max(0, y) })
  }
  if (!layers.length) return tlgToPng(baseBytes)
  return sharp(base.data, { raw: { width: base.width, height: base.height, channels: base.channels } }).ensureAlpha().composite(layers).png().toBuffer()
}
// 虚拟索引里按路径找条目（krkr：立绘的层是现算的，不在表里）
function hitFor(v, rel) {
  const clean = String(rel).replace(/\\/g, '/').replace(/^\/+/, '')
  const key = clean.toLowerCase()
  return v.map.get(key) || v.dynamic?.(key, clean) || null
}
// 取一个虚拟条目的字节（转好格式 / 解好密的）
async function readHit(hit) {
  if(hit.transform==='native-vn')return readNativeVirtual(hit)
  if(hit.transform==='pf8-png-info')return Buffer.from(JSON.stringify(await readArtemisPngInfo(hit)))
  if(hit.transform==='unity-native')return hit.readNative()
  if(hit.transform==='sakana'){const f=await open(hit.file,'r');try{return decodeSxEntry(await readRange(f,hit.offset,hit.size),hit.sx)}finally{await f.close()}}
  if(hit.transform==='edo'){const f=await open(hit.file,'r');try{return edoPayload(await readRange(f,hit.offset,hit.size))}finally{await f.close()}}
  if (hit.krkr) return readKrkrHit(hit)
  if (hit.transform === 'imys-hca' || hit.transform === 'imys-bg' || hit.transform === 'imys-tati') return transformData(await readFile(hit.file), hit)   // ACB 整个读进来（索引阶段只读了元数据，没有记大小）
  const handle = await open(hit.file, 'r')
  try {
    if (hit.zipLocal) {   // ZIP 条目：hit.offset = 本地头位置；本地头 30 字节 + 文件名 + 额外字段之后才是数据
      const local = await readRange(handle, hit.offset, 30)
      if (local.length < 30 || local.readUInt32LE(0) !== 0x04034b50) throw new Error('zip 本地头损坏')
      const raw = await readRange(handle, hit.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28), hit.size)
      if (hit.method === 0) return raw
      if (hit.method === 8) return inflateRawSync(raw)
      throw new Error(`不支持的压缩方式 ${hit.method}`)
    }
    const data = await readRange(handle, hit.offset, hit.size)
    return await transformDataAsync(data, hit)
  } finally { await handle.close().catch(() => {}) }
}

// ---------- hybrid：虚拟索引 + 按需取出 ----------
// 虚拟索引 = 没展开的资源（图 / 声音 / 视频 / PNA 帧）的「相对媒体目录的路径 → .arc 里的位置」：每个 .arc 只读目录（和 PNA 的头），内存里放几万条也就几 MB。
// 按 .arc 的 大小 + mtime 判断要不要重建；适配器的文件索引（context.mjs）把它的路径当成「磁盘上有这些文件」，资源接口（types/gal.mjs 的 resolveAsset）取到时先 materialize 再按普通文件走。
const virtuals = new Map()   // mediaDir|dir|指纹 → { sig, value: { map: Map(小写路径 → { rel, file, offset, size }), files: [rel], sig } } | Promise
const materializing = new Map()   // 目标文件 → Promise（同一个文件同时只取一次）
const isHybrid = (cfg) => Boolean(cfg?.enabled) && cfg.mode !== 'files'

async function listArcs(mediaDir, cfg) {
  if (cfg.format === 'age') {
    if (cfg.scan.length !== 1) throw Error('AGE requires one scan root')
    const catalog = await readAgeCatalog(mediaDir, { root: cfg.scan[0], dir: cfg.dir, maxEntries: cfg.maxEntries })
    return [{ arcName: 'SYS4INI.BIN', file: path.join(catalog.source, catalog.indexes[0].name), sig: catalog.sig }]
  }
  const rules = compileRules(cfg)
  const out = []
  for (const scanDir of cfg.scan) {
    const dir = path.join(mediaDir, ...(scanDir && scanDir !== '.' ? scanDir.split('/') : []))
    let names = []
    try { names = (await readdir(dir)).sort(); if ((cfg._nativeArtemis || cfg._reaani2) && cfg.format === 'pf8') names.reverse() } catch { continue }
    for (const arcName of names) {
      if (!arcRegex(cfg).test(arcName)) continue
      const rule = rules.find((r) => r.re.test(arcName))
      if (!rule || rule.skip) continue
      const file = path.join(dir, arcName)
      let info
      try { info = await stat(file) } catch { continue }
      if (info.isFile()) {
        let sig = `${arcName}:${info.size}:${Math.floor(info.mtimeMs)}`
        if(cfg.format==='sakana')sig+='|'+await sakanaStorageSig(file)
        if (cfg.format === 'tomoe' && /^arc04\.dat$/i.test(arcName)) {
          const index = names.find(name => /^arc01\.dat$/i.test(name))
          if (index) { const metadata = await stat(path.join(dir, index)); sig += `:${metadata.size}:${metadata.mtimeMs}` }
        }
        out.push({ arcName, file, rule, sig })
      }
    }
  }
  return out
}

// ---------- Imys：CRI 声音（raw/<VOICE|SCENARIO|BGM|SCENARIO_SE>/**.acb）----------
// 虚拟路径 = <dir>/res/<voice|bgm|se>/<cue 名>.wav；单 cue 的 ACB 另按文件名再登记一个别名（BGMPlay(…, b0001) → bgm_0001 这类按文件名引用的）。取出来时：ACB → 取波形 → HCA 解密 + 解码 → 16 位 PCM WAV
// raw/ 和 bundles/ 同级：扫描目录 <前缀>/bundles/scenarios → <前缀>/raw
const imysAudioDir = (cfg) => `${String(cfg.scan?.[0] || '').replace(/\/?bundles\/scenarios\/?$/i, '').replace(/^\.$/, '')}/raw`.replace(/^\//, '')
const imysAudioKind = (rel) => (/(^|\/)BGM(\/|$)/i.test(rel) ? 'bgm' : /(^|\/)SCENARIO_SE(\/|$)/i.test(rel) ? 'se' : 'voice')
// 目录扫描：只 readdir（不 stat 每个文件——几万个 ACB 时 stat 一遍就要几秒，NAS 上更慢）；签名 = 各目录的 mtime + 文件数（增删文件会改目录 mtime）。结果缓存 20 秒：一次打开剧本会连着问很多次
const IMYS_LIST_TTL_MS = 20000
const imysRuns = new Map()
const imysLists = new Map()   // mediaDir|raw 目录 → { at, promise }
function listImysAcb(mediaDir, cfg) {
  const base = imysAudioDir(cfg)
  const key = `${mediaDir}|${base}`
  const hit = imysLists.get(key)
  if (hit && Date.now() - hit.at < IMYS_LIST_TTL_MS) return hit.promise
  const promise = (async () => {
    const files = []
    const parts = []
    const walk = async (dir, rel, depth) => {
      let items = []
      let info
      try { info = await stat(dir); items = await readdir(dir, { withFileTypes: true }) } catch { return }
      parts.push(`${rel}:${Math.floor(info.mtimeMs)}:${items.length}`)
      for (const item of items.sort((x, y) => (x.name < y.name ? -1 : 1))) {
        if (item.isDirectory()) { if (depth < 4) await walk(path.join(dir, item.name), `${rel}/${item.name}`, depth + 1) } else if (/\.acb$/i.test(item.name)) files.push({ file: path.join(dir, item.name), rel, name: item.name.replace(/\.acb$/i, '') })
      }
    }
    await walk(path.join(mediaDir, ...base.split('/')), base, 0)
    return { files, sig: createHash('sha1').update(parts.join('|')).digest('hex') }
  })()
  imysLists.set(key, { at: Date.now(), promise })
  promise.catch(() => imysLists.delete(key))
  return promise
}

// Imys 的图：bundles/backgrounds/<名>.jp.encrypted（Texture2D）→ res/bg/<名>.png；bundles/characters/tati/<编号>.encrypted（图集 + 身体 / 表情 Sprite + 位置）→ res/tati/<编号>/<表情号 01..11>.png（身体 + 脸合成好的整张舞台图）
// 目录只 readdir（和 ACB 一样不 stat 每个文件）；被请求时才解密 / 解包 / 合成。表情号没有的脸（这个角色没有 option3 …）取 default
const imysBundleBase = (cfg) => String(cfg.scan?.[0] || '').replace(/\/?scenarios\/?$/i, '').replace(/^\.$/, '')   // <前缀>/bundles
const IMYS_EXPRESSIONS = 11
const imysBundleLists = new Map()
function listImysBundles(mediaDir, cfg) {
  const base = imysBundleBase(cfg)
  const key = `${mediaDir}|${base}`
  const hit = imysBundleLists.get(key)
  if (hit && Date.now() - hit.at < IMYS_LIST_TTL_MS) return hit.promise
  const promise = (async () => {
    const out = { backgrounds: [], tati: [], icons: [], memorials: [], scenarios: [], sig: '' }
    const parts = []
    const read = async (rel, re, into, prefix = '') => {
      const dir = path.join(mediaDir, ...`${base}/${rel}`.split('/').filter(Boolean))
      let names = []
      let info
      try { info = await stat(dir); names = await readdir(dir) } catch { return }
      parts.push(`${rel}:${Math.floor(info.mtimeMs)}:${names.length}`)
      for (const name of names.sort()) { const m = re.exec(name); if (m) into.push({ file: path.join(dir, name), name: `${prefix}${m[1]}` }) }
    }
    await read('backgrounds', /^(.+?)(?:\.jp)?\.encrypted$/i, out.backgrounds)
    await read('backgrounds/r18', /^(.+?)(?:\.jp)?\.encrypted$/i, out.backgrounds, 'R18/')   // H CG（hcg_* / eve_*）：剧本里写 BGDraw("R18/hcg_0270301")，按文件名（basename）对上
    await read('characters/tati', /^(\d+)\.encrypted$/i, out.tati)
    await read('characters/icon', /^(\w+)\.encrypted$/i, out.icons)   // 100×100 角色图标（<角色 3 位><衣装 2 位 / 字母码>）
    await read('memorial/thumbnails', /^(\w+)\.encrypted$/i, out.memorials)   // 320×180 回想（H CG）缩略图
    for (const cat of ['dress', 'training', 'favorite']) await read(`scenarios/${cat}`, /^(.+?)(?:\.jp)?\.encrypted$/i, out.scenarios, `${cat}/`)   // 只要名字（给脚本卡片配图标别名）
    out.sig = createHash('sha1').update(parts.join('|')).digest('hex')
    return out
  })()
  imysBundleLists.set(key, { at: Date.now(), promise })
  promise.catch(() => imysBundleLists.delete(key))
  return promise
}
// 索引（ACB → cue 名）：只读每个 ACB 的元数据（几次小范围读取，不读 AWB 数据），并发读；结果存到 <dir>/.audio-index.json，目录签名没变就直接用，重启后也不用重建
async function imysAudioIndex(mediaDir, cfg) {
  const list = await listImysAcb(mediaDir, cfg)
  const cacheFile = path.join(mediaDir, ...cfg.dir.split('/'), '.audio-index.json')
  try {
    const cached = JSON.parse(await readFile(cacheFile, 'utf8'))
    if (cached.sig === list.sig && cached.version === CONTAINER_FORMAT_VERSION) return { list, cues: cached.cues }
  } catch { /* 还没有 */ }
  const startedAt = Date.now()
  const cues = {}   // rel/名 → [cue 名]
  let next = 0
  let failed = 0
  const worker = async () => {
    for (;;) {
      const f = list.files[next++]
      if (!f) return
      let handle
      try {
        handle = await open(f.file, 'r')
        const found = await readAcbCues(async (offset, length) => { const buf = Buffer.alloc(length); const { bytesRead } = await handle.read(buf, 0, length, offset); return buf.subarray(0, bytesRead) })
        const names = found.filter((c) => c.waveIds.length).map((c) => c.name)
        if (names.length) cues[`${f.rel}/${f.name}`] = names
      } catch { failed += 1 } finally { await handle?.close().catch(() => {}) }
    }
  }
  await Promise.all(Array.from({ length: 24 }, worker))
  console.log(`[gal] Imys 声音索引：${list.files.length} 个 ACB，${Object.keys(cues).length} 个有 cue，失败 ${failed}，${Date.now() - startedAt} ms`)
  try {
    await mkdir(path.dirname(cacheFile), { recursive: true })
    const tmp = `${cacheFile}.tmp-${process.pid}`
    await writeFile(tmp, JSON.stringify({ version: CONTAINER_FORMAT_VERSION, sig: list.sig, cues }))
    await rename(tmp, cacheFile)
  } catch { /* 写不了就下次再建 */ }
  return { list, cues }
}
async function buildImysVirtual(mediaDir, cfg, sig) {
  const map = new Map()
  const files = []
  const add = (rel, hit) => { const key = rel.toLowerCase(); if (!map.has(key)) { map.set(key, { rel, ...hit }); files.push(rel) } }
  const { list, cues } = await imysAudioIndex(mediaDir, cfg)
  for (const acb of list.files) {
    const names = cues[`${acb.rel}/${acb.name}`]
    if (!names) continue
    const kind = imysAudioKind(acb.rel)
    for (const cue of names) add(`${cfg.dir}/res/${kind}/${cue}.wav`, { file: acb.file, offset: 0, size: 0, transform: 'imys-hca', cue })
    if (names.length === 1 && names[0] !== acb.name) add(`${cfg.dir}/res/${kind}/${acb.name}.wav`, { file: acb.file, offset: 0, size: 0, transform: 'imys-hca', cue: names[0] })
  }
  const bundles = await listImysBundles(mediaDir, cfg)
  for (const bg of bundles.backgrounds) add(`${cfg.dir}/res/bg/${bg.name}.png`, { file: bg.file, offset: 0, size: 0, transform: 'imys-bg' })
  const iconOf = new Map(bundles.icons.map((i) => [i.name.toLowerCase(), i]))
  for (const i of bundles.icons) add(`${cfg.dir}/res/icon/${i.name}.png`, { file: i.file, offset: 0, size: 0, transform: 'imys-bg' })
  for (const m of bundles.memorials) add(`${cfg.dir}/res/memorial/${m.name}.png`, { file: m.file, offset: 0, size: 0, transform: 'imys-bg' })
  // 脚本卡片的图标别名 res/sicon/<脚本名>.png：衣装 cloth_<角色>_<衣装码> / 学园 gakuen_<角色>_<码> = 图标 <角色><码前两位>（找不到试 <角色>01）；亲密度 sin_<角色 3 位><2 位> = <角色>01
  for (const s of bundles.scenarios) {
    const stem = s.name.replace(/^[^/]+\//, '')
    const m = /^(?:cloth|gakuen)_(\d{3})_(\w{2})/i.exec(stem) || /^sin_(\d{3})(\d{2})/i.exec(stem)
    if (!m) continue
    const icon = (/^sin_/i.test(stem) ? null : iconOf.get(`${m[1]}${m[2]}`.toLowerCase())) || iconOf.get(`${m[1]}01`)
    if (icon) add(`${cfg.dir}/res/sicon/${stem}.png`, { file: icon.file, offset: 0, size: 0, transform: 'imys-bg' })
  }
  for (const t of bundles.tati) for (let n = 1; n <= IMYS_EXPRESSIONS; n += 1) add(`${cfg.dir}/res/tati/${t.name}/${String(n).padStart(2, '0')}.png`, { file: t.file, offset: 0, size: 0, transform: 'imys-tati', expr: n })
  return { map, files, sig }
}
function imysAcbToWav(data, hit) {
  let ext = null
  const acb = readAcb(data)
  if (!acb.waves.size) {   // 流式：波形在同名 .awb（和 .acb 同目录）
    try { ext = readFileSync(hit.file.replace(/\.acb$/i, '.awb')) } catch { /* 没采集到 */ }
  }
  const full = ext ? readAcb(data, ext) : acb
  const cue = full.cues.find((c) => c.name === hit.cue)
  const hca = cue && full.waves.get(cue.waveIds[0])
  if (!hca) throw new Error(`ACB 里没有 ${hit.cue} 的波形${ext ? '' : '（可能在没采集到的 .awb 里）'}`)
  return pcmToWav(decodeHca(hca, IMYS_HCA_KEY))
}

async function buildVirtual(mediaDir, cfg, arcs, sig) {
  if(NATIVE_FORMATS.includes(cfg.format))return buildNativeVirtual(cfg,arcs,sig)
  if (cfg.format === 'age') {
    if (cfg.scan.length !== 1) throw Error('AGE requires one scan root')
    const catalog = await readAgeCatalog(mediaDir, { root: cfg.scan[0], dir: cfg.dir, maxEntries: cfg.maxEntries }), map = new Map(), files = []
    const allowed = ageRuleFilter(cfg)
    for (const row of catalog.entries) {
      if (!row.file || !/\.(?:agf|xwm|wav|ogg|ttf)$/i.test(row.name)) continue
      if (!allowed(row, 'res')) continue
      const hit = { rel: row.src, file: row.file, offset: row.offset, size: row.size,
        cacheDir: path.join(mediaDir, ...cfg.dir.split('/'), 'cache', 'audio'),
        transform: /\.agf$/i.test(row.name) ? 'age-agf' : /\.xwm$/i.test(row.name) ? 'age-audio' : '' }
      if (map.has(row.src.toLowerCase())) throw Error('AGE virtual resource path collision: ' + row.src)
      map.set(row.src.toLowerCase(), hit); files.push(row.src)
    }
    return { map, files, sig }
  }
  if(cfg.format==='sakana'){const map=new Map(),files=[];for(const{file,rule}of arcs){const index=await readSakanaIndex(file);if(index.entries.length>cfg.maxEntries)throw Error('SX 条目超过上限');for(const e of index.entries){if(!/\.(?:png|webp|jpe?g|ogg|wav|mp3|mp4|webm)$/i.test(e.name))continue;if((rule.include.length&&!rule.include.some(re=>re.test(e.name)))||rule.exclude.some(re=>re.test(e.name)))continue;const rel=`${cfg.dir}/res/${e.name}`,key=rel.toLowerCase();if(!map.has(key)){files.push(rel);map.set(key,{rel,file:index.arcs[e.arc].file,offset:e.offset,size:e.size,transform:'sakana',sx:e})}}}return{map,files,sig}}

  if (cfg.format === 'edo') {
    const map=new Map(),files=[];for(const {file,rule} of arcs){if(!rule.kinds.has('res'))continue;const {entries}=await readEdoIndex(file);if(entries.length>cfg.maxEntries)throw Error('Edoire 条目超过配置上限');for(const e of entries){if((rule.include.length&&!rule.include.some(re=>re.test(e.name)))||rule.exclude.some(re=>re.test(e.name)))continue;if(e.kind!=='res'||e.size>MAX_ENTRY_BYTES)continue;const rel=`${cfg.dir}/res/${e.logical}`;if(map.has(rel.toLowerCase()))continue;map.set(rel.toLowerCase(),{rel,file,offset:e.offset,size:e.size,transform:'edo'});files.push(rel)}}return{map,files,sig}
  }
  if (cfg.format === 'krkr') return buildKrkrVirtual(mediaDir, cfg, arcs, sig)
  if (cfg.format === 'silky') return buildSilkyVirtual(cfg,arcs,sig)
  const map = new Map()
  const files = []
  const add = (rel, hit) => { const key = rel.toLowerCase(); if (!map.has(key)) { map.set(key, { rel, ...hit }); files.push(rel) } }
  if (cfg.format === 'imys') return buildImysVirtual(mediaDir, cfg, sig)
  if (cfg.format === 'arcdrama') return { map, files, sig }   // ArcRecord_D：资源是磁盘上的普通文件，没有虚拟条目
  if (cfg.format === 'mhp') {
    // MahotanArchive：每个 .mhp 里除 data/ 和 metadata/ 之外的条目都进虚拟索引，路径 = 条目名（脚本里的资源路径就是这个，如 images/backgrounds/background-001.jpg）；
    // 更新包（名字里带 update）先处理：同一路径更新包的赢（add 是先到先得）。取出来时读本地头 + 数据，Deflate 的解压
    const ordered = [...arcs].sort((a, b) => Number(/update/i.test(b.arcName)) - Number(/update/i.test(a.arcName)) || a.arcName.localeCompare(b.arcName))
    for (const { arcName, file, rule } of ordered) {
      if (!rule.kinds.has('res')) continue
      let zip
      try { zip = await openZip(file) } catch { continue }
      try {
        if (zip.entries.length > cfg.maxEntries) continue
        for (const entry of zip.entries) {
          if (entry.isDirectory || /^(data|metadata)\//i.test(entry.name) || entry.size > MAX_ENTRY_BYTES) continue
          const name = safeEntryName(entry.name, 12)   // 语音路径 media/voices/characters/<角色>/scene/general/<名>.mp3 = 7 段
          if (!name) continue
          if ((rule.include.length && !rule.include.some((re) => re.test(name))) || rule.exclude.some((re) => re.test(name))) continue
          add(`${cfg.dir}/res/${name}`, { file, offset: entry.localOffset, size: entry.compressedSize, zipLocal: true, method: entry.method, usize: entry.size })
        }
      } finally { await zip.close() }
    }
    return { map, files, sig }
  }
  if (cfg.format === 'tomoe') {
    // TinkerBell：Data00.dat 索引物理条目，Arc01 f204 将剧情图号映射到 Data 文件与条目；native 路径隔离旧的顺序编号缓存。
    // 声音：Arc03 的声音表 + Arc06 → snd/<编号>.ogg（前 3615 字节要解密）。取出来时才解压 / 转格式
    const by = new Map(arcs.map((a) => [a.arcName.toLowerCase(), a]))
    const allowed = (name, rule) => rule.kinds.has('res') && !(rule.include.length && !rule.include.some((re) => re.test(name))) && !rule.exclude.some((re) => re.test(name))
    const indexArc = by.get('data00.dat')
    if (indexArc && allowed('img', indexArc.rule)) {
      let table = []
      try { table = parseImageIndex(await readFile(indexArc.file)) } catch { table = [] }
      let drawTables = new Map()
      const scriptData = by.get('arc04.dat')
      if (scriptData) {
        const index = (await readdir(path.dirname(scriptData.file))).find(name => /^arc01\.dat$/i.test(name))
        if (!index) throw new Error('缺少 Arc01.dat 绘图索引')
        drawTables = await selectedDrawTables(cfg, decodeArc(await readFile(path.join(path.dirname(scriptData.file), index))), await readFile(scriptData.file))
      }
      const logicalIds = new Map()   // physical key → logical image paths (table 204 keeps native/<id>; others native/<table>/<id>)
      for (const [table, keys] of drawTables) keys.forEach((key, id) => { if (!logicalIds.has(key)) logicalIds.set(key, []); logicalIds.get(key).push(tomoeImagePath(table, id)) })
      if (table.length <= cfg.maxEntries) {
        const perFile = new Map()
        table.forEach((entry, gid) => { if (!perFile.has(entry.file)) perFile.set(entry.file, []); perFile.get(entry.file).push({ entry, gid }) })
        for (const [fi, list] of perFile) {
          const arc = by.get(`data${String(fi).padStart(3, '0')}.dat`)
          if (!arc) continue
          let handle
          let size = 0
          try { handle = await open(arc.file, 'r'); size = (await handle.stat()).size } catch { continue }
          try {
            for (const { entry, gid } of list) {
              if (!entry.size || entry.offset + entry.size > size || entry.size > MAX_ENTRY_BYTES) continue
              const head = await readRange(handle, entry.offset, Math.min(entry.size, 96))
              const probe = probeImage(head, entry.a > 0)
              if (!probe.type) continue
              const hit = { file: arc.file, offset: entry.offset, size: entry.size, transform: 'tomoe-img', a: entry.a, version: 3, ...(probe.w ? { w: probe.w, h: probe.h } : {}) }
              if (probe.flag === 1) {
                const fi = Math.floor(probe.baseKey / 10000000) - 1, k = probe.baseKey % 10000000
                const baseEntry = table.find(e => e.file === fi && e.k === k)
                const baseArc = by.get(`data${String(fi).padStart(3, '0')}.dat`)
                if (!baseEntry || !baseArc) throw new Error(`差分图 ${gid} 缺少底图 ${probe.baseKey}`)
                hit.base = { file: baseArc.file, offset: baseEntry.offset, size: baseEntry.size, a: baseEntry.a }
              }
              // All difference images now become complete PNGs. Keep an alias for old scripts.
              for (const rel of logicalIds.get((entry.file + 1) * 10000000 + entry.k) || []) add(`${cfg.dir}/res/img/${rel}.${probe.type === 'jpg' ? 'jpg' : 'png'}`, hit)
              add(`${cfg.dir}/res/img/${gid}.${probe.type === 'jpg' ? 'jpg' : 'png'}`, hit)
              if (probe.flag === 1) add(`${cfg.dir}/res/img/${gid}.p.png`, hit)
            }
          } finally { await handle.close().catch(() => {}) }
        }
      }
    }
    const tableArc = by.get('arc03.dat')
    const dataArc = by.get('arc06.dat')
    if (tableArc && dataArc && allowed('snd', tableArc.rule) && allowed('snd', dataArc.rule)) {
      let sounds = []
      let size = 0
      try { sounds = parseSoundTable(decodeArc(await readFile(tableArc.file))); size = (await stat(dataArc.file)).size } catch { sounds = [] }
      const namespaces = { j: 'voice', k: 'se', u: 'bgm' }, counters = { j: 0, k: 0, u: 0 }
      if (sounds.length <= cfg.maxEntries) for (const snd of sounds) {
        const namespace = namespaces[snd.type], logical = namespace ? counters[snd.type]++ : null
        if (snd.id <= 0 || snd.size <= 64 || snd.offset + snd.size > size || snd.size > MAX_ENTRY_BYTES) continue
        const hit = { file: dataArc.file, offset: snd.offset, size: snd.size, transform: 'tomoe-snd' }
        add(`${cfg.dir}/res/snd/${snd.id - 1}.ogg`, hit)
        if (namespace) add(`${cfg.dir}/res/snd/${namespace}/${logical}.ogg`, hit)
      }
    }
    return { map, files, sig }
  }
  if (cfg.format === 'dsm') {
    // Unity GameMaterial：每个 .psm 一个虚拟 .png（flat：脚本按名字引用，不带目录），取出来时把第一个字节改回 0x89
    for (const { arcName, file, rule } of arcs) {
      if (!/\.psm$/i.test(arcName) || !rule.kinds.has('res')) continue
      const name = withoutExt(arcName)
      if ((rule.include.length && !rule.include.some((re) => re.test(name))) || rule.exclude.some((re) => re.test(name))) continue
      let size = 0
      try { size = (await stat(file)).size } catch { continue }
      if (size < 8 || size > MAX_ENTRY_BYTES) continue
      add(`${cfg.dir}/res/${name}.png`, { file, offset: 0, size, transform: 'psm-png' })
    }
    return { map, files, sig }
  }
  for (const { arcName, file, rule } of arcs) {
    let entries
    let key = null
    try { ({ entries, key } = await readIndexFor(file, cfg)) } catch { continue }
    if (entries.length > cfg.maxEntries) continue
    const stem = cfg.format === 'pf8' ? pf8Stem(arcName) : withoutExt(arcName)
    const base = cfg.format==='pac' && cfg.flat ? `${cfg.dir}/res` : `${cfg.dir}/res/${stem}`
    let handle = null
    try {
      if (cfg.format === 'xfl') {
        // Liar-soft：图 / 声音，虚拟路径 = <dir>/res/<档案名>[/<分库>]/<条目名去扩展名>.<png | ogg | wav>（不 flat：脚本里的路径带档案名，如 grpo_bu0\\1000、voice\\2\\0301）；取出来时才转格式。
        //   嵌套的 .xfl 条目（voice.xfl 里的 1.xfl … 7.xfl = 语音分库）再读一层目录；wav 头 24 字节认 Vorbis ACM 外壳（fmt 标签 0x67xx）→ 这一组当 .ogg 虚拟出来（取出来时去外壳）；PCM（bgm.xfl 的 TrackNN.wav）保持 .wav
        if (!rule.kinds.has('res')) continue
        handle ||= await open(file, 'r')
        const groups = [{ prefix: '', entries }]
        for (const entry of entries) {
          const nested = /^(.+)\.xfl$/i.exec(entry.name)
          if (!nested || entry.size < 12) continue
          try { groups.push({ prefix: safeEntryName(nested[1]), entries: (await readXflIndex(file, { offset: entry.offset, length: entry.size })).entries }) } catch { /* 嵌套的坏了：跳过 */ }
        }
        for (const group of groups) {
          if (!group.prefix && group.prefix !== '') continue
          for (const entry of group.entries) {
            const name = safeEntryName(entry.name)
            if (!name || entry.size > MAX_ENTRY_BYTES) continue
            if ((rule.include.length && !rule.include.some((re) => re.test(name))) || rule.exclude.some((re) => re.test(name))) continue
            const cls = classifyXfl(name)
            if (cls.kind !== 'res') continue
            const sub = group.prefix ? `${stem}/${group.prefix}` : stem
            // 同一个档案里 wav 的编码不一样（wav.xfl：多数是 Vorbis ACM，也有 PCM）：一个一个看头 24 字节，不能按第一个定整个档案
            const wavAsOgg = cls.transform !== 'wcg-png' && /\.wav$/i.test(name) && entry.size >= 24 ? isVorbisRiff(await readRange(handle, entry.offset, 24)) : false
            if (cls.transform === 'wcg-png') add(`${cfg.dir}/${resRel(cfg, sub, `${withoutExt(name)}.png`)}`, { file, offset: entry.offset, size: entry.size, transform: 'wcg-png' })
            else add(`${cfg.dir}/${resRel(cfg, sub, `${withoutExt(name)}.${wavAsOgg ? 'ogg' : 'wav'}`)}`, { file, offset: entry.offset, size: entry.size, ...(wavAsOgg ? { transform: 'riff-ogg' } : {}) })
          }
        }
        continue
      }
      for (const entry of entries) {
        const name = safeEntryName(entry.name)
        if (!name) continue
        if (cfg.format === 'buriko') {
          // BGI：图 / 声音按内容认（CompressedBG → .png、BW → .ogg），虚拟路径 = <dir>/res/<名字>.<扩展名>（flat：不带容器名）；取出来时才转格式
          if (entry.size > MAX_ENTRY_BYTES || !rule.kinds.has('res')) continue
          if ((rule.include.length && !rule.include.some((re) => re.test(name))) || rule.exclude.some((re) => re.test(name))) continue
          handle ||= await open(file, 'r')
          const cls = await classifyBuriko(handle, entry).catch(() => ({ kind: '' }))
          if (cls.kind === 'res') add(`${cfg.dir}/${resRel(cfg, stem, `${name}.${cls.ext}`)}`, { file, offset: entry.offset, size: entry.size, transform: cls.transform, ...(cls.w ? { w: cls.w, h: cls.h } : {}) })
          continue
        }
        if (cfg.format === 'arcfam') {
          // 自有 arc：图 / 声音（没压缩的），虚拟路径 = <dir>/res/<名字（大写）>（flat：不带容器名）
          if (entry.size > MAX_ENTRY_BYTES || !rule.kinds.has('res') || classifyArcfam(name, entry).kind !== 'res') continue
          if ((rule.include.length && !rule.include.some((re) => re.test(name))) || rule.exclude.some((re) => re.test(name))) continue
          add(`${cfg.dir}/${resRel(cfg, stem, name)}`, { file, offset: entry.offset, size: entry.size })
          continue
        }
        if (cfg.format === 'pf8') {
          // Artemis：图 / 声音，虚拟路径 = <dir>/res/<条目路径>（flat：不带容器名）；取出来时才解密
          if (entry.size > MAX_ENTRY_BYTES || !rule.kinds.has('res')) continue
          if (cfg.emote?.enabled && /\.psb$/i.test(name) && /^image\/fg\//i.test(name.replace(/\\/g, '/'))) {   // E-mote 模型：image/fg/<名>.psb → image/fg/<名>.emote.psb（转成 FreeMote WebGL SDK 能加载的纯 PSB）
            add(`${cfg.dir}/${resRel(cfg, stem, name.replace(/\.psb$/i, '.emote.psb'))}`, { file, offset: entry.offset, size: entry.size, transform: 'pf8-emote', key, emote: cfg.emote })
            continue
          }
          if (cfg.video?.enabled && /\.ogv$/i.test(name)) {   // Theora 的 .ogv → mp4（见 config.containers.video）
            add(`${cfg.dir}/${resRel(cfg, stem, name.replace(/\.ogv$/i, '.mp4'))}`, { file, offset: entry.offset, size: entry.size, transform: 'pf8-ogv-mp4', key, crf: cfg.video.crf })
            continue
          }
          if (classifyPf8(name, cfg).kind !== 'res') continue
          if ((rule.include.length && !rule.include.some((re) => re.test(name))) || rule.exclude.some((re) => re.test(name))) continue
          if ((cfg._nativeArtemis || cfg._reaani2) && /^system\/table\/list_windows\.tbl$/i.test(name)) {
            add(`${cfg.dir}/${resRel(cfg, stem, name.replace(/\.tbl$/i, '.native.json'))}`, { file, offset: entry.offset, size: entry.size, transform: 'pf8-native-table', key })
            continue
          }
          if (/^image\/fg\/(?!_blog\/).*\.png$/i.test(name)) add(`${cfg.dir}/${resRel(cfg, stem, name)}.pos.json`, { file, offset: entry.offset, size: entry.size, transform: 'pf8-png-info', key })
          add(`${cfg.dir}/${resRel(cfg, stem, name)}`, { file, offset: entry.offset, size: entry.size, transform: 'pf8', key })
          continue
        }
        const kind = kindOf(name, 'script')
        if (!kind || kind === 'script' || !rule.kinds.has(kind) || (kind === 'pna' && rule.pna === 'skip')) continue
        if ((rule.include.length && !rule.include.some((re) => re.test(name))) || rule.exclude.some((re) => re.test(name))) continue
        if (entry.size > MAX_ENTRY_BYTES) continue
        if (kind === 'res' || rule.pna === 'raw') { add(`${base}/${name}`, { file, offset: entry.offset, size: entry.size }); continue }
        try {
          handle ||= await open(file, 'r')
          const layout = await readPnaLayout(handle, entry.offset, entry.size)
          { const kind = pnaKind(layout.magic); layout.frames.forEach((f, i) => { if (f.size > 0) add(`${base}/${name}/${i}.${f.fmt || 'bin'}`, { file, offset: f.pos, size: f.size, ...(kind.premultiplied && f.fmt === 'png' ? { unpremultiply: true } : {}) }) }) }
        } catch { /* 这个 PNA 坏了：当没有（展开时已经在报告里记了） */ }
      }
    } finally { await handle?.close().catch(() => {}) }
  }
  if (cfg.format === 'buriko') markFrameSheets(map)
  return { map, files, sig }
}

// BGI 的立绘部件（表情 / 嘴 / 眼：<角色>_<尺寸>_<种类>_<编号>，如 no01_m_e_a01）：眨眼 / 说话的几帧竖着拼在一张图里（真实样本：no01_m 的眼 1330×2550 = 3 × 850，嘴 1330×850 = 1 帧；ai01_m 的 1620×3840 = 3 × 1280、1620×5120 = 4 × 1280）。
// 同一组（<角色>_<尺寸>）里同宽的部件，最矮的高度 = 一帧；比它高 1.5 倍以上而且正好是整数倍的 = 多帧的图，取出来时只留第一帧（hit.crop = 一帧的高度）
function markFrameSheets(map) {
  const groups = new Map()
  for (const hit of map.values()) {
    if (hit.transform !== 'cbg-png' || !hit.w) continue
    const m = /^([a-z0-9]+_[a-z0-9]+)_[a-z]+_[^/]*\.png$/i.exec(hit.rel.replace(/^.*\//, ''))
    if (!m) continue
    const key = m[1].toLowerCase()
    const g = groups.get(key)
    if (g) g.push(hit); else groups.set(key, [hit])
  }
  for (const list of groups.values()) {
    for (const hit of list) {
      const frame = Math.min(...list.filter((o) => Math.abs(o.w - hit.w) <= hit.w * 0.03).map((o) => o.h))   // 宽度差 3% 以内算同一种窗口（no04_m 的眼 1260 宽、嘴 1270 宽）
      if (hit.h >= frame * 1.5 && hit.h % frame === 0) hit.crop = frame
      else if (hit.h >= frame * 1.4) for (const n of [3, 4]) if (hit.h % n === 0 && Math.abs(hit.h / n - frame) <= frame * 0.06) { hit.crop = hit.h / n; break }   // 4650 = 3 × 1550，同组最矮是 1490（no04_l）：差 6% 以内也按 3 / 4 帧算
    }
  }
}

async function buildSilkyVirtual(cfg,arcs,sig){
 const map=new Map(),files=[],lookup=new Map(),version=createHash('sha1').update(SILKY_RESOURCE_VERSION+':'+sig).digest('hex')
 for(const{file,rule}of arcs){if(!rule.kinds.has('res'))continue;const{entries}=await readArcfamIndex(file);if(entries.length>cfg.maxEntries)throw Error('Silky index entry limit')
  for(const e of entries){if(!/\.(akb|ogg|wav|mp3|psb|vsd)$/i.test(e.name)||e.size>256*1024*1024)continue;if((rule.include.length&&!rule.include.some(r=>r.test(e.name)))||rule.exclude.some(r=>r.test(e.name)))continue
   const leaf=safeEntryName(e.name);if(!leaf)continue;const rel=`${cfg.dir}/${resRel(cfg,withoutExt(path.basename(file)),leaf.replace(/\.akb$/i,'.png').replace(/\.vsd$/i,'.mp4').replace(/\.psb$/i,'.emote.psb'))}`,hit={...e,file,rel,version,transform:/\.akb$/i.test(leaf)?'silky-akb':/\.psb$/i.test(leaf)?'silky-emote':/\.vsd$/i.test(leaf)?'silky-vsd':'silky-audio',emote:{...cfg.emote,stencilFallback:cfg.nativeOptions?.emoteComposite==='legacy-stencil'},lookup}
   lookup.set(leaf.toUpperCase(),hit);map.set(rel.toLowerCase(),hit);files.push(rel)
   if(cfg.nativeOptions?.profile && cfg.nativeOptions.profile!=='classic' && /_H[0-9]+\.AKB$/i.test(leaf)){const face=rel.replace(/\.png$/i,'.face.png');map.set(face.toLowerCase(),{...hit,rel:face,transform:'silky-face'});files.push(face)}
   if(/^A_.*\.AKB$/i.test(leaf)){const ui=rel.replace(/\.png$/i,'.ui.png');map.set(ui.toLowerCase(),{...hit,rel:ui,transform:'silky-ui'});files.push(ui)}
  }
 }
 if(cfg.nativeOptions?.profile && cfg.nativeOptions.profile!=='classic'){
  const catalog=await silkyNativeCatalog(cfg,arcs,lookup),rel=cfg.dir+'/res/silky-native-catalog.json',file=arcs[0].file
  map.set(rel.toLowerCase(),{rel,file,offset:0,size:0,version,transform:'unity-native',readNative:async()=>Buffer.from(JSON.stringify(catalog))});files.push(rel)
 }
 return{map,files,sig}
}
async function readSilkyAkb(hit,seen=new Set()){
 const key=hit.file+':'+hit.offset;if(seen.has(key)||seen.size>=16)throw Error('Silky AKB base cycle/depth limit');seen.add(key)
 const f=await open(hit.file,'r');let raw;try{raw=silkyPayload(await readRange(f,hit.offset,hit.size),hit)}finally{await f.close()}
 const info=akbInfo(raw);let base=null;if(info.base){const target=hit.lookup.get(info.base.toUpperCase().replace(/(?:\.[^.]*)?$/,'.AKB'));if(!target)throw Error('Silky AKB base missing: '+info.base);base=await readSilkyAkb(target,seen)}
 return decodeAkb(raw,base)
}

// 当前的虚拟索引（不是 hybrid / 没启用 = null）。.arc 没变就沿用；并发调用共用一次重建
export async function virtualIndex({ mediaDir, config }) {
  const cfg = config?.containers?.format === 'tomoe' ? {...config.containers,drawTables:tomoeDrawTables(config),tomoeDraw:tomoeSceneDraw(config)} : config?.containers?.format === 'ypf' ? {...config.containers,nativeOptions:config.adapterOptions?.['yuris::ystb']||{}} : config?.containers?.format === 'silky' ? {...config.containers,nativeOptions:config.adapterOptions?.['silky::mes']||{}} : config?.containers?.scriptDecoder === 'bgi-native' ? {...config.containers,nativeOptions:config.adapterOptions?.['bgi::bs']||{}} : ['sas5','noncolor','kag','imel','qlie','fvp','ast','softpal','ciel','musica','catsystem2','crowd'].includes(config?.containers?.format) ? {...config.containers,...(['sas5','qlie','fvp','ast','softpal','ciel','musica','catsystem2','crowd'].includes(config.containers.format)?{encoding:config.encoding||'shift_jis'}:{}),nativeOptions:config.adapterOptions?.[['sas5','qlie','fvp','ast','softpal','ciel','musica','catsystem2','crowd'].includes(config.containers.format)?({sas5:'sas5::sec5',qlie:'qlie::scene',fvp:'fvp::hcb',ast:'ast::adv',softpal:'softpal::src',ciel:'ciel::txt',musica:'musica::sc',catsystem2:'catsystem2::cst',crowd:'crowd::sce'}[config.containers.format]):config.containers.format==='imel'?'artemis::ast':config.containers.format==='kag'?'kag::ks':'noncolor::script']||{}} : config?.containers?.format === 'catsystem' ? { ...config.containers, encoding: config.encoding && config.encoding !== 'auto' ? config.encoding : 'utf-8' } : config?.containers?.format === 'exhibit' ? { ...config.containers, encoding: config.encoding || 'shift_jis' } : config?.containers?.scriptDecoder === 'advhd-ws2' ? { ...config.containers, encoding: config.encoding || 'auto' } : config?.containers
  if (!isHybrid(cfg) || !mediaDir) return null
  if(cfg.scriptDecoder==='bgi-native')return classicNativeIndex(mediaDir,cfg)
  if(['sas5','systemc','catsystem','exhibit','noncolor','kag','imel','qlie','fvp','ast','softpal','ciel','musica','catsystem2','crowd'].includes(cfg.format))return classicNativeIndex(mediaDir,cfg)
  if(cfg.format==='unity-native')return unityNativeIndex(mediaDir,cfg)
  const arcs = await listArcs(mediaDir, cfg)
  const sig = arcs.map((a) => a.sig).join('|') + (cfg.format === 'krkr' ? await krkrRefsSig(mediaDir, cfg) : cfg.format === 'imys' ? `|acb:${(await listImysAcb(mediaDir, cfg)).sig}|b:${(await listImysBundles(mediaDir, cfg)).sig}` : '')
  const key = `${mediaDir}|${cfg.dir}|${fingerprint(cfg)}`
  const hit = virtuals.get(key)
  if (hit?.sig === sig) return hit.promise
  const promise = buildVirtual(mediaDir, cfg, arcs, sig)
  virtuals.set(key, { sig, promise })
  promise.catch(() => { if (virtuals.get(key)?.promise === promise) virtuals.delete(key) })
  return promise
}
// 适配器文件索引用：hybrid 下「磁盘上看起来有」的资源路径（相对媒体目录）；cache 键用 sig
export async function virtualFiles({ mediaDir, config }) {
  const v = await virtualIndex({ mediaDir, config }).catch(() => null)
  return v ? { files: v.files, sig: v.sig } : { files: [], sig: '' }
}

// 只问「有没有」：路径（候选几个）里第一个属于虚拟索引的条目，返回它将来落盘的相对路径（不读 .arc 里的内容、不写文件）；没有 = ''。
// 列表阶段的存在性检查（封面 / 语音有没有）用它，不然每检查一张图就得把原图解压出来
export async function virtualHas({ mediaDir, config, rels }) {
  const cfg = config?.containers
  if (!isHybrid(cfg) || !rels?.length) return ''
  const v = await virtualIndex({ mediaDir, config }).catch(() => null)
  if (!v) return ''
  for (const rel of rels) {
    const hit = hitFor(v, rel)
    if (hit) return hit.rel
  }
  return ''
}

// 缩略图用：路径（候选几个）里第一个属于虚拟索引的条目，不落盘——返回 { key（同一份内容同一个 key：.arc 的路径 / 大小 / 修改时间 + 条目位置 + 是否转直通）, read()（取出字节；PNAP 帧已转直通） }；没有 = null
export async function virtualEntry({ mediaDir, config, rels }) {
  const cfg = config?.containers
  if (!isHybrid(cfg) || !rels?.length) return null
  const v = await virtualIndex({ mediaDir, config }).catch(() => null)
  if (!v) return null
  for (const rel of rels) {
    const hit = hitFor(v, rel)
    if (!hit) continue
    const st = await stat(hit.file).catch(() => null)
    if (!st) continue
    const key = createHash('sha1').update(JSON.stringify([hit.file, st.size, Math.round(st.mtimeMs), hit.offset, hit.size, Boolean(hit.unpremultiply), hit.transform || '', hit.crop || 0, hit.crf || 0, hit.cue || '', hit.expr || 0, hit.emote ? JSON.stringify(hit.emote) : '', hit.krkr ? [hit.krkr.id, hit.krkr.mode || '', hit.krkr.layer || '', hit.krkr.member || '', hit.krkr.overlays || ''] : 0, CONTAINER_FORMAT_VERSION, ...(hit.version ? [hit.version] : [])])).digest('hex')
    return {
      key,
      rel: hit.rel,
      size: hit.size,   // 容器里这个条目的原始大小（转格式之前；诊断用）
      read() { return readHit(hit) },
    }
  }
  return null
}

// 把请求到的路径（相对媒体目录，可以有几个候选）里属于虚拟索引的、磁盘上还没有的，从 .arc 里读出来写成文件（先写临时文件再改名；同一个文件并发请求只取一次）。返回取出了几个
export async function materialize({ mediaDir, config, rels }) {
  const cfg = config?.containers
  if (!isHybrid(cfg) || !rels?.length) return 0
  const v = await virtualIndex({ mediaDir, config }).catch(() => null)
  if (!v) return 0
  let n = 0
  for (const rel of rels) {
    const hit = hitFor(v, rel)
    if (!hit) continue
    const target = path.join(mediaDir, ...hit.rel.split('/'))
    try { const have = await stat(target); if (hit.unpremultiply || hit.transform ? have.size > 0 : have.size === hit.size) continue } catch { /* 还没有 */ }   // 转过的（预乘 → 直通）大小和 .arc 里的不一样：只看有没有
    let pending = materializing.get(target)
    if (!pending) {
      pending = (async () => {
        const data = await readHit(hit)   // PNAP 的帧：预乘 → 直通（转不了就原样）；BGI：CompressedBG → PNG、BW → Ogg；KiriKiri：段拼起来 + 解密
        await mkdir(path.dirname(target), { recursive: true })
        const tmp = `${target}.tmp-${process.pid}-${Date.now()}`
        await writeFile(tmp, data)
        await rename(tmp, target)
      })().finally(() => materializing.delete(target))
      materializing.set(target, pending)
    }
    await pending
    n += 1
  }
  return n
}

const inflight = new Map()   // mediaDir|dir → Promise
const lastReport = new Map() // mediaDir → { at, arcs: { 名字: 结果 | { error } } }
export const containerReport = (mediaDir) => lastReport.get(mediaDir) || null
export function invalidateContainers(mediaDir) { invalidateClassicNative(mediaDir); invalidateUnityNative(mediaDir); for (const key of [...inflight.keys()]) if (key.startsWith(`${mediaDir}|`)) inflight.delete(key); for (const key of [...virtuals.keys()]) if (key.startsWith(`${mediaDir}|`)) virtuals.delete(key); lastReport.delete(mediaDir); for (const key of [...imysRuns.keys()]) if (key.startsWith(`${mediaDir}|`)) imysRuns.delete(key); for (const key of [...imysLists.keys()]) if (key.startsWith(`${mediaDir}|`)) imysLists.delete(key); for (const key of [...imysBundleLists.keys()]) if (key.startsWith(`${mediaDir}|`)) imysBundleLists.delete(key) }

// 保证容器已展开（没配置 / 没启用 = 什么都不做）。幂等：容器没变（大小 + mtime + 规则指纹）就跳过；同一个目录并发调用只做一次
export function ensureContainers({ mediaDir, config }) {
  const cfg = config?.containers?.format === 'tomoe' ? {...config.containers,drawTables:tomoeDrawTables(config),tomoeDraw:tomoeSceneDraw(config)} : config?.containers?.format === 'ypf' ? {...config.containers,nativeOptions:config.adapterOptions?.['yuris::ystb']||{}} : config?.containers?.format === 'silky' ? {...config.containers,nativeOptions:config.adapterOptions?.['silky::mes']||{}} : config?.containers?.scriptDecoder === 'bgi-native' ? {...config.containers,nativeOptions:config.adapterOptions?.['bgi::bs']||{}} : ['sas5','noncolor','kag','imel','qlie','fvp','ast','softpal','ciel','musica','catsystem2','crowd'].includes(config?.containers?.format) ? {...config.containers,...(['sas5','qlie','fvp','ast','softpal','ciel','musica','catsystem2','crowd'].includes(config.containers.format)?{encoding:config.encoding||'shift_jis'}:{}),nativeOptions:config.adapterOptions?.[['sas5','qlie','fvp','ast','softpal','ciel','musica','catsystem2','crowd'].includes(config.containers.format)?({sas5:'sas5::sec5',qlie:'qlie::scene',fvp:'fvp::hcb',ast:'ast::adv',softpal:'softpal::src',ciel:'ciel::txt',musica:'musica::sc',catsystem2:'catsystem2::cst',crowd:'crowd::sce'}[config.containers.format]):config.containers.format==='imel'?'artemis::ast':config.containers.format==='kag'?'kag::ks':'noncolor::script']||{}} : config?.containers?.format === 'catsystem' ? { ...config.containers, encoding: config.encoding && config.encoding !== 'auto' ? config.encoding : 'utf-8' } : config?.containers?.format === 'exhibit' ? { ...config.containers, encoding: config.encoding || 'shift_jis' } : config?.containers?.scriptDecoder === 'advhd-ws2' ? { ...config.containers, encoding: config.encoding || 'auto' } : config?.containers
  if (!cfg?.enabled || !mediaDir) return Promise.resolve(null)
  const key = `${mediaDir}|${cfg.dir}|${fingerprint(cfg)}`
  let promise = inflight.get(key)
  if (!promise) {
    // 单飞：同一个目录 + 同一份规则同时只做一次；做完就清掉（下一次请求按 stamp 再检查——只是读一个小文件 + stat 每个容器，便宜；容器 / 规则变了就会重新展开）
    promise = run(mediaDir, cfg).finally(() => { if (inflight.get(key) === promise) inflight.delete(key) })
    inflight.set(key, promise)
  }
  return promise
}

// ---------- Imys：content/bundles/scenarios/<类别>/<id>.jp.encrypted（AES + UnityFS + TextAsset）→ script/<类别>/<id>.imys ----------
// 一个 bundle = 一份剧本（几 KB），6000 多个；不按「容器」展开，而是按 scan 目录整个扫一遍：目录的 文件名 + 大小 + mtime 没变就跳过。资源（背景 / 立绘 bundle、CRI 声音）格式还没解，没有虚拟条目。
async function runImys(mediaDir, cfg) {
  const outRoot = path.join(mediaDir, ...cfg.dir.split('/'))
  const stampFile = path.join(outRoot, '.stamp.json')
  const report = { at: Date.now(), arcs: {} }
  const files = []
  const walk = async (dir, rel, depth) => {
    let items = []
    try { items = await readdir(dir, { withFileTypes: true }) } catch { return }
    for (const item of items.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (item.isDirectory()) { if (depth < 3) await walk(path.join(dir, item.name), rel ? `${rel}/${item.name}` : item.name, depth + 1) } else if (/\.encrypted$/i.test(item.name) && !/^default_chars/i.test(item.name)) files.push({ file: path.join(dir, item.name), category: rel || 'scenarios', name: item.name.replace(/\.jp\.encrypted$|\.encrypted$/i, '') })
    }
  }
  for (const scanDir of cfg.scan) await walk(path.join(mediaDir, ...(scanDir && scanDir !== '.' ? scanDir.split('/') : [])), '', 0)
  const hash = createHash('sha1').update(fingerprint(cfg))
  for (const f of files) { try { const info = await stat(f.file); hash.update(`${f.category}/${f.name}:${info.size}:${Math.floor(info.mtimeMs)}|`) } catch { /* 消失了 */ } }
  const sig = hash.digest('hex')
  let stamp = null
  try { stamp = JSON.parse(await readFile(stampFile, 'utf8')) } catch { /* 第一次 */ }
  if (stamp?.sig === sig && stamp.version === CONTAINER_FORMAT_VERSION) { report.arcs.scenarios = { ...stamp.result, cached: true }; lastReport.set(mediaDir, report); return report }
  const result = { entries: files.length, scripts: 0, res: 0, pna: 0, pnaFrames: 0, skipped: 0, excluded: 0, bad: [], truncatedScripts: 0 }
  const tmp = path.join(outRoot, `.tmp-${process.pid}-${Date.now()}`)
  const budget = { bytes: 0, limit: cfg.maxTotalMB * 1024 * 1024 }
  try {
    const todo = files.slice(0, cfg.maxEntries)
    let cursor = 0
    const expandOne = async (f) => {   // 读文件并发（NAS 上逐个读很慢），解密 / 解包是 CPU 活、同步做
      try {
        const asset = readTextAssets(imysDecrypt(await readFile(f.file)))[0]
        if (!asset || !asset.text) { result.skipped += 1; return }
        const name = safeEntryName(f.name)
        if (!name) { result.bad.push(f.name.slice(0, 60)); return }
        const text = JSON.stringify({ format: 'imys-adv/1', category: f.category, name: f.name, text: asset.text })
        budget.bytes += text.length
        if (budget.bytes > budget.limit) throw new Error(`展开的总大小超过上限 ${cfg.maxTotalMB} MB（config.containers.maxTotalMB）`)
        const target = path.join(tmp, 'script', f.category, `${name}.${cfg.scriptExt || 'imys'}`)
        await mkdir(path.dirname(target), { recursive: true })
        await writeFile(target, text)
        result.scripts += 1
      } catch (error) { if (/超过上限/.test(error.message)) throw error; result.bad.push(`${f.category}/${f.name}（${String(error.message).slice(0, 80)}）`) }
    }
    const startedAt = Date.now()
    await Promise.all(Array.from({ length: 16 }, async () => { for (;;) { const f = todo[cursor++]; if (!f) return; await expandOne(f) } }))
    console.log(`[gal] Imys 剧本展开：${result.scripts} 份（${todo.length} 个 bundle），${Date.now() - startedAt} ms`)
    await archiveContainerPath(path.join(outRoot, 'script'))
    try { await stat(path.join(tmp, 'script')); await mkdir(outRoot, { recursive: true }); await rename(path.join(tmp, 'script'), path.join(outRoot, 'script')) } catch { /* 一个都没有 */ }
    await mkdir(outRoot, { recursive: true })
    await writeFile(stampFile, JSON.stringify({ version: CONTAINER_FORMAT_VERSION, sig, result }))
    report.arcs.scenarios = result
  } catch (error) { report.arcs.scenarios = { error: String(error.message || error).slice(0, 300) } } finally { await archiveContainerPath(tmp).catch(() => {}) }
  lastReport.set(mediaDir, report)
  return report
}

async function run(mediaDir, cfg) {
  if(cfg.scriptDecoder==='bgi-native'){try{const report=await expandClassicNative(mediaDir,cfg);lastReport.set(mediaDir,report);return report}catch(error){const report={at:Date.now(),arcs:{native:{error:String(error.message||error)}}};lastReport.set(mediaDir,report);return report}}
  if(['sas5','noncolor','kag','imel','qlie','fvp','ast','softpal','ciel','musica','catsystem2','crowd'].includes(cfg.format)){try{const report=await expandClassicNative(mediaDir,cfg);lastReport.set(mediaDir,report);return report}catch(error){const report={at:Date.now(),arcs:{native:{error:String(error.message||error)}}};lastReport.set(mediaDir,report);return report}}
  if(['sas5','systemc','catsystem','exhibit','noncolor','kag','imel','qlie','fvp','ast','softpal','ciel','musica','catsystem2','crowd'].includes(cfg.format))return expandClassicNative(mediaDir,cfg)
  if(cfg.format==='unity-native')return expandUnityNative(mediaDir,cfg)
  if (cfg.format === 'age') {
    try { const report = await expandAgeScripts(mediaDir, cfg); lastReport.set(mediaDir, report); return report }
    catch (error) {
      const message = String(error.message || error)
      const report = { at: Date.now(), ...(error.ageReport || {}), error: message, arcs: { ...(error.ageReport?.arcs || {}), 'SYS4INI.BIN': { error: message } } }
      lastReport.set(mediaDir, report); return report
    }
  }
  if (cfg.format === 'imys') {   // 6000 多个 bundle：每次请求都 stat 一遍太慢，20 秒内复用上一次的结果（目录 / 规则变了 invalidateContainers 会清）
    const key = `${mediaDir}|${cfg.dir}|${fingerprint(cfg)}`
    const hit = imysRuns.get(key)
    if (hit && Date.now() - hit.at < IMYS_LIST_TTL_MS) return { ...hit.report, arcs: { scenarios: { ...hit.report.arcs.scenarios, cached: true } } }
    const report = await runImys(mediaDir, cfg)
    imysRuns.set(key, { at: Date.now(), report })
    return report
  }
  if (cfg.scriptDecoder === 'advhd-ws2') cfg = { ...cfg, ws2Encoding: await advhdGameEncoding(mediaDir, cfg) }
  const rules = compileRules(cfg)
  const outRoot = path.join(mediaDir, ...cfg.dir.split('/'))
  const stampFile = path.join(outRoot, '.stamp.json')
  let stamp = { version: CONTAINER_FORMAT_VERSION, arcs: {} }
  try { const saved = JSON.parse(await readFile(stampFile, 'utf8')); if (saved?.version === CONTAINER_FORMAT_VERSION && saved.arcs) stamp = saved } catch { /* 第一次 */ }
  const fp = fingerprint(cfg)
  const report = { at: Date.now(), arcs: {} }
  const budget = { bytes: 0, limit: cfg.maxTotalMB * 1024 * 1024 }
  const reaaniOwners = new Set()
  let reaaniSources = ''
  for (const scanDir of cfg.scan) {
    const dir = path.join(mediaDir, ...(scanDir && scanDir !== '.' ? scanDir.split('/') : []))
    let names = []
    try { names = (await readdir(dir)).sort(); if ((cfg._nativeArtemis || cfg._reaani2) && cfg.format === 'pf8') names.reverse() } catch { continue }
    for (const arcName of names) {
      if (!arcRegex(cfg).test(arcName)) continue
      const rule = rules.find((r) => r.re.test(arcName))
      if (!rule) continue
      const key = `${scanDir}/${arcName}`
      if (rule.skip) { report.arcs[key] = { skipped: 'rule' }; continue }
      const file = path.join(dir, arcName)
      let info
      try { info = await stat(file) } catch { continue }
      if (!info.isFile()) continue
      let sig = `${info.size}:${Math.floor(info.mtimeMs)}:${fp}`
      let arcCfg = cfg
      if ((cfg._nativeArtemis || cfg._reaani2) && cfg.format === 'pf8') {
        // Match the virtual resource index: complete numbered volumes override the short base package.
        // Recompute ownership even for cached archives; lower-priority copies
        // must not appear as duplicate, partly translated scenes.
        const allowed = new Set()
        try {
          const index = await readPf8Index(file)
          for (const entry of index.entries) {
            const name = safeEntryName(entry.name)?.toLowerCase()
            if (!name?.endsWith('.ast')) continue
            if (!rule.kinds.has('script') || (rule.include.length && !rule.include.some(re => re.test(name))) || rule.exclude.some(re => re.test(name))) continue
            if (!reaaniOwners.has(name)) allowed.add(name)
            reaaniOwners.add(name)
          }
        } catch (error) { report.arcs[key] = { error: error.message }; continue }
        reaaniSources += key + ':' + sig + ';'
        sig += ':' + createHash('sha1').update(reaaniSources).digest('hex').slice(0, 16)
        arcCfg = { ...cfg, reaaniScriptNames: allowed }
      }
      if(cfg.format==='sakana')sig+='|'+await sakanaStorageSig(file)
      if (cfg.format === 'tomoe' && /^arc04\.dat$/i.test(arcName)) {
        const index = (await readdir(dir)).find(name => /^arc01\.dat$/i.test(name))
        if (index) { const metadata = await stat(path.join(dir, index)); sig += `:${metadata.size}:${metadata.mtimeMs}` }
      }
      if (stamp.arcs[key]?.sig === sig) { report.arcs[key] = { ...stamp.arcs[key].result, cached: true }; continue }
      const stem = cfg.format === 'pf8' ? pf8Stem(arcName) : withoutExt(arcName)
      const tmp = path.join(outRoot, `.tmp-${process.pid}-${Date.now()}`)
      try {
        const result = await (NATIVE_FORMATS.includes(cfg.format) ? expandNative({file,arcName,rule,cfg,outRoot:tmp,budget}) : cfg.format === 'sakana' ? expandSakana({file,cfg,outRoot:tmp,budget}) : cfg.format === 'krkr' ? expandKrkr({ file, arcName, rule, cfg, outRoot: tmp, budget }) : cfg.format === 'dsm' ? expandDsm({ file, arcName, rule, cfg, outRoot: tmp, budget }) : cfg.format === 'mhp' ? expandMhp({ file, arcName, rule, cfg, outRoot: tmp, budget }) : cfg.format === 'tomoe' ? expandTomoe({ file, arcName, rule, cfg, outRoot: tmp, budget }) : cfg.format === 'arcdrama' ? expandArcdrama({ file, arcName, rule, cfg, outRoot: tmp, budget }) : expandArc({ file, arcName, rule, cfg: arcCfg, outRoot: tmp, budget }))
        // 先展开到临时目录，再整体换掉这个容器的两个子目录（中途失败不会留下半截内容）
        for (const part of ['script', 'res', 'refs']) {
          const from = path.join(tmp, part, stem)
          const to = path.join(outRoot, part, stem)
          await archiveContainerPath(to)
          try { await stat(from) } catch { continue }
          await mkdir(path.dirname(to), { recursive: true })
          await rename(from, to)
        }
        stamp.arcs[key] = { sig, result }
        report.arcs[key] = result
        await mkdir(outRoot, { recursive: true })
        await writeFile(stampFile, JSON.stringify(stamp))
      } catch (error) {
        report.arcs[key] = { error: String(error.message || error).slice(0, 300) }
      } finally { await archiveContainerPath(tmp).catch(() => {}) }
    }
  }
  lastReport.set(mediaDir, report)
  return report
}
