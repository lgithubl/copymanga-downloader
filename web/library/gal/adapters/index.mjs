import {musicaScAdapter} from './musica-sc.mjs'
import {catsystem2CstAdapter} from './catsystem2-cst.mjs'
import {sas5Sec5Adapter} from './sas5-sec5.mjs'
import {nekopackTextAdapter} from './nekopack-text.mjs'
import {cielTxtAdapter} from './ciel-txt.mjs'
import { crowdSceAdapter } from './crowd-sce.mjs'
import {softpalSrcAdapter} from './softpal-src.mjs'
import {qlieSceneAdapter} from './qlie-scene.mjs'
import {fvpHcbAdapter} from './fvp-hcb.mjs'
import {astAdvAdapter} from './ast-adv.mjs'
import {noncolorScriptAdapter} from './noncolor-script.mjs'
import {kagKsAdapter} from './kag-ks.mjs'
import {catsystemCstxAdapter} from './catsystem-cstx.mjs'
import {exhibitRldAdapter} from './exhibit-rld.mjs'
import {systemcActAdapter} from './systemc-act.mjs'
import {wadvTableAdapter} from './wadv-table.mjs'
import{nekosdkAdapter}from'./nekosdk-advscript2.mjs'
import{yurisAdapter}from'./yuris-ystb.mjs'
import{bishopAdapter}from'./bishop-bsx.mjs'
import{resisterScriptAdapter}from'./resister-script.mjs'
import{kaijuScriptAdapter}from'./kaiju-script.mjs'
import{unitySpineGalleryAdapter}from'./unity-spine-gallery.mjs'
import{catpawScriptAdapter}from'./catpaw-script.mjs'
import{orcxScriptAdapter}from'./orcx-script.mjs'
import {rexexEventAdapter}from'./rexex-event.mjs'
import {djibrilJsonAdapter} from './djibril-json.mjs'
import {cellTalkNativeAdapter} from './celltalk-native.mjs'
import{meshiagirlJsonAdapter}from'./meshiagirl-json.mjs'
import {naninovelScriptAdapter} from './naninovel-script.mjs'
import {unityUtageAdapter} from './unity-utage.mjs'
import {rpgmakerUniteAdapter} from './rpgmaker-unite.mjs'
import{silkyMesAdapter}from './silky-mes.mjs'
import{edoIkunyuAdapter}from './edo-ikunyu.mjs'
import{sakanaKsAdapter}from './sakana-ks.mjs'
import { edoLuaAdapter } from './edo-lua.mjs'
import { ageSys4Adapter } from './age-sys4.mjs'
// 适配器注册表。新增原始格式：写一个 { id, label, sniff(text), explainSniff?(text, options) → string（可选：sniff 没认时一句话说明原因）, parse(text, ctx, meta) → { steps, stats }（meta = { rel, stem }：这份脚本的路径和文件名） }，在这里登记即可。
// 需要查别的文件才能解析的格式（别名表、图片目录…）再实现 contextFiles / contextDirs / prepare，见 ../context.mjs。
import { advhdWs2Adapter } from './advhd-ws2.mjs'
import { artwhirlJsonAdapter } from './artwhirl-json.mjs'
import { arcfamScreAdapter } from './arcfam-scre.mjs'
import { krkrScnAdapter } from './krkr-scn.mjs'
import { artemisAstAdapter } from './artemis-ast.mjs'
import { bgiBsAdapter } from './bgi-bs.mjs'
import { rscriptGscAdapter } from './rscript-gsc.mjs'
import { unityDsmAdapter } from './unity-dsm.mjs'
import { mahotanJsonAdapter } from './mahotan-json.mjs'
import { arcrecordDialogAdapter } from './arcrecord-dialog.mjs'
import { tomoeArc04Adapter } from './tomoe-arc04.mjs'
import { imysAdvAdapter } from './imys-adv.mjs'
import { bokusenJsonAdapter } from './bokusen-json.mjs'
import { girlsCreationTagAdapter } from './girlscreation-tag.mjs'
import { grenzeXmlAdapter } from './grenze-xml.mjs'
import { misttrainJsonAdapter } from './misttrain-json.mjs'
import { otogiJsonAdapter } from './otogi-json.mjs'
import { renpyLegecloAdapter } from './renpy-legeclo.mjs'
import { renpyMinashigoAdapter } from './renpy-minashigo.mjs'
import { renpyMonmusuAdapter } from './renpy-monmusu.mjs'
import { tenkeiprdxJsonAdapter } from './tenkeiprdx-json.mjs'
import { tyranoKsAdapter } from './tyrano-ks.mjs'
import { utageBookAdapter } from './utage-book.mjs'
import { uviewerCsvAdapter } from './uviewer-csv.mjs'
import { pacScriptAdapter } from './pac-script.mjs'
import { rpgMakerJsonAdapter } from './rpgmaker-json.mjs'

const adapters = new Map()
export function registerGalAdapter(adapter) {
  if (!adapter?.id || typeof adapter.parse !== 'function') throw new Error('gal adapter needs id and parse()')
  // Catalog matching is a browse capability, not an engine-specific parser feature.
  adapters.set(adapter.id, typeof adapter.catalog === 'function' ? { ...adapter, catalogViews: true } : adapter)
}
registerGalAdapter(sas5Sec5Adapter)
registerGalAdapter(nekopackTextAdapter)
registerGalAdapter(nekosdkAdapter)
registerGalAdapter(yurisAdapter)
registerGalAdapter(bishopAdapter)
registerGalAdapter(resisterScriptAdapter)
registerGalAdapter(kaijuScriptAdapter)
registerGalAdapter(unitySpineGalleryAdapter)
registerGalAdapter(catpawScriptAdapter)
registerGalAdapter(orcxScriptAdapter)
registerGalAdapter(rexexEventAdapter)
registerGalAdapter(djibrilJsonAdapter)
registerGalAdapter(meshiagirlJsonAdapter)
registerGalAdapter(cellTalkNativeAdapter)
registerGalAdapter(naninovelScriptAdapter)
registerGalAdapter(unityUtageAdapter)
registerGalAdapter(rpgmakerUniteAdapter)
registerGalAdapter(uviewerCsvAdapter)
registerGalAdapter(pacScriptAdapter)
registerGalAdapter(edoLuaAdapter)
registerGalAdapter(silkyMesAdapter)
registerGalAdapter(edoIkunyuAdapter)
registerGalAdapter(ageSys4Adapter)
registerGalAdapter(noncolorScriptAdapter)
registerGalAdapter(kagKsAdapter)
registerGalAdapter(musicaScAdapter)
registerGalAdapter(catsystem2CstAdapter)
registerGalAdapter(catsystemCstxAdapter)
registerGalAdapter(exhibitRldAdapter)
registerGalAdapter(systemcActAdapter)
registerGalAdapter(wadvTableAdapter)
registerGalAdapter(sakanaKsAdapter)
registerGalAdapter(rpgMakerJsonAdapter)
registerGalAdapter(renpyLegecloAdapter)     // 先于 monmusu：它的 sniff 要求 label H_xxx + $ enable_skip() / play voice，monmusu 的 label 是 h<数字>
registerGalAdapter(renpyMinashigoAdapter)   // 先于 monmusu：它的 sniff 要求独有写法（$ name= / xyz "…"），monmusu 的脚本不会被它认走
registerGalAdapter(renpyMonmusuAdapter)
registerGalAdapter(tenkeiprdxJsonAdapter)
registerGalAdapter(misttrainJsonAdapter)     // [null,[<场景 id>,[行…]]] 位置数组，独有写法
registerGalAdapter(artwhirlJsonAdapter)       // {"bgms":[…],…,"chara_keys":…} 并行数组 JSON，独有写法
registerGalAdapter(bokusenJsonAdapter)        // {"data":{"code":{…images/sounds/articles/tags/commands…}}} 编译脚本表，独有写法（只认开头，不读全文）
registerGalAdapter(tyranoKsAdapter)           // TyranoScript .ks（*start + [chara_new] / [call … tyrano.ks]），独有写法；先于 girlscreation 登记
registerGalAdapter(girlsCreationTagAdapter)   // 标签式脚本（<NAME_PLATE> / <PAUSE>），独有写法，不会和别的格式抢
registerGalAdapter(grenzeXmlAdapter)          // <easy_dialog-N id= next_id= …/> 行，独有写法，不会和别的格式抢
registerGalAdapter(utageBookAdapter)          // Utage 工作簿 JSON（importGridList + Command/Arg1 表头），独有写法
registerGalAdapter(krkrScnAdapter)           // KiriKiri Z（krkr::scn）：containers 解密 scn.xp3 里的 PSB 剧本、压成 {"format":"krkr-scn/1"…}
registerGalAdapter(arcfamScreAdapter)         // 自有 arc / eomaia（arcfam::scre）：containers 从 script.arc 解出来的 {"format":"arcfam-scre/1"…} 事件流
registerGalAdapter(artemisAstAdapter)         // Artemis（artemis::ast）：containers 从 pf8 解密展开的 .ast（Lua 表）脚本
registerGalAdapter(rscriptGscAdapter)         // Liar-soft codeX RScript（rscript::gsc）：containers 从 scr.xfl 解出来 + 执行过的 {"format":"rscript-gsc/1"…} 事件流
registerGalAdapter(unityDsmAdapter)           // Unity GameMaterial（unity::dsm）：containers 解密 data.dsm、按章节切好的 KAG 风格脚本（;//@dsm 头），独有写法
registerGalAdapter(mahotanJsonAdapter)        // MahotanArchive（mahotan::json）：containers 从 .mhp 展开的 data/scripts/**.json（{"sceneId":… / {"id":…,"version":…,"frames":…），独有写法
registerGalAdapter(arcrecordDialogAdapter)    // ArcRecord_D（arcrecord::dialog）：containers 从 StaticData/Dialog.txt 切出来的 {"format":"arcrecord-dialog/1"…}，独有写法
registerGalAdapter(imysAdvAdapter)           // Imys（imys::adv）：containers 从 .encrypted bundle 里解出来的 {"format":"imys-adv/1"…} 纯文本剧本
registerGalAdapter(tomoeArc04Adapter)         // 友恵の探偵物語（tomoe::arc04）：containers 从 Arc04.dat 切出来的 {"format":"tomoe-arc04/1"…} 事件流，独有写法
registerGalAdapter(bgiBsAdapter)              // BGI / Ethornell（bgi::bs）：containers 从 BURIKO ARC20 解出来的 {"format":"bgi-bs/1"…} 事件流，独有写法
registerGalAdapter(advhdWs2Adapter)           // WillPlus AdvHD（advhd::ws2）：containers 从 .arc 解出来的 {"format":"advhd-ws2/1"…} 指令流，独有写法
registerGalAdapter(otogiJsonAdapter)          // Otogi Frontier R：{"Id":N,"Title":…,"MSceneDetails":[ / {"Id":N,"Description":…,"MAdultDetails":[（无扩展名的 JSON），独有写法

export const galAdapterIds = () => [...adapters.keys()]
export function galAdapter(id) {
  const adapter = adapters.get(id)
  if (!adapter) throw new Error(`未知的 Gal 脚本适配器：${id}`)
  return adapter
}
// 适配器可选的钩子 explainSniff(text, options) → string：sniff 返回 false 时，用一句话说明「为什么不认」（比如「头 8KB 内没有 "data":{"code":…」）；
// 给列表页的 unrecognized-scripts 诊断用。没实现 = 通用的「没有匹配 sniff」；实现抛错 / 返回非字符串也退回通用说明。返回 [{ id, reason }]（只含 allowed 里的、sniff 确实没认的适配器）
export const DEFAULT_SNIFF_REASON = '没有匹配 sniff'
export function explainSniffGalAdapters(text, allowed = null, adapterOptions = null) {
  const out = []
  for (const adapter of adapters.values()) {
    if (allowed && !allowed.includes(adapter.id)) continue
    let sniffed = false
    try { sniffed = Boolean(adapter.sniff?.(text, adapterOptions?.[adapter.id])) } catch { sniffed = false }
    if (sniffed) continue
    let reason = ''
    try { reason = typeof adapter.explainSniff === 'function' ? adapter.explainSniff(text, adapterOptions?.[adapter.id]) : '' } catch { reason = '' }
    out.push({ id: adapter.id, reason: typeof reason === 'string' && reason.trim() ? reason.trim() : DEFAULT_SNIFF_REASON })
  }
  return out
}
// 给一段文本找适配器：返回第一个认得它的适配器 id，没有就返回 ''
// adapterOptions（可选）：config.adapterOptions，嗅探规则可配的适配器按自己的 id 取参数（sniff(text, options)）
export function sniffGalAdapter(text, allowed = null, adapterOptions = null) {
  for (const adapter of adapters.values()) {
    if (allowed && !allowed.includes(adapter.id)) continue
    if (adapter.sniff?.(text, adapterOptions?.[adapter.id])) return adapter.id
  }
  return ''
}

registerGalAdapter(cielTxtAdapter)
registerGalAdapter(crowdSceAdapter)
registerGalAdapter(softpalSrcAdapter)
registerGalAdapter(qlieSceneAdapter)
registerGalAdapter(fvpHcbAdapter)
registerGalAdapter(astAdvAdapter)
