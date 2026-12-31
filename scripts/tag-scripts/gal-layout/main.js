import { findPackedRpg } from './evb.mjs?v=2.64.0'
// Gal 布局配置脚本（所有 Gal 游戏合一）：探测目录的实际结构，把条目 config 里的参数调到「真的能读到」，再挑封面、数脚本。
// 引擎和这个脚本之间只通过条目的 config 交互（字段见 web/library/gal/config.mjs）；引擎缺的字段用默认（标准结构 = UViewer 资源包的布局），
// 这里写「实际探测到的 / 表里的规则配置（适配器参数全表、classify / resourceResolve / limits …）/ 你覆盖的」字段。和别的 tag 脚本一样：改了就上传新版本（manifest.version 加一）重跑，不用改镜像。
//
// 架构原则：系统层和适配器都很简单——只读 config、按 config 匹配；每个游戏那些「脏」的知识（路径 / 正则 / 命名规则 / 猜的映射）全部在这个脚本的数据表里，由脚本写进条目 config。
//   哪里不对：改这个脚本（管理员跑的、可信）的表，上传新版本重跑；不用重建镜像。表里所有列表都是数组。
//
// 结构（从上到下）：
//   0. ADAPTER_RULES —— 每个适配器的完整参数表（抄自适配器的 DEFAULT_OPTIONS，字面量数据）+ RULE_DEVIATIONS（有意和适配器默认值不一致的键，现在为空）。漂移守卫：scripts/dev/gal-layout-rules-selftest.mjs。
//   1. LAYOUTS ——「游戏 id → 目录配置」的数据表（只有这一块是每个游戏固定的知识：目录在哪、脚本根 / 资源根是什么、适配器参数模板、分组 / 合并 / 缩略图规则…）。
//      发现某个游戏的目录配置不对：改这张表（或者在选项 layouts 里按 id 覆盖某几个字段），上传新版本、重跑；不用改探测代码，更不用重建镜像。
//      每个游戏除了目录配置，还写它的规则配置：ruleTables（写哪些适配器的全表）/ ruleOverrides（只对这个游戏改的子键）/ engine（classify / resourceResolve / indexSkip / limits / player）；每个游戏块的注释写明哪些是真实数据验证过的、哪些是猜的；pending = 等真实数据的占位（只是文档，不写进 config）。
//      表里所有「列表」都是数组（哪怕现在只有一个元素），以后加候选不用改格式；别名（aster / jaxin / maid / aku / fruits / girlscreation282 → girlscreation，deepone → uviewer）用 extends，不拷贝。
//   2. 布局引擎 —— 路径模式（* 通配 / 正则段）展开、按表里的候选位置直接 stat（命中就不搜索），都没命中才退回广度优先搜索；表项写坏了不会崩，记日志、退回内置的。
//   3. generateTags —— 分发（config.game.id）、覆盖、写 config，以及「这次运行的改动情况」（和条目现有 config 逐字段对比）。
//   4. 各游戏的探测函数 —— 只做依赖数据的事：数脚本、挑封面、从真实文件里认头像模板 / 菜单按钮图、生成分类节点、抽样判断。
//
// 分发：
//   config.game.id 已经填了（导入时写的）  → 只走那个游戏的探测（id 见 LAYOUTS）。认不出结构：uviewer / deepone 退回通用配置，别的跳过；不认识的 id 跳过
//                                           引擎家族：表里没有这个 id、但 LAYOUTS 有一项声明了 family 前缀（advhd:: → LAYOUTS.advhd）且 id 以它开头（advhd::lpsl）→ 按家族项处理，新游戏不用在表里加一条
//   没填 game.id                          → 按 LAYOUTS 里的 autoOrder 顺序探测（legeclo → monmusu → angelic → girlscreation → tenkeiprdx → misttrain → minashigo → minashigo_r → artwhirl → kamihime → bokusen → grenze → tsk → otogi → uviewer），
//                                           谁认出来谁认领（把 game.id 写回 config）；都认不出 → 通用配置，不认领。声明了 game.id 就不看 markers（标记 / 门槛）
// 各游戏怎么找目录（解析顺序）：
//   ① 表里的 bases 候选（相对条目目录，可带 * 通配 / 正则段；只 stat，不遍历）依次试，anchors 全在、siblings 至少一个在 = 命中 → 日志「已知布局命中：…」
//   ② 都没命中：在条目目录下广度优先搜索（深度 searchDepth，同样的 anchors / siblings 判据）→ 日志「已知布局没命中，改用搜索：…」（重新打包 / 多套了一层的目录照样认）
// 选项：
//   dryRun          只探测和打日志，不写任何东西（日志里「【dryRun】将要产生的改动」是这次会产生的改动）
//   replace         true = 整体替换 config（默认 false = 合并：只改写了的字段，别的保留）
//   coverScanLimit  挑封面最多看几个脚本（uviewer / 通用，默认 40）
//   countCap        数脚本数的上限（默认 200000）
//   rawIgnore       正则字符串列表：播放器里「N 条指令暂未渲染」跳过匹配的指令（匹配指令名和「指令名,参数…」，不分大小写；匹配 = 我允许了）。
//                   写进每个被认领媒体的 config.rawIgnore；某个媒体要单独的，在 overrides 里写 config: { rawIgnore: [...] }（覆盖这里的全局值）
//   overrides       [{ path, config?, cover?, title? }]：按媒体目录的真实路径给个别媒体单独覆盖。
//                   path 是通配（* 匹配任意字符，包括 /）或 /正则/；按顺序全部命中的依次叠上去（后面的覆盖前面的）。
//                   config 是要覆盖的字段（和探测结果合并，顶层字段整个替换）；cover 是封面路径（相对资源根；~/ 开头 = 相对媒体目录）。
//   layouts         { <game id>: { <LAYOUTS 里的字段>: … } }：不改脚本就覆盖表里某个游戏的某几个字段（整个字段替换）；写坏了的忽略、记日志、用内置的
//   layouts 与规则表的关系：layouts.<id> 里写的字段整个替换表里同名字段（ruleOverrides / engine / ruleTables 也一样）；只想改某个适配器的某个子键 → layouts.<id>.ruleOverrides = { '<适配器 id>': { 子键: … } }（深度合并在 ADAPTER_RULES 之上）。
//                   overrides[].config 是写完之后的顶层字段替换（写 adapterOptions 会替换整张，含规则表）。合并顺序：ADAPTER_RULES < ruleOverrides < 探测函数写的值（root / aliasFiles / imageDirs …永远赢）。
// 返回的日志里有「本次改动：…」一段：这次运行和条目现有 config 的逐字段对比（新增 / 修改 / 删除 / 未变 / 保留，数组列出增删的项；adapterOptions 按适配器 id 汇总：「+ adapterOptions['bokusen-json']（新增）：10 个键」/「~ …（修改）：2 个键变了：bgm、animation」，不倾倒整张表）；结构化版本在 details.changes。
// 状态 tag：Gal配置: aku / fruits / maid / jaxin / aster / deepone / grenze / tsk / otogi / advhd / bgi / artemis / arcfam / krkr / rscript / unity / mahotan / arcrecord / tomoe / kamihime / bokusen / uviewer / legeclo / monmusu / girlscreation / tenkeiprdx / misttrain / minashigo / 通用 / 自定义    Gal配置version: <脚本版本>    Gal游戏: <game.id>

import { open, readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'

const ADAPTER_OPTIONS_BYTES = 16384   // 引擎 config.mjs 的 ADAPTER_OPTIONS_MAX.perAdapter
const TAG_GROUPS = ['Gal配置', 'Gal配置version', 'Gal游戏']
const SAFE_SEGMENT = /^[^/\\\0]+$/

// ======================================================================
// ADAPTER_RULES：每个适配器的「完整参数表」（规则表）。适配器只读 config.adapterOptions[<适配器 id>]、按配置匹配；
// 所有脏知识（路径模板 / 正则 / 命名规则 / 槽位号 / 猜的摆放）都是这里的数据，写进条目 config 后管理员改这里（或 layouts 选项）、上传新版本、重跑就生效——不用重建镜像。
//   · 内容 = 创作时从各适配器的 DEFAULT_OPTIONS 原样抄来的（main.js 只加载自己、不能 import 适配器）。适配器按子键在自己的默认值上合并，所以写满整张表和不写行为完全一致；
//     想改某一项：改下面这张表（所有用这个适配器的游戏都变），或者只改某个游戏：在它的 LAYOUTS 项里写 ruleOverrides（深度合并在这张表之上，见下）。
//   · 和适配器默认值是否一致由 scripts/dev/gal-layout-rules-selftest.mjs 守着（漂移守卫）：适配器改了默认值而这里没跟上，测试会红；有意不一致的写进 RULE_DEVIATIONS（路径列表）。
//   · 合并顺序（后者覆盖前者，对象逐键递归、数组整个替换）：ADAPTER_RULES[适配器] < 游戏的 ruleOverrides[适配器] < 探测函数写的值（root / aliasFiles / imageDirs …，真实目录里认出来的永远赢）。
//   · 每个适配器的表 ≤ 16 KB（引擎的上限，超了整张被丢掉），合计 ≤ 64 KB；测试里有断言。字段含义见各适配器文件头部 / web/library/gal/README.md 的适配器选项章节。
//   · 只能写数据：数组 / 对象 / 字符串（正则写成源码字符串）/ 数字 / 布尔 / null。
// ======================================================================
export const ADAPTER_RULES = {
  "sas5::sec5": {"dir":"arc","mainScript":"","maxCommands":200000,"maxBranches":64,"maxWait":3,"fade":0.25},
  "ciel::txt": {"dir":"arc","stage":[1024,768],"encoding":"shift_jis","indexKeys":["FaultSA","while"],"sharedResources":{},"maxCommands":150000,"maxBranches":128,"animationFps":60,"maxWait":3,"initialVariables":{},"animation":true},
  "crowd::sce": {"dir":"arc","stage":[1280,720],"heroNames":{},"mediaAliases":{},"emoteSeed":null,"opcodes":null,"emoteOffset":[0,0],"initLabels":["SetPosInit"],"maxInstructions":2000000,"maxSteps":20000,"maxBranches":16,"maxChoiceStates":64,"maxNativeDecisions":512,"maxTotalInstructions":4000000,"storyLabels":["^(\\d{3})-\\d{3}[a-z]*$","^(\\d{2})-\\d{3}[a-z]*$","^(\\d{2,3})-\\d{3}-\\d{3}[a-z]*$","^scene_(\\d+)-\\d+[a-z]*$"],"maxPasses":8,"maxCommands":200000,"maxWait":3},
  "softpal::src": {"dir":"arc","stage":[1280,720],"encoding":"shift_jis","profile":"registered","maxCommands":1000000,"maxWait":3,"standingHeight":1.5},
  "qlie::scene": {"dir":"arc","stage":[1280,720],"maxCommands":300000,"maxWait":5,"initialVariables":{}},
  "fvp::hcb": {"dir":"arc","stage":[800,600],"maxCommands":20000000,"bodyTextSlot":0,"speakerTextSlot":5},
  "ast::adv": {"dir":"arc","stage":[800,600],"maxCommands":300000,"frameRate":60,"initialVariables":{"本編":0}},

  "noncolor::script": {"dir": "arc", "archiveTitle": "", "stage": [1920, 1080], "maxWait": 5},
  "kag::ks": {"dir": "arc", "encryption": "neko-hash", "stage": [1280, 720], "maxWait": 5, "characterZoom": 0.5, "thoughtVoices": true},
"bishop::bsx":{
  "resDir": "arc/res",
  "scriptDir": "arc/script",
  "stage": [
    1024,
    768
  ],
  "maxInstructions": 300000,
  "maxWait": 5,
  "initialVariables": {},
  "exitLabels": [
    "boot",
    "title",
    "Main",
    "Map"
  ],
  "portrait": {
    "match": "^(bu[0-9]{2}[a-z][0-9]{2})([0-9]{2})([a-z])([0-9]{2})$",
    "body": "${1}${2}${3}",
    "face": "${1}01${3}${4}",
    "hairSuffix": "_hair"
  }
},
"nekopack::text":{"resDir":"arc/res","stage":[1600,900],"maxInstructions":300000,"maxWait":5,"positionStep":160,"initialVariables":{}},
"yuris::ystb":{
  "resDir": "arc/res",
  "stage": [
    1280,
    720
  ],
  "maxInstructions": 200000,
  "maxWait": 5,
  "runtime": "eris",
  "language": "auto",
  "imageExts": [
    "png",
    "jpg",
    "bmp",
    "webp"
  ],
  "audioExts": [
    "ogg",
    "wav"
  ],
  "aliases": {},
  "initialVariables": {}
},
"nekosdk::advscript2":{
  "fps": 60,
  "resDir": "arc/res",
  "scriptDir": "arc/script",
  "stage": [
    1920,
    1080
  ],
  "maxNodes": 100000,
  "maxWait": 5,
  "imageExts": [
    "png",
    "bmp"
  ],
  "audioExts": [
    "ogg",
    "wav"
  ],
  "entryNode": 1,
  "replay": true
},
  'kaiju::unity':{dir:'arc',language:'cn',voiceLanguage:'ja',maxCommands:200000},
  'unityspine::gallery':{dir:'arc',skin:'default',language:'zh-CN',interactionLimit:8,maxCommands:200000},
  'wadv::table':{dir:'arc',maxRows:20000},
  'musica::sc':{dir:'arc',encoding:'shift_jis',stage:[1280,720],profile:null,maxCommands:200000,maxVisits:32,maxBranches:32,maxWait:3,fade:0.2,initialVariables:{},followChain:true,animation:true},
  'catsystem2::cst':{dir:'arc',keySources:[],patches:null,encoding:'shift_jis',maxCommands:300000,maxVisits:128,initialVariables:{},initialStrings:{},stage:[]},
  'catsystem::cstx':{dir:'arc',maxCommands:300000,stage:[1920,1080]},
  'systemc::act':{dir:'arc',maxRows:100000,stage:[1280,720]},
  'exhibit::rld':{dir:'arc',maxCommands:100000,stage:[1920,1080]},
  'resister::unity':{dir:'arc',language:'zh-CN',maxCommands:200000},
  'catpaw::script':{dir:'arc',language:'zh-CN',stage:[1280,720],maxCommands:200000},
  'orcx::script':{dir:'arc',stage:[1280,720],maxCommands:200000},
  'rexex::event':{dir:'arc',stage:[1100,720],maxCommands:200000},
  'djibril-json':{root:'',stage:[1280,720],maxCommands:200000},
  'celltalk::native':{dir:'arc',maxCommands:200000},
  'naninovel::script':{dir:'arc'},
  'utage::native':{dir:'arc',maxInstructions:200000,maxBranches:64},
  'rpgmaker-unite':{dir:'arc',special:{voiced:false}},
  'meshiagirl-json': {root:'',excludeScripts:['test','testall'],catalogDatabase:'meshiamitm.db',mergeEpisodes:true,expressionMix:0.18,protagonist:'主人公',tavern:'まんぷく亭',stage:[1170,640],spineScale:0.8,maxInstructions:200000,maxSteps:20000,maxBranches:64,maxCommands:300000},
  "silky::mes": {
  "resDir": "arc/res",
  "scriptDir": "arc/script",
  "library": "LIBLARY",
    "profile": "classic",
    "emoteComposite": "native",
    "storyPattern": "^FK[0-9_]",
    "specialPattern": "",
  "entryFrom": {},
  "maxInstructions": 2000000,
  "maxSteps": 20000,
  "maxBranches": 8,
  "maxPasses": 8,
  "maxCommands": 200000,
  "cgMatch": "(?:^|/)EV[0-9]",
  "overlayModel": "cg-diff",
  "stage": [1280, 720],
  "hotspots": null,
  "menuNative": null,
  "transferJumpMode": null,
  "explorationMenu": null,
  "idleEnd": null
},
  "edo::ikunyu": {
  "resDir": "arc/res",
  "scriptDir": "arc/script",
  "stage": [
    1920,
    1080
  ],
  "coordinates": "canvas",
  "branchFlags": "",
  "maxPasses": 8,
  "maxCommands": 150000,
  "initialVariables": {
    "IS_GALLERY": 1,
    "IS_BEGIN_ADV_ENDLIST": 0
  },
  "cgMatch": "(?:^|/)evcg/",
  "specialMatch": "h$",
  "maxWait": 5
},

  'age::sys4': { root: '.', resDir: 'age/res', stage: null, maxSteps: 500000, unverifiedPolicy: 'warn', partialPreview: false, nativeInitialization: true },
 "sakana::ks":{
  "resDir": "arc/res",
  "scriptDir": "arc/script",
  "stage": [
    1280,
    720
  ],
  "maxWait": 5,
  "maxCommands": 300000,
  "maxPasses": 4
},
  "edo::lua": {
  "resDir": "arc/res",
  "scriptDir": "arc/script",
  "stage": [
    1920,
    1080
  ],
  "coordinates": "top-left",
  "branchFlags": "",
  "maxPasses": 4,
  "maxCommands": 150000,
  "initialVariables": {
    "IS_GALLERY": 1,
    "IS_BEGIN_ADV_ENDLIST": 0
  },
  "cgMatch": "(?:^|/)(?:ev-|ev_|eventcg/)",
  "specialMatch": "(?:H-|H_|アダルト|エンディング)",
  "maxWait": 5
},
  "pac::script": {
  "resDir": "arc/res",
  "scriptDir": "data/Script",
  "additionalScriptDir": "data/AdditionalScript",
  "stage": [
    1280,
    720
  ],
  "fps": 60,
  "maxCommands": 100000,
  "images": {
    "bg": [
      "data/Graphics/BG/{id4}.png"
    ],
    "cg": [
      "data/Graphics/CG/{id3}_{variant2}.png",
      "data/Graphics/CG/{id2}_{variant2}.png"
    ],
    "bust": [
      "data/Graphics/BU/{id3}_{variant2}.png"
    ]
  },
  "audio": {
    "bgse": "data/Sound/BGM/{id3}.ogg",
    "bgm": "data/Sound/BGM/{id3}.ogg",
    "se": "data/Sound/SE/{id3}.wav",
    "voice": "data/Sound/voice/{name}.ogg"
  },
  "special": {
    "enabled": true,
    "label": "特殊场景"
  }
},
  'rpgmaker-json': {
    "root": "",
    "packedExe": "",
    "extraDirs": [],
    "stage": [
      816,
      624
    ],
    "maxCommands": 100000,
    "maxCallDepth": 32,
    "initialVariables": {},
    "initialSwitches": {},
    "effects": {"shake": true},
    localization: { language: '' },
    actors: { states: {} },
    "party": {"mode": "initial", "members": null},
    "skit": {"expressionPoses": {}, "wrapperScripts": false},
  "maps": {
      "enabled": true,
      "tileSize": 48,
      "player": true,
      "follow": "event",
      "maxBytes": 134217728
    },
    "catalog": {
      "common": true,
      "maps": true,
      "minText": 2,
      "skipNames": "^$"
    },
    "special": {
      "enabled": true,
      "label": "特殊场景",
      "voiced": false,
      "minText": 4,
      "deduplicateCalls": true,
      "preferMapCallers": false,
      "nameMatch": "回想|回憶|recollection|replay|h[-_ ]?scene|(?:エロ|エッチ|お触り).*?(?:イベント|シーン)|シーン再生",
      "skipNameMatch": "削除|初期化|準備|非表示|エフェクト|並列|吐息|擬音|判断|UI|ボタン",
      "mapNameMatch": "回想|回憶|recollection|replay",
      "imageMatch": "(^|/)(?:[0-9]+_)?(?:hcg|cg|ev|event|ero_event|ero_scene|touching_scene)[_/-]"
    },
    "pictures": {
      "folder": "img/pictures",
      "cgMatch": "(^|/)(?:[0-9]+_)?(?:hcg|cg|ev|event|ero_event|ero_scene|touching_scene)[_/-]",
      "backgroundMatch": "(^|/)(bg|background)[_-]",
      "thumbnailMatch": ".",
      "thumbnailSkip": "(^|/)(button|btn|cursor|icon|window|balloon|loading)([_./]|$)"
    },
    "plugins": {
      "simpleVoice": true,
      "standingPicture": true,
      "pictureCalls": true,
      "structured": true,
      "pictureActions": true,
      "maxPictureActions": 16,
      "seVoiceMatch": "",
      "meVoiceMatch": "",
      "memoryReplay": false,
      "skipCommonEventNames": "",
      koakumaAnimation: {enabled:false,data:'js/plugins/fm001_Koakuma_Data.js'},
      "trnVoice": {"enabled": false, "list": "audio/voice/voice_list.json", "folder": "audio/voice/unique"},
      "commands": []
    }
  },
  'renpy-legeclo': {
    aliasFiles: ['script/movie.rpy'],
    imageDirs: ['images'],
    composite: { enabled: true, byName: false },
    stands: { enabled: false, design: [1920, 1080] },
    aliasPatterns: [
      {
        kind: 'movie',
        re: '^image\\s+(?<name>.+?)\\s*=\\s*Movie\\s*\\([^)]*\\bplay\\s*=\\s*"(?<path>[^"]+)"[^)]*\\)',
      },
      {
        kind: 'movie',
        re: '^image\\s+(?<name>.+?)\\s*=\\s*Movie\\s*\\([^)]*\\bplay\\s*=\\s*\'(?<path>[^\']+)\'[^)]*\\)',
      },
      { kind: 'image', re: '^image\\s+(?<name>.+?)\\s*=\\s*"(?<path>[^"]+)"\\s*$' },
      { kind: 'image', re: '^image\\s+(?<name>.+?)\\s*=\\s*\'(?<path>[^\']+)\'\\s*$' },
    ],
    movieNoLoopRe: '\\bloop\\s*=\\s*False\\b',
    imageIndex: { preferDirs: [], ext: ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif'], extPriority: false },
    audioCommands: { music: ['music'], voice: ['voice'], se: ['sound', 'audio'], other: 'raw' },
    voiceNoQuote: { variables: {} },
    speakers: {},
    speakerVars: [],
    flow: { menu: 'raw', conditionals: 'linear' },
    transitions: { named: '^(?:dissolve|fade|pixellate|move)', seconds: 0.5 },
    blackRes: ['^black$', '(?:^|_)black\\d*$'],
    sniff: {
      labelRe: '^\\s*label\\s+H_\\w+\\s*:',
      markerRes: ['^\\s*(?:\\$\\s*enable_skip\\s*\\(|play\\s+voice\\s+")'],
    },
    align: { left: 'left', right: 'right', center: 'center', truecenter: 'center' },
    bareVoice: ['voice'],
  },
  'renpy-monmusu': {
    aliasFiles: ['script/movie.rpy'],
    imageDirs: ['images'],
    composite: { enabled: true, byName: false },
    stands: { enabled: false, design: [1920, 1080] },
    aliasPatterns: [
      {
        kind: 'movie',
        re: '^image\\s+(?<name>.+?)\\s*=\\s*Movie\\s*\\([^)]*\\bplay\\s*=\\s*"(?<path>[^"]+)"[^)]*\\)',
      },
      {
        kind: 'movie',
        re: '^image\\s+(?<name>.+?)\\s*=\\s*Movie\\s*\\([^)]*\\bplay\\s*=\\s*\'(?<path>[^\']+)\'[^)]*\\)',
      },
      { kind: 'image', re: '^image\\s+(?<name>.+?)\\s*=\\s*"(?<path>[^"]+)"\\s*$' },
      { kind: 'image', re: '^image\\s+(?<name>.+?)\\s*=\\s*\'(?<path>[^\']+)\'\\s*$' },
    ],
    movieNoLoopRe: '\\bloop\\s*=\\s*False\\b',
    imageIndex: { preferDirs: [], ext: ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif'], extPriority: false },
    audioCommands: { music: ['music'], voice: ['voice'], se: ['sound', 'audio'], other: 'raw' },
    voiceNoQuote: { variables: {} },
    speakers: {},
    speakerVars: [],
    flow: { menu: 'raw', conditionals: 'linear' },
    transitions: { named: '^(?:dissolve|fade|pixellate|move)', seconds: 0.5 },
    blackRes: ['^black$'],
    sniff: {
      labelRe: '^\\s*label\\s+[A-Za-z_]\\w*\\s*:',
      markerRes: ['^\\s*(?:voice\\s+"|scene\\s+\\S|play\\s+(?:music|sound)\\s+")'],
    },
  },
  'renpy-minashigo': {
    aliasFiles: ['game/movie.rpy'],
    standFiles: ['game/script.rpy'],
    imageDirs: ['game/images'],
    aliasPatterns: [
      {
        kind: 'movie',
        re: '^image\\s+(?<name>.+?)\\s*=\\s*Movie\\s*\\([^)]*\\bplay\\s*=\\s*"(?<path>[^"]+)"[^)]*\\)',
      },
      {
        kind: 'movie',
        re: '^image\\s+(?<name>.+?)\\s*=\\s*Movie\\s*\\([^)]*\\bplay\\s*=\\s*\'(?<path>[^\']+)\'[^)]*\\)',
      },
      { kind: 'image', re: '^image\\s+(?<name>.+?)\\s*=\\s*"(?<path>[^"]+)"\\s*$' },
      { kind: 'image', re: '^image\\s+(?<name>.+?)\\s*=\\s*\'(?<path>[^\']+)\'\\s*$' },
    ],
    movieNoLoopRe: '\\bloop\\s*=\\s*False\\b',
    imageIndex: { preferDirs: [], ext: ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif'], extPriority: false },
    standTags: ['standimage'],
    cropForms: [
      'im\\.Crop\\(\\s*["\'](?<path>[^"\']+)["\']\\s*,\\s*\\(\\s*(?<x>-?\\d+)\\s*,\\s*(?<y>-?\\d+)\\s*,\\s*(?<w>\\d+)\\s*,\\s*(?<h>\\d+)\\s*\\)\\s*\\)',
    ],
    nameVar: 'name',
    speakers: {},
    speakerVars: ['^[A-Za-z_]\\w*$'],
    audioCommands: { music: ['music'], voice: ['voice*'], se: [], other: 'se' },
    voiceNoQuote: { variables: {} },
    fadeTags: ['black'],
    flash: { counts: { flash: 1, flash2: 2, flash3: 3, flash4: 4 }, seconds: 0.3, color: 'white' },
    flow: { menu: 'raw', conditionals: 'linear' },
    transitions: { named: '^(?:dissolve|fade|pixellate|move)', seconds: 0.5 },
    blackRes: ['^black\\d*$'],
    sniff: { labelRe: '^\\s*label\\s+[A-Za-z_]\\w*\\s*:', markerRes: ['^\\s*(?:\\$\\s*name\\s*=|xyz\\s+["\'])'] },
  },
  'uviewer-csv': {
    commands: {
      aliases: {},
      known: [
        'bg',
        'bgoff',
        'name',
        'msg',
        'playvoice',
        'playse',
        'playbgm',
        'stopbgm',
        'fadeinblack',
        'fadeoutblack',
        'wait',
        'movie',
        'movieoff',
        'clickwait',
        'endwait',
        'select',
        'if',
        'elseif',
        'else',
        'endif',
      ],
      rawHints: [
        'spriteatlas',
        'sprite',
        'spriteoff',
        'flash',
        'endwmsg',
        'anm',
        'mask',
        'imgconf',
        'spine',
        'spineoff',
      ],
    },
    msg: { textArgIndex: 1, singleArgText: false },
    playvoice: { pathArgIndex: 1 },
    bg: { colorPrefix: 'color_' },
    select: { var: 'select', prefixRe: '^(?:選項|选项|選擇|选择|Option)\\s*\\d+[\\s\\u3000:：.、-]*' },
    conditions: { vars: {} },
    sniff: { minKnownRatio: 0.6, minLines: 3, maxLines: 40 },
    sprites: {
      enabled: false,
      stage: { width: 1280, height: 720 },
      yUp: true,
      numbers: { x: 0, y: 1, scale: 2, fade: 3 },
      atlas: { plistExt: '.plist', textureExt: '.png', frameKeys: ['{n}.png', '{name}:{n}.png', '{n}'], baseKeys: [] },
      fit: 'none',
      maskColor: '#000000',
      offAll: ['stand'],
      commands: {
        spriteatlas: 'stand',
        spriteoff: 'off',
        sprite: 'overlay',
        mask: 'rect',
        imgconf: 'layout',
        anm: 'raw',
        shake: 'shake',
        flash: 'flash',
        endwmsg: 'ignore',
      },
      slotRules: [],
    },
  },
  'girlscreation-tag': {
    root: '',
    categoryLabels: {},
    player: { names: ['館長'] },
    dialect: {
      window: 200000,
      headWindow: 8192,
      markers: {
        aku: ['<GROUP>', '<EV_DISPLAY>', '<SPINE_ACTOR_DISPLAY>'],
        display: ['<SPINE_ACTOR_DISPLAY>'],
        branch: ['<LABEL>'],
      },
    },
    stand: { akuOffset: 450, akuDirections: { LEFT: -1, RIGHT: 1, CENTER: 0 }, fruitsDim: 0.6 },
    animation: { maxFrames: 600 },
    line: {
      expressionPrefix: 'ex_',
      imageIdRe: '^[a-z]{2,4}\\d+$',
      objectKind: '^character$',
      jumpAction: 1,
      moveBase: 'offset',
      crossfadeScale: 'bgScale',
      bgTransform: 'bgZoom',
      coordUnit: 0.6667,
      blurUnit: 3,
    },
    commands: { cgmode: 'actors', asyncjump: 'hop', asyncmoveobject: 'move', crossfade: 'bg' },
    category: { re: '^[A-Za-z]+', other: '其他', unknownSpeaker: '（未识别）' },
    titleLines: ['^title,([^,\\r\\n]+),'],
    speaker: { suffixRe: '（[^）]*）$' },
    dirs: { scenes: 'scenes', audio: 'data/audio', spine: 'data/spine' },
    sceneImageData: 'data/scripts/data/sceneImageData.js',
    sceneDirs: {
      images: 'images',
      videos: 'videos',
      voices: 'voices',
      bgvoices: 'bgvoices',
      animations: 'animations',
      spines: 'spines',
    },
    audioKinds: ['bgm', 'se'],
    scenes: {
      script: ['script.txt', 'output_script.txt'],
      lineScript: '^h[ms]r_[^/]+\\.txt$',
      thumb: '^thumbnail\\.(?:png|jpe?g|webp)$',
    },
    sample: {
      files: [
        '/(?:script\\.txt|output_script\\.txt|script_original\\.txt|original_script\\.txt|originial_script\\.txt|h[ms]r_\\d+\\.txt)$',
      ],
    },
  },
  'girlscreation-line': {
    root: '',
    categoryLabels: {},
    player: { names: ['館長'] },
    dialect: {
      window: 200000,
      headWindow: 8192,
      markers: {
        aku: ['<GROUP>', '<EV_DISPLAY>', '<SPINE_ACTOR_DISPLAY>'],
        display: ['<SPINE_ACTOR_DISPLAY>'],
        branch: ['<LABEL>'],
      },
    },
    stand: { akuOffset: 450, akuDirections: { LEFT: -1, RIGHT: 1, CENTER: 0 }, fruitsDim: 0.6 },
    animation: { maxFrames: 600 },
    line: {
      expressionPrefix: 'ex_',
      imageIdRe: '^[a-z]{2,4}\\d+$',
      objectKind: '^character$',
      jumpAction: 1,
      moveBase: 'offset',
      crossfadeScale: 'bgScale',
      bgTransform: 'bgZoom',
      coordUnit: 0.6667,
      blurUnit: 3,
    },
    commands: { cgmode: 'actors', asyncjump: 'hop', asyncmoveobject: 'move', crossfade: 'bg' },
    category: { re: '^[A-Za-z]+', other: '其他', unknownSpeaker: '（未识别）' },
    titleLines: ['^title,([^,\\r\\n]+),'],
    speaker: { suffixRe: '（[^）]*）$' },
    dirs: { scenes: 'scenes', audio: 'data/audio', spine: 'data/spine' },
    sceneImageData: 'data/scripts/data/sceneImageData.js',
    sceneDirs: {
      images: 'images',
      videos: 'videos',
      voices: 'voices',
      bgvoices: 'bgvoices',
      animations: 'animations',
      spines: 'spines',
    },
    audioKinds: ['bgm', 'se'],
    scenes: {
      script: ['script.txt', 'output_script.txt'],
      lineScript: '^h[ms]r_[^/]+\\.txt$',
      thumb: '^thumbnail\\.(?:png|jpe?g|webp)$',
    },
    sample: {
      files: [
        '/(?:script\\.txt|output_script\\.txt|script_original\\.txt|original_script\\.txt|originial_script\\.txt|h[ms]r_\\d+\\.txt)$',
      ],
    },
  },
  'tenkeiprdx-json': {
    root: '',
    unknownName: '플레이어',
    stillPng: 'spine',
    userPlaceholder: '%username%',
    positions: { '0': 0.5, '1': 0.3, '2': 0.7 },
    positionX: {},
    defaultX: 0.5,
    facial: ['idle_normal', 'idle_joy', 'idle_sad', 'idle_angry', 'idle_surprise', 'idle_shy', 'idle_unique'],
    fieldMap: {
      scene: { id: 0, frames: 4 },
      frame: {
        backgroundImage: 3,
        speakerName: 10,
        phraseContents: 12,
        backgroundMusic: 27,
        phraseVoice: 29,
        adventureCharacters: 31,
        soundEffect: null,
        still: null,
        stillAnimation: null,
      },
      character: {
        characterMasterId: 0,
        characterAppearance: 1,
        characterPosition: 2,
        characterAction: 3,
        characterEmotionIcon: 4,
        characterFacialExpression: 5,
      },
      skip: [0, 30],
      master: {
        row: 1,
        char: { id: 0, name: 3, title: 4, minLength: 4 },
        scene: { title: 2, jsonIds: 9, stills: 10, minLength: 11 },
      },
    },
    dirs: {
      masterdata: 'Masterdata',
      spines: 'Spines',
      stills: 'Stills',
      backgrounds: 'Backgrounds',
      bgm: 'BGM',
      scenes: 'scenes',
      icons: 'CharacterIcons',
      thumbs: 'EpisodeThumbnails',
    },
    files: { username: 'username.txt', characters: 'masterdata_4.json', scenarios: 'masterdata_32.json' },
    paths: {
      background: [
        'Backgrounds/adventure/{name}.png',
        'Backgrounds/still/{name}.png',
        'Backgrounds/eventstill/{name}.png',
      ],
      backgroundMissing: [
        { match: '_still_', path: 'Backgrounds/still/{name}.png' },
        { path: 'Backgrounds/adventure/{name}.png' },
      ],
      thumbStill: 'Backgrounds/still/{name}.png',
      bgm: ['BGM/{name}.ogg', 'BGM/{name}_loop.ogg'],
      se: ['Se/{name}.ogg'],
      voice: ['AdventureVoice/{scene}/{name}.ogg'],
    },
    still: {
      backgroundRe: '^(.+)_still_0*(\\d+)$',
      animationRe: '^animation\\d+$',
      animationName: 'animation{n}',
      defaultAnimation: 'animation1',
    },
    hse: {
      stillRe: 'still_0([2-5])',
      effects: {
        '2': [{ op: 'bgse', src: 'BgSe/Hse5.ogg', loop: false }],
        '3': [{ op: 'bgse', src: 'BgSe/Hse2.ogg', loop: true }],
        '4': [
          { op: 'flash', color: 'white', count: 2, seconds: 0.3 },
          { op: 'bgse', src: 'BgSe/Hse4.ogg', loop: false },
        ],
        '5': [{ op: 'wash', color: 'white', seconds: 2 }],
      },
    },
    animations: {
      noLoop: ['animation4'],
      slow: ['animation4'],
      speed: { animation3: 1.5 },
      linked: {
        animation2: { bgse: 'BgSe/Hse2.ogg', loop: true },
        animation3: { bgse: 'BgSe/Hse3.ogg', loop: true },
        animation4: { bgse: 'BgSe/Hse4.ogg', loop: false, flash: true },
      },
      flash: { color: 'white', count: 2, seconds: 0.3 },
      wash: { animation5: { color: 'white', seconds: 1.5 } },
    },
    animationSpeed: { msThreshold: 100, msDivisor: 1000 },
    camera: { durationMs: 2500, maxSeconds: 60 },
    stand: { preferred: '{id}_{appearance}', appearancePad: 2 },
    bgm: { stopRe: '^noBGM(?:\\{([^}]*)\\})?$', fadeRe: 'Fade_([\\d.]+)' },
    kinds: [
      { id: 'event', label: '活动', dir: 'event' },
      { id: 'extra', label: '附加', dir: 'extra' },
      { id: 'special', label: '特别', dir: 'special' },
    ],
    idRules: [
      { kind: 'event', split: '_', segments: [2, 3], prefix: '2', minParts: 4, lastDigit: {}, forms: [''] },
      {
        kind: 'extra',
        split: '_',
        segments: [2, 3],
        prefix: '2',
        minParts: 4,
        lastDigit: { '1': '2' },
        forms: [''],
      },
      {
        kind: 'special',
        split: '_',
        segments: [2, 3],
        prefix: '2',
        minParts: 4,
        lastDigit: {},
        forms: ['', '2', '1'],
      },
    ],
    catalog: {
      thumbPrefix: 'ep_eventstill_',
      thumbStillSuffix: '_still_01',
      charCodeRe: '^\\d{8}',
      charStills: ['{id}_01_still', '{id}_02_still'],
      labels: { chars: '角色', all: '全部剧情', unknownChar: '???' },
    },
  },
  'misttrain-json': {
    root: '',
    showMosaic: false,
    dirs: { spines: 'Spines', backgrounds: 'BackGrounds', sounds: 'Sounds', masterData: 'MasterData' },
    master: {
      scenes: 'MSceneViewModel.json',
      characters: 'MCharacterBaseViewModel.json',
      idKey: 'Id',
      titleKey: 'Title',
      nameKey: 'Name',
    },
    scenes: { dirs: ['UScenes'], stillsDir: 'Stills', collision: 'last' },
    fieldMap: {
      row: {
        speaker: 2,
        text: 3,
        frameImage: 9,
        voice: 10,
        background: 11,
        bgm: 12,
        se: 13,
        soundTag: 14,
        effect: 15,
        backgroundEffectType: 16,
        stand: 17,
        detail: 18,
      },
      detail: { animation: 0, speed: 1, zoom: 2, x: 3, y: 4, seconds: 5, rotation: 6 },
    },
    paths: {
      bgm: 'Sounds/Bgms/Adv/{name}.ogg',
      se: 'Sounds/Se/{name}.ogg',
      bgse: 'Sounds/BgSe/{name}.ogg',
      background: 'BackGrounds/{name}.png',
      voiceFallback: 'Sounds/Voices/Scenarios/Stills/{name}.ogg',
    },
    backgrounds: { ext: ['png', 'jpg'] },
    voice: { dir: 'Sounds/Voices', ext: ['ogg'], preferDirs: [], duplicates: 'first' },
    titleLookup: { trim: 2, tryAsIs: true, tryMinusOne: true },
    still: { defaultAnimation: 'animation1', configFile: 'still_configuration.json' },
    camera: { positionScale: 0.84, zoomAdd: 0.03, zoomEpsilon: 0.0001, zoomUnit: 1.3, maxSeconds: 60 },
    effects: {
      fadeSeconds: 1,
      flashSeconds: 0.3,
      flashCount: 2,
      map: { '1': 'wash', '3': 'flash' },
      oneShotRule: {
        '4': ['animation3'],
        '5': ['animation3'],
        '7': ['animation3', 'animation6'],
        '8': ['animation3', 'animation7'],
      },
      linkedBgSe: {
        '4': { animation3: ['Hse4', 'Hse4'], animation2: ['Hse2', 'Hse3'] },
        '5': { animation5: ['Hse1', 'Hse1'], animation3: ['Hse4', 'Hse4'], animation2: ['Hse2', 'Hse3'] },
        '7': {
          animation3: ['Hse4', 'Hse4'],
          animation6: ['Hse4', 'Hse4'],
          animation2: ['Hse2', 'Hse3'],
          animation5: ['Hse2', 'Hse3'],
        },
        '8': {
          animation3: ['Hse4', 'Hse4'],
          animation7: ['Hse4', 'Hse4'],
          animation2: ['Hse2', 'Hse3'],
          animation6: ['Hse2', 'Hse3'],
        },
      },
      fastSpeed: 2,
      loopExcept: ['Hse4'],
    },
    emoji: { heart01: '♥', heart02: '♥', heart03: '♥', heart04: '♥', smile: '☺', star: '★' },
  },
  'utage-book': {
    root: '',
    screenWidth: 1280,
    standX: { slotBase: 0.5, argIndex: 4 },
    slots: { Chara1: 'Chara1', Chara2: 'Chara2', Chara3: 'Chara3' },
    slotPrefix: 'Chara',
    off: { mode: 'speakerOnly', arg: '^<Off>$' },
    speaker: { source: ['NameText', 'key'], splitOn: '-', pick: 'beforeLast', characterArg: '^<Character=(.*)>$' },
    bgm: { play: 'loop' },
    tween: { targetSlots: true },
    nameOnlyRow: 'show',
    spriteImages: true,
    spriteImagesUnder: true,
    selection: { groupSuffix: '-\\d+$', adjacentGroups: true, singleAsText: true },
    catalog: {
      groups: [
        {
          folder: '^CharaScenario$',
          idRe: '^CharaScenario(\\d{4})\\d{3}$',
          nameFrom: 'masterCharacter',
          charFile: '(?:^|/)ch_{id}',
          fallback: '特别 / 其他',
        },
      ],
    },
    folderLabels: [
      ['^MainScenario$', '主线'],
      ['^CharaScenario$', '角色剧情'],
      ['^StoryEventScenario$', '活动剧情'],
      ['^BossrushEventScenario$', 'Bossrush 活动'],
      ['^HomeEventScenario$', '家园事件'],
      ['^ItemEventScenario$', '道具事件'],
      ['^SpEventScenario$', '特别活动'],
      ['^SubjugationEventScenario$', '讨伐活动'],
    ],
    index: {
      dirs: ['Adventure', 'Characters', 'Stills', 'Sound'],
      master: 'Adventure/Master.chapter.json',
      ext: '\\.(?:skel\\.bytes|png|jpe?g|ogg)$',
      books: ['^Adventure/(?:(?<category>[^/]+)/)?(?:.*/)?(?<stem>[^/]+)\\.book\\.json$'],
    },
    paths: {
      characters: [{ skel: '{dir}/{base}.skel.bytes', atlas: '{dir}/{base}.atlas.txt' }],
      stills: [{ skel: 'Stills/{id}/*.skel.bytes', atlas: 'Stills/{id}/{base}.atlas.txt' }],
      bg: ['{file:png}', 'Adventure/BackGrounds/{name}.png', 'Adventure/BackGrounds/{name}.jpg'],
      voice: ['Sound/Voice/**/{name}.ogg', 'Sound/BgVoice/**/{name}.ogg'],
      bgvoice: ['Sound/BgVoice/**/{name}.ogg', 'Sound/Voice/**/{name}.ogg'],
      se: ['{file:ogg}', 'Sound/Se/{name}.ogg', 'Sound/BgSe/{name}.ogg'],
      bgse: ['{file:ogg}', 'Sound/BgSe/{name}.ogg', 'Sound/Se/{name}.ogg'],
      bgm: ['{file:ogg}'],
      bgmIntro: ['{intro:ogg}'],
      bgmFallback: ['Sound/Bgm/{name}.ogg'],
      skeletonSuffixStrip: ['.asset', '_SkeletonData'],
      charIdStrip: '^ch_',
    },
  },
  'artwhirl-json': {
    root: 'game',
    dirs: ['images', 'audio'],
    standZoom: 1,
    dic: { indexFields: ['bgs', 'bgms', 'charas', 'names', 'colors', 'voices'] },
    assets: [
      { match: '^(?:bg|effect)/', replace: 'images/$&' },
      { match: '^chara/([^/]+)/([^/]+)/*$', replace: 'images/bg/$1_$2' },
      { match: '^chara/(.*)$', replace: 'images/hcg/$1' },
      { match: '^bgm/', replace: 'audio/$&' },
    ],
    extPrefer: { '.mp3': ['.ogg'] },
    others: {
      action: {
        bow: [{ op: 'shake', axis: 'vertical', strength: 0.08, seconds: 0.5 }],
        jump: [{ op: 'shake', axis: 'vertical', strength: 0.12, seconds: 0.4 }],
        swing: [{ op: 'shake', axis: 'horizontal', strength: 0.1, seconds: 0.4 }],
        vibe: [{ op: 'shake', axis: 'horizontal', strength: 0.15, seconds: 0.5 }],
        avoid: [{ op: 'shake', axis: 'horizontal', strength: 0.1, seconds: 0.3 }],
        slideinR: 'raw', slideinL: 'raw', slideinD: 'raw', attackR: 'raw', attackL: 'raw', attackD: 'raw',
        default: 'raw',
      },
      emotion: { shock: 'drop', sweat: 'drop', question: 'drop', donyori: 'drop', exclamation: 'drop', anger: 'drop', paa: 'drop', kirakira: 'drop', default: 'drop' },
    },
    bgChange: { f: { fade: 0.5 }, c: { fade: 0 }, s: { fade: 0.5 }, default: { fade: 0 } },
    audioExtFallback: ['.ogg', '.mp3', '.wav', '.m4a', '.opus', '.flac'],
    stand: {
      clearOnBgChange: true,
      path: 'images/stands/{key}/{body}/{key}_{body}_{brow}_{eye}_{lip}{h}.png',
      fields: {
        key: ['key', 'chara_id'],
        body: ['body', 'body_file'],
        brow: ['brow'],
        eye: ['eye'],
        lip: ['lip'],
        pos: ['pos'],
        h: ['h'],
      },
      defaults: { brow: 'b', eye: 'e', lip: 'r' },
      hSuffix: '_h',
      fallback: [
        ['h->'],
        ['brow->b'],
        ['brow->b', 'h->'],
        ['eye->e'],
        ['eye->e', 'h->'],
        ['brow->b', 'eye->e'],
        ['brow->b', 'eye->e', 'h->'],
      ],
    },
    hcg: { match: '^chara/[^/]+/[^/]+/[^/]+$', imageExts: ['.png', '.jpg', '.webp'] },
    video: { ext: ['webm'], noLoopFrames: ['1', '4'], frameSplit: '@' },
    voice: { dir: 'audio/voice', preferDirs: [], ext: { '.mp3': '.ogg' }, fallback: 'audio/voice/{stem}/{name}', nameFields: ['file', 'name', 'voice'], extFallback: [] },
  },
  'tyrano-ks': {
    root: 'game/dmm',
    resourceDirKey: { from: 'json', field: 'resource_directory', segments: 3 },
    voice: { dirs: ['{rd}'], patterns: [], loopAsBgse: true },
    stand: { slots: { '1': [0.5], '2': [0.25, 0.75], '3+': [0.2, 0.5, 0.8] }, useScriptCoords: false },
    layers: { overlay: ['4'], effect: ['3'], stand: ['3'] },
    effects: {
      quakeMap: { hmax: 'horizontal', vmax: 'vertical' },
      shakeDivisor: 40,
      animHop: { top: 'vertical', left: 'horizontal' },
      sepia: { matchImage: 'sepia' },
      animSlide: 'ignore',
    },
    fallback: { faceToBase: true },
    index: { hashPattern: '^(.+)-[0-9a-f]{40}(\\.[^.]+)?$', stemFallback: true },
    memorial: { enabled: true, imageFade: 0.5, imageStep: true, protagonist: '', placeholder: '{{主人公}}' },
    text: { lineBreakTags: ['r'], clickWaitTags: ['l'], pageTags: ['p'], clearTags: ['cm'] },
    film: { enabled: true, frameRatio: 1.40625, rotate: 90, autoFrames: 16, transitions: { whiteout2s: { op: 'wash', color: 'white', seconds: 2 } } },
  },
  'bokusen-json': {
    root: '',
    resourceDir: 'resource',
    paths: { images: ['{stem}/images/{i}{ext}'], sounds: ['{stem}/sounds/{i}{ext}'], anyExt: true },
    resourceId: { enabled: true, minDigits: 4, maxDigits: 6 },
    image: { ext: ['{entry}'], defaultExt: '.jpg' },
    sound: { ext: ['.wav', '{entry}'], defaultExt: '' },
    slotMap: {
      articles: { index: 0 },
      image: { layer: 15, page: 23, index: 28, x: 16, y: 29 },
      trans: { layer: 2, mode: 3, ms: 6 },
      move: { layer: 2, target: 4 },
      animstart: { id: 0, layer: 2, x: 3, page: 8, frames: 9 },
      animstop: { id: 0 },
      playse: { buffer: 0, loop: 1, index: 2 },
      stopse: { buffer: 0 },
      fadese: { buffer: 0, volume: 2 },
      playbgm: { index: null },
      fadeoutbgm: { ms: 0 },
      wait: { ms: 2 },
    },
    bgm: { patterns: ['/bgm/'], index: 0 },
    voice: { patterns: ['/voice/'], loopAsBgse: true },
    stand: {
      layers: [],
      overlayLayers: [],
      bgLayers: ['base'],
      xScale: 1,
      yScale: 1,
      origin: { x: 0, y: 0 },
      moveMode: 'jump',
    },
    animation: { singleFrameAsStatic: true, multiFrameLayers: ['base'] },
  },
  'grenze-xml': {
    root: '',
    textDir: '',
    resourceDir: '',
    resourceDirs: ['bg', 'bgm', 'sound', 'voice', 'merc/pic'],
    index: { ext: '\\.(?:webp|png|jpe?g|m4a|mp3|ogg|wav)$' },
    exts: {
      bg: ['webp', 'png', 'jpg', 'jpeg'],
      bgm: ['m4a', 'mp3', 'ogg', 'wav'],
      sound: ['m4a', 'mp3', 'ogg', 'wav'],
      voice: ['m4a', 'mp3', 'ogg', 'wav'],
      backVoice: ['m4a', 'mp3', 'ogg', 'wav'],
    },
    paths: {
      bg: ['bg/battlebg/{name}/{name}.{ext}', 'bg/**/{name}.{ext}'],
      bgm: ['bgm/{lower}/{name}.{ext}', 'bgm/**/{name}.{ext}'],
      sound: ['sound/{name}/{name}.{ext}', 'sound/**/{name}.{ext}'],
      voice: ['voice/{pack}/{voice}.{ext}', 'voice/**/{voice}.{ext}'],
      backVoice: ['voice/{pack}/{voice}.{ext}', 'voice/**/{voice}.{ext}'],
      stand: ['merc/pic/{hero}/{file}'],
    },
    duplicates: { bg: 'first', bgm: 'first', sound: 'first', voice: 'skip', backVoice: 'skip', stand: 'first' },
    standFiles: ['body.webp', 'body.png'],
    standPos: { '1': 'left', '2': 'center', '3': 'right', default: 'center' },
    standKeep: 'untilNewHero',
    standFit: 1,
    none: ['non'],
    bgBlack: ['bg_b'],
    bgSound: { mode: 'se', attrs: ['bg_sound1', 'bg_sound2', 'bg_sound3'] },
    soundAttrs: ['sound1', 'sound2', 'sound3'],
    rawAttrs: ['screen_effect', 'pic_action', 'pic_action_val', 'pic_size', 'effect+effect_pos'],
    attrTables: { screen_effect: 'screenEffects', pic_action: 'picActions', effect: 'effects', pic_size: 'picSize' },
    screenEffects: {
      // 名字（<DEFINE> 表里的写法）和数字 id 是同一回事：gal-samples16 的 easy_dialog-2 / 12 / 13 / 14 里 screen_effect 的 DEFINE = 溶暗_白幕 1 / 溶明_白幕 2 / 溶暗_黒幕 3 / 溶明_黒幕 4 /
      //   フラッシュ 5 / フラッシュ2回 6 / 画面シェイク 7 / 速い画面揺れ 8 / 光エフェクト 9 / 回想ON 10 / 回想OFF 11 / …ON 12 / …OFF 13（有的文件直接写数字，没有 DEFINE）。作者的查看器 app.js 对数字的处理一致（1~4 盖白 / 黑再淡出、7 抖、8 快抖、10~13 滤镜）
      '溶暗_白幕': { op: 'fade', to: 'white', seconds: 1, at: 'start' },
      '溶明_白幕': { op: 'wash', color: 'white', seconds: 1 },
      '溶暗_黒幕': { op: 'fade', to: 'black', seconds: 1, at: 'start' },
      '溶明_黒幕': { op: 'fade', to: 'clear', seconds: 1 },
      'フラッシュ': { op: 'flash', color: 'white', count: 1, seconds: 0.3 },
      'フラッシュ2回': { op: 'flash', color: 'white', count: 2, seconds: 0.3 },
      '画面シェイク': { op: 'shake', axis: 'overall', strength: 0.25, seconds: 0.6 },
      '速い画面揺れ': { op: 'shake', axis: 'overall', strength: 0.15, seconds: 0.4 },
      '光エフェクト': { op: 'wash', color: 'white', seconds: 1 },
      '回想ON': { op: 'overlay', slot: 'screenfx', rect: [0, 0, 1280, 720], color: [112, 76, 40], alpha: 0.22 },
      '回想OFF': { op: 'overlayOff', slot: 'screenfx' },
      // 回想（棕褐色滤镜）/ 灰度（12 / 13）没有对应的滤镜指令，用整屏半透明色罩近似（猜的）
      '1': { op: 'fade', to: 'white', seconds: 1, at: 'start' },
      '2': { op: 'wash', color: 'white', seconds: 1 },
      '3': { op: 'fade', to: 'black', seconds: 1, at: 'start' },
      '4': { op: 'fade', to: 'clear', seconds: 1 },
      '5': { op: 'flash', color: 'white', count: 1, seconds: 0.3 },
      '6': { op: 'flash', color: 'white', count: 2, seconds: 0.3 },
      '7': { op: 'shake', axis: 'overall', strength: 0.25, seconds: 0.6 },
      '8': { op: 'shake', axis: 'overall', strength: 0.15, seconds: 0.4 },
      '9': { op: 'wash', color: 'white', seconds: 1 },
      '10': { op: 'overlay', slot: 'screenfx', rect: [0, 0, 1280, 720], color: [112, 76, 40], alpha: 0.22 },
      '11': { op: 'overlayOff', slot: 'screenfx' },
      '12': { op: 'overlay', slot: 'screenfx', rect: [0, 0, 1280, 720], color: [128, 128, 128], alpha: 0.45 },
      '13': { op: 'overlayOff', slot: 'screenfx' },
    },
    picActions: {
      '立ち絵全消え': { op: 'standOff', at: 'stand', suppressStand: true },
      '溶明溶暗': [{ op: 'fade', to: 'black', seconds: 0.4 }, { op: 'fade', to: 'clear', seconds: 0.4 }],
      '下から_全身': null, '右側現れ消え': null, '左側現れ消え': null, 'マスク': null,
      '1': null, '2': null, '3': null, '4': null,
      '5': { op: 'standOff', at: 'stand', suppressStand: true },
      '8': null, '9': null, '10': null,
      '14': { op: 'standOff', at: 'stand', whenNoHero: true },
    },
    effects: {
      'ダメージエフェクト': null, '斬撃1': null, '斬撃2': null, '斬撃3': null, 'ハンマー': null, '波動': null, 'エナジードレイン': null,
      '17': { op: 'shake', axis: 'overall', strength: 0.1, seconds: 0.36 }, '18': { op: 'shake', axis: 'overall', strength: 0.1, seconds: 0.36 }, '19': { op: 'shake', axis: 'overall', strength: 0.1, seconds: 0.36 },
      '20': { op: 'shake', axis: 'overall', strength: 0.1, seconds: 0.36 }, '21': { op: 'shake', axis: 'overall', strength: 0.1, seconds: 0.36 }, '22': { op: 'shake', axis: 'overall', strength: 0.1, seconds: 0.36 },
    },
    effectPos: { '中': 'center', '左': 'left', '右': 'right', '1': 'left', '2': 'center', '3': 'right' },
    picSize: { '拡大': null, '通常': null, '2': null, '立ち絵全消え': null },
    backVoice: { attr: 'back_voice', packAttr: 'back_voice_pack', sep: '#', slot: 'back', volume: 1, onMissing: 'keep' },
    scene: { split: 'chains', forkPolicy: 'merge' },
  },
  // arcfam::scre：自有 arc / eomaia 家族的脚本适配器（SCRE 事件流 → 场景）。抄自 web/library/gal/adapters/arcfam-scre.mjs 的 DEFAULT_OPTIONS（漂移由 gal-layout-rules-selftest 把关）
  'arcfam::scre': {
    "resDir": "arc/res",
    "stage": [
      1280,
      720
    ],
    "imageExts": [
      "png",
      "jpg"
    ],
    "audioExts": [
      "ogg",
      "wav",
      "mp3"
    ],
    "overlay": {
      "enabled": true,
      "fit": "cover"
    },
    "speaker": {
      "strip": []
    },
    "extraDirs": []
  },
  // krkr::scn：KiriKiri Z（Hxv4）家族的脚本适配器（PSB 场景 JSON → 场景）。抄自 web/library/gal/adapters/krkr-scn.mjs 的 DEFAULT_OPTIONS（漂移由 gal-layout-rules-selftest 把关）
  'krkr::scn': {
    followGraph:false,
    eventClasses: ['event'],
    scriptDir:'',
      "resDir": "arc/res",
      "stage": [
          1920,
          1080
      ],
      "imageExts": [
          "png",
          "jpg"
      ],
      "audioExts": [
          "ogg",
          "opus",
          "wav",
          "mp3"
      ],
      "wait": {
          "enabled": true,
          "max": 10
      },
      "transitionMax": 3,
      "menuScripts": [
          "^gameloop"
      ],
      "extraDirs": []
  },
  // rscript::gsc：Liar-soft codeX RScript 家族的脚本适配器（GSC 事件流 → 场景）。抄自 web/library/gal/adapters/rscript-gsc.mjs 的 DEFAULT_OPTIONS（漂移由 gal-layout-rules-selftest 把关）
  'rscript::gsc': {
    "resDir": "arc/res",
    "stage": [
      1920,
      1080
    ],
    "eventsDir": "grpe",
    "standDirs": [
      "grpo_bu0",
      "grpo_bu1"
    ],
    "overlayDirs": [
      "grpo_cu"
    ],
    "eventLayers": [
      1
    ],
    "standMinLayer": 11,
    "voiceDir": "voice",
    "soundDir": "wav",
    "bgmDir": "bgm",
    "bgmName": "Track{n2}.wav",
    "audioExts": [
      "ogg",
      "wav"
    ],
    "wait": {
      "enabled": true,
      "max": 10
    },
    "colorImages": true
  },
  // unity::dsm：Unity GameMaterial 系（Calcite）的脚本适配器（解密后的 KAG 风格章节脚本 → 场景）。抄自 web/library/gal/adapters/unity-dsm.mjs 的 DEFAULT_OPTIONS（漂移由 gal-layout-rules-selftest 把关）
  'unity::dsm': {
    "resDir": "arc/res",
    "mediaDirs": [
      "GameMaterial/voice",
      "GameMaterial/sound",
      "GameMaterial/se"
    ],
    "stage": [
      1920,
      1080
    ],
    "voiceDir": "voice",
    "bgmDir": "sound",
    "seDir": "se",
    "audioExts": [
      "ogg",
      "wav",
      "mp3"
    ],
    "standOffsets": {
      "LL": [
        -750,
        0
      ],
      "L": [
        -420,
        0
      ],
      "C": [
        0,
        0
      ],
      "R": [
        420,
        0
      ],
      "RR": [
        750,
        0
      ]
    },
    "standAdjust": {
      "LL": [
        0,
        0
      ],
      "L": [
        -50,
        0
      ],
      "C": [
        0,
        0
      ],
      "R": [
        50,
        0
      ],
      "RR": [
        10,
        0
      ]
    },
    "transitionFade": 0.5,
    "speakerColors": {
      "衛太": "#7ea2ff",
      "ゆめ": "#ffde00",
      "律": "#ff5e5e",
      "夕香": "#e180f2",
      "ヒロイン4": "#ffb321",
      "酔": "#72fb4e",
      "*": "#d2d2d2"
    }
  },
  // mahotan::json：MahotanArchive（まほろば妖女奇譚）的脚本适配器（data/scripts/**.json → 场景）。抄自 web/library/gal/adapters/mahotan-json.mjs 的 DEFAULT_OPTIONS（漂移由 gal-layout-rules-selftest 把关）
  'mahotan::json': {
    "resDir": "arc/res",
    "stage": [
      1920,
      1080
    ],
    "protagonistName": "主人公",
    "protagonistAddress": "主様",
    "headFraction": 0.2,
    "headCenterY": 0.25,
    "transitionOut": 1,
    "transitionIn": 2
  },
  // arcrecord::dialog：ArcRecord_D（幻想天街）的脚本适配器（Dialog.txt 切出来的剧情 JSON → 场景）。抄自 web/library/gal/adapters/arcrecord-dialog.mjs 的 DEFAULT_OPTIONS（漂移由 gal-layout-rules-selftest 把关）
  'arcrecord::dialog': {
    "resDir": "Game",
    "language": "JPN",
    "playerName": "主人公",
    "audioExts": [
      "wav",
      "ogg",
      "mp3"
    ],
    "imageExts": [
      "png",
      "jpg",
      "jpeg"
    ],
    "skipSounds": [
      "Sound/Dialog/Effect_Dialog"
    ],
    "stopMusic": [
      "Sound/BGM/Blank"
    ],
    "roles": {
      "enabled": true,
      "dir": "Hero",
      "idle": "00_Idle",
      "talk": "91_Emo_talk",
      "emoPrefix": "90_Emo",
      "spread": 0.28,
      "skins": {
        "1": "LV2",
        "2": "LV3",
        "default": "LV1"
      }
    },
    "cg": {
      "enabled": true,
      "dir": "CG",
      "anim": ""
    }
  },
  // imys::adv：Imys（AES + UnityFS 里的纯文本剧本）的脚本适配器。抄自 web/library/gal/adapters/imys-adv.mjs 的 DEFAULT_OPTIONS（漂移由 gal-layout-rules-selftest 把关）
  'imys::adv': {
    "resDir": "arc/res",
    "stage": [1920, 1080],
    "imageExts": ["png", "jpg", "jpeg"],
    "audioExts": ["ogg", "wav", "mp3"],
    "wait": { "enabled": true, "max": 10 },
    "tati": { "enabled": true, "stage": [1280, 720], "spacing": 160 },
    "fadeSeconds": 0.5,
    "cgBg": "(^|/)(R18/|hcg_|eve_)"
  },
  // tomoe::arc04：友恵の探偵物語（TinkerBell）的脚本适配器（Arc04.dat 切出来的章节 JSON → 场景）。抄自 web/library/gal/adapters/tomoe-arc04.mjs 的 DEFAULT_OPTIONS（漂移由 gal-layout-rules-selftest 把关）
  'tomoe::arc04': {
    "resDir": "arc/res",
    "imgDir": "img",
    "sndDir": "snd",
    "stage": [
      1920,
      1080
    ],
    "bgLayers": [
      132,
      120,
      127,
      117,
      121,
      9999
    ],
    "imageMode": "reconstructed",
    "layerModel": "engine",
    "retainLayers": true,
    "clearFrom": 816,
    "voiceBase": 0,
    "seBase": 4327,
    "bgmBase": 6017,
    "fade": 0.5,
    "pageMode": "sentence",
    "pageLimit": 12,
    "drawOps": {
      "204": {
        "forms": {
          "*": {
            "id": 2,
            "layer": 4
          }
        }
      }
    },
    "speakerLine": "",
    "maxPatches": 96,
    "speakers": {
      "1": "友恵",
      "2": "真由美",
      "3": "依子",
      "4": "聡子",
      "5": "えみり",
      "6": "豊子",
      "7": "れいか",
      "8": "宇佐美",
      "9": "直美",
      "10": "プリン",
      "11": "のぞみ",
      "12": "るい子",
      "13": "みちる",
      "14": "さおり",
      "15": "香子",
      "16": "ユイナ",
      "17": "カフェ店員",
      "18": "純代",
      "19": "恵子",
      "20": "かおり",
      "21": "じゅん子",
      "22": "えりな",
      "23": "ちひろ"
    }
  },
  // artemis::ast：Artemis 家族的脚本适配器（.ast = Lua 表 → 场景）。抄自 web/library/gal/adapters/artemis-ast.mjs 的 DEFAULT_OPTIONS（漂移由 gal-layout-rules-selftest 把关）
  'artemis::ast': {
  "resDir": "arc/res",
  "scriptDir": "arc/script",
  "stage": [
    1280,
    720
  ],
  "language": "ja",
  "variables": {},
  "colorImages": [
    {
      "match": "^black$",
      "color": [
        0,
        0,
        0
      ]
    },
    {
      "match": "^white$",
      "color": [
        255,
        255,
        255
      ]
    }
  ],
  "speaker": {
    "strip": []
  },
  "imageDirs": {
    "bg": "image/bg",
    "ev": "image/ev",
    "sd": "image/sd",
    "sys": "image/sys"
  },
  "imageExts": [
    "png",
    "jpg",
    "jpeg",
    "webp"
  ],
  "videoExts": [
    "mp4",
    "webm",
    "ogv"
  ],
  "audioExts": [
    "ogg",
    "flac",
    "wav",
    "mp3"
  ],
  "bgmDir": "sound/bgm",
  "seDir": "sound/se",
  "voiceDirs": [
    "sound/vo",
    "sound/vobin"
  ],
  "stand": {
    "enabled": true,
    "dir": "image/fg/_blog",
    "ext": "png",
    "align": "center",
    "useX": true,
    "zoom": 3.3333,
    "xScale": 1.5
  },
  "emote": {
    "enabled": true,
    "dir": "image/fg",
    "ext": "emote.psb",
    "xScale": 1.5,
    "view": "bust",
    "zoom": 0.72,
    "top": 0.04
  },
  "cgDirs": [
    "ev"
  ],
  "layers": {
    "enabled": true,
    "maxFade": 5
  },
  "wait": {
    "enabled": true,
    "max": 10
  },
  "nativePortraitAnimation": {"enabled":true,"interval":3,"frameSeconds":0.035},
  "nativePortraitParts": ["file","face","hoho","ex01","ex02","ex03","ex04","eye","mouth","brow","tear"],
  "extraDirs": []
},
  // bgi::bs：BGI / Ethornell 家族的脚本适配器（BurikoCompiledScript 事件流 → 场景）。抄自 web/library/gal/adapters/bgi-bs.mjs 的 DEFAULT_OPTIONS（漂移由 gal-layout-rules-selftest 把关）
  'bgi::bs': {
    nativeDir: '',
    nativeCharacters: {},
    "resDir": "arc/res",
    "stage": [
      1920,
      1080
    ],
    "colorImages": [
      {
        "match": "^BLACK$",
        "color": [
          0,
          0,
          0
        ]
      },
      {
        "match": "^WHITE$",
        "color": [
          255,
          255,
          255
        ]
      }
    ],
    "speaker": {
      "strip": []
    },
    "text": {
      "stripTags": [
        "<\\/?C\\d*>",
        "<\\/?[A-QS-Z]\\w*>"
      ]
    },
    "voiceFunctions": [
      "_PlayVoice"
    ],
    "bgmFunctions": [
      "_PlayBGM"
    ],
    "seFunctions": [
      "_PlaySE",
      "_PlayStreamSE"
    ],
    "bgFunctions": [
      "_DrawScene"
    ],
    "eventImageFunctions": [
      "_DrawSPR"
    ],
    "eventImageZ": 100,
    "bustFunctions": [
      "_DrawBS"
    ],
    "wait": {
      "enabled": true,
      "max": 10
    },
    "clearBustsOnScene": true,
    "audioExts": [
      "ogg",
      "flac",
      "wav",
      "mp3"
    ],
    "imageExts": [
      "png",
      "jpg",
      "jpeg"
    ],
    "extraDirs": []
  },
  // advhd::ws2：WillPlus AdvHD 家族的脚本适配器（ws2 指令流 → 场景）。抄自 web/library/gal/adapters/advhd-ws2.mjs 的 DEFAULT_OPTIONS（漂移守卫 gal-layout-rules-selftest 会逐键比）；推断的部分见适配器文件头
  'advhd::ws2': {
    "resDir": "arc/res",
    "stage": [
      1280,
      720
    ],
    "layers": [
      {
        "match": "^ev",
        "role": "ev"
      },
      {
        "match": "^bg",
        "role": "bg"
      },
      {
        "match": "^st",
        "role": "st"
      }
    ],
    "colorImages": [
      {
        "match": "^EF_BLACK",
        "color": [
          0,
          0,
          0
        ]
      },
      {
        "match": "^EF_WHITE",
        "color": [
          255,
          255,
          255
        ]
      }
    ],
    "channels": [
      {
        "match": "^char",
        "as": "voice"
      },
      {
        "match": "^bgv",
        "as": "bgvoice",
        "volume": 1
      },
      {
        "match": "^se",
        "as": "se"
      }
    ],
    "channelDefault": "se",
    "speaker": {
      "strip": [
        "^%[A-Za-z]{1,3}"
      ]
    },
    "text": {
      "strip": [
        "%[A-Za-z]"
      ],
      "newline": "\\n"
    },
    "fade": {
      "max": 10
    },
    "flags": {
      "values": {
        "127": 0,
        "999": 0
      },
      "unknown": true
    },
    "regs": {
      "values": {},
      "unknown": 0
    },
    "conditionalJump": "second",
    "functions": {
      "default": "skip",
      "GetMsgSkip": {
        "setFlag": 0
      },
      "ArcGraphicOpenTest": {
        "setFlag": 0
      },
      "openCgBrowser": "drop",
      "openGallery": "drop",
      "openGalleryTitle": "drop",
      "openNmsSaveLoad": "drop",
      "openNameInput": "drop",
      "SetStopSkip": "drop",
      "openSceneSelect": "drop",
      "openCharSelect": "drop"
    },
    "skipFiles": [
      "^LAYER_ORDER$"
    ],
    "ignoreOps": [
      "Unk05",
      "Unk08",
      "Unk0A",
      "Unk0D",
      "Unk0E",
      "Unk13",
      "Unk16",
      "Unk17",
      "Unk19",
      "Unk1B",
      "Unk1D",
      "Unk3D",
      "Unk3E",
      "Unk64",
      "Unk68",
      "UnkFB",
      "UnkFC",
      "UnkFD",
      "CharMessageStart",
      "AddMessageToLog",
      "InitKeyName",
      "LayersList",
      "SetFlag",
      "SetVariable",
      "VariableUnk",
      "VariableUnk32",
      "VariableUnk3",
      "VariableUnk4",
      "VariableUnk51",
      "VariableUnk2",
      "UnkBackground1",
      "UnkBackground2",
      "UnkBackground3",
      "Unk42",
      "Unk43",
      "SoundUnk1",
      "SoundUnk2",
      "SoundEffectUnk30",
      "MusicUnk1",
      "SetMask",
      "ShowGraphic",
      "Effect2",
      "PrepareBackgroundArea",
      "UnkScreen",
      "Unk67",
      "Unk97",
      "UnkAF",
      "UnkB0",
      "SetPnaFile",
      "Unk75",
      "Unk78",
      "Unk7A",
      "Unk7B",
      "Unk84",
      "Unk4A",
      "OpenTitle"
    ],
    "movie": {
      "exts": [
        "mp4",
        "webm",
        "m4v",
        "mov",
        "dat"
      ]
    },
    "timers": {
      "wait": true,
      "max": 10
    },
    "gallery": {
      "functions": [
        "openCgBrowser"
      ],
      "minCalls": 20,
      "pageFlags": [
        105
      ]
    },
    "extraDirs": [],
    "audioExts": [
      "ogg",
      "flac",
      "wav",
      "mp3"
    ],
    "imageExts": [
      "png",
      "jpg",
      "jpeg"
    ],
    "maxReach": 20000
  },
  'otogi-json': {
    root: '',
    lang: 'jp',
    langs: {
      jp: { normal: ['typeadv/MScenes'], adult: ['json'] },
      cn: { normal: ['typeadv/MScenes_TW'], adult: ['jsoncn'] },
      tw: { normal: ['typeadv/MScenes_TW'], adult: ['jsoncn'] },
    },
    protagonist: '人間',
    idPattern: '^\\d+$',
    data: {
      list: 'list.json',
      monsters: 'MasterData/MMonsters.json',
      episodes: 'VieableEpisodeList',
      main: 'Episode/Main',
    },
    index: {
      dirs: [
        'typeadv',
        'chara/still',
        'othersounds',
        'bgm',
        'json',
        'jsoncn',
        'VieableEpisodeList',
        'Episode/Main',
        'icon/chara/icon/png',
      ],
      ext: '\\.(?:png|jpe?g|webp|m4a|mp3|ogg|wav|json|atlas\\.txt)$',
    },
    paths: {
      bg: ['typeadv/bg/adventure/{name}.{ext}', 'typeadv/bg/{name}.{ext}'],
      bgm: ['bgm/{name}.{ext}'],
      voice: ['typeadv/voice/adventure/voice_adventure_{scene}/{name}.{ext}'],
      se: ['typeadv/voice/adventure/voice_adventure_{scene}/{name}.{ext}'],
      adultVoice: ['othersounds/still/{scene}/{name}.{ext}'],
      stand: ['typeadv/CharaStand/Adventure/{monster}/{name}.{ext}'],
      skel: ['chara/still/{scene}/{scene}.json'],
      atlas: ['chara/still/{scene}/{scene}.atlas.txt'],
      icon: ['icon/chara/icon/png/{monster}.{ext}'],
    },
    exts: { image: ['png', 'webp', 'jpg'], audio: ['m4a', 'mp3', 'ogg', 'wav'] },
    positions: { '1': 'narration', '2': 'left', '3': 'right' },
    emotions: {
      '1': 'idle',
      '2': 'sad',
      '3': 'surprise',
      '4': 'angry',
      '5': 'shy',
      '6': 'joy',
      '7': 'idle',
      '8': 'violent',
    },
    stand: {
      body: 'body',
      layers: ['{emotion}_c', '{emotion}'],
      fit: 1,
      duplicate: 'hideOther',
      dim: 0,
    },
    anim: {
      '1': { anim: 'animation1', loop: true },
      '2': { anim: 'animation2', loop: true },
      '3': { anim: 'animation3', loop: false, speed: 0.5, effect: 'climax' },
      '4': { anim: 'animation4', loop: true },
    },
    motion: { fastAbove: 1, fastFactor: 0.75, zero: 0.01 },
    effects: {
      '1': [],
      '2': [{ op: 'wash', color: 'black', seconds: 0.52 }],
      Flash: [{ op: 'wash', color: 'white', seconds: 1.04 }],
      Damage: [{ op: 'wash', color: 'red', seconds: 1.04 }],
      climax: [{ op: 'flash', color: 'white', count: 1, seconds: 3 }],
    },
    text: { sizeMap: {}, breakPattern: '<br\\s*/?>' },
    arrayScenes: 'first',
    sniff: { bytes: 8192, normal: 'MSceneDetails', adult: 'MAdultDetails' },
  },
}
// 有意和适配器 DEFAULT_OPTIONS 不一致的键：{ <适配器 id>: ['a.b.c', …] }（点路径；整棵子树不一致就写子树的路径）。现在没有——表和默认值逐字节一致。
export const RULE_DEVIATIONS = {}

// ======================================================================
// LAYOUTS：游戏 id → 目录配置（固定的知识都在这里；下面的探测函数只做依赖数据的事）
//
// 路径写法（bases / anchors / siblings / markers / scriptRoots.dir / resourceRoots / adapterOptions 里的路径 / count.dir / cover.dir …，都是相对 base 的相对路径）：
//   a/b/c        字面量，只 stat
//   *            通配，只展开一级目录（段内也可以：text* ）；匹配到几个就是几个候选，按名字排序
//   /re/flags    正则段（整段，对这一级的目录项名字匹配）；捕获组可在 scriptRoots 的 id / label 里用 {0}（整个名字）{1}…
//   写成数组     ['TextAsset', '/^easy_dialog-\\d+\\.xml$/i']：每个元素一段（字符串形式里正则段要写成 'TextAsset//re/' 很难看，所以带正则的用数组）
//
// 字段：
//   extends        别名：从另一个 id 继承全部字段，这里写的字段替换继承来的（不要拷贝整份）
//   title / kind   显示名 / 写进 details.kind 的类型名
//   detector       探测函数名（见文件后半 DETECTORS）；autoOrder = 没填 game.id 时的探测顺序（不写 = 只在声明了 game.id 时才走）
//   bases          游戏目录（条目目录）下的候选 base（'' = 条目目录本身），按顺序试；先于搜索
//   searchDepth    都没命中时广度优先搜索的深度
//   anchors        base 下必须全部存在的路径（文件或目录）
//   siblings       base 下至少存在一个的目录（和别的游戏区分用）；空 = 不要求
//   markers        没声明 game.id 时才查：每项必须存在；某一项本身是数组 = 其中任意一个存在就行
//   scriptRoots    脚本根候选 [{ id, dir, label }]：存在的都写（dir 可带通配，一个匹配一个脚本根）；一个都不存在就写第一个
//   resourceRoots  资源根候选：写第一个存在的，都不存在就写第一个（'.' = base 自己）；resourceRootsAll: true = 每个存在的都写（按顺序）；resourceRootsForce: true = 每个候选都写（不管存不存在）
//   adapters       这个游戏默认的适配器 id（导入时用；条目里的适配器和它们没有交集时日志里提醒）
//   ruleTables     数组：写哪些适配器的完整规则表（ADAPTER_RULES[适配器 id]）；ruleOverrides = { <适配器 id>: { 子键: 值 } }：这个游戏自己的差异（深度合并，对象逐键、数组整个替换）
//   engine         { classify, resourceResolve, indexSkip, limits, player }：引擎层通用配置，原样写进 config 顶层（要清掉某个字段就写 [] / {}，引擎的合并是顶层字段整个替换）
//   pending        等真实数据的占位 [{ ref, what, draft }]：只是文档，从不写进 config
//   adapterOptions 适配器参数模板 { <适配器 id>: { <选项>: 值 } }，选项的形状（适配器的契约）不变：
//                    字符串 / 数组 / 数字 = 原样；{ path: [候选…] } = 单个路径字符串（第一个存在的，否则第一个）；
//                    { paths: ['a', '?b'] } = 路径数组（'?' 开头 = 存在才写；不带 ? = 总是写）。路径都相对 base，结果相对条目目录
//   config         固定的引擎字段（scriptExtensions / hiddenDirs / labels / merge / views / groups / dirThumbs / scriptThumbs / scriptIndex / thumbSources（含 forStrip）/ thumbFallback（含 topUp）/ thumbCover / thumbHover / pageSize / namesFiles / thumbsDirs …）
//                    namesFiles / thumbsDirs 的路径相对 base（uviewer 相对 base 的上一层，见 detectUviewerGame）
//   count          数脚本数：[{ dir, ext, depth }]（各项相加）
//   cover          封面规则（路径相对 base，要等于资源根）：{ dir, match, flags, pick: 'first' | 'last' } 或 { dir（可带 *）, files: [...] }，第一个有结果的算
//   avatars        头像图（递归找第一个）：[{ dir, match, flags, dirThumb? }]，dirThumb 里 <dir> <ext> 换成找到的目录 / 扩展名，并写进 config.dirThumbs；找到的第一张也是封面
//   scriptIndexScan 菜单按钮图：[{ dir, rules: [{ pattern, key }] }]：在 dir 下扫匹配的文件，每个含匹配文件的目录各生成一条 config.scriptIndex
//   expectedDirs   base 下应该有的目录，缺了日志里提示
//   nodes          默认节点图（auto）：[[节点 id, 适配器目录引用], …]；写了这个字段就生成节点图（tsk / girlscreation 还会加上现读的分类）
//   notes          识别后打的说明日志
// 所有「列表」字段都是数组；探测函数里没有任何写死的目录名（数据依赖的判断除外）。
// ======================================================================
export const LAYOUTS = {
  "sas5": {
  "title": "SAS5 SEC5 110000",
  "kind": "sas5",
  "detector": "sas5Native",
  "family": "sas5::",
  "bases": [
    ""
  ],
  "searchDepth": 3,
  "anchors": [
    "*.sec5"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "native",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    ""
  ],
  "adapters": [
    "sas5::sec5"
  ],
  "adapterOptions": {
    "sas5::sec5": {
      "dir": {
        "path": [
          "arc"
        ]
      }
    }
  },
  "ruleTables": [
    "sas5::sec5"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptExt": "sas5",
      "mode": "hybrid",
      "format": "sas5",
      "flat": false,
      "rules": [],
      "maxEntries": 300000,
      "maxTotalMB": 8192,
      "scriptDecoder": "sas5-sec5"
    }
  },
  "config": {
    "scriptExtensions": [
      "sas5"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "overlays": true,
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "scanSteps": 300,
      "max": 3
    },
    "sceneMarkers": [
      {
        "label": "中途开始",
        "kind": "cmd",
        "op": "label",
        "match": ".",
        "pick": "each",
        "max": 48
      }
    ],
    "pageSize": 100,
    "thumbRender": {
      "enabled": true
    }
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".sas5",
      "depth": 8
    }
  ],
  "cover": [
    {
      "dir": ".",
      "match": "\\.(?:png|jpe?g|webp|ico)$",
      "flags": "i",
      "pick": "first",
      "fromMedia": true
    }
  ],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "SAS5 SEC5 110000；主脚本按配套资源前缀选择，图像差分与 WAR/WAR2 按需读取；未知演出保留脚本偏移诊断。同根 SEP5 累计补丁按编号选择最新，基于原 SEC5 还原；日历 / DLC 独立按角色列出。"
  ]
},
  "ciel": {
  "title": "Ciel / RPM",
  "kind": "ciel",
  "detector": "cielNative",
  "family": "ciel::",
  "bases": [
    ""
  ],
  "searchDepth": 3,
  "anchors": [
    "*.exe"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "native",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    ""
  ],
  "adapters": [
    "ciel::txt"
  ],
  "adapterOptions": {
    "ciel::txt": {
      "dir": {
        "path": [
          "arc"
        ]
      }
    }
  },
  "ruleTables": [
    "ciel::txt"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptExt": "ciel",
      "mode": "hybrid",
      "format": "ciel",
      "flat": false,
      "rules": [],
      "maxEntries": 200000,
      "maxTotalMB": 8192,
      "scriptDecoder": "ciel-txt"
    }
  },
  "config": {
    "scriptExtensions": [
      "ciel"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "overlays": true,
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "scanSteps": 300,
      "max": 3
    },
    "sceneMarkers": [
      {
        "label": "中途开始",
        "kind": "cmd",
        "op": "label",
        "match": ".",
        "pick": "each",
        "max": 48
      }
    ],
    "pageSize": 100,
    "thumbRender": {
      "enabled": true
    }
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".ciel",
      "depth": 8
    }
  ],
  "cover": [
    {
      "dir": ".",
      "match": "\\.(?:png|jpe?g|webp|ico)$",
      "flags": "i",
      "pick": "first",
      "fromMedia": true
    }
  ],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "Ciel 原生文本；RPM 图片/语音与BMP封装影片按需解码。未支持命令保留源脚本行号；合集的资源共享由路径规则配置。"
  ],
  "sharedRules": [
    {
      "path": "(^|/)(?:FaultSA|フォルト[!！]{2}[SＳ][AＡ])/?$",
      "sources": {
        "フォルト！！Ａ": [
          {
            "dir": "フォルト！！Ｓ"
          }
        ],
        "フォルト！！Ｓ": [
          {
            "dir": "フォルト！！Ａ",
            "prefix": "FA_"
          }
        ]
      }
    }
  ]
},
  "crowd": {
  "title": "CROWD / ANIM",
  "kind": "crowd",
  "detector": "crowdNative",
  "family": "crowd::",
  "bases": [
    "",
    "data"
  ],
  "searchDepth": 3,
  "anchors": [
    "*_sce.dat"
  ],
  "siblings": [],
  "markers": [
    "*_system.dat"
  ],
  "scriptRoots": [
    {
      "id": "native",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    ""
  ],
  "adapters": [
    "crowd::sce"
  ],
  "adapterOptions": {
    "crowd::sce": {
      "dir": {
        "path": [
          "arc"
        ]
      }
    }
  },
  "ruleTables": [
    "crowd::sce"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptExt": "crowd",
      "mode": "hybrid",
      "format": "crowd",
      "flat": false,
      "rules": [],
      "maxEntries": 200000,
      "maxTotalMB": 8192,
      "scriptDecoder": "crowd-sce"
    }
  },
  "config": {
    "scriptExtensions": [
      "crowd"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "overlays": true,
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "scanSteps": 300,
      "max": 3
    },
    "sceneMarkers": [],
    "pageSize": 100,
    "thumbRender": {
      "enabled": true
    }
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".crowd",
      "depth": 8
    }
  ],
  "cover": [
    {
      "dir": ".",
      "match": "\\.(?:png|jpe?g|webp|ico)$",
      "flags": "i",
      "pick": "first",
      "fromMedia": true
    }
  ],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "CROWD / ANIM 原生 *_sce.dat：操作码表从游戏自己的 exe 读取；GAX / EOG / PCK / psbpack（E-mote）按需解码。回想 = MemNN 到 VideoEnd，剧情按流程图节点 NNN-NNN 分脚本。抖动、色彩层、模糊、缩放等原生演出保留脚本偏移诊断。"
  ]
},
  "softpal": {
  "title": "Softpal / PAC / Sv20",
  "kind": "softpal",
  "detector": "classicNative",
  "family": "softpal::",
  "bases": [
    ""
  ],
  "searchDepth": 3,
  "anchors": [
    "data.pac"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "native",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    ""
  ],
  "adapters": [
    "softpal::src"
  ],
  "adapterOptions": {
    "softpal::src": {
      "dir": {
        "path": [
          "arc"
        ]
      }
    }
  },
  "ruleTables": [
    "softpal::src"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptExt": "softpal",
      "mode": "hybrid",
      "format": "softpal",
      "flat": false,
      "rules": [],
      "maxEntries": 200000,
      "maxTotalMB": 8192,
      "scriptDecoder": "softpal-src"
    }
  },
  "config": {
    "scriptExtensions": [
      "softpal"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "overlays": true,
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "scanSteps": 300,
      "max": 3
    },
    "sceneMarkers": [
      {
        "label": "场景切换",
        "kind": "cmd",
        "op": "overlay",
        "match": "softpal:",
        "pick": "each",
        "max": 24
      }
    ],
    "pageSize": 100,
    "thumbRender": {
      "enabled": true
    }
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".softpal",
      "depth": 8
    }
  ],
  "cover": [
    {
      "dir": ".",
      "match": "\\.(?:png|jpe?g|webp|ico)$",
      "flags": "i",
      "pick": "first",
      "fromMedia": true
    }
  ],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "Sv20 原生剧本；图像和声音按需读取，源档案不变。未支持命令记录原脚本偏移。"
  ]
},
  "qlie": {
  "title": "QLIE / FilePack",
  "kind": "qlie",
  "detector": "classicNative",
  "family": "qlie::",
  "bases": [
    ""
  ],
  "searchDepth": 3,
  "anchors": [
    "GameData/data0.pack"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "native",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    ""
  ],
  "adapters": [
    "qlie::scene"
  ],
  "adapterOptions": {
    "qlie::scene": {
      "dir": {
        "path": [
          "arc"
        ]
      }
    }
  },
  "ruleTables": [
    "qlie::scene"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptExt": "qlie",
      "mode": "hybrid",
      "format": "qlie",
      "flat": false,
      "rules": [],
      "maxEntries": 200000,
      "maxTotalMB": 8192,
      "scriptDecoder": "qlie-scene"
    }
  },
  "config": {
    "scriptExtensions": [
      "qlie"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "overlays": true,
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "scanSteps": 300,
      "max": 3
    },
    "sceneMarkers": [
      {
        "label": "场景切换",
        "kind": "cmd",
        "op": "overlay",
        "match": "qlie:",
        "pick": "each",
        "max": 24
      }
    ],
    "pageSize": 100,
    "thumbRender": {
      "enabled": true
    }
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".qlie",
      "depth": 8
    }
  ],
  "cover": [
    {
      "dir": ".",
      "match": "\\.(?:png|jpe?g|webp|ico)$",
      "flags": "i",
      "pick": "first",
      "fromMedia": true
    }
  ],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "仅展开剧情索引；原始图片和音频按请求读取。未支持指令保留源脚本/行号诊断。"
  ]
},
  "fvp": {
  "title": "FAVORITE / FVP",
  "kind": "fvp",
  "detector": "classicNative",
  "family": "fvp::",
  "bases": [
    ""
  ],
  "searchDepth": 3,
  "anchors": [
    "*.hcb"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "native",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    ""
  ],
  "adapters": [
    "fvp::hcb"
  ],
  "adapterOptions": {
    "fvp::hcb": {
      "dir": {
        "path": [
          "arc"
        ]
      }
    }
  },
  "ruleTables": [
    "fvp::hcb"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptExt": "fvp",
      "mode": "hybrid",
      "format": "fvp",
      "flat": false,
      "rules": [],
      "maxEntries": 200000,
      "maxTotalMB": 8192,
      "scriptDecoder": "fvp-hcb"
    }
  },
  "config": {
    "scriptExtensions": [
      "fvp"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "overlays": true,
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "scanSteps": 300,
      "max": 3
    },
    "sceneMarkers": [
      {
        "label": "场景切换",
        "kind": "cmd",
        "op": "overlay",
        "match": "fvp:",
        "pick": "each",
        "max": 24
      }
    ],
    "pageSize": 100,
    "thumbRender": {
      "enabled": true
    }
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".fvp",
      "depth": 8
    }
  ],
  "cover": [
    {
      "dir": ".",
      "match": "\\.(?:png|jpe?g|webp|ico)$",
      "flags": "i",
      "pick": "first",
      "fromMedia": true
    }
  ],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "仅展开剧情索引；原始图片和音频按请求读取。未支持指令保留源脚本/行号诊断。"
  ]
},
  "ast": {
  "title": "AST / ARC1-2",
  "kind": "ast",
  "detector": "classicNative",
  "family": "ast::",
  "bases": [
    ""
  ],
  "searchDepth": 3,
  "anchors": [
    "system"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "native",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    ""
  ],
  "adapters": [
    "ast::adv"
  ],
  "adapterOptions": {
    "ast::adv": {
      "dir": {
        "path": [
          "arc"
        ]
      }
    }
  },
  "ruleTables": [
    "ast::adv"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptExt": "ast",
      "mode": "hybrid",
      "format": "ast",
      "flat": false,
      "rules": [],
      "maxEntries": 200000,
      "maxTotalMB": 8192,
      "scriptDecoder": "ast-adv"
    }
  },
  "config": {
    "scriptExtensions": [
      "ast"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "overlays": true,
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "scanSteps": 300,
      "max": 3
    },
    "sceneMarkers": [
      {
        "label": "场景切换",
        "kind": "cmd",
        "op": "overlay",
        "match": "ast:",
        "pick": "each",
        "max": 24
      }
    ],
    "pageSize": 100,
    "thumbRender": {
      "enabled": true
    }
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".ast",
      "depth": 8
    }
  ],
  "cover": [
    {
      "dir": ".",
      "match": "\\.(?:png|jpe?g|webp|ico)$",
      "flags": "i",
      "pick": "first",
      "fromMedia": true
    }
  ],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "仅展开剧情索引；原始图片和音频按请求读取。未支持指令保留源脚本/行号诊断。"
  ]
},

  "noncolor": {
  "title": "NonColor ACV1 / Honey",
  "kind": "noncolor",
  "detector": "classicNative",
  "family": "noncolor::",
  "bases": [
    ""
  ],
  "searchDepth": 3,
  "anchors": [
    "script.dat",
    "arc0.dat"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "native",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    ""
  ],
  "adapters": [
    "noncolor::script"
  ],
  "adapterOptions": {
    "noncolor::script": {
      "dir": {
        "path": [
          "arc"
        ]
      }
    }
  },
  "ruleTables": [
    "noncolor::script"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptExt": "noncolor",
      "mode": "hybrid",
      "format": "noncolor",
      "flat": false,
      "rules": [],
      "maxEntries": 200000,
      "maxTotalMB": 8192,
      "scriptDecoder": "noncolor-script"
    }
  },
  "config": {
    "scriptExtensions": [
      "noncolor"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "overlays": true,
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "scanSteps": 300,
      "max": 3
    },
    "sceneMarkers": [
      {
        "label": "场景切换",
        "kind": "cmd",
        "op": "bg",
        "match": "ev/|EV_|evbase|evface|hani",
        "pick": "each",
        "max": 8
      }
    ],
    "pageSize": 100,
    "thumbRender": {
      "enabled": true
    }
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".noncolor",
      "depth": 2
    }
  ],
  "cover": [
    {
      "dir": ".",
      "match": "\\.(?:png|jpe?g|webp|ico)$",
      "flags": "i",
      "pick": "first",
      "fromMedia": true
    }
  ],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "资源按请求解密；已支持的剧情/组合图/语音之外，未支持指令记录脚本和源行诊断。"
  ]
},
  "kag": {
  "title": "KiriKiri KAG / named XP3",
  "kind": "kag",
  "detector": "classicNative",
  "family": "kag::",
  "bases": [
    ""
  ],
  "searchDepth": 3,
  "anchors": [
    "data.xp3",
    "voice.xp3"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "native",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    ""
  ],
  "adapters": [
    "kag::ks"
  ],
  "adapterOptions": {
    "kag::ks": {
      "dir": {
        "path": [
          "arc"
        ]
      }
    }
  },
  "ruleTables": [
    "kag::ks"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptExt": "kag",
      "mode": "hybrid",
      "format": "kag",
      "flat": false,
      "rules": [],
      "maxEntries": 200000,
      "maxTotalMB": 8192,
      "scriptDecoder": "kag-ks"
    }
  },
  "config": {
    "scriptExtensions": [
      "kag"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "overlays": true,
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "scanSteps": 300,
      "max": 3
    },
    "sceneMarkers": [
      {
        "label": "场景切换",
        "kind": "cmd",
        "op": "overlay",
        "match": "ev/|EV_|evbase|evface|hani",
        "pick": "each",
        "max": 8
      }
    ],
    "pageSize": 100,
    "thumbRender": {
      "enabled": true
    }
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".kag",
      "depth": 2
    }
  ],
  "cover": [
    {
      "dir": ".",
      "match": "\\.(?:png|jpe?g|webp|ico)$",
      "flags": "i",
      "pick": "first",
      "fromMedia": true
    }
  ],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "资源按请求解密；已支持的剧情/组合图/语音之外，未支持指令记录脚本和源行诊断。"
  ]
},
  djibril:{
    title:'電脳天使ジブリール',kind:'djibril',detector:'djibril',family:'djibril::',autoOrder:133.5,
    bases:['','dennou-djibril'],searchDepth:5,anchors:['res/json/adv/common/Character.json','res/json/adv/script','list.json'],siblings:[],markers:[],
    adapters:['djibril-json'],scriptRoots:[{id:'main',dir:'res/json/adv/script',label:'角色剧情'},{id:'prologue',dir:'序章/res/json/adv/script',label:'序章'}],resourceRoots:['.'],adapterOptions:{'djibril-json':{root:{path:['.']}}},ruleTables:['djibril-json'],ruleOverrides:{},
    config:{scriptExtensions:['json'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'CG 开始',kind:'cmd',op:'overlay',match:'/bg/still/',pick:'each',max:8}],pageSize:100},
    engine:{limits:{walkFiles:400000,walkDepth:8}},count:[{dir:'res/json/adv/script',ext:'.json',depth:1},{dir:'序章/res/json/adv/script',ext:'.json',depth:1}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:['res/pc'],notes:['按原始角色表与场景标题组织角色 / 服装 / 场景；角色与服装使用各自头像；支持表情图集合成、原始语音与 CG 缩略图；未知指令保留诊断'],
  },
  unite:{
    title:'RPG Maker Unite',kind:'unite',detector:'unityNative',family:'unite::',autoOrder:137.2,
    bases:['','*_Data','Game/*_Data'],searchDepth:5,anchors:['StreamingAssets/aa/catalog.bin','Managed/RPGMaker.CodeBase.CoreSystem.dll'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'Unite 剧情'}],resourceRoots:['arc/res'],adapters:['rpgmaker-unite'],adapterOptions:{'rpgmaker-unite':{dir:{path:['arc']}}},ruleTables:['rpgmaker-unite'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'rpgmaker-unite',scriptExt:'unite',mode:'hybrid',format:'unity-native',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['unite'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'CG 切换',kind:'cmd',op:'overlay',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.unite',depth:3}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['Unite 的 UUID/字符串参数先转换，再复用 RPG 静态阅读器；支持 VoiceEvent / 原生选择支；未读取存档的条件需手动选择，不渲染 Unite 地图探索或战斗'],
  },
  utageNative:{
    title:'Utage 原生 Unity',kind:'utage',detector:'unityNative',family:'utage::',autoOrder:137.1,
    bases:['','*_Data','Game/*_Data'],searchDepth:5,anchors:['resources.assets','Managed/Utage.dll'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'Utage 剧情'}],resourceRoots:[''],adapters:['utage::native'],adapterOptions:{'utage::native':{dir:{path:['arc']}}},ruleTables:['utage::native'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'unity-utage',scriptExt:'json',mode:'hybrid',format:'unity-native',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['json'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'CG 切换',kind:'cmd',op:'overlay',match:'(?:hcg|eventcg)',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.json',depth:2}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['读取原生 Utage 工作簿和 ResourceManager 精确路径；原生回想表生成特殊场景；Cubism 纹理和动作按预制体引用匹配'],
  },
  musica:{
    title:'Musica 原生 PAZ / SC',kind:'musica',detector:'classicNative',family:'musica::',
    bases:[''],searchDepth:3,anchors:['scr.paz'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'Musica 剧情'}],resourceRoots:[''],adapters:['musica::sc'],adapterOptions:{'musica::sc':{dir:{path:['arc']}}},ruleTables:['musica::sc'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'musica',scriptExt:'musica',mode:'hybrid',format:'musica',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['musica'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'CG 切换',kind:'cmd',op:'overlay',match:'/Stages/' ,pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.musica',depth:2}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['PAZ 分卷只读，图声按请求解密；回想入口来自原生 include/label；复杂效果记录源脚本及行号，无运行时依赖下载'],
  },
  catsystem2:{
    title:'CatSystem2 原生 INT / CST / HG3 / E-mote',kind:'catsystem2',detector:'classicNative',family:'catsystem2::',
    bases:[''],searchDepth:3,anchors:['scene.int'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'CatSystem 剧情'}],resourceRoots:[''],adapters:['catsystem2::cst'],adapterOptions:{'catsystem2::cst':{dir:{path:['arc']}}},ruleTables:['catsystem2::cst'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'catsystem2',scriptExt:'catsystem2',mode:'hybrid',format:'catsystem2',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['catsystem2'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'CG 切换',kind:'cmd',op:'overlay',match:'(?:/Images/e_|/Images/ev|/Composites/e_)' ,pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.catsystem2',depth:2}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['读取原生 KIF/INT、CST、HG3及PSZ；根目录补丁按数字顺序覆盖，keySources可显式配置；未支持指令记录源脚本及偏移'],
  },
  catsystem:{
    title:'CatSystem Unity CSTX / ATX / E-mote',kind:'catsystem',detector:'classicNative',family:'catsystem::',
    bases:[''],searchDepth:3,anchors:['CatSystem/data_01.dat'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'CatSystem 剧情'}],resourceRoots:[''],adapters:['catsystem::cstx'],adapterOptions:{'catsystem::cstx':{dir:{path:['arc']}}},ruleTables:['catsystem::cstx'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'catsystem',scriptExt:'catsystem',mode:'hybrid',format:'catsystem',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['catsystem'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'CG 切换',kind:'cmd',op:'overlay',match:'(?:/h/|/event/|ev)' ,pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.catsystem',depth:2}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['读取原生 DAT / CSTX、ATX 拼图与 E-mote 模型；未支持的指令记录源脚本及偏移'],
  },
  exhibit:{
    title:'ExHIBIT RLD v3 / GYU',kind:'exhibit',detector:'classicNative',family:'exhibit::',
    bases:[''],searchDepth:3,anchors:['ExHIBIT.ini','resident.dll'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'ExHIBIT 剧情'}],resourceRoots:[''],adapters:['exhibit::rld'],adapterOptions:{'exhibit::rld':{dir:{path:['arc']}}},ruleTables:['exhibit::rld'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptExt:'exhibit',mode:'hybrid',format:'exhibit',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['exhibit'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'CG 切换',kind:'cmd',op:'bg',match:'(?:HG|EV|ev/)',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.exhibit',depth:2}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['读取原生 ExHIBIT RLD、GYU 和 GRP 语音；原生回想入口分类；未支持的指令记录脚本、偏移和操作码'],
  },
  systemc:{
    title:'SystemC ACT / FPK',kind:'systemc',detector:'classicNative',family:'systemc::',
    bases:[''],searchDepth:3,anchors:['data.fpk'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'SystemC 剧情'}],resourceRoots:[''],adapters:['systemc::act'],adapterOptions:{'systemc::act':{dir:{path:['arc']}}},ruleTables:['systemc::act'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptExt:'systemc',mode:'hybrid',format:'systemc',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['systemc'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'CG 切换',kind:'cmd',op:'bg',match:'(?:HG|EV|ev/)',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.systemc',depth:2}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['读取 FPK 内保留的 ACT 作者源码及回想入口；仅编译 SPT 的版本暂不支持；未支持的指令按源行记录诊断'],
  },
  wadv:{
    title:'WAdvSystem 原生 Unity',kind:'wadv',detector:'unityNative',family:'wadv::',
    bases:['','*_Data','Game/*_Data'],searchDepth:5,anchors:['resources.assets','Managed/Assembly-CSharp.dll'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'WAdvSystem 剧情'}],resourceRoots:[''],adapters:['wadv::table'],adapterOptions:{'wadv::table':{dir:{path:['arc']}}},ruleTables:['wadv::table'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'wadv',scriptExt:'wadv',mode:'hybrid',format:'unity-native',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['wadv'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'CG 切换',kind:'cmd',op:'spine',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.wadv',depth:2}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['读取原生 WAdvSystem 剧情表和回想入口；Unity/Spine按原始预制体坐标渲染；未支持的指令按源行记录诊断'],
  },
  resister:{
    title:'ReSister 原生 Unity',kind:'resister',detector:'unityNative',family:'resister::',
    bases:['','*_Data','Game/*_Data'],searchDepth:5,anchors:['resources.assets','il2cpp_data/Metadata/global-metadata.dat'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'ReSister 剧情'}],resourceRoots:[''],adapters:['resister::unity'],adapterOptions:{'resister::unity':{dir:{path:['arc']}}},ruleTables:['resister::unity'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'resister',scriptExt:'resister',mode:'hybrid',format:'unity-native',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['resister'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'原生动作',kind:'cmd',op:'live2d',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.resister',depth:4}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['ReSister 原生剧情、21 个 Live2D 互动场景及独立语音分组；原生经营/解锁/积累状态机未模拟，保留源行诊断'],
  },
  celltalk:{
    title:'CellTalk 原生 Unity',kind:'celltalk',detector:'unityNative',family:'celltalk::',
    bases:['','*_Data','Game/*_Data'],searchDepth:5,anchors:['resources.assets','il2cpp_data/Metadata/global-metadata.dat'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'CellTalk 剧情'}],resourceRoots:[''],adapters:['celltalk::native'],adapterOptions:{'celltalk::native':{dir:{path:['arc']}}},ruleTables:['celltalk::native'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'celltalk',scriptExt:'cell',mode:'hybrid',format:'unity-native',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['cell'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'画面切换',kind:'cmd',op:'overlay',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.cell',depth:4}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['CellTalk 原生控制器静态预览；仅核对的 metadata 版本；存档条件手动选择，未还原演出报告 native 地址'],
  },
  kaiju:{
    title:'Kaiju Princess 原生 Unity',kind:'kaiju',detector:'unityNative',family:'kaiju::',
    bases:['','*_Data','Game/*_Data'],searchDepth:5,anchors:['data.unity3d','Managed/drama-runtime.dll'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'Kaiju 原生剧情 / 互动'}],resourceRoots:[''],adapters:['kaiju::unity'],adapterOptions:{'kaiju::unity':{dir:{path:['arc']}}},ruleTables:['kaiju::unity'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'kaiju',scriptExt:'kaiju',mode:'hybrid',format:'unity-native',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['kaiju'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'原生动作',kind:'cmd',op:'spine',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.kaiju',depth:4}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['读取本地 data.unity3d 索引、Drama XML、语言表及 Spine JSON；回想表汇总特殊场景，互动按原生动作和部位经验阶段预览；不执行游戏代码、不读写存档'],
  },
  unityspine:{
    title:'Unity Spine 原生CG / 互动片段',kind:'unityspine',detector:'unityNative',family:'unityspine::',
    bases:['','*_Data','Game/*_Data'],searchDepth:5,anchors:['resources.assets','globalgamemanagers'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'Unity Spine 原生CG / 对话'}],resourceRoots:[''],adapters:['unityspine::gallery'],adapterOptions:{'unityspine::gallery':{dir:{path:['arc']}}},ruleTables:['unityspine::gallery'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'unity-spine-gallery',scriptExt:'uspine',mode:'hybrid',format:'unity-native',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['uspine'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'原生动作',kind:'cmd',op:'spine',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.uspine',depth:4}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['读取原生CG场景、互动片段、原始对话/配音及 Spine 多轨道；原生按钮连续互动、已知状态自动判断；未知存档数值手动选择，未模拟经营及触摸控制器'],
  },
  catpaw:{
    title:'CatPaw future / underworld 原生 Unity',kind:'catpaw',detector:'unityNative',family:'catpaw::',
    bases:['','*_Data','Game/*_Data'],searchDepth:5,anchors:['resources.assets','globalgamemanagers'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'CatPaw 原生剧情'}],resourceRoots:[''],adapters:['catpaw::script'],adapterOptions:{'catpaw::script':{dir:{path:['arc']}}},ruleTables:['catpaw::script'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'catpaw',scriptExt:'catpaw',mode:'hybrid',format:'unity-native',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['catpaw'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'原生动作',kind:'cmd',op:'live2d',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.catpaw',depth:4}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['读取 CatPaw future / underworld 的本地 SENS 资源、剧情/回想表及 I2 翻译；Live2D 动作由原生 Animator 精确引用；未还原演出记录源行诊断'],
  },
  orcx:{
    title:'OrcX 原生 Unity',kind:'orcx',detector:'unityNative',family:'orcx::',autoOrder:136.8,
    bases:['','*_Data','Game/*_Data'],searchDepth:5,anchors:['StreamingAssets/Common/commondynamic_assets_scenario_sc.bundle','StreamingAssets/Main/maindynamic_assets_scenario_sc.bundle'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'OrcX 剧情'}],resourceRoots:[''],adapters:['orcx::script'],adapterOptions:{'orcx::script':{dir:{path:['arc']}}},ruleTables:['orcx::script'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'orcx',scriptExt:'orcx',mode:'hybrid',format:'unity-native',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['orcx'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'画面切换',kind:'cmd',op:'overlay',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.orcx',depth:4}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['读取 OrcX 原生多语言剧情及 AssetBundle 精确资源名；图片与语音按需解码；尚未核对的演出指令保留行号诊断'],
  },
  rexex:{
    title:'RexEX 原生 Unity',kind:'rexex',detector:'unityNative',family:'rexex::',autoOrder:136.9,
    bases:['','*_Data','Game/*_Data'],searchDepth:5,anchors:['StreamingAssets/asset_00_text','Managed/Assembly-CSharp.dll'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'RexEX 剧情'}],resourceRoots:[''],adapters:['rexex::event'],adapterOptions:{'rexex::event':{dir:{path:['arc']}}},ruleTables:['rexex::event'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'rexex',scriptExt:'rex',mode:'hybrid',format:'unity-native',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['rex'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'画面切换',kind:'cmd',op:'overlay',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.rex',depth:4}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['读取 RexEX 原生事件 TSV 和 Unity bundle；开发中：未还原指令记录事件 Seq / EventNo，不能视为完整原版执行'],
  },
  naninovel:{
    title:'Naninovel 原生 Unity',kind:'naninovel',detector:'unityNative',family:'naninovel::',autoOrder:137,
    bases:['','*_Data','Game/*_Data'],searchDepth:5,anchors:['resources.assets','Managed/Elringus.Naninovel.Runtime.dll'],siblings:[],markers:[],
    scriptRoots:[{id:'native',dir:'arc/script',label:'Naninovel 剧情'}],resourceRoots:[''],adapters:['naninovel::script'],adapterOptions:{'naninovel::script':{dir:{path:['arc']}}},ruleTables:['naninovel::script'],ruleOverrides:{},
    engine:{classify:[],containers:{enabled:true,dir:'arc',scan:['.'],scriptDecoder:'naninovel',scriptExt:'nani',mode:'hybrid',format:'unity-native',flat:false,rules:[],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['nani'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg'],scanSteps:300,max:3},sceneMarkers:[{label:'画面切换',kind:'cmd',op:'overlay',pick:'each',max:8}],pageSize:100},
    count:[{dir:'arc/script',ext:'.nani',depth:4}],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],avatars:[],expectedDirs:[],notes:['读取原生 Naninovel playlist / 配置 / Addressables；图片和声音按需读取，未还原命令报告原始脚本及行号'],
  },
  age: {
    title: 'AGE SYS4', kind: 'age', detector: 'age', family: 'age::',
    bases: [''], searchDepth: 6, anchors: ['SYS4INI.BIN', '/^.*\\.alf$/i'], siblings: [], markers: [],
    scriptRoots: [{ id: 'age', dir: 'age/script', label: 'AGE 剧情' }], resourceRoots: ['.'],
    adapters: ['age::sys4'], adapterOptions: { 'age::sys4': { root: { path: ['.'] }, resDir: { path: ['age/res'] } } },
    ruleTables: ['age::sys4'], ruleOverrides: {'age::sys4':{unverifiedPolicy:'preview',partialPreview:true}},
    engine: { classify: [], containers: { enabled: true, dir: 'age', scan: ['.'], scriptDecoder: 'age-sys4', scriptExt: 'age', mode: 'hybrid', format: 'age', flat: false, rules: [{ match: '\\.alf$' }], maxEntries: 200000, maxTotalMB: 8192 } },
    config: { scriptExtensions: ['age'], namesFiles: [], thumbsDirs: [], hiddenDirs: [], labels: { sys4ini: '主包' }, merge: [],
      views: [{ parent: '', as: 'special', label: '特殊场景', dirs: ['*'], on: 'name', match: '^(?:\\$\\d+\\$)?SP\\d+[A-Z]*$', exclusive: false, badges: {} }],
      sceneMarkers: [{ label: 'CG 开始', kind: 'cmd', op: 'overlay', match: '(?:^|/)(?:\\$\\d+\\$)?(?:EV|CG)', pick: 'each', max: 6 }, { label: 'BGM 切换', kind: 'cmd', op: 'bgm', pick: 'each', max: 4 }],
      groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { overlays: true, prefer: ['cg', 'stand', 'bg'] }, pageSize: 100 },
    count: [{ dir: 'age/script', ext: '.age', depth: 3 }], avatars: [], expectedDirs: [],
    cover: [{ dir: '.', match: '\\.(?:png|jpe?g|webp|ico)$', flags: 'i', pick: 'first', fromMedia: true }],
    notes: ['AGE 为诊断播放：已验证版本自动读取原生标量初始化；首页选择「开场 SN0000」；内部例程不列为剧情，未知指令在右下诊断记录，不能视为完整原版还原', 'AGE 主包/追加包索引分别维护；资源按需解码，临时音频保留在 age/cache；尚未支持的场景指令会报告脚本和偏移，不能把成功导入当作完整播放验证通过'],
  },
 sakana:{
  "title": "SakanaGL KAG",
  "kind": "sakana",
  "detector": "sakana",
  "family": "sakana::",
  "autoOrder": 139.994,
  "bases": [
    ""
  ],
  "searchDepth": 3,
  "anchors": [
    "pkg",
    "sakanagl.dll"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "story",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    "arc/res"
  ],
  "adapters": [
    "sakana::ks"
  ],
  "adapterOptions": {
    "sakana::ks": {
      "resDir": {
        "path": [
          "arc/res"
        ]
      },
      "scriptDir": {
        "path": [
          "arc/script"
        ]
      }
    }
  },
  "ruleTables": [
    "sakana::ks"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "resourceResolve": {},
    "limits": {
      "walkFiles": 800000,
      "sampleFiles": 20000,
      "sampleBytes": 262144,
      "scriptBytes": 67108864
    },
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "pkg"
      ],
      "format": "sakana",
      "mode": "hybrid",
      "flat": true,
      "scriptExt": "sakana",
      "scriptDecoder": "sakana",
      "rules": [
        {
          "match": "\\.sx$",
          "kinds": [
            "script",
            "res"
          ]
        }
      ],
      "maxEntries": 200000,
      "maxTotalMB": 8192
    }
  },
  "config": {
    "scriptExtensions": [
      "sakana"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "prefer": [
        "cg",
        "stand",
        "bg"
      ]
    },
    "sceneMarkers": [
      {
        "label": "CG 开始",
        "kind": "cmd",
        "op": "bg",
        "match": "img/cg/",
        "pick": "each",
        "max": 6
      }
    ],
    "pageSize": 100
  },
  "count": [],
  "avatars": [],
  "expectedDirs": [],
  "cover": [],
  "notes": [
    "SX索引与存储只读；真实CG/角色/回想表和UI层表。剧情选择跳转复用通用播放器，静态表情首帧；不执行Squirrel/SCP代码，不安装运行时。"
  ]
},
 "krkr::twiv":{
  "extends": "krkr",
  "title": "ツヴァイトリガー",
  "autoOrder": null,
  "scriptArchive": "data.xp3",
  "bases": [
    ""
  ],
  "anchors": [
    "data.xp3",
    "fgimage.xp3",
    "evimage.xp3"
  ],
  "markers": [],
  "adapterOptions": {
    "krkr::scn": {
      "resDir": {
        "path": [
          "arc/res"
        ]
      },
      "scriptDir": {
        "path": [
          "arc/script"
        ]
      }
    }
  },
  "ruleOverrides": {
    "krkr::scn": {
      "followGraph": true,
      "eventClasses": ["event", "eventx"],
      "scriptDir": "arc/script"
    }
  },
  "engine": {
    "classify": [],
    "resourceResolve": {},
    "limits": {
      "walkFiles": 800000,
      "sampleFiles": 20000,
      "sampleBytes": 262144,
      "scriptBytes": 67108864
    },
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptDecoder": "krkr-scn",
      "scriptExt": "krkr",
      "mode": "hybrid",
      "format": "krkr",
      "flat": true,
      "rules": [
        {
          "match": "^(?:data|patch\\d*)\\.xp3$",
          "kinds": [
            "script",
            "res"
          ]
        },
        {
          "match": "\\.xp3$",
          "kinds": [
            "res"
          ]
        }
      ],
      "maxEntries": 200000,
      "maxTotalMB": 8192
    }
  },
  "config": {
    "scriptExtensions": [
      "krkr"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "prefer": [
        "cg",
        "stand",
        "bg"
      ]
    },
    "sceneMarkers": [
      {
        "label": "CG 开始",
        "kind": "cmd",
        "op": "bg",
        "match": "(?:^|/)ev",
        "pick": "each",
        "max": 6
      }
    ],
    "pageSize": 100
  }
},
  'krkr::zweitrigger': { extends:'krkr::twiv', title:'ツヴァイトリガー' },
  "silky": {
  "title": "Silky / Azurite MES",
  "kind": "silky",
  "detector": "silky",
  "family": "silky::",
  "autoOrder": 139.9925,
  "bases": [
    ""
  ],
  "searchDepth": 4,
  "anchors": [
    "script.arc",
    "layer.arc"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "story",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    "arc/res"
  ],
  "adapters": [
    "silky::mes"
  ],
  "adapterOptions": {
    "silky::mes": {
      "resDir": {
        "path": [
          "arc/res"
        ]
      },
      "scriptDir": {
        "path": [
          "arc/script"
        ]
      }
    }
  },
  "ruleTables": [
    "silky::mes"
  ],
  "ruleOverrides": {"silky::mes":{"entryFrom":{"FK004A":{"script":"FK004","decisions":[1]}}}},
  "engine": {
    "classify": [],
    "resourceResolve": {},
    "limits": {
      "walkFiles": 800000,
      "sampleFiles": 10000,
      "sampleBytes": 262144,
      "scriptBytes": 16777216
    },
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "format": "silky",
      "mode": "hybrid",
      "flat": true,
      "scriptDecoder": "silky-mes",
      "scriptExt": "smes",
      "rules": [
        {
          "match": "^(?:script|layer|voice|music|effect)\\.arc$",
          "kinds": [
            "script",
            "res"
          ],
          "exclude": [
            "^_SAMPLE\\.MES$"
          ]
        }
      ],
      "maxEntries": 200000,
      "maxTotalMB": 8192
    }
  },
  "config": {
    "scriptExtensions": [
      "smes"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [
      {
        "parent": "",
        "as": "special",
        "label": "特殊场景",
        "dirs": [
          "**"
        ],
        "on": "name",
        "match": "^FK_SCENE_[0-9]+$",
        "exclusive": false,
        "badges": {}
      }
    ],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "prefer": [
        "cg",
        "stand",
        "bg"
      ]
    },
    "sceneMarkers": [
      {
        "label": "CG 开始",
        "kind": "cmd",
        "op": "bg",
        "match": "(?:^|/)EV[0-9]",
        "pick": "each",
        "max": 12
      },
      {
        "label": "CG 差分",
        "kind": "cmd",
        "op": "overlay",
        "match": "(?:^|/)EV[0-9]",
        "pick": "each",
        "max": 12
      }
    ],
    "pageSize": 100
  },
  "count": [],
  "avatars": [],
  "expectedDirs": [],
  "cover": [],
  "notes": [
    "Silky MES：独立于旧 eomaia/SCRE；压缩剧本、AKB底图/表情层、语音和选项只读加载。过渡/遮罩及原生动态特效尚不模拟。"
  ]
},
  "silky::fuyukuru": {
  "extends": "silky",
  "title": "fuyukuru"
},
  "edo::ikunyu": {
  "extends": "edo",
  "title": "Edoire DRAW_* / えどわ～る",
  "anchors": [
    "ver00_s0.arc",
    "ver00_i0.arc"
  ],
  "bases": [
    "Archives"
  ],
  "autoOrder": 139.99,
  "archiveName": "ver00_s0.arc",
  "countNativeStories": true,
  "adapters": [
    "edo::ikunyu"
  ],
  "ruleTables": [
    "edo::ikunyu"
  ],
  "ruleOverrides": {},
  "adapterOptions": {
    "edo::ikunyu": {
      "resDir": {
        "path": [
          "arc/res"
        ]
      },
      "scriptDir": {
        "path": [
          "arc/script"
        ]
      }
    }
  },
  "engine": {
    "classify": [],
    "resourceResolve": {},
    "limits": {
      "walkFiles": 800000,
      "sampleFiles": 20000,
      "sampleBytes": 262144,
      "scriptBytes": 16777216
    },
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "format": "edo",
      "mode": "hybrid",
      "flat": true,
      "scriptDecoder": "edo-lua",
      "scriptExt": "edo",
      "rules": [
        {
          "match": "^ver[0-9a-z_]+\\.arc$",
          "kinds": [
            "script",
            "res"
          ]
        }
      ],
      "maxEntries": 200000,
      "maxTotalMB": 8192
    }
  },
  "config": {
    "scriptExtensions": ["edo"], "namesFiles": [], "thumbsDirs": [], "hiddenDirs": [], "labels": {}, "merge": [], "groups": [], "dirThumbs": [], "scriptThumbs": [], "scriptIndex": [], "thumbFallback": {"prefer":["cg","stand","bg"]}, "pageSize":100,
    "views": [
      {
        "parent": "",
        "as": "special",
        "label": "特殊场景",
        "dirs": [
          "**"
        ],
        "on": "name",
        "match": "h$",
        "exclusive": false,
        "badges": {}
      }
    ],
    "sceneMarkers": [
      {
        "label": "CG 开始",
        "kind": "cmd",
        "op": "overlay",
        "match": "(?:^|/)evcg/",
        "pick": "each",
        "max": 16
      }
    ]
  },
  "notes": [
    "复用Edoire容器；独立DRAW_*解析器按原始SYSTEMEX的图层和坐标展开，不改变旧Edoire游戏规则。"
  ]
},
  edo:{
  "title": "Edoire / シロクロ",
  "kind": "edo",
  "detector": "edo",
  "autoOrder": 139.993,
  "family": "edo::",
  "bases": [
    ""
  ],
  "searchDepth": 3,
  "anchors": [
    "base_div0_archive.arc",
    "base_div1_archive.arc"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "story",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    "arc/res"
  ],
  "adapters": [
    "edo::lua"
  ],
  "adapterOptions": {
    "edo::lua": {
      "resDir": {
        "path": [
          "arc/res"
        ]
      },
      "scriptDir": {
        "path": [
          "arc/script"
        ]
      }
    }
  },
  "ruleTables": [
    "edo::lua"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "resourceResolve": {},
    "limits": {
      "walkFiles": 800000,
      "sampleFiles": 20000,
      "sampleBytes": 262144,
      "scriptBytes": 16777216
    },
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "format": "edo",
      "mode": "hybrid",
      "flat": true,
      "scriptDecoder": "edo-lua",
      "scriptExt": "edo",
      "rules": [
        {
          "match": "^base_div\\d+_archive\\.arc$",
          "kinds": [
            "script",
            "res"
          ]
        }
      ],
      "maxEntries": 200000,
      "maxTotalMB": 8192
    }
  },
  "config": {
    "scriptExtensions": [
      "edo"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "prefer": [
        "cg",
        "stand",
        "bg"
      ]
    },
    "sceneMarkers": [
      {"label":"CG 开始","kind":"cmd","op":"bg","match":"(?:ev-|ev_)","pick":"each","max":6},
      {
        "label": "CG 开始",
        "kind": "cmd",
        "op": "overlay",
        "match": "(?:ev-|ev_)",
        "pick": "each",
        "max": 6
      }
    ],
    "pageSize": 100
  },
  "count": [],
  "avatars": [],
  "expectedDirs": [],
  "cover": [],
  "notes": [
    "ARCH000只读索引；UnityFS图片/语音按请求取出。静态Lua剧情调用、选择及标签跳转；养成与任意Lua代码不执行。特殊场景按实际CG调用匹配，测试回想表不使用。"
  ]
},
  pac: {
    title:'Debonosu PAC / 外置剧情',kind:'pac',detector:'pac',autoOrder:139.992,family:'pac::',bases:[''],searchDepth:3,
    anchors:['Pac/Game.pac','data/Script'],siblings:[],markers:[],
    scriptRoots:[{id:'story',dir:'data/Script',label:'剧情'},{id:'additional',dir:'data/AdditionalScript',label:'追加剧情'}],resourceRoots:['arc/res'],
    adapters:['pac::script'],adapterOptions:{'pac::script':{resDir:{path:['arc/res']},scriptDir:{path:['data/Script']},additionalScriptDir:{path:['data/AdditionalScript']}}},ruleTables:['pac::script'],ruleOverrides:{},
    engine:{classify:[],resourceResolve:{},limits:{walkFiles:800000,sampleFiles:8000,sampleBytes:262144,scriptBytes:16777216},containers:{enabled:true,dir:'arc',scan:['Pac'],format:'pac',mode:'hybrid',flat:true,rules:[{match:'\\.pac$',kinds:['res']}],maxEntries:200000,maxTotalMB:8192}},
    config:{scriptExtensions:['txt'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],views:[],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{prefer:['cg','stand','bg']},sceneMarkers:[{label:'CG 开始',kind:'cmd',op:'bg',match:'/CG/',pick:'each',max:6},{label:'BGM 切换',kind:'cmd',op:'bgm',pick:'each',max:4}],pageSize:100},
    count:[{dir:'data/Script',ext:'.txt',depth:1},{dir:'data/AdditionalScript',ext:'.txt',depth:1}],avatars:[],expectedDirs:[],cover:[],notes:['原始文本只读；PAC图片/音频按请求读入缓存，不展开完整资源包。战斗、奖励、地图控制及未知指令不模拟，保留raw。']
  },
  'edo::parente': {
    extends:'edo', title:'闇夜のPARENTE 幻燐の姫将軍Remastered',
    anchors:['ver00d0.arc','ver00d3.arc'],
    bases:['Archives'], autoOrder:139.991, archiveName:'ver00d0.arc',
    ruleOverrides:{'edo::lua':{coordinates:'canvas',stage:[1600,900],branchFlags:'^AdvG\\[\\d+\\]$',cgMatch:'(?:^|/)(?:ev[0-9]|\\$[0-9]\\$ev)',specialMatch:'^$'}},
    engine:{"classify":[],"resourceResolve":{},"limits":{"walkFiles":800000,"sampleFiles":20000,"sampleBytes":262144,"scriptBytes":16777216},"containers":{"enabled":true,"dir":"arc","scan":[".","Append"],"format":"edo","mode":"hybrid","flat":true,"scriptDecoder":"edo-lua","scriptExt":"edo","rules":[{"match":"^(?:Append/)?ver[0-9a-z]+\\.arc$","kinds":["script","res"],"exclude":["(?:^|/)!?99_test"]}],"maxEntries":200000,"maxTotalMB":8192}},
    config:{"scriptExtensions":["edo"],"namesFiles":[],"thumbsDirs":[],"hiddenDirs":[],"labels":{},"merge":[],"views":[],"groups":[],"dirThumbs":[],"scriptThumbs":[],"scriptIndex":[],"thumbFallback":{"prefer":["cg","stand","bg"]},"sceneMarkers":[{"label":"CG 开始","kind":"cmd","op":"overlay","match":"(?:^|/)(?:ev[0-9]|\\$[0-9]\\$ev)","pick":"each","max":6}],"pageSize":100},
    notes:['Edoire Remastered：UTF-8/UTF-16文本，追加包资源按原文件名解析；原生画布锚点与位置和シロクロ分开配置。']
  },
  'edo::Remastered': { extends:'edo::parente', title:'Remastered' },
  rpgmaker: {
    "title": "RPG Maker MV/MZ",
    "kind": "rpgmaker",
    "detector": "rpgmaker",
    "autoOrder": 137,
    "family": "rpgmaker::",
    "bases": [
      "www",
      ".",
      "*/www",
      "*"
    ],
    "searchDepth": 4,
    "anchors": [
      "data/System.json",
      "data/CommonEvents.json",
      "js/plugins.js"
    ],
    "siblings": [],
    "markers": [],
    "scriptRoots": [
      {
        "id": "events",
        "dir": "data",
        "label": "事件"
      }
    ],
    "resourceRoots": [
      "."
    ],
    "adapters": [
      "rpgmaker-json"
    ],
    "adapterOptions": {
      "rpgmaker-json": {
        "root": {
          "path": [
            "."
          ]
        }
      }
    },
    "ruleTables": [
      "rpgmaker-json"
    ],
    "ruleOverrides": {},
    "profiles": [
      {"match":"RJ01375307(?:[^0-9]|$)","id":"rpgmaker::rj01375307"},
      {"match":"RJ01610452(?:[^0-9]|$)","id":"rpgmaker::rj01610452"},
      {"match":"RJ01319586(?:[^0-9]|$)","id":"rpgmaker::rj01319586"},
      {"match":"RJ01007726(?:[^0-9]|$)","id":"rpgmaker::rj01007726"},
      {"match":"RJ01234887","id":"rpgmaker::rj01234887"},
      {"match":"RJ01271506|フォレスティア","id":"rpgmaker::rj01271506"},
      {"match":"RJ01646655|痴漢願望シンドローム","id":"rpgmaker::rj01646655"},
      {"match":"RJ328940|カルティベーター|耕拓者","id":"rpgmaker::rj328940"},
      {
        "match": "RJ01482469|催眠アプリNTR",
        "id": "rpgmaker::rj01482469"
      }
    ],
    "engine": {
      "classify": [],
      "resourceResolve": {
        "extensionFallbacks": {
          ".png": [
            ".rpgmvp",
            ".png_"
          ],
          ".ogg": [
            ".rpgmvo",
            ".ogg_",
            ".m4a",
            ".rpgmvm",
            ".m4a_"
          ]
        }
      },
      "limits": {
        "walkFiles": 400000,
        "scriptBytes": 67108864
      }
    },
    "config": {
      "scriptExtensions": [
        "json"
      ],
      "namesFiles": [],
      "thumbsDirs": [],
      "hiddenDirs": [],
      "labels": {},
      "merge": [],
      "views": [],
      "groups": [],
      "dirThumbs": [],
      "scriptThumbs": [],
      "scriptIndex": [],
      "thumbFallback": {
        "prefer": [
          "cg",
          "bg"
        ],
        "scanSteps": 2000,
        "max": 3,
        "cgFirst": true
      },
      "thumbSkip": [
        {
          "match": "(^|/)img/(system|faces|characters)/"
        },
        {
          "match": "(^|/)img/pictures/",
          "minWidth": 256,
          "minHeight": 144
        }
      ],
      "sceneMarkers": [
        {
          "label": "场景开始",
          "kind": "cmd",
          "op": "overlay",
          "match": "(^|/)(hcg|cg|ev|event)[_-]",
          "pick": "each",
          "max": 6
        },
        {
          "label": "循环语音开始",
          "kind": "cmd",
          "op": "bgvoice",
          "pick": "first",
          "max": 1
        },
        {
          "label": "BGM切换",
          "kind": "cmd",
          "op": "bgm",
          "pick": "each",
          "max": 3
        },
        { "label": "动作切换", "kind": "cmd", "op": "label", "match": "^rpg-action:", "pick": "each", "max": 10 }
      ],
      "pageSize": 100
    },
    "count": [
      {
        "dir": "data",
        "ext": ".json",
        "depth": 1
      }
    ],
    "avatars": [],
    "expectedDirs": [
      "img",
      "audio"
    ],
    "cover": [
      {
        "dir": "icon",
        "files": [
          "icon.png"
        ]
      }
    ],
    "notes": [
      "RPG Maker MV/MZ 事件适配：公共事件调用、选项与变量分支、图片/立绘、BGM/语音、静态地图/人物及剧情移动演出；未支持指令记入 raw，不运行游戏 JavaScript，不模拟地图探索或战斗。缩略图与中途开始规则可配置；特殊场景按事件名、回想地图和CG资源规则汇总。"
    ]
  },
  'rpgmaker::rj01375307':{extends:'rpgmaker',ruleOverrides:{'rpgmaker-json':{extraDirs:['spine','movies'],pictures:{cgMatch:'(?:^|/)(?:cg|hcg)/'},special:{nameMatch:'回想|回憶|recollection|replay|涩涩|睡奸|夜袭|温泉|色色|乳交|足交|手交',imageMatch:'(?:^|/)(?:cg|hcg)/'}}}},
  'rpgmaker::rj01007726':{extends:'rpgmaker',ruleOverrides:{'rpgmaker-json':{localization:{language:'zh-CN'},extraDirs:['Audio','locales'],plugins:{seVoiceMatch:'^voice/'},pictures:{cgMatch:'(?:^|/)(?:cg|ll_loopanimation)/'},special:{imageMatch:'(?:^|/)(?:cg|ll_loopanimation)/'}}}},
  'rpgmaker::rj01610452':{extends:'rpgmaker',ruleOverrides:{'rpgmaker-json':{pictures:{cgMatch:'(?:^|/)Prism(?:_| )(?!Po_|PantsCut|full)'},special:{imageMatch:'(?:^|/)Prism(?:_| )(?!Po_|PantsCut|full)'}}}},
  'rpgmaker::rj01319586':{extends:'rpgmaker',ruleOverrides:{'rpgmaker-json':{plugins:{koakumaAnimation:{enabled:true},seVoiceMatch:'^voice/',skipCommonEventNames:'^(?:休日\\|時間経過|シナリオ実行\\((?:朝|夜|深夜)\\)|マップ操作|自室自由行動|自由行動\\|ルームチェッカー|小悪魔配置喋りかけイベント|｜小悪魔アイテム基礎|シーン回想\\|(?:オープン|呼び出し))$'}}}},
  'unite::girlreno':{extends:'unite::RJ01474142'},
  'unite::rj01474142':{extends:'unite::RJ01474142'},
  'unite::RJ01474142':{extends:'unite',ruleOverrides:{'rpgmaker-unite':{special:{voiced:true}}}},
  'rpgmaker::rj01220265':{extends:'rpgmaker',ruleOverrides:{'rpgmaker-json':{special:{voiced:true}}}},
  'rpgmaker::rj01234887':{extends:'rpgmaker',ruleOverrides:{'rpgmaker-json':{special:{voiced:true},plugins:{skipCommonEventNames:'^(?:补魔结算.*|(?:.*-)?睡到第二天)$',meVoiceMatch:'^(?:(?:0[2-9]|1[0-7])_[A-Za-z0-9_]+|(?:Bad|Good|Nomal)_ending|Ouji_[AB])_[0-9]+[A-Za-z]?(?:[_-][A-Za-z0-9]+)?$'}}}},
  'rpgmaker::rj01271506': {extends:'rpgmaker',resourceRoots:['dlc/dlc_10000','.'],resourceRootsForce:true,ruleOverrides:{'rpgmaker-json':{extraDirs:['dlc/dlc_10000'],plugins:{memoryReplay:true,trnVoice:{enabled:true}},skit:{wrapperScripts:true,expressionPoses:{zana:{swimwear:'swimwear',halloween:'swimwear'}}},pictures:{cgMatch:'(?:^|/)still/[^/]+/h/'},special:{preferMapCallers:true,imageMatch:'(?:^|/)still/[^/]+/h/'}}}},
  'rpgmaker::rj01646655': {extends:'rpgmaker',ruleOverrides:{'rpgmaker-json':{pictures:{cgMatch:'(?:ご奉仕モード|睡眠お触りpart_イラスト|お触りcg|痴漢.*cg)'},special:{imageMatch:'(?:ご奉仕モード|睡眠お触りpart_イラスト|お触りcg|痴漢.*cg)'}}}},
  'rpgmaker::rj328940': {extends:'rpgmaker',ruleOverrides:{'rpgmaker-json':{party:{mode:'choose'},plugins:{seVoiceMatch:'_(?:meifa|ouka|sfy|lize|lavia|elnor|lana|flaw|myco|claire|yuzuki|mirage|colette|stellar|cypher)'},special:{mapNameMatch:'回想|回憶|♥イベントシーン'}}}},
  'rpgmaker::rj01482469': {
    "extends": "rpgmaker",
    "ruleOverrides": {
      "rpgmaker-json": {
        "pictures": {
          "cgMatch": "(^|/)(KA|CO|SI)_\\d{6}"
        },
        "special": {
          "imageMatch": "(^|/)(KA|CO|SI)_\\d{6}",
          "minText": 10
        }
      }
    }
  },
  // ---- UViewer 系：resources/download/adv/text（resource_path 在 user_data/settings.json 里，见 detectUviewerGame）
  uviewer: {
    title: 'UViewer 资源包', kind: 'uviewer', detector: 'uviewer', autoOrder: 140,
    bases: ['resources', ''], searchDepth: 6,
    anchors: ['download/adv/text'], siblings: [], markers: [],
    scriptRoots: [
      { id: 'text', dir: 'download/adv/text', label: 'text' },
      { id: '{0}', dir: ['download', 'adv', '/^text[^|#]+$/'], label: '{0}' },   // 同级 text* 目录 = 另一套文本（text2 …）
    ],
    resourceRoots: ['.'],
    adapters: ['uviewer-csv'], adapterOptions: {},
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：uviewer-csv 全表（脚本格式 = UViewer 的 CSV 行，样本验证）；没有 limits / resourceResolve：默认值够用（真实包没出现过超限或扩展名不符）。
    // 头像模板 download/character/{name}?? 在引擎的 dirThumbs 默认值里（config.mjs），这里不重复写，deepone 同理；要改在 config.dirThumbs 里写。
    ruleTables: ['uviewer-csv'], ruleOverrides: {},
    engine: { classify: [] },
    config: { namesFiles: ['user_data/character_names.json'], thumbsDirs: ['user_data/thumbnails'] },
    notes: [],
  },
  deepone: { extends: 'uviewer', title: 'deeponecgv（UViewer 系）' },   // 同一套探测，id 独立

  // ---- Ren'Py 播放器：game/script/hscene
  legeclo: {
    cover: [{ dir: 'game/images/st', files: ['hs_jeanne_and_michael_st_0201.png'], fromMedia: true, abs: true }, { dir: '*/game/images/st', files: ['hs_jeanne_and_michael_st_0201.png'], fromMedia: true, abs: true }],   // 库封面：指定文件（路径从媒体目录起算，找不到再试外面包了一层的；都没有才用下面 / 探测函数找的）
    title: "legeclo（Ren'Py）", kind: 'legeclo', detector: 'legeclo', autoOrder: 10,
    bases: ['', 'game'], searchDepth: 6,
    anchors: ['script/hscene'], siblings: [], markers: [],   // 和 monmusu 目录相似：靠 options.rpy 里的 legeclo / 旁边的 legeclo_py.* 认（detectLegeclo）
    scriptRoots: [{ id: 'hscene', dir: 'script/hscene', label: '日文' }],   // 直接是 script/hscene：首页就是按角色分组的卡片
    resourceRoots: ['.'],
    adapters: ['renpy-legeclo'],
    adapterOptions: { 'renpy-legeclo': { aliasFiles: { paths: ['?script/movie.rpy'] }, imageDirs: { paths: ['images'] } } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：renpy-legeclo 全表（已验证：label H_<角色>_<编号> / play voice "字面量" / 裸 voice "路径" 语句（39238 行，路径相对 game/ 39/39 存在，bareVoice）；stop voice 忽略）。未验证：变量 / 无引号写法的 voice（没见过）。thumbSources 已在上面 config 里（探测器写，真实目录验证过）。
    ruleTables: ['renpy-legeclo'], ruleOverrides: {},
    engine: { classify: [] },
    // 已解决：真实脚本里那 ×39 其实是裸 voice "路径" 语句（Ren'Py 的 voice 语句，没有 play），由 bareVoice 处理；变量 / 无引号写法没有出现过，voiceNoQuote.variables 不要猜。
    pending: [],
    config: {
      namesFiles: [], thumbsDirs: [], scriptExtensions: ['rpy'], hiddenDirs: [], labels: {}, merge: [], views: [],
      groups: [{ parent: '.', pattern: '^(.+)_\\d{2}$' }],   // 角色 id 可能带下划线（agnes_boulanger）：去掉末尾的 _<两位编号>
      scriptThumbs: [], dirThumbs: [],
      // 脚本卡片：images/thumbnail/st/hs_<角色>_st_<话 2 位><变体 2 位>[_idle|_hover].png ↔ 脚本 <角色>_<话>（全部变体进数组）；没有就退回整张场景图 images/st（fallback）
      // 角色卡片：images/thumbnail/char/st_<角色>[_idle|_hover].png
      thumbSources: [
        { dir: 'images/thumbnail/st', match: String.raw`^hs_(.+)_st_(\d\d)\d\d(?:_(?:idle|hover))?\.(?:png|webp|jpg)$`, key: '{1}_{2}', for: 'script' },
        { dir: 'images/st', match: String.raw`^hs_(.+)_st_(\d\d)\d\d(?:_(?:idle|hover))?\.(?:png|webp|jpg)$`, key: '{1}_{2}', for: 'script', fallback: true },
        { dir: 'images/thumbnail/char', match: String.raw`^st_(.+?)(?:_(?:idle|hover))?\.(?:png|webp)$`, key: '{1}', for: 'dir' },
      ],
    },
    count: [{ dir: 'script/hscene', ext: '.rpy', depth: 8 }],
    avatars: [{ dir: 'images/thumbnail/char', match: String.raw`^st_.+?(?:_idle)?\.(png)$`, flags: 'i' }],
    expectedDirs: [],
    notes: ['脚本根 script/hscene；按角色分组（<角色>_<编号>）；只读 .rpy（只有 .rpyc 的读不了）；翻译（tl/）暂不叠加', '缩略图：脚本 images/thumbnail/st/hs_<角色>_st_<话><变体>*.png（退回 images/st/）、角色 images/thumbnail/char/st_<角色>*.png；同一张卡片的全部变体都进缩略图数组'],
  },
  monmusu: {
    cover: [{ dir: 'game/images/bg', files: ['_title_bg.png'], fromMedia: true, abs: true }, { dir: '*/game/images/bg', files: ['_title_bg.png'], fromMedia: true, abs: true }],   // 库封面：指定文件（路径从媒体目录起算，找不到再试外面包了一层的；都没有才用下面 / 探测函数找的）
    title: "monmusu（Ren'Py）", kind: 'monmusu', detector: 'monmusu', autoOrder: 20,
    bases: ['', 'game'], searchDepth: 6,
    anchors: ['script/hscene'], siblings: [], markers: ['script/movie.rpy'],   // 没声明又没有视频别名表：不确定是 monmusu
    scriptRoots: [{ id: 'script', dir: 'script', label: '日文' }],
    resourceRoots: ['.'],
    adapters: ['renpy-monmusu'],
    adapterOptions: { 'renpy-monmusu': { aliasFiles: { paths: ['?script/movie.rpy'] }, imageDirs: { paths: ['images'] } } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：renpy-monmusu 全表（已验证：movie.rpy 别名表、hscene / hscene_still 结构）。
    ruleTables: ['renpy-monmusu'], ruleOverrides: {},
    engine: { classify: [] },
    config: {
      namesFiles: [], thumbsDirs: [], scriptExtensions: ['rpy'], hiddenDirs: ['sub_nav', 'tl'],
      // 首页三个入口：动画（hscene，按角色编号分组）/ 事件（hscene_still，一个脚本一个事件，平铺）/ 总览（两个目录合在一起，按角色分组）；hscene_still 不存在就不合并它
      labels: { hscene: '动画', hscene_still: '事件' },
      merge: [],
      views: [{ parent: '.', as: 'overview', label: '总览', dirs: ['hscene', 'hscene_still'], badges: { hscene: 'anim', hscene_still: 'still' } }],
      groups: [{ parent: 'hscene', pattern: '^(\\d{5})[A-Za-z]\\d' }, { parent: 'overview', pattern: '^(\\d{5})[A-Za-z]\\d' }],
      scriptThumbs: [], dirThumbs: [], scriptIndex: [],
    },
    count: [{ dir: 'script/hscene', ext: '.rpy', depth: 8 }, { dir: 'script/hscene_still', ext: '.rpy', depth: 8 }],
    // 头像：images 里找 icon_<编号>_0_idle.*，据此生成目录卡片的头像模板（路径相对游戏根）
    avatars: [{ dir: 'images', match: '^icon_(\\d{3,8})_0_idle\\.(png|webp|jpe?g)$', flags: 'i', dirThumb: { parent: '*', name: '^\\d{3,8}$', paths: ['<dir>/icon_{name}_0_idle.<ext>'] } }],
    // 脚本卡片封面：动画脚本里没有背景图，用游戏菜单按钮的图——script/sub_nav 里 `imagebutton auto "<编号>_01_%s"` 跳到 h<编号>A1、`_02_` 跳 B1；
    // 事件菜单里 `r18_<编号>_stla1_%s` 跳 C1、stlb1 → D1、stlc1 → E1、stld1 → F1。图在 images 里（可能再套一层目录），整棵树扫一遍
    scriptIndexScan: [{
      dir: 'images',
      rules: [
        { pattern: '^(\\d{5})_01_idle\\.(?:png|webp|jpe?g)$', key: '{1}A1' }, { pattern: '^(\\d{5})_02_idle\\.(?:png|webp|jpe?g)$', key: '{1}B1' },
        { pattern: '^r18_(\\d{5})_stla1(?:_idle)?\\.(?:png|webp|jpe?g)$', key: '{1}C1' }, { pattern: '^r18_(\\d{5})_stlb1(?:_idle)?\\.(?:png|webp|jpe?g)$', key: '{1}D1' },
        { pattern: '^r18_(\\d{5})_stlc1(?:_idle)?\\.(?:png|webp|jpe?g)$', key: '{1}E1' }, { pattern: '^r18_(\\d{5})_stld1(?:_idle)?\\.(?:png|webp|jpe?g)$', key: '{1}F1' },
      ],
    }],
    expectedDirs: [],
    notes: ['首页入口：动画 / 事件 / 总览（hscene + hscene_still 合并）；动画和总览按角色编号分组'],
  },
  angelic: {
    cover: [{ dir: 'game/gui', files: ['window_icon.png'], fromMedia: true, abs: true }, { dir: '*/game/gui', files: ['window_icon.png'], fromMedia: true, abs: true }],   // 库封面：指定文件（路径从媒体目录起算，找不到再试外面包了一层的；都没有才用下面 / 探测函数找的）
    title: "angelic_py（Ren'Py）", kind: 'angelic', detector: 'angelic', autoOrder: 30,   // monmusu 之后：没有 movie.rpy 但有 movies.rpy / stills.rpy（复数）的才是它
    bases: ['', 'game'], searchDepth: 6,
    anchors: ['script/hscene'], siblings: [], markers: [['script/movies.rpy', 'script/stills.rpy']],
    scriptRoots: [{ id: 'script', dir: 'script', label: '日文' }],
    resourceRoots: ['.'],
    adapters: ['renpy-monmusu'],
    adapterOptions: { 'renpy-monmusu': { aliasFiles: { paths: ['?script/movies.rpy', '?script/stills.rpy'] }, imageDirs: { paths: ['?images', '?resources'] } } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：和 monmusu 同一个适配器、同一张表（别名表文件名不同由探测器的 aliasFiles 写）；angelic 的真实数据只有结构，没有逐项验证。
    ruleTables: ['renpy-monmusu'],
    // angelic 的立绘：`show 371lid 01:` + 缩进的 ypos / xalign / zoom，图片是 Composite((1166, 1026), (0,0), "371lid_st_s_99", …)——图层写的是没有扩展名的图片名（靠 images/ 目录的自动命名查），设计分辨率 1920×1080
    ruleOverrides: { 'renpy-monmusu': { composite: { byName: true }, stands: { enabled: true } } },
    engine: { classify: [] },
    config: {
      namesFiles: [], thumbsDirs: [], scriptExtensions: ['rpy'],
      hiddenDirs: ['sub_nav', 'sub_nav_byname', 'tl'],   // 菜单脚本（sub_*.rpy / byname_*.rpy）不是剧情
      merge: [], views: [],
      // 分类：脚本名 = <3 位编号><1 位字母><6 位随机串>，前 3 位 = 角色 / 剧情组（355 组；gal-samples15 的 807 个脚本名），同组的放进一张卡片
      groups: [{ parent: 'hscene', pattern: String.raw`^(\d{3})[A-Za-z0-9]{7}$` }],
      dirThumbs: [], scriptThumbs: [], scriptIndex: [],
      // 封面：脚本 371IH42Z15 → images/thumbnail/371i_idle.jpg（脚本名前 4 位 = 角色 / 剧情编号，文件名小写；gal-samples15 的文件清单对出来的）
      thumbSources: [
        { dir: 'images/thumbnail', match: String.raw`^(\d{3}[A-Za-z])_idle\.(?:jpe?g|png|webp)$`, key: '{1}', for: 'script', forKey: '{stem:0:4}', lower: true },
        { dir: 'images/thumbnail', match: String.raw`^(\d{3})[A-Za-z]_idle\.(?:jpe?g|png|webp)$`, key: '{1}', for: 'dir', forKey: '{name}', limit: 4 },
      ],
    },
    count: [{ dir: 'script/hscene', ext: '.rpy', depth: 8 }],
    avatars: [], expectedDirs: [],
    notes: ['脚本文件名是随机串、没有角色编号：不分组、不配头像 / 封面（卡片显示脚本名）；只有 .rpyc 没有 .rpy 的脚本解析不了，列表页「渲染诊断」里会列出'],
  },
  minashigo: {
    cover: [{ dir: 'game/images/mainmenu', files: ['title_127.jpg'], fromMedia: true, abs: true }, { dir: '*/game/images/mainmenu', files: ['title_127.jpg'], fromMedia: true, abs: true }],   // 库封面：指定文件（路径从媒体目录起算，找不到再试外面包了一层的；都没有才用下面 / 探测函数找的）
    title: "minashigo（Ren'Py，MinashigoViewer）", kind: 'minashigo', detector: 'minashigo', autoOrder: 70,
    bases: [''], searchDepth: 6,
    anchors: ['game/scripts'], siblings: [], markers: [],   // 没声明时靠 game/script.rpy 开头的 DynamicCharacter("name") 认（detectMinashigo）
    scriptRoots: [{ id: 'scripts', dir: 'game/scripts', label: '日文' }],
    resourceRoots: ['game'],
    adapters: ['renpy-minashigo'],
    adapterOptions: { 'renpy-minashigo': { aliasFiles: { paths: ['game/movie.rpy'] }, standFiles: { paths: ['game/script.rpy'] }, imageDirs: { paths: ['game/images'] } } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：renpy-minashigo 全表（已验证：DynamicCharacter("name")、scene_<编号>.rpy）。缩略图对应关系未知（见 pending）。
    ruleTables: ['renpy-minashigo'], ruleOverrides: {},
    engine: { classify: [] },
    // 缩略图已解决（见下面 config.thumbSources 的注释）
    pending: [],
    // 缩略图（gal-samples7 §C：thumb 1423 个里 1323 个的前 9 位 = 某个 scene_<9 位>）：images/thumb/<场景 id><3 位>_360.jpg ↔ scene_<场景 id>（forStrip 去掉 scene_）；images/cg/<场景 id>/*.jpg 目录名 = 场景 id，最多 5 张接在后面；
    // 角色分组卡片（键 = 6 位角色编号）：images/icon/Character/<6 位>.png + images/stand/<6 位>stand_<a-z>.png（文件名格式已验证；和分组键是同一种 6 位编号，对应关系是猜的）
    config: {
      namesFiles: [], thumbsDirs: [], scriptExtensions: ['rpy'], hiddenDirs: [], labels: {}, merge: [],
      // 首页分类：角色（scene_<1 位类别><6 位角色编号><2 位序号>，按角色编号分组）/ 活动（scene_ev<活动号>_…，按活动号分组）/ 主线（scene_<7 位数字>，平铺）；视图是独占的
      views: [
        { parent: '.', as: 'chars', label: '角色', match: '^scene_\\d{9}$', exclusive: true },
        { parent: '.', as: 'events', label: '活动', match: '^scene_ev', exclusive: true },
        { parent: '.', as: 'main', label: '主线', match: '^scene_\\d{7}$', exclusive: true },
      ],
      groups: [{ parent: 'chars', pattern: '^scene_\\d(\\d{6})\\d{2}$' }, { parent: 'events', pattern: '^scene_(ev\\d+)_' }],
      dirThumbs: [], scriptThumbs: [],
      thumbSources: [
        { dir: 'images/thumb', match: String.raw`^(.+)\d{3}_360\.jpg$`, key: '{1}', for: 'script', forKey: '{stem}', forStrip: '^scene_' },
        { dir: 'images/cg/*', match: String.raw`\.(?:png|jpe?g|webp)$`, key: '{dirname}', for: 'script', forKey: '{stem}', forStrip: '^scene_', limit: 5 },
        { dir: 'images/icon/Character', match: String.raw`^(\d{6})\.png$`, key: '{1}', for: 'dir', forKey: '{name}' },
        { dir: 'images/stand', match: String.raw`^(\d{6})stand_[a-z]\.png$`, key: '{1}', for: 'dir', forKey: '{name}', limit: 3 },
      ],
    },
    count: [{ dir: 'game/scripts', ext: '.rpy', depth: 3 }],
    avatars: [], expectedDirs: [],
    notes: ['按角色编号分组（scene_<类别><6 位角色><序号>）；立绘定义读 game/script.rpy；路径不对用 overrides 覆盖 adapterOptions / resourceRoots'],
  },

  // ---- ミナシゴノシゴトR（cocos2d 网页版官方数据）：data/adv/textfiles/story（uviewer-csv 格式），资源在 data/adv/{image,sound,movie}
  minashigo_r: {
    cover: [{ dir: 'data/image/special/thumbnail', files: ['TitleAnimation_123.png'], fromMedia: true, abs: true }, { dir: '*/data/image/special/thumbnail', files: ['TitleAnimation_123.png'], fromMedia: true, abs: true }],   // 库封面：指定文件（路径从媒体目录起算，找不到再试外面包了一层的；都没有才用下面 / 探测函数找的）
    title: 'ミナシゴノシゴトR', kind: 'minashigo_r', detector: 'minashigo_r', autoOrder: 80,   // 放在通用 uviewer 之前
    bases: ['', 'data'], searchDepth: 6,
    anchors: ['adv/textfiles/story'], siblings: [], markers: ['adv/image', 'adv/sound'],   // 没声明：要求 data 下还有 adv/image 和 adv/sound，免得把别的 adv/textfiles/story 认走
    scriptRoots: [{ id: 'story', dir: 'adv/textfiles/story', label: 'story' }],
    resourceRoots: ['.'],
    adapters: ['uviewer-csv'], adapterOptions: {},
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：uviewer-csv 全表（脚本是 UViewer 的 CSV 格式，样本验证）+ sprites 立绘 / 叠加层 / 抖动（ruleOverrides 打开）。
    //   已验证（真实样本）：指令形式和数量；plist 帧名是 000.png…010.png + body.png（脚本 body:000 → 000.png）；脚本编号 1<6 位角色编号><2 位序号>（5 个脚本对照过 spriteatlas 的目录）。
    //   猜的（没有真实画面核对）：舞台 1280x720；y 向上为正（Cocos2d）且原图画布中心 = 舞台中心 + (x, y)、画布缩放 = 脚本里的 scale；body.png 是底图（所有 NNN.png 帧大小 / 偏移相同，像表情）→ baseKeys ['{name}.png']；
    //   sprite 的第 5、6 个参数 = 缩放 / 淡入秒；CG（still*）按 contain 铺满。mask / imgconf 在游戏里很可能是「裁剪窗口 + 在窗口里放大的脸」（imgconf 的缩放 2、y -1360 恰好把脸放进 mask 的 1280x200 窗口），画色块会画错 → 保留 raw；
    //   黑底图（sprite black.jpg 的槽位 black* / bg*）也保留 raw（和 mask 成对出现，几乎每个脚本都有，很可能是对话框背景一类的界面件）。想试：去掉对应的 commands / slotRules 项重跑。
    ruleTables: ['uviewer-csv'],
    ruleOverrides: {
      'uviewer-csv': {
        sprites: {
          enabled: true,
          fit: 'contain',
          atlas: { baseKeys: ['{name}.png'] },
          commands: { mask: 'raw', imgconf: 'raw' },
          slotRules: [{ cmds: ['sprite'], match: '^(?:black|bg)\\d*$', as: 'raw' }],
        },
      },
    },
    engine: { classify: [] },
    // groups：按脚本编号的形状分七类（gal-samples12 的 7290 个脚本全部分到了，没有剩下的）：1<6 位角色编号><2 位序号>[N|X…] = 角色剧情（941 张卡）；6<5 位><3 位>[字母] = 6 开头的角色（7 张）；<7 位>[E|N|S] = 主线章节（265 张，难度后缀的几个合成一张）；<4 位><2 位> = 6 位编号（2 张）；ev<活动号>_<段>_<序号>[N|X] = 活动（163 张）；ex<号>_<序号> = 番外；audition* = 试镜（1 张）。卡片标题 = 分组键；名称表 data/resource.json 是加密的，读不了——以后有了名字表在 labels 里加 { 分组键: 名字 } 即可
    // 缩略图（dir 相对资源根 = data/）：脚本 <9 位>.txt ↔ image/episode/story/<9 位>.png（已验证：gal-samples9，5321 个脚本里 1815 个有对应图）；角色头像：脚本名 [1:7] = 6 位角色编号（已验证和 spine/character/<6 位> 一致），
    // 图和编号的对应只验证了「同样是 6 位编号」（猜的）；脚本卡片 = 本集图在前、头像接在后面；角色分组卡片（键 = 6 位编号）= icon → deck → profile → stand
    config: { namesFiles: [], thumbsDirs: [], scriptExtensions: ['txt'], hiddenDirs: [], labels: {}, merge: [], views: [
        { parent: '.', as: 'chars', label: '人物剧情', match: String.raw`^(?:1|6)\d{8}[A-Z]?$`, exclusive: true },
        { parent: '.', as: 'main', label: '主线', match: String.raw`^\d{6,7}[A-Z]?$`, exclusive: true },
        { parent: '.', as: 'events', label: '活动', match: String.raw`^ev\d+_`, exclusive: true },
        { parent: '.', as: 'extras', label: '番外', match: String.raw`^ex\d+_`, exclusive: true },
        { parent: '.', as: 'audition', label: '试镜', match: String.raw`^audition`, exclusive: true },
      ],
      groups: [{ parent: 'chars', pattern: String.raw`^1(\d{6})\d{2}[A-Z]?$` }, { parent: 'chars', pattern: String.raw`^(6\d{5})\d{3}[A-Z]?$` }, { parent: 'main', pattern: String.raw`^(\d{7})[A-Z]?$` }, { parent: 'main', pattern: String.raw`^(\d{4})\d{2}[A-Z]?$` }, { parent: 'events', pattern: String.raw`^(ev\d+)_\d+_\d+[A-Z]?$` }, { parent: 'extras', pattern: String.raw`^(ex\d+)_\d+$` }, { parent: 'audition', pattern: String.raw`^(audition)\d*(?:_.*)?$` }], dirThumbs: [], scriptThumbs: [], thumbSources: [
        { dir: 'image/episode/story', match: String.raw`^(\d{9})\.png$`, key: '{1}', for: 'script', forKey: '{stem}' },
        // 脚本卡片不再用角色头像 icon / deck（头像只给角色分组卡片用）：没有 episode/story 图的脚本走兜底 / 渲染缩略图（场景 CG、立绘）
        { dir: 'image/character/icon', match: String.raw`^(\d{6})\.png$`, key: '{1}', for: 'dir', forKey: '{name}' },
        { dir: 'image/character/deck', match: String.raw`^(\d{6})\.png$`, key: '{1}', for: 'dir', forKey: '{name}' },
        { dir: 'image/character/profile', match: String.raw`^(\d{6})\.png$`, key: '{1}', for: 'dir', forKey: '{name}' },
        { dir: 'image/character/stand', match: String.raw`^(\d{6})\d{2}\.png$`, key: '{1}', for: 'dir', forKey: '{name}', limit: 3 },
      ], scriptIndex: [], pageSize: 100 },
    count: [{ dir: 'adv/textfiles/story', ext: '.txt', depth: 2 }],
    avatars: [], expectedDirs: [],
    notes: ['按脚本编号的形状分组（角色 / 主线章节 / 活动 ev / 番外 ex / 试镜），标题暂时是分组键；立绘（spriteatlas 图集）、CG（sprite）、闪屏 / 抖动已渲染；mask / imgconf / 黑底图 / anm 暂未渲染（见上面的注释）'],
  },

  // ---- Girls Creation 家族（NW.js，标签式脚本）：package.nw/scenes/<场景>/script.txt + data/audio。tenkeiprdx 也有 scenes/，但里面是 json 且旁边有 Backgrounds / Spines 等，不会混
  girlscreation: {
    title: 'Girls Creation R Viewer', kind: 'girlscreation', detector: 'girlscreation', autoOrder: 40,   // 先于 tenkeiprdx
    bases: ['', 'package.nw'], searchDepth: 6,
    anchors: ['scenes'], siblings: [], markers: [['data/audio', 'sceneData.js']],   // 没声明又没有 data/audio / sceneData.js：不确定是这个游戏
    scriptRoots: [{ id: 'scenes', dir: 'scenes', label: 'scenes' }],
    resourceRoots: ['.'],
    adapters: ['girlscreation-tag', 'girlscreation-line'],
    adapterOptions: { 'girlscreation-tag': { root: { path: ['.'] } } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：girlscreation-tag / girlscreation-line 两张全表（标签式 / 行式共用同一份 DEFAULT_OPTIONS）。已验证：Girls Creation R Viewer 的相机常数 1920 / 0 / 900（只在 README，是浏览器里按媒体存的设置，不是 config.player，所以这里不写 player）；aster / jaxin / maid 的常数没读过。
    ruleTables: ['girlscreation-tag', 'girlscreation-line'], ruleOverrides: {},
    engine: {
      classify: [],
      // walkFiles：一个场景几百个文件，适配器自己的上限就是 40 万（girlscreation-tag.contextWalkLimit），这里写同样的值，让它在表里可见、可改。
      // sampleFiles：未验证的猜测——脚本抽样默认 3000，场景数超过它时索引会截断（渲染诊断报 sample-truncated）；放到 ceiling 20000 保证不会悄悄少读（比适配器默认宽，不是逐字节等价）。
      limits: { walkFiles: 400000, sampleFiles: 20000 },
    },
    // 缩略图（g2.log / add.g.3.log 的目录树：每个场景目录 scenes/<场景 id>/ 里有 thumbnail.png|jpg）：键 = 场景目录名；脚本卡片 forKey = 父目录名；topUp：再从脚本里补事件图 / 立绘 / 背景（最多 6 张，规则的图在前）让卡片能悬停轮播
    config: { namesFiles: [], thumbsDirs: [], scriptExtensions: ['txt'], hiddenDirs: [], labels: {}, merge: [], views: [], groups: [], dirThumbs: [], scriptThumbs: [],
      thumbSources: [
        { dir: 'scenes/*', match: String.raw`^thumbnail\.(?:png|jpe?g|webp)$`, key: '{dirname}', for: 'script', forKey: '{parent}' },
        { dir: 'scenes/*', match: String.raw`^thumbnail\.(?:png|jpe?g|webp)$`, key: '{dirname}', for: 'dir', forKey: '{name}' },
      ],
      thumbFallback: { topUp: true, prefer: ['cg', 'movie', 'bg', 'stand'], kindMax: { stand: 1 } },   // 立绘 / 表情差分很多：每个脚本最多 1 张立绘，CG / 视频 / 背景在前
    },
    count: [],   // 数「有 script.txt / output_script.txt / hmr_·hsr_<id>.txt 的场景」（detectGirlsCreation）
    cover: [{ dir: 'scenes/*', files: ['thumbnail.png', 'thumbnail.jpg', 'thumbnail.webp'] }],
    avatars: [], expectedDirs: ['data/audio'],
    nodes: [],   // 分类节点由 detectGirlsCreation 现读（场景 id 开头的字母 chmr / chsr …）
    notes: ['列表由适配器现读：分类（场景 id 前缀 chmr / chsr …）→ 主要说话人 → 场景；标题取自原始脚本里的 title 行，封面 = thumbnail.png'],
  },
  // 家族各游戏一个唯一的 id（探测和 girlscreation 完全一样，只是写回 config.game.id 的值不同；自动探测时仍由 girlscreation 认领）
  aster: { extends: 'girlscreation', title: 'Angelica Aster R Viewer' },
  jaxin: { extends: 'girlscreation', title: 'Jaxin' },
  maid: { extends: 'girlscreation', title: 'Maid' },
  // Aku：角色摆放用原版 spine-widget 的 fitToCanvas（player.cameraMode: 'widget'，常数见 gal-spine.js；原版 preloader.js / spine-widget.js 核对过，gal-samples13）。engine 是整份替换，所以把 girlscreation 的 classify / limits 也写上
  aku: { extends: 'girlscreation', title: 'Aku No Onna Kanbu', cover: [{ dir: 'package.nw/data/ui', files: ['loading_bg.png'], fromMedia: true, abs: true }, { dir: '*/package.nw/data/ui', files: ['loading_bg.png'], fromMedia: true, abs: true }, { dir: 'scenes/*', files: ['thumbnail.png', 'thumbnail.jpg', 'thumbnail.webp'] }], engine: { classify: [], limits: { walkFiles: 400000, sampleFiles: 20000 }, player: { cameraMode: 'widget' }, dirCover: { enabled: true, scan: 8, max: 6, prefer: ['render', 'image'], skip: [], only: [] }, thumbRender: { inner: true, innerMax: 4, innerRenders: 3 } } },   // 角色目录卡片：优先里面场景的骨骼渲染图，没有再用静态图，最多 6 张轮播；场景卡片：thumbnail 之后再轮播场景内部的骨骼渲染（最多 3 个不同画面）> 图，总数最多 4 张
  fruits: { extends: 'girlscreation', title: 'Fruits Fulcute!' },
  // Girls Creation R Viewer 282寝：和 R 同一个查看器，但行式脚本有 54 个（R 里只有 3 个），单独一个 id 方便以后给它单独加规则
  girlscreation282: { extends: 'girlscreation', title: 'Girls Creation R Viewer 282寝' },

  // ---- Unity 剧情查看器素材
  tenkeiprdx: {
    title: 'tenkeiprdx', kind: 'tenkeiprdx', detector: 'tenkeiprdx', autoOrder: 50,
    bases: ['', '*_Data/StreamingAssets/*/*', '*_Data/StreamingAssets/*'], searchDepth: 6,
    anchors: ['scenes'], siblings: ['Backgrounds', 'Spines', 'Stills', 'Masterdata'], markers: [],
    scriptRoots: [{ id: 'scenes', dir: 'scenes', label: 'scenes' }],
    resourceRoots: ['.'],
    adapters: ['tenkeiprdx-json'],
    adapterOptions: { 'tenkeiprdx-json': { root: { path: ['.'] } } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：tenkeiprdx-json 全表（真实数据验证：scenes json / Masterdata / Spines / Stills）。
    ruleTables: ['tenkeiprdx-json'], ruleOverrides: {},
    engine: { classify: [] },
    config: { namesFiles: [], thumbsDirs: [], scriptExtensions: ['json'], labels: {}, merge: [], groups: [], dirThumbs: [], scriptThumbs: [] },
    count: [{ dir: 'scenes', ext: '.json', depth: 4 }],
    cover: [
      { dir: '*_Data/StreamingAssets/*/Imported/Backgrounds/eventstill', files: ['bg_eventstill_2451.png'], fromMedia: true, abs: true }, { dir: '*/*_Data/StreamingAssets/*/Imported/Backgrounds/eventstill', files: ['bg_eventstill_2451.png'], fromMedia: true, abs: true }, { dir: '*_Data/StreamingAssets/*/*/Imported/Backgrounds/eventstill', files: ['bg_eventstill_2451.png'], fromMedia: true, abs: true }, { dir: '*/*_Data/StreamingAssets/*/*/Imported/Backgrounds/eventstill', files: ['bg_eventstill_2451.png'], fromMedia: true, abs: true },   // 库封面：指定文件（路径从媒体目录起算，找不到再试外面包了一层的；都没有才用下面 / 探测函数找的）
      { dir: 'EpisodeThumbnails/event', match: '^ep_eventstill_([^_]+)_([^_]+)', pick: 'last' },
      { dir: 'EpisodeThumbnails/extra', match: '^ep_eventstill_([^_]+)_([^_]+)', pick: 'last' },
    ],
    avatars: [], expectedDirs: ['CharacterIcons', 'Masterdata', 'Backgrounds', 'Spines', 'Stills', 'BGM', 'AdventureVoice'],
    // 列表（活动 / 附加 / 角色 / 全部剧情）由适配器每次从数据文件现读，这里不写列表；节点缺数据时静默跳过
    nodes: [['event', 'event'], ['extra', 'extra'], ['special', 'special'], ['chars', 'chars'], ['all', 'all']],
    notes: [],
  },
  misttrain: {
    title: 'MistTrainGirls X', kind: 'misttrain', detector: 'misttrain', autoOrder: 60,   // UScenes/ 加 Spines|Sounds|MasterData；没有 scenes/，和 tenkeiprdx 不会混
    bases: ['', '*_Data/StreamingAssets/*'], searchDepth: 6,
    anchors: ['UScenes'], siblings: ['Spines', 'Sounds', 'MasterData', 'BackGrounds'], markers: [],
    scriptRoots: [{ id: 'uscenes', dir: 'UScenes', label: 'UScenes' }],
    resourceRoots: ['.'],
    adapters: ['misttrain-json'],
    adapterOptions: { 'misttrain-json': { root: { path: ['.'] } } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：misttrain-json 全表（真实数据验证：UScenes / Spines / MasterData）。角色缩略图（Bases/<Id>201.png）未验证（见 pending）。
    ruleTables: ['misttrain-json'], ruleOverrides: {},
    engine: { classify: [] },
    // 角色缩略图：Textures/Characters/Bases/<底号>201.png（gal-samples19 的清单对出来的：100201 / 101201 / 10201 → 底号 100 / 101 / 10，404×568），角色卡片的 key = Stills 下的底号
    config: { namesFiles: [], thumbsDirs: [], scriptExtensions: ['json'], labels: {}, merge: [], groups: [], dirThumbs: [], scriptThumbs: [],
      thumbSources: [{ dir: 'Textures/Characters/Bases', match: String.raw`^(\d+)201\.png$`, key: '{1}', for: 'dir', forKey: '{name}' }] },
    count: [{ dir: 'UScenes', ext: '.json', depth: 4 }],
    cover: [{ dir: '*_Data/StreamingAssets/*/Textures/Icons/Atlas/FieldSkills', files: ['field_skill-2.png'], fromMedia: true, abs: true }, { dir: '*/*_Data/StreamingAssets/*/Textures/Icons/Atlas/FieldSkills', files: ['field_skill-2.png'], fromMedia: true, abs: true }],   // 库封面：指定文件（路径从媒体目录起算，找不到再试外面包了一层的；都没有才用下面 / 探测函数找的）
    avatars: [], expectedDirs: ['MasterData', 'Spines', 'Sounds', 'BackGrounds'],
    nodes: [['chars', 'chars'], ['other', 'other'], ['all', 'all']],
    notes: [],
  },
  tsk: {
    title: 'Twinkle Star Knights X（Utage）', kind: 'tsk', detector: 'tsk', autoOrder: 130,
    bases: ['', '*_Data/StreamingAssets/*'], searchDepth: 6,
    anchors: ['Adventure/Master.chapter.json'], siblings: ['Characters', 'Stills', 'Sound'], markers: [],
    scriptRoots: [{ id: 'adventure', dir: 'Adventure', label: 'Adventure' }],
    resourceRoots: ['.'],
    adapters: ['utage-book'],
    adapterOptions: { 'utage-book': { root: { path: ['.'] } } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：utage-book 全表。已验证（真实数据）：语音 Sound/Voice/ImportChara/<charId>/<voice>.ogg、BgVoice 在 Sound/BgVoice/、骨架名去掉 _SkeletonData.asset（paths.skeletonSuffixStrip）、骨架是 Spine 4.0.37（播放器按骨架版本选运行时，不需要配置）。
    // 未验证：<Off> 的含义、立绘 x 参考宽度 1280（表里 screenWidth / standX）。
    ruleTables: ['utage-book'], ruleOverrides: {},
    engine: {
      classify: [],
      limits: { walkFiles: 800000 },   // utage-book.contextWalkLimit：Sound/Voice/ImportChara/<角色>/ 下语音很多
    },
    // Adventure 下的 Master.chapter.json 和图片目录不是剧情，适配器的嗅探把它们挡掉（只认 *.book.json 靠适配器，不靠扩展名）
    // 缩略图：角色分组卡片（目录节点名 '@<4 位角色号>'，forStrip 去掉 @）← Sprites/Chara/Thumb_005|Thumb_006/chara_<7 位>_<n>_<n>.png（真实路径不带 Textures/）；脚本 CharaScenario<7 位> 前 4 位 = 角色号（头像与角色的对应是猜的）
    config: { namesFiles: [], thumbsDirs: [], scriptExtensions: ['json'], hiddenDirs: ['BackGrounds', 'Effects', 'Spine', 'Textures'], labels: {}, merge: [], groups: [], dirThumbs: [], scriptThumbs: [],
      thumbSources: [   // 角色头像：Thumb_005 优先，没有才用 Thumb_006（fallback: true = 前面已经有图就不用这条）
        { dir: 'Sprites/Chara/Thumb_005', match: String.raw`^chara_(\d{4})\d{3}_.*\.png$`, key: '{1}', for: 'dir', forKey: '{name}', forStrip: '^@', limit: 6 },
        { dir: 'Sprites/Chara/Thumb_006', match: String.raw`^chara_(\d{4})\d{3}_.*\.png$`, key: '{1}', for: 'dir', forKey: '{name}', forStrip: '^@', limit: 6, fallback: true },
      ],
      dirCover: { enabled: true, scan: 8, max: 6, from: 'last', leafScan: 1, prefer: ['render', 'image'], skip: [], only: [] },   // 一本书（CharaScenario…）= 最后一章的封面（from last + leafScan 1，和那一章的卡片一样）；别的目录卡片用最后 8 个脚本；目录卡片（章节目录等）：优先骨骼 / 立绘渲染图，没有再用静态图；最多 6 张轮播；要黑 / 白名单写 skip / only（正则，对脚本路径 / 图片路径）
    },
    count: [{ dir: 'Adventure', ext: '.book.json', depth: 3 }],
    cover: [{ dir: '*_Data/StreamingAssets/*/Sprites/PictureBook', files: ['still_517.png'], fromMedia: true, abs: true }, { dir: '*/*_Data/StreamingAssets/*/Sprites/PictureBook', files: ['still_517.png'], fromMedia: true, abs: true }, { dir: 'Adventure/BackGrounds', match: '\\.(png|jpe?g)$', flags: 'i', pick: 'first' }],   // 库封面：指定文件（路径从媒体目录起算，找不到再试外面包了一层的；都没有才用下面 / 探测函数找的）
    avatars: [], expectedDirs: ['Characters', 'Stills', 'Sound'],
    nodes: [['all', 'all']],   // 前面再加每个含 *.book.json 的剧情文件夹一个节点（detectTsk 现读）
    notes: [],
  },

  // ---- 其它
  artwhirl: {
    cover: [{ dir: 'game/images/bg', files: ['LUNA_still_n1.jpg'], fromMedia: true, abs: true }, { dir: '*/game/images/bg', files: ['LUNA_still_n1.jpg'], fromMedia: true, abs: true }],   // 库封面：指定文件（路径从媒体目录起算，找不到再试外面包了一层的；都没有才用下面 / 探测函数找的）
    title: "魔法学园的少女们（ArtWhirl，Ren'Py + JSON）", kind: 'artwhirl', detector: 'artwhirl', autoOrder: 90,
    bases: ['', 'game'], searchDepth: 6,
    anchors: ['episode_scripts'], siblings: [], markers: ['images/stands', 'audio'],   // 没声明：要求有 images/stands 和 audio（免得认走别的 episode_scripts）
    scriptRoots: [{ id: 'episode', dir: 'episode_scripts', label: '剧情' }, { id: 'hscene', dir: 'hscripts', label: 'H 场景' }],
    resourceRoots: ['.'],
    adapters: ['artwhirl-json'],
    adapterOptions: { 'artwhirl-json': { root: { path: ['.'] } } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：artwhirl-json 全表（按官方 json_story_player 的语义写的；others.action 的 bow / jump / swing / vibe / avoid 近似成轻微整屏抖动，slidein* / attack* 记 raw，emotion.* drop（原版 json_story_player 不处理 emotion）；bg_change.val f / c / s → 渐变秒数（猜的）；音频扩展名对不上时按 audioExtFallback 换；voices 字符串 / dic 下标两种写法都认；换场景时收掉上一个场景的立绘）。
    ruleTables: ['artwhirl-json'], ruleOverrides: {},
    engine: { classify: [], limits: { walkFiles: 800000 } },   // images + audio：voice 一个游戏 13 万个文件（1400 个目录），加上图片会超过默认的 40 万
    // 缩略图（dir 相对资源根 = game/）：episode_scripts/<KEY>_ep<N>/<KEY>_ep<N>_00.json（H 版 _h.json）↔ episode_thumb/<KEY>/<KEY>_episode<N>_thumb.jpg（H 版 …_episode<N>h_thumb.jpg）；目录 / 分组卡片 ← images/icons/<KEY>/icon_m.jpg + icon_s.png；hscripts 的 H 场景没有直接的缩略图，走兜底 + topUp
    config: { namesFiles: [], thumbsDirs: [], scriptExtensions: ['json'], hiddenDirs: [], labels: {}, merge: [], views: [], sceneMarkers: [{ label: 'H 开始', kind: 'bg', match: '/hcg/[^/]+/ca\\d+[A-Za-z0-9]+/\\d+(@\\d+)?\\.(jpe?g|png)$', pick: 'run', max: 6 }], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], pageSize: 100,
      thumbSources: [
        { dir: 'episode_thumb/*', match: String.raw`^(.+)_episode(\d+)(h?)_thumb\.jpg$`, key: '{1}_{2}{3}', for: 'script', forMatch: String.raw`^(.+)_ep(\d+)_00$`, forKey: '{1}_{2}' },
        { dir: 'episode_thumb/*', match: String.raw`^(.+)_episode(\d+)(h?)_thumb\.jpg$`, key: '{1}_{2}{3}', for: 'script', forMatch: String.raw`^(.+)_ep(\d+)_h$`, forKey: '{1}_{2}h' },
        { dir: 'images/icons/*', match: String.raw`^icon_[ms]\.(?:jpg|png)$`, key: '{dirname}', for: 'dir', forMatch: String.raw`^(.+?)(?:_ep\d+)?$`, forKey: '{1}' },
      ],
      thumbFallback: { topUp: true, prefer: ['cg', 'movie', 'bg', 'stand'], kindMax: { stand: 1 } },   // 立绘 / 表情差分很多：每个脚本最多 1 张立绘，CG / 视频 / 背景在前
    },
    count: [{ dir: 'episode_scripts', ext: '.json', depth: 3 }, { dir: 'hscripts', ext: '.json', depth: 3 }],
    avatars: [], expectedDirs: ['images/stands', 'audio'],
    notes: ['剧情 JSON 按 官方 json_story_player 的语义解析（背景 / HCG 视频 / BGM / 语音 / 立绘组合）；立绘动作（others 的 action 的 slidein / attack）暂未渲染，统计里会列出；表情特效（emotion）原版就不处理，不记'],
  },
  kamihime: {
    cover: [{ dir: 'game/backgrounds', files: ['陽だまりの中で.jpg'], fromMedia: true, abs: true }, { dir: '*/game/backgrounds', files: ['陽だまりの中で.jpg'], fromMedia: true, abs: true }],   // 库封面：指定文件（路径从媒体目录起算，找不到再试外面包了一层的；都没有才用下面 / 探测函数找的）
    title: 'Kamihime Player（TyranoScript）', kind: 'kamihime', detector: 'kamihime', autoOrder: 100,   // .ks 独有，放在通用 uviewer 之前
    bases: ['', 'game'], searchDepth: 6,
    anchors: ['dmm/raw_scenario'], siblings: [], markers: ['dmm/assets'],   // 没声明：要求有 assets 和至少一个 .ks（detectKamihime）
    scriptRoots: [{ id: 'ks', dir: 'dmm/raw_scenario', label: '日文' }],
    resourceRoots: ['dmm/assets', 'dmm/portrait'], resourceRootsAll: true,   // 第二个根：角色头像（目录卡片的缩略图，tyrano-ks 的 catalog 按目录名找）
    adapters: ['tyrano-ks'],
    adapterOptions: { 'tyrano-ks': { root: { path: ['dmm'] } } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：tyrano-ks 全表。胶片剧情（<id>_harem-character_script.json，开场 .ks 的下一个编号，gal-samples13 / 14 核对：321 段，fps 1 / 8 / 16 / 24，film = 竖排胶片 640×14400 = 16 帧 640×900）→ film 选项，scriptExtensions 要带 json。已验证：hash 命名 / resource_directory 取自同目录 json / 表情缺失退回基础立绘。已验证（脚本里的写法）：layer=3 上的角色 chara_show → anim 滑入 → freeimage 移除（animSlide ignore 吃掉滑入、freeimage 去掉 layer 3 的立绘）。未验证：layer=3 的真实画面（没有对照图，滑入 0.6 秒没有表达）、立绘位置只按出场顺序摆（stand.slots 是猜的）、Memorial 的 mem_img 渐变 / 一图一步的节奏（memorial.imageFade / imageStep 是猜的）。
    ruleTables: ['tyrano-ks'], ruleOverrides: {},
    engine: {
      classify: [],
      // 真实数据：assets 平铺 1.1 万个带 hash 的文件（game/dmm/assets/<stem>-<sha1>.<ext>）+ 5000 多个 <resource_directory> 子目录（无 hash 的 mp3 在 assets/<resource_directory>/）；
      // 无 hash 的表情 png 很多在磁盘上不存在 → 适配器退回基础立绘（fallback.faceToBase）。limits 抄的是 tyrano-ks 自己的 contextWalkLimit / contextSampleLimit（3067 个剧情各一个 json）。
      limits: { walkFiles: 800000, sampleFiles: 20000 },
      thumbRender: { inner: true, innerMax: 4, innerRenders: 3 },   // 场景卡片：封面之后再轮播场景内部的骨骼 / 立绘 / CG 渲染（最多 3 个不同画面）> 图，总数最多 4 张（胶片场景仍用胶片轮播）
    },
    // 兜底封面跳过占位图：默认的 black / white / blank（按单词）再加 sepia_filter（回忆滤镜层 [image storage="sepia_filter-<hash>.png" layer=4]）；skip 是整张替换默认值，所以默认那条也要写进来
    config: { namesFiles: [], thumbsDirs: [], scriptExtensions: ['ks', 'json'], hiddenDirs: [], labels: {}, merge: [], views: [], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], pageSize: 100, dirCover: { enabled: true, scan: 6, max: 4, prefer: ['render', 'image'], skip: [], only: [] }, thumbFallback: { scanFrom: 0.3, skip: ['(?:^|[^a-z])(?:black|white|blank)(?:[^a-z]|$)', 'sepia_filter'], prefer: ['cg', 'movie', 'bg', 'stand'], kindMax: { stand: 1 } } },
    count: [{ dir: 'dmm/raw_scenario', ext: '.ks', depth: 6 }],
    avatars: [], expectedDirs: ['dmm/assets'],
    notes: ['列表（类别 → 目录 → 剧情，标题取同目录 json 的 title）由 tyrano-ks 适配器现读；layer 3 的立绘滑入 / 滑出不渲染（anim layer / layopt 静默吃掉，animSlide: raw 可改成记 raw）；Memorial 剧情（mem_img 幻灯片 / mem_voice 语音 + 台词 / memorial 段落）已支持'],
  },
  bokusen: {
    cover: [{ dir: 'resource/503301*/images', files: ['12.jpg'], fromMedia: true, abs: true }, { dir: '*/resource/503301*/images', files: ['12.jpg'], fromMedia: true, abs: true }],   // 库封面：指定文件（路径从媒体目录起算，找不到再试外面包了一层的；都没有才用下面 / 探测函数找的）
    title: 'ぼくらの放課後戦争', kind: 'bokusen', detector: 'bokusen', autoOrder: 110,   // <根>/json/*.json（data.code 编译脚本）+ <根>/resource/<脚本名>/{images,sounds}
    bases: [''], searchDepth: 4,
    anchors: ['json'], siblings: [], markers: ['resource'],   // 没声明：json/ 里还要有脚本开头是 {"data":{"code":{…（detectBokusen）
    scriptRoots: [{ id: 'json', dir: 'json', label: '脚本' }],
    resourceRoots: ['resource'],
    adapters: ['bokusen-json'],
    adapterOptions: { 'bokusen-json': { root: { path: ['.'] }, resourceDir: 'resource' } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：bokusen-json 全表。已验证：图片 resource/<脚本名>/images/<i>.<ext>（0 起），声音 resource/<脚本名>/sounds/<i>.wav。未验证：playbgm 曲目选择（bgm.patterns / index 是猜的）、move 不做渐变。
    ruleTables: ['bokusen-json'], ruleOverrides: {},
    engine: {
      classify: [],
      // 真实数据：磁盘上的声音是 .wav，脚本列表里写 .m4a（adapterOptions.sound.ext 先试 .wav；这里再写一条引擎层的扩展名回退，两处冗余但互不冲突，适配器以外的取资源路径也能用上）。
      resourceResolve: { extensionFallbacks: { '.m4a': ['.wav'] } },
      limits: { walkFiles: 1000000 },   // bokusen-json.contextWalkLimit：826 个资源目录 × 几十到几百个文件
    },
    config: { sceneMarkers: [{ label: '背景人声开始', kind: 'cmd', op: 'bgse', pick: 'first', max: 1 }, { label: 'BGM 停止', kind: 'cmd', op: 'bgmStop', pick: 'each', max: 5 }], namesFiles: [], thumbsDirs: [], scriptExtensions: ['json'], hiddenDirs: [], labels: {}, merge: [], views: [
        // 脚本名两种写法：「<编号> 【<分类>】<标题>」/「<标题> 【<分类>】<编号>」，H 场景是「<编号> <标题>H」/「<标题>H<编号>」。分类名后面带两位数字（年份）的当活动——是看名字猜的，没有原版数据佐证
        { parent: '.', as: 'h', label: 'H', match: String.raw`^[^【]*H\d*$`, exclusive: true },
        { parent: '.', as: 'events', label: '活动', match: String.raw`【[^】]*(?:\d{2}|七夕\d*|V-DAY\d*|Ｖ-[^】]*|節分\d*|水着\d*|[戌寅卯辰巳午未申酉亥子丑]年)】`, exclusive: true },
        { parent: '.', as: 'chars', label: '人物', match: String.raw`【[^】]*】`, exclusive: true },
      ], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { scanFrom: 0.4, prefer: ['cg', 'movie', 'bg', 'stand'], kindMax: { stand: 1 } }, pageSize: 100 },
    count: [{ dir: 'json', ext: '.json', depth: 2 }],
    avatars: [], expectedDirs: ['resource'],
    notes: ['只有一部分脚本有同名资源子目录，没有的脚本只出台词（列表页「渲染诊断」会报缺资源）；打不开的 JSON（解析失败）照样列出来、打开时再报错'],
  },
  // ---- BGI / Ethornell（BURIKO 引擎：HOOKSOFT / Tily 等）家族：game.id = bgi::<游戏>（任何以 bgi:: 开头的 id 都走这一项）。
  //   目录：<根>/{BGI.gdb, sysprg.arc / system.arc（系统程序，不展开）, sysgrp.arc（系统图）, Archive/data0*.arc（剧本 data01xxx = DSC 压缩的 BurikoCompiledScript、图 data02xxx = CompressedBG、声音 data03xxx~04xxx = BW(Ogg)）}。
  //   arc 由引擎（config.containers，format: buriko）在服务端读：剧本展开到 <根>/arc/script/<容器>/<脚本>.bgi（事件流 JSON）；图 / 声音只在 hybrid 的虚拟索引里（<根>/arc/res/<名字>.png|.ogg，不带容器名），被请求时才转成 PNG / Ogg。
  bgi: {
    title: 'BGI / Ethornell（BURIKO 引擎）', kind: 'bgi', detector: 'bgi', autoOrder: 139, family: 'bgi::',   // 紧跟 advhd
    bases: [''], searchDepth: 3,
    anchors: ['/^sysprg\\.arc$/i'], siblings: [], markers: [['BGI.gdb', '/^bgi\\.gdb$/i'], '/^sysgrp\\.arc$/i'],   // 没声明：sysprg.arc + (BGI.gdb 或 sysgrp.arc)
    scriptRoots: [{ id: 'story', dir: 'arc/script', label: '剧情' }],
    resourceRoots: ['arc/res'],
    adapters: ['bgi::bs'],
    adapterOptions: { 'bgi::bs': { resDir: { path: ['arc/res'] } } },
    ruleTables: ['bgi::bs'], ruleOverrides: {},
    engine: {
      classify: [],
      resourceResolve: {},   // 脚本里写 UR04SA_N，虚拟索引里是 UR04SA_N.png：适配器按「名字 + 扩展名」找，大小写忽略
      limits: { walkFiles: 800000, sampleFiles: 20000, sampleBytes: 262144, scriptBytes: 16777216 },
      containers: { enabled: true, dir: 'arc', scan: ['Archive', '.'], scriptDecoder: 'bgi-bs', scriptExt: 'bgi', mode: 'hybrid', format: 'buriko', flat: true, rules: [{ match: '^(?:sysprg|system)\\.arc$', skip: true }, { match: '^data01[0-4]\\d\\d\\.arc$', skip: true }, { match: '\\.arc$' }], maxEntries: 200000, maxTotalMB: 8192 },   // data0100x~0149x = 系统 / 库脚本（flow / function / main / clear_* / complete_* / root_* / eye_* / sys_* …），剧情从 data0150x 起（g02 / g03 / g07 核对过）；别的游戏编号不一样就改这条
    },
    config: { sceneMarkers: [{ label: '事件图切换', kind: 'cmd', op: 'overlay', pick: 'each', max: 4 }, { label: 'BGM 切换', kind: 'cmd', op: 'bgm', pick: 'each', max: 4 }, { label: 'BGM 停止', kind: 'cmd', op: 'bgmStop', pick: 'each', max: 3 }], scriptExtensions: ['bgi'], namesFiles: [], thumbsDirs: [], hiddenDirs: [], labels: {}, merge: [], views: [{ parent: '', as: 'special', label: '特殊场景', dirs: ['*'], match: '(_|\\d)h\\d*$', exclusive: false, badges: {} }], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { prefer: ['cg', 'stand', 'bg'] }, pageSize: 100 },
    count: [{ dir: 'arc/script', ext: '.bgi', depth: 3 }], avatars: [], expectedDirs: [],
    cover: [],
    notes: ['arc 在第一次浏览时由服务端展开剧本到 <根>/arc/script/（图 / 声音不展开，被请求时才取、才转格式；之后按 arc 的大小 + 修改时间判断要不要重做）', '剧本是「执行」一遍得到的事件序列：选择（SelectEx）按选项分支、汇合点之后一份；条件跳转的值未知时按 0（没走到的分支在 stats.run 里看不到，见 README 的 BGI 一节）', '立绘的位置 / 大小没有样本验证（见适配器开头的推断一栏）'],
  },
  // ---- 自有 arc（eomaia 引擎：コンフィチュールソフト / シルキーズプラス 等）家族：game.id = arcfam::<游戏>（任何以 arcfam:: 开头的 id 都走这一项）。
  //   目录：<根>/{script.arc, data.arc, image.arc | layer.arc, voice.arc, music.arc, effect.arc, systeminfo.json | FileInfo.xml, *.exe}。arc 由引擎（config.containers，format: arcfam）在服务端读：
  //   script.arc 里的 .SCRIPT（SCRE）认字节模式解成事件流，展开到 <根>/arc/script/<arc 名>/<脚本>.arcfam；图 / 声音只在 hybrid 的虚拟索引里（<根>/arc/res/<名字，大写>），被请求时才取出。压缩的（g11 的 .MES）不展开。
  arcfam: {
    systemProfiles: { '__FG_REMAKE_YAKIN_RE__': { id: 'arcfam::yakin_re', sceneMarkers: [{label:'CG 开始',kind:'cmd',op:'bg',match:'(?:^|/)[a-z][0-9]{3}(?:[a-z0-9]*)_',pick:'each',max:6},{label:'BGM 切换',kind:'cmd',op:'bgm',pick:'each',max:4}], views: [{parent:'',as:'special',label:'特殊场景',dirs:['*'],on:'marker',match:'CG 开始',exclusive:false,badges:{}}] } },
    title: '自有 arc（eomaia 引擎）', kind: 'arcfam', detector: 'arcfam', autoOrder: 139.7, family: 'arcfam::',   // 紧跟 artemis，uviewer（通用）之前；探测时还要看 script.arc 的条目表对得上
    bases: [''], searchDepth: 3,
    anchors: ['/^script\\.arc$/i'], siblings: [], markers: [['systeminfo.json', '/^fileinfo\\.xml$/i'], ['image.arc', 'layer.arc']],
    scriptRoots: [{ id: 'story', dir: 'arc/script', label: '剧情' }],
    resourceRoots: ['arc/res'],
    adapters: ['arcfam::scre'],
    adapterOptions: { 'arcfam::scre': { resDir: { path: ['arc/res'] } } },
    ruleTables: ['arcfam::scre'], ruleOverrides: {},
    engine: {
      classify: [],
      resourceResolve: {},
      limits: { walkFiles: 800000, sampleFiles: 20000, sampleBytes: 262144, scriptBytes: 16777216 },
      containers: { enabled: true, dir: 'arc', scan: ['.'], scriptDecoder: 'arcfam-scre', scriptExt: 'arcfam', mode: 'hybrid', format: 'arcfam', flat: true, rules: [{ match: '\\.arc$' }], maxEntries: 200000, maxTotalMB: 8192 },
    },
    config: { sceneMarkers: [{ label: 'CG 开始', kind: 'bg', match: '(?:^|/)(?:ev|cg)', pick: 'run', max: 4 }, { label: 'BGM 切换', kind: 'cmd', op: 'bgm', pick: 'each', max: 4 }, { label: 'BGM 停止', kind: 'cmd', op: 'bgmStop', pick: 'each', max: 3 }], scriptExtensions: ['arcfam'], namesFiles: [], thumbsDirs: [], hiddenDirs: [], labels: {}, merge: [], views: [{ parent: '', as: 'special', label: '特殊场景', dirs: ['*'], match: '(_H\\d+$)|(\\dH_)', exclusive: false, badges: {} }], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { prefer: ['cg', 'stand', 'bg'] }, pageSize: 100 },
    count: [{ dir: 'arc/script', ext: '.arcfam', depth: 3 }], avatars: [], expectedDirs: [],
    cover: [],
    notes: ['arc 在第一次浏览时由服务端展开剧本到 <根>/arc/script/（图 / 声音不展开，被请求时才取、放进缓存目录）；g11（シルキーズプラス）的剧本是压缩的（.MES），算法没识别，列表是空的', '剧本只认了字节模式：选择 / 分支 / 跳转没做，按出现顺序线性输出（见适配器开头的说明）'],
  },
  // ---- KiriKiri Z（Wamsoft，Hxv4 加密的 xp3）家族：game.id = krkr::<游戏>（任何以 krkr:: 开头的 id 都走这一项）。
  //   目录：<根>/{*.exe, scn.xp3（场景脚本 = PSB）, data.xp3 / image.xp3 / fgimage.xp3 / evimage.xp3（图）, voice*.xp3（语音）, plugin/}。xp3 由引擎（config.containers，format: krkr）在服务端读：
  //   文件名是哈希，要密钥包才能解——密钥包放服务端文件 <DATA_DIR>/gal-krkr-keys.json（数组，每套 params / material / key / nonce0 / nonce1 的 hex；也可以写在 config.containers.keys）。
  //   scn.xp3 里的 PSB 解密后展开到 <根>/arc/script/scn/<脚本>.krkr（krkr-scn/1 JSON）；图 / 语音按「剧本里引用的名字 × 扩展名」算哈希在索引里找，只在 hybrid 的虚拟索引里，被请求时才解密（<根>/arc/res/<名字>.<扩展名>）。
  krkr: {
    title: 'KiriKiri Z（Hxv4 加密 xp3）', kind: 'krkr', detector: 'krkr', autoOrder: 139.8, family: 'krkr::',   // 紧跟 arcfam，uviewer（通用）之前；探测时还要看 scn.xp3 是 Hxv4 加密的
    bases: [''], searchDepth: 3,
    anchors: ['/^scn\\.xp3$/i'], siblings: [], markers: [['data.xp3', 'image.xp3']],
    scriptRoots: [{ id: 'story', dir: 'arc/script', label: '剧情' }],
    resourceRoots: ['arc/res'],
    adapters: ['krkr::scn'],
    adapterOptions: { 'krkr::scn': { resDir: { path: ['arc/res'] } } },
    ruleTables: ['krkr::scn'], ruleOverrides: {},
    engine: {
      classify: [],
      resourceResolve: {},
      limits: { walkFiles: 800000, sampleFiles: 200, sampleBytes: 262144, scriptBytes: 67108864 },
      containers: { enabled: true, dir: 'arc', scan: ['.'], scriptDecoder: 'krkr-scn', scriptExt: 'krkr', mode: 'hybrid', format: 'krkr', flat: true, rules: [{ match: '^scn\\.xp3$', kinds: ['script'] }, { match: '\\.xp3$', kinds: ['res'] }], maxEntries: 200000, maxTotalMB: 8192 },
    },
    config: { scriptExtensions: ['krkr'], namesFiles: [], thumbsDirs: [], hiddenDirs: [], labels: {}, merge: [], views: [{ parent: '', as: 'special', label: '特殊场景', dirs: ['*'], match: '_\\d+h$|_h\\d*$', exclusive: false, badges: {} }], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { prefer: ['cg', 'stand', 'bg'] }, pageSize: 100 },
    count: [{ dir: 'arc/script', ext: '.krkr', depth: 3 }], avatars: [], expectedDirs: [],
    cover: [],
    notes: ['xp3 在第一次浏览时由服务端展开剧本（需要密钥包：<DATA_DIR>/gal-krkr-keys.json）；没有密钥包 / 密钥包不对，列表是空的，容器报告里有原因', '立绘（PIMG 分层图 + TLG 图层）、事件 CG（TLG / dpak）、背景（PNG / JPG）、BGM / 语音（OGG）、台词都有；立绘的位置 / 缩放照引擎脚本推的（zpos 透视 + leveloffset + .stand 偏移；没有对照截图，不对可以在播放器「设置 → 画面 → 立绘」里调）；事件 CG 的叠加图、转场（近似成淡入淡出）和 Live2D 已做；镜头动作没做'],
  },
  // ---- Liar-soft codeX RScript（.xfl 档案，脚本 .gsc 字节码）家族：game.id = rscript::<游戏>（任何以 rscript:: 开头的 id 都走这一项）。
  //   目录：<根>/{*.exe, scr.xfl（脚本）, grpe.xfl（背景 / 事件 CG）, grpo*.xfl（立绘 / 过场 / 特效）, voice.xfl（里面嵌套 1.xfl … 分库）, wav.xfl（音效）, bgm.xfl（PCM）, mov/*.mpg}。xfl 由引擎（config.containers，format: xfl）在服务端读：
  //   scr.xfl 里的 .gsc 字节码「执行」一遍（调用别的脚本时内联执行）→ 事件流，展开到 <根>/arc/script/scr/<脚本号>.rscript；图（.wcg → png）/ 声音（Vorbis ACM 的 wav → ogg）只在 hybrid 的虚拟索引里（<根>/arc/res/<档案名>/<编号>.<扩展名>），被请求时才转。
  rscript: {
    title: 'Liar-soft codeX RScript（.xfl）', kind: 'rscript', detector: 'rscript', autoOrder: 139.9, family: 'rscript::',   // 紧跟 krkr，uviewer（通用）之前；探测时还要看 scr.xfl 是 LB 档案
    bases: [''], searchDepth: 3,
    anchors: ['/^scr\\.xfl$/i'], siblings: [], markers: [['grpe.xfl', 'grpo.xfl']],
    scriptRoots: [{ id: 'story', dir: 'arc/script', label: '剧情' }],
    resourceRoots: ['arc/res'],
    adapters: ['rscript::gsc'],
    adapterOptions: { 'rscript::gsc': { resDir: { path: ['arc/res'] } } },
    ruleTables: ['rscript::gsc'], ruleOverrides: {},
    engine: {
      classify: [],
      resourceResolve: {},
      limits: { walkFiles: 800000, sampleFiles: 200, sampleBytes: 262144, scriptBytes: 67108864 },
      containers: { enabled: true, dir: 'arc', scan: ['.'], scriptDecoder: 'rscript-gsc', scriptExt: 'rscript', mode: 'hybrid', format: 'xfl', flat: false, rules: [{ match: '^scr\\.xfl$', kinds: ['script'] }, { match: '\\.xfl$', kinds: ['res'] }], maxEntries: 200000, maxTotalMB: 8192 },
    },
    config: { scriptExtensions: ['rscript'], namesFiles: [], thumbsDirs: [], hiddenDirs: [], labels: {}, merge: [], views: [], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { prefer: ['cg', 'stand', 'bg'] }, pageSize: 100 },
    count: [{ dir: 'arc/script', ext: '.rscript', depth: 3 }], avatars: [], expectedDirs: [],
    cover: [],
    notes: ['xfl 在第一次浏览时由服务端展开剧本（执行一遍 GSC 字节码，调用别的脚本时内联）；图（WCG）/ 声音（Vorbis ACM 的 wav）只在虚拟索引里，被请求时才转格式', '立绘（整张 1920×1680 的画布，身体 / 表情 / 嘴各一层）按「锚点 + (x, y)」当舞台坐标放；没有游戏截图对照，位置 / 层序没验证；^C 颜色标记没做；mpg 视频不播'],
  },
  // ---- Unity「GameMaterial」系（Calcite『気になるあの娘はえろちゅーばー！』）：game.id = unity::<游戏>（任何以 unity:: 开头的 id 都走这一项）。
  //   目录：<游戏>/GameMaterial/{data.dsm（加密脚本）, env.cof, bgimage / fgimage / endingdata / … 的 *.psm（PNG 改了首字节）, voice / sound / se 的 ogg, system/*（StandPos / name …）}。
  //   base = GameMaterial 目录。data.dsm 由引擎（config.containers，format: dsm）解密（AES-256-CBC，密码 'pass'）后按章节切开展开到 <base>/arc/script/data/<序号>_<章节>.dsm；
  //   .psm 只在 hybrid 的虚拟索引里（<base>/arc/res/<名>.png），被请求时把首字节改回 0x89；voice / sound / se 是磁盘上的普通 ogg。
  unity: {
    title: 'Unity GameMaterial（Calcite）', kind: 'unity', detector: 'unity', autoOrder: 139.95, family: 'unity::',   // 紧跟 rscript，uviewer（通用）之前；探测时还要看 data.dsm 是 base64 文本
    bases: ['GameMaterial', '*/GameMaterial', '*/*/GameMaterial'], searchDepth: 4,
    anchors: ['/^data\\.dsm$/i'], siblings: [], markers: [['env.cof', 'bgimage']],
    scriptRoots: [{ id: 'story', dir: 'arc/script', label: '剧情' }],
    resourceRoots: ['arc/res', '.'], resourceRootsForce: true,   // arc/res 是虚拟索引（第一次浏览才有），磁盘上没有也要写；'.' = voice / sound / se 的普通文件
    adapters: ['unity::dsm'],
    adapterOptions: { 'unity::dsm': { resDir: { path: ['arc/res'] }, mediaDirs: { paths: ['voice', 'sound', 'se'] } } },
    ruleTables: ['unity::dsm'], ruleOverrides: {},
    engine: {
      classify: [],
      resourceResolve: {},
      limits: { walkFiles: 800000, sampleFiles: 200, sampleBytes: 262144, scriptBytes: 67108864 },
      containers: { enabled: true, dir: 'arc', scan: ['.', 'bgimage', 'fgimage', 'endingdata'], scriptDecoder: 'unity-dsm', scriptExt: 'dsm', mode: 'hybrid', format: 'dsm', flat: true, rules: [{ match: '^data\\.dsm$', kinds: ['script'] }, { match: '\\.psm$', kinds: ['res'] }], maxEntries: 200000, maxTotalMB: 8192 },
    },
    config: { scriptExtensions: ['dsm'], namesFiles: [], thumbsDirs: [], hiddenDirs: [], labels: {}, merge: [], views: [], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { prefer: ['cg', 'stand', 'bg'] }, pageSize: 100 },
    count: [{ dir: 'arc/script', ext: '.dsm', depth: 3 }], avatars: [], expectedDirs: [],
    cover: [],
    notes: ['data.dsm 在第一次浏览时由服务端解密、按章节切开（Ep000 … Ep006 + 每条路线的特殊章 *_ex / 结局 *_end，共 13 段）；.psm 只在虚拟索引里，被请求时才改回 PNG', '选项（SQ / link）、汇合（jump）、立绘位置（照 Sprite2DTestScript 的公式）、说话人颜色（system/name）都有；没有游戏截图对照，立绘位置 / 转场 / [wait] / [t_move] 动作没验证；特殊路线（所有选择都选同一个女主）的章节是单独的一段，不接在主线上'],
  },
  // ---- MahotanArchive（まほろば妖女奇譚 アーカイブ，Tauri 图鉴 / 剧情查看器）：game.id = mahotan::<游戏>（任何以 mahotan:: 开头的 id 都走这一项）。
  //   目录：<根>/{MahotanArchive.exe, userdata.json, assets/*.mhp（资源包：data / images / audio / videos / sites / ui / 更新包 …，文件名可以改，看里面的内容）, translations/（翻译包，不是资源）, voice-texts/}。
  //   .mhp 是 ZIP（Store / Deflate）。引擎（config.containers，format: mhp）把 data/scripts/**.json（剧情，明文 JSON）展开到 <根>/arc/script/<mhp 名>/…；
  //   其余条目（图 / 声音 / 视频 / 字体）只在 hybrid 的虚拟索引里（<根>/arc/res/<条目路径>，如 arc/res/images/backgrounds/background-001.jpg），被请求时才从 ZIP 里读；更新包的条目覆盖底包同路径的。
  mahotan: {
    title: 'MahotanArchive（まほろば妖女奇譚，.mhp）', kind: 'mahotan', detector: 'mahotan', autoOrder: 139.96, family: 'mahotan::',   // 紧跟 unity，uviewer（通用）之前；探测时还要看 assets 里的 .mhp 是 ZIP
    bases: [''], searchDepth: 3,
    anchors: [['assets', '/\\.mhp$/i']], siblings: [], markers: [['MahotanArchive.exe', 'userdata.json']],
    scriptRoots: [{ id: 'story', dir: 'arc/script', label: '剧情' }],
    resourceRoots: ['arc/res'],
    adapters: ['mahotan::json'],
    adapterOptions: { 'mahotan::json': { resDir: { path: ['arc/res'] } } },
    ruleTables: ['mahotan::json'], ruleOverrides: {},
    engine: {
      classify: [],
      resourceResolve: {},
      limits: { walkFiles: 800000, sampleFiles: 200, sampleBytes: 262144, scriptBytes: 67108864 },
      containers: { enabled: true, dir: 'arc', scan: ['assets'], scriptDecoder: 'mahotan-json', scriptExt: 'json', mode: 'hybrid', format: 'mhp', flat: false, rules: [{ match: '\\.mhp$', kinds: ['script', 'res'] }], maxEntries: 200000, maxTotalMB: 8192 },
    },
    config: { scriptExtensions: ['json'], namesFiles: [], thumbsDirs: [], hiddenDirs: [], labels: {}, merge: [], views: [], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { prefer: ['cg', 'stand', 'bg'] }, pageSize: 100 },
    count: [{ dir: 'arc/script', ext: '.json', depth: 5 }], avatars: [], expectedDirs: [],
    cover: [],
    notes: ['.mhp 在第一次浏览时由服务端展开剧本（data/scripts 里的 JSON）；图 / 声音只在虚拟索引里，被请求时才从 ZIP 读出来（更新包覆盖底包）', '立绘按前端公式算（头对齐：mahotan-heads.json 里有头框的立绘；其余 bounds 撑满高度、脚对齐）；没有游戏截图对照，位置没验证；表情 / 光环 / 跳动 / 震动 / 眨眼特效没做；%player_name 用 userdata 的默认名字（主人公 / 主様），可以在适配器参数里改'],
  },
  // ---- ArcRecord_D（幻想天街 Kuusoutengai，Unity 2018 Mono；导出的 Unity 资源 ArcRecordExport/Assets/Game/…）：game.id = arcrecord::<游戏>（任何以 arcrecord:: 开头的 id 都走这一项）。
  //   目录：<base>/Game/{StaticData/（Dialog.txt = 剧情表、Text/<语言>.txt = 台词 / 说话人，`@` 分隔明文）, BG/*.png, Sound/{BGM,Dialog}/*.wav, Hero/H0xx/Sound/*.wav（角色语音）, Hero/H0xx/…（Spine 骨骼 + fbx 预制体）, CG/…（Spine 场景）}；base = 含 Game 的那一层（导出里是 ArcRecordExport/Assets）。
  //   引擎（config.containers，format: arcdrama）把 Dialog.txt 按 DramaID 切成每段一个 JSON（带 Text 里的几种语言），展开到 <base>/arc/script/Dialog/<DramaID>.arcdrama；资源是磁盘上的普通文件（<base>/Game/…）。
  arcrecord: {
    title: 'ArcRecord_D（幻想天街）', kind: 'arcrecord', detector: 'arcrecord', autoOrder: 139.97, family: 'arcrecord::',   // 紧跟 mahotan，uviewer（通用）之前；探测时还要看 Dialog.txt 首行是 ID@DramaID
    bases: ['ArcRecordExport/Assets', '*/ArcRecordExport/Assets', 'Assets', '*/Assets', ''], searchDepth: 4,
    anchors: [['Game', 'StaticData', 'Dialog.txt']], siblings: [], markers: [],
    scriptRoots: [{ id: 'story', dir: 'arc/script', label: '剧情' }],
    resourceRoots: ['Game'],
    adapters: ['arcrecord::dialog'],
    adapterOptions: { 'arcrecord::dialog': { resDir: { path: ['Game'] } } },
    ruleTables: ['arcrecord::dialog'], ruleOverrides: {},
    engine: {
      classify: [],
      resourceResolve: {},
      limits: { walkFiles: 800000, sampleFiles: 200, sampleBytes: 262144, scriptBytes: 67108864 },
      containers: { enabled: true, dir: 'arc', scan: ['Game/StaticData'], scriptDecoder: 'arcrecord-dialog', scriptExt: 'arcdrama', mode: 'hybrid', format: 'arcdrama', flat: false, rules: [{ match: '^(Dialog|LineDialog)\\.txt$', kinds: ['script'] }], maxEntries: 200000, maxTotalMB: 8192 },
    },
    config: { scriptExtensions: ['arcdrama'], namesFiles: [], thumbsDirs: [], hiddenDirs: [], labels: { Dialog: '剧情（Dialog）', LineDialog: 'ラブトーク（聊天）' }, merge: [], views: [], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { prefer: ['cg', 'bg'] }, dirCover: { enabled: true, scan: 12, max: 6, prefer: ['render', 'image'], skip: [], only: [], scriptOrder: ['_03$', '_02$', '_01$'], perScript: 1 }, pageSize: 100 },   // 角色 / 章分组卡片（H153 …）没有规则给图：用里面前 8 个剧情的封面轮播（最多 6 张）；scriptOrder：脚本名（_03 / _02 / _01 结尾的）排在前面，别的跟在后面；perScript 1：每个脚本只取一个（骨骼 CG 的渲染图在前，再是它的图），轮流出，不让一个脚本的几张场景图占满
    count: [{ dir: 'arc/script', ext: '.arcdrama', depth: 3 }], avatars: [], expectedDirs: [],
    cover: [],
    notes: ['Dialog.txt 在第一次浏览时由服务端按 DramaID 切成每段剧情一个 JSON（真实数据 1719 段、4 万多句，台词带 JPN / CHS / CHT / ENG）；台词语言在适配器参数 language 里选', '背景（BG/*.png）/ BGM / 音效 / 角色语音都有；角色立绘（Hero/H0xx 的 Spine + fbx 预制体）和 CG Spine 场景没做：预制体里的位置 / 动画映射不在导出资源里，Spine 版本是 4.1（播放器的运行时没有 4.1）；没有游戏截图对照'],
  },
  // ---- 友恵の探偵物語（Cyberworks TinkerBell 引擎，tomoe.exe + Arc00–06.dat + Resources/Data00–025.dat）：game.id = tomoe::<游戏>（任何以 tomoe:: 开头的 id 都走这一项）。
  //   目录：<base>/{tomoe.exe, Arc04.dat（剧本字节码，没压缩）, Arc03.dat（声音表，LZSS）, Arc06.dat（声音，Ogg 前 3615 字节加密）, Resources/{Data00.dat（图索引）, Data000–025.dat（图）}}。
  //   引擎（config.containers，format: tomoe）把 Arc04.dat 按 ML 记录切成章节，展开到 <base>/arc/script/Arc04/<序号>.tomoe；图 / 声音只在 hybrid 的虚拟索引里（<base>/arc/res/img/<编号>.jpg|.png|.p.png、arc/res/snd/<编号>.ogg），被请求时才解压 / 解密 / 转格式。
  // ---- Imys（Unity 6 / IL2CPP 手游的离线图库）：game.id = imys::<名字>（任何以 imys:: 开头的 id 都走这一项）。
  //   目录：<根>/{bundles/scenarios/<类别>/<id>.jp.encrypted（剧本）, bundles/backgrounds / characters/tati（图，格式还没解）, raw/{BGM,VOICE,SCENARIO,SCENARIO_SE}（CRI 的 ACB / AWB，要密钥）}；根 = 离线图库的 content 目录（没有 exe）。
  //   角色分组（groups）：衣装 cloth_<角色 3 位>_<衣装码> / 学园 gakuen_<角色>_… / 亲密度 sin_<角色 3 位><2 位>；角色名（labels）= 这个角色的剧本里说话最多的人（v1.28 采集每个角色每个类别一份，Tati 的角色号和说话人一一对上；051~062 是联动角色，取和主角色同屏时多出来的那个名字）。
  //   引擎（config.containers，format: imys）把 bundles/scenarios 下的每个 .encrypted（AES-256-CBC → UnityFS → TextAsset）展开成 <根>/arc/script/<类别>/<id>.imys；现在只有文字（背景 / 立绘 / 语音 / 音乐的资源格式还没解）。
  imys: {
    title: 'Imys（Unity 6 手游离线图库）', kind: 'imys', detector: 'imys', autoOrder: 139.99, family: 'imys::',   // 紧跟 tomoe，uviewer（通用）之前；探测时要看 bundles/scenarios 下有 .encrypted
    bases: ['', '*', '*/*', '*/*/*'], searchDepth: 4,
    anchors: [['bundles', 'scenarios']], siblings: [], markers: [],
    scriptRoots: [{ id: 'story', dir: 'arc/script', label: '剧情' }],
    resourceRoots: ['arc/res'], resourceRootsForce: true,
    adapters: ['imys::adv'],
    adapterOptions: { 'imys::adv': { resDir: { path: ['arc/res'] } } },
    ruleTables: ['imys::adv'], ruleOverrides: {},
    engine: {
      classify: [],
      resourceResolve: {},
      limits: { walkFiles: 800000, sampleFiles: 200, sampleBytes: 262144, scriptBytes: 67108864 },
      containers: { enabled: true, dir: 'arc', scan: ['bundles/scenarios'], scriptDecoder: 'imys-adv', scriptExt: 'imys', mode: 'hybrid', format: 'imys', flat: false, rules: [{ match: '\\.encrypted$', kinds: ['script'] }], maxEntries: 200000, maxTotalMB: 8192 },
    },
    config: { scriptExtensions: ['imys'], namesFiles: [], thumbsDirs: [], hiddenDirs: [], labels: { combo: '交流 AVG', dress: '衣装', event: '活动', favorite: '亲密度', quest: '主线', training: '学园 AVG', '001': 'アシュリー', '002': 'クリス', '003': 'ソフィ', '004': 'ラディス', '006': 'コト', '008': 'パトリシア', '010': 'ポリン', '011': 'エルミナ', '012': 'セシル', '013': 'ティセ', '014': 'イリーナ', '015': 'ファム', '016': 'ラウラ', '017': 'クルチャ', '018': 'ヴァレリア', '019': 'シャロン', '020': 'ウィル', '021': 'ルージェニア', '023': 'リディア', '024': 'ギゼリック', '025': 'ナジャ', '026': 'アナスチガル', '027': 'フリッカ', '029': 'アリン', '030': 'ユー', '005': 'ベアトリーチェ', '007': 'クレア', '009': 'フランチェスカ', '022': 'プリシラ', '028': 'オリヴィエ', '031': 'レーナ', '032': 'アンジェリーク', '051': 'フィーナ', '052': '麻衣', '053': 'つぐみ', '054': '佳奈', '055': '瑛里華', '056': '陽菜', '057': '朱璃', '058': '古杜音', '059': 'ティア', '060': 'リシア', '061': 'エステル', '062': 'リース' }, merge: [], views: [], groups: [{ parent: 'dress', pattern: String.raw`^cloth_(\d{3})_` }, { parent: 'training', pattern: String.raw`^gakuen_(\d{3})_` }, { parent: 'favorite', pattern: String.raw`^sin_(\d{3})\d{2}` }], dirThumbs: [{ parent: 'dress', name: '^\\d{3}$', paths: ['icon/{name}01.png'] }, { parent: 'training', name: '^\\d{3}$', paths: ['icon/{name}01.png'] }, { parent: 'favorite', name: '^\\d{3}$', paths: ['icon/{name}01.png'] }], scriptThumbs: ['sicon/{stem}.png'], scriptIndex: [], thumbFallback: { prefer: ['cg', 'bg'], scanSteps: 400, max: 3, cgFirst: true }, sceneMarkers: [{ label: 'H 开始', kind: 'bg', match: '/R18/', pick: 'run', max: 4 }, { label: 'BGM 切换', kind: 'cmd', op: 'bgm', pick: 'each', max: 6 }, { label: 'BGM 停止', kind: 'cmd', op: 'bgmStop', pick: 'each', max: 3 }], dirCover: { enabled: true, scan: 6, max: 4, prefer: ['image'], skip: [], only: [] }, pageSize: 100 },   // 脚本卡片（cgFirst 分档，有这一档就不要后面的）：有 H CG → 只用 CG；没有 → 角色图标（virtual res/sicon/<脚本名>.png，衣装 / 学园用 <角色><衣装码前两位>）；都没有 → 背景（最多 3 张）；场景跳转点：H 开始（切到 R18 的 CG）/ BGM 切换 / BGM 停止；角色卡片：角色图标（res/icon/<角色>01.png，100×100）；别的目录卡片：用里面前 6 个剧本的封面轮播（最多 4 张；角色图标 / memorial 缩略图的格式没样本，v1.28 采集后再换）
    count: [{ dir: 'arc/script', ext: '.imys', depth: 3 }], avatars: [], expectedDirs: [],
    cover: [],
    notes: ['bundles/scenarios 在第一次浏览时由服务端逐个解密（AES-256-CBC，密钥 = HMAC-SHA256）+ 读 UnityFS 里的 TextAsset，展开成 arc/script/<类别>/<id>.imys（6 个类别、6600 多份）；现在只有文字：背景 / 立绘（bundles/backgrounds、characters/tati）和声音（raw/ 下 CRI 的 ACB + AWB，HCA 要密钥）的格式还没解'],
  },
  tomoe: {
    title: '友恵の探偵物語（TinkerBell）', kind: 'tomoe', detector: 'tomoe', autoOrder: 139.98, family: 'tomoe::',   // 紧跟 arcrecord，uviewer（通用）之前；探测时还要看 Arc04.dat 是 [长度][正文][9999] 记录流
    bases: ['', '*', '*/*'], searchDepth: 3,
    anchors: [['Arc04.dat'], ['Resources', 'Data00.dat']], siblings: [], markers: [['Arc03.dat', 'Arc06.dat']],
    scriptRoots: [{ id: 'story', dir: 'arc/script', label: '剧情' }],
    resourceRoots: ['arc/res'], resourceRootsForce: true,   // 全部在虚拟索引里（第一次浏览才有），磁盘上没有也要写
    adapters: ['tomoe::arc04'],
    adapterOptions: { 'tomoe::arc04': { resDir: { path: ['arc/res'] } } },
    ruleTables: ['tomoe::arc04'], ruleOverrides: {},
    engine: {
      classify: [],
      resourceResolve: {},
      limits: { walkFiles: 800000, sampleFiles: 200, sampleBytes: 262144, scriptBytes: 67108864 },
      containers: { enabled: true, dir: 'arc', scan: ['.', 'Resources'], scriptDecoder: 'tomoe-arc04', scriptExt: 'tomoe', mode: 'hybrid', format: 'tomoe', flat: false, rules: [{ match: '^Arc04\\.dat$', kinds: ['script'] }, { match: '^(Arc03|Arc06|Data\\d+)\\.dat$', kinds: ['res'] }], maxEntries: 200000, maxTotalMB: 8192 },
    },
    config: { sceneMarkers: [
      { label: '背景人声开始', kind: 'cmd', op: 'bgse', pick: 'first', max: 1 },
      { label: 'BGM 停止', kind: 'cmd', op: 'bgmStop', pick: 'each', max: 3 },
      { label: 'BGM 切换', kind: 'cmd', op: 'bgm', pick: 'each', max: 3 },
      { label: '画面切换', kind: 'cmd', op: 'bg', match: '(?:^|/)img/', pick: 'each', max: 4 },
    ], scriptExtensions: ['tomoe'], namesFiles: [], thumbsDirs: [], hiddenDirs: [], labels: { cg: 'CG 场景' }, merge: [], views: [{ parent: 'Arc04', as: 'cg', label: 'CG 场景', dirs: ['*'], match: '_cg$' }], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { overlays: true, prefer: ['cg', 'stand', 'bg'], skip: ['(?:^|[^a-z])(?:black|white|blank)(?:[^a-z]|$)', '\\.p$'] }, pageSize: 100 },   // CG 场景的图在叠加层上（背景是黑的）：overlays 让兜底封面也收叠加层的整张图，补丁（<编号>.p）不要
    count: [{ dir: 'arc/script', ext: '.tomoe', depth: 3 }], avatars: [], expectedDirs: [],
    cover: [],
    notes: ['Arc04.dat 按 Arc01 索引切分正式剧情（排除菜单与调试段）；图片由 f204 映射编号，差分按声明底图重建；声音按语音 / 音效 / BGM 分类索引，被请求时才解码', '文字（含注音）/ 语音（声道 → 说话人）/ BGM / 音效 / 背景 / 叠加图层都有；选项、跳转（剧情是一条线）、层的叠放顺序和补丁盖在哪一层没有游戏截图对照，不一定对；章节标题卡（Data004）的触发方式没查出来'],
  },
  // ---- Artemis（pf8 档案 .pfs / .pfs.000 …，脚本 .ast = Lua 表）家族：game.id = artemis::<游戏>（任何以 artemis:: 开头的 id 都走这一项）。
  //   目录：<根>/{*.exe, *.pfs（脚本 / 声音 / 系统）, *.pfs.000 …（图）}。pf8 由引擎（config.containers，format: pf8）在服务端读：.ast 解密后展开到 <根>/arc/script/<pfs 名>/<脚本>.ast；
  //   图 / 声音只在 hybrid 的虚拟索引里（<根>/arc/res/<档案里的路径>，如 arc/res/image/bg/bg01a.png），被请求时才解密取出。
  nekosdk: {
  "title": "NekoSDK ADVScript2",
  "kind": "nekosdk",
  "detector": "nativeVn",
  "family": "nekosdk::",
  "autoOrder": 139.51,
  "bases": [
    ""
  ],
  "searchDepth": 3,
  "anchors": [
    "/\\.pak$/i"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "story",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    "arc/res"
  ],
  "adapters": [
    "nekosdk::advscript2"
  ],
  "adapterOptions": {
    "nekosdk::advscript2": {
      "scriptDir": {"path":["arc/script"]},
      "resDir": {
        "path": [
          "arc/res"
        ]
      }
    }
  },
  "ruleTables": [
    "nekosdk::advscript2"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "resourceResolve": {},
    "limits": {
      "walkFiles": 800000,
      "sampleFiles": 20000,
      "sampleBytes": 262144,
      "scriptBytes": 67108864
    },
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptDecoder": "nekosdk-advscript2",
      "scriptExt": "neko",
      "mode": "hybrid",
      "format": "nekopack",
      "flat": true,
      "rules": [
        {
          "match": "\\.pak$"
        }
      ],
      "maxEntries": 500000,
      "maxTotalMB": 1024
    }
  },
  "config": {
    "scriptExtensions": [
      "neko"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "overlays": true
    },
    "sceneMarkers": [
      {
        "label": "CG",
        "kind": "cmd",
        "op": "overlay",
        "pick": "each",
        "max": 10
      }
    ],
    "pageSize": 100
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".neko",
      "depth": 6
    }
  ],
  "cover": [],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "本地原始包只读，脚本展开、图像和声音按需解码；开发中，未还原的原生指令会在场景诊断中显示脚本/偏移/操作码。"
  ]
},
  nekopack: {
  "title": "NEKOPACK/1 文本 / MNG",
  "kind": "nekopack",
  "detector": "nativeVn",
  "family": "nekopack::",
  "autoOrder": 139.515,
  "bases": [""],
  "searchDepth": 3,
  "anchors": ["/\\.dat$/i"],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "story",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    "arc/res"
  ],
  "adapters": [
    "nekopack::text"
  ],
  "adapterOptions": {
    "nekopack::text": {
      "resDir": {
        "path": [
          "arc/res"
        ]
      }
    }
  },
  "ruleTables": [
    "nekopack::text"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "resourceResolve": {},
    "limits": {
      "walkFiles": 800000,
      "sampleFiles": 20000,
      "sampleBytes": 262144,
      "scriptBytes": 67108864
    },
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptDecoder": "nekopack-text",
      "scriptExt": "nekt",
      "mode": "hybrid",
      "format": "nekopack1",
      "flat": true,
      "rules": [
        {
          "match": "(?:^|/)(?!unins)[^/]+\\.dat$"
        }
      ],
      "maxEntries": 500000,
      "maxTotalMB": 1024
    }
  },
  "config": {
    "scriptExtensions": [
      "nekt"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "overlays": true
    },
    "sceneMarkers": [
      {
        "label": "CG",
        "kind": "cmd",
        "op": "overlay",
        "match": "image/visual/",
        "pick": "each",
        "max": 10
      }
    ],
    "pageSize": 100
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".nekt",
      "depth": 6
    }
  ],
  "cover": [],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "NEKOPACK/1 原包只读；MNG 按原生服装/表情层名合成，base → 数字补丁覆盖；角色与回想由原生表生成，列表去重。未还原特效保留脚本/源行诊断；立绘位置步长可在本 G 的适配器配置中调整。"
  ]
},
  yuris: {
  "title": "YU-RIS / E-ris",
  "kind": "yuris",
  "detector": "nativeVn",
  "family": "yuris::",
  "autoOrder": 139.51999999999998,
  "bases": ["", "pac", "Pac", "data"],
  "searchDepth": 3,
  "anchors": ["/\\.ypf$/i"],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "story",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    "arc/res"
  ],
  "adapters": [
    "yuris::ystb"
  ],
  "adapterOptions": {
    "yuris::ystb": {
      "resDir": {
        "path": [
          "arc/res"
        ]
      }
    }
  },
  "ruleTables": [
    "yuris::ystb"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "resourceResolve": {},
    "limits": {
      "walkFiles": 800000,
      "sampleFiles": 20000,
      "sampleBytes": 262144,
      "scriptBytes": 67108864
    },
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptDecoder": "yuris-ystb",
      "scriptExt": "yuris",
      "mode": "hybrid",
      "format": "ypf",
      "flat": true,
      "rules": [
        {
          "match": "\\.ypf$"
        }
      ],
      "maxEntries": 500000,
      "maxTotalMB": 1024
    }
  },
  "config": {
    "scriptExtensions": [
      "yuris"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "overlays": true
    },
    "sceneMarkers": [
      {
        "label": "CG",
        "kind": "cmd",
        "op": "overlay",
        "pick": "each",
        "max": 10
      }
    ],
    "pageSize": 100
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".yuris",
      "depth": 6
    }
  ],
  "cover": [],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "本地原始包只读，脚本展开、图像和声音按需解码；开发中，未还原的原生指令会在场景诊断中显示脚本/偏移/操作码。"
  ]
},
  bishop: {
  "title": "BISHOP BSXScript 3.x",
  "kind": "bishop",
  "detector": "nativeVn",
  "family": "bishop::",
  "autoOrder": 139.53,
  "bases": [
    ""
  ],
  "searchDepth": 3,
  "anchors": [
    "/^bsxx\\.dat$/i"
  ],
  "siblings": [],
  "markers": [],
  "scriptRoots": [
    {
      "id": "story",
      "dir": "arc/script",
      "label": "剧情"
    }
  ],
  "resourceRoots": [
    "arc/res"
  ],
  "adapters": [
    "bishop::bsx"
  ],
  "adapterOptions": {
    "bishop::bsx": {
      "resDir": {
        "path": [
          "arc/res"
        ]
      },
      "scriptDir": {
        "path": [
          "arc/script"
        ]
      }
    }
  },
  "ruleTables": [
    "bishop::bsx"
  ],
  "ruleOverrides": {},
  "engine": {
    "classify": [],
    "resourceResolve": {},
    "limits": {
      "walkFiles": 800000,
      "sampleFiles": 20000,
      "sampleBytes": 262144,
      "scriptBytes": 67108864
    },
    "containers": {
      "enabled": true,
      "dir": "arc",
      "scan": [
        "."
      ],
      "scriptDecoder": "bishop-bsx",
      "scriptExt": "bishop",
      "mode": "hybrid",
      "format": "bishop",
      "flat": true,
      "rules": [
        {
          "match": "(?:\\.bsa$|^bsxx\\.dat$)"
        }
      ],
      "maxEntries": 500000,
      "maxTotalMB": 1024
    }
  },
  "config": {
    "scriptExtensions": [
      "bishop"
    ],
    "namesFiles": [],
    "thumbsDirs": [],
    "hiddenDirs": [],
    "labels": {},
    "merge": [],
    "views": [],
    "groups": [],
    "dirThumbs": [],
    "scriptThumbs": [],
    "scriptIndex": [],
    "thumbFallback": {
      "prefer": [
        "cg",
        "stand",
        "bg"
      ],
      "overlays": true
    },
    "sceneMarkers": [
      {
        "label": "CG",
        "kind": "cmd",
        "op": "overlay",
        "pick": "each",
        "max": 10
      }
    ],
    "pageSize": 100
  },
  "count": [
    {
      "dir": "arc/script",
      "ext": ".bishop",
      "depth": 6
    }
  ],
  "cover": [],
  "avatars": [],
  "expectedDirs": [],
  "notes": [
    "本地原始包只读，脚本展开、图像和声音按需解码；开发中，未还原的原生指令会在场景诊断中显示脚本/偏移/操作码。"
  ]
},
  artemis: {
    title: 'Artemis（pf8 + ast 脚本）', kind: 'artemis', detector: 'artemis', autoOrder: 139.5, family: 'artemis::',   // 紧跟 bgi，uviewer（通用）之前；探测时还要看 .pfs 的魔数是 pf8
    bases: [''], searchDepth: 3,
    anchors: ['/\\.pfs$/i'], siblings: [], markers: [],
    scriptRoots: [{ id: 'story', dir: 'arc/script', label: '剧情' }],
    resourceRoots: ['arc/res'],
    adapters: ['artemis::ast'],
    adapterOptions: { 'artemis::ast': { resDir: { path: ['arc/res'] },scriptDir:{path:['arc/script']} } },
    ruleTables: ['artemis::ast'], ruleOverrides: {},
    engine: {
      compatibility: {},
      classify: [],
      resourceResolve: {},
      limits: { walkFiles: 800000, sampleFiles: 20000, sampleBytes: 262144, scriptBytes: 16777216 },
      containers: { enabled: true, dir: 'arc', scan: ['.'], scriptDecoder: 'artemis-ast', scriptExt: 'ast', mode: 'hybrid', format: 'pf8', flat: true, rules: [{ match: '\\.pfs(?:\\.\\d+)?$' }], maxEntries: 200000, maxTotalMB: 8192, emote: { enabled: true, seed: 'auto', textureOrder: 'auto', driver: 'emotedriver.dll' }, video: { enabled: true, crf: 23 } },
    },
    // Game-specific marker rules selected by the source archive name.
    sceneMarkersByArchive: { 'yugamase.pfs': [
      { label: 'CG 开始', kind: 'bg', match: '(?:^|/)image/ev/', pick: 'run', max: 3 },
      { label: '视频开始', kind: 'cmd', op: 'movie', pick: 'first', max: 1 },
      { label: 'BGM 停止', kind: 'cmd', op: 'bgmStop', pick: 'each', max: 3 },
      { label: 'BGM 切换', kind: 'cmd', op: 'bgm', pick: 'each', max: 3 },
    ] },
    config: { scriptExtensions: ['ast'], namesFiles: [], thumbsDirs: [], hiddenDirs: [], labels: {}, merge: [], views: [{ parent: '', as: 'special', label: '特殊场景', dirs: ['*'], match: '\\dh$', exclusive: false, badges: {} }], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { prefer: ['cg', 'movie', 'stand', 'bg'] }, pageSize: 100 },
    count: [{ dir: 'arc/script', ext: '.ast', depth: 3 }], avatars: [], expectedDirs: [],
    cover: [],
    notes: ['pf8 在第一次浏览时由服务端展开脚本到 <根>/arc/script/（图 / 声音不展开，被请求时才解密取出放进缓存目录；之后按档案的大小 + 修改时间判断要不要重做）', '立绘用 image/fg/_blog/<角色>/<表情>.png（游戏本身的立绘是 E-mote psb，浏览器放不了）；位置 / 大小没有对照画面（见适配器开头的推断一栏）'],
  },
  // ---- WillPlus AdvHD（ADVPlayerHD）引擎家族：game.id = advhd::<游戏>（任何以 advhd:: 开头的 id 都走这一项，不用每个游戏写一条；某个游戏真有差异时再加 'advhd::<游戏>': { extends: 'advhd', … } 或用选项 layouts 覆盖）。
  //   目录：<根>/{Script*.arc, Rio*.arc（剧情 ws2）, Chip*.arc / Graphic.arc / SysGraphic.arc（图）, Bgm.arc / Se*.arc / Voice*.arc（声音）, AdvHD.exe}。arc 由引擎（config.containers）在服务端读、展开到 <根>/arc/，剧情 = arc/script/<容器>/<脚本>.advhd（.ws2 解成指令流 JSON），资源 = arc/res/<容器>/…
  //   哪些容器 / 条目展开：engine.containers.rules（容器名正则 → skip 黑名单 / kinds / include / exclude）。新游戏的容器名不一样（Rio2.arc / Voice3.arc…）默认就收；不想要的加一条 skip。
  advhd: {
    title: 'WillPlus AdvHD（ADVPlayerHD 引擎）', kind: 'advhd', detector: 'advhd', autoOrder: 138, family: 'advhd::',   // 在 otogi 之后、uviewer（通用）之前
    bases: [''], searchDepth: 3,
    anchors: ['/^Script\\d*\\.arc$/i'], siblings: [], markers: [['AdvHD.exe', '/^advhd\\.exe$/i'], '/^Rio\\d*\\.arc$/i'],   // 没声明：Script*.arc（引擎的 Lua 脚本）+ AdvHD.exe + Rio*.arc（剧情）
    scriptRoots: [{ id: 'story', dir: 'arc/script', label: '剧情' }],
    resourceRoots: ['arc/res'],
    adapters: ['advhd::ws2'],
    adapterOptions: { 'advhd::ws2': { resDir: { path: ['arc/res'] } } },
    ruleTables: ['advhd::ws2'], ruleOverrides: {},
    engine: {
      classify: [],
      resourceResolve: {},   // 脚本里写 BG_17_D.PNG，arc 里存 bg_17_d.png 之类：引擎默认就按路径段 / 名字忽略大小写找（caseInsensitive 默认 true），不用写
      limits: { walkFiles: 800000, sampleFiles: 20000, sampleBytes: 262144, scriptBytes: 16777216 },   // 立绘 PNA 的帧索引（index.json）要读全；ws2 解出来的指令流一个脚本可达几 MB
      containers: { enabled: true, dir: 'arc', scan: ['.'], scriptDecoder: 'advhd-ws2', scriptExt: 'advhd', mode: 'hybrid', rules: [{ match: '^(?:Script\\d*|DX11Effect|Model)\\.arc$', skip: true }, { match: '^Rio\\.arc$', kinds: ['script'], include: ['^CG_PAGE\\.ws2$'], gallery: { functions: ['openCgBrowser'], pageFlags: [105], minCalls: 20, group: '_\\d+$' } }, { match: '\\.arc$' }], maxEntries: 200000, maxTotalMB: 8192 },
    },
    config: { sceneMarkers: [{ label: 'CG 开始', kind: 'bg', match: '(?:^|/)(?:ev|cg)', pick: 'run', max: 4 }, { label: '背景人声开始', kind: 'cmd', op: 'bgvoice', pick: 'first', max: 1 }, { label: 'BGM 切换', kind: 'cmd', op: 'bgm', pick: 'each', max: 4 }, { label: 'BGM 停止', kind: 'cmd', op: 'bgmStop', pick: 'each', max: 3 }], scriptExtensions: ['advhd'], namesFiles: [], thumbsDirs: [], hiddenDirs: [], labels: { Rio: 'CG 画廊' }, merge: [], views: [{ parent: '*', as: 'special', label: '特殊场景', dirs: [], match: '_[hH][0-9]*$', exclusive: false, badges: {} }],   // 每个剧情 arc 目录下多一个「特殊场景」（脚本名以 _H 或 _H数字 结尾的，要改规则改 match；全量列表照旧）
    groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { prefer: ['cg', 'stand', 'bg'] }, pageSize: 100 },
    count: [{ dir: 'arc/script', ext: '.advhd', depth: 3 }], avatars: [], expectedDirs: [],
    cover: [{ dir: '/^manual$/i', files: ['Manual.jpg'], fromMedia: true, abs: true }, { dir: '*/manual', files: ['Manual.jpg'], fromMedia: true, abs: true }, { dir: '/^manual$/i', match: '\\.(?:png|jpe?g|webp|bmp)$', flags: 'i', pick: 'first', fromMedia: true }],   // 封面 = 游戏目录里 Manual 目录（普通目录，不是 Manual.arc）的第一张图（路径相对媒体目录）
    notes: ['arc 在第一次浏览时由服务端展开到 <根>/arc/（之后按 arc 的大小 + 修改时间判断要不要重做）；缺的容器（Chip / Voice 没给全）对应的图 / 语音在渲染诊断里报缺资源', '脚本数在展开之前是 0（这个脚本只看目录，不读 arc），展开后列表里才有'],
  },
  grenze: {
    title: 'Grenze（GrenzeViewer）', kind: 'grenze', detector: 'grenze', autoOrder: 120,
    bases: [''], searchDepth: 6,
    anchors: ['assets', ['TextAsset', '/^easy_dialog-\\d+\\.xml$/i']], siblings: [], markers: ['assets/resources/patchres'],   // 没声明：要求同时有 assets/resources/patchres（免得认走别的 TextAsset）
    scriptRoots: [{ id: 'text', dir: 'TextAsset', label: 'TextAsset' }],
    resourceRoots: ['assets/resources/patchres'],
    adapters: ['grenze-xml'],
    adapterOptions: { 'grenze-xml': { root: { path: ['.'] } } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：grenze-xml 全表。已验证：资源在 assets/resources/patchres、立绘 merc/pic/<hero_group_id>/body.webp|png、声音按 voice_pack、`non` = 没有。未验证：screen_effect / pic_action / effect 的含义——日文名字的值（速い画面揺れ / 溶明_黒幕 / フラッシュ / 立ち絵全消え …）按名字映射成现有场景指令（秒数 / 强度是猜的），数字 id 和战斗特效名仍是 raw；back_voice（<名>#<音量>）→ bgvoice。
    ruleTables: ['grenze-xml'], ruleOverrides: {},
    engine: {
      classify: [],
      limits: { walkFiles: 2000000 },   // grenze-xml.contextWalkLimit：voice 一个目录十万级文件
    },
    config: { namesFiles: [], thumbsDirs: [], scriptExtensions: ['xml'], hiddenDirs: [], labels: {}, merge: [], views: [], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], thumbFallback: { prefer: ['cg', 'movie', 'bg', 'stand'], kindMax: { stand: 1 } }, pageSize: 100 },
    count: [],   // 数 TextAsset 里的 easy_dialog-N.xml（detectGrenze）
    cover: [{ dir: 'assets/resources/patchres/banner/banner_title', match: '^LOGO_.*\\.(?:webp|png)$', flags: 'i', pick: 'first', fromMedia: true }],   // 封面 = 标题 LOGO（gal-samples15 的图片目录清单：patchres/banner/banner_title 里 LOGO_<…>_520.webp 291 张）
    avatars: [], expectedDirs: ['assets/resources/patchres'],
    notes: ['按 next_id 链拆场景（每个文件几百个）；立绘 = merc/pic/<hero_group_id>/body.webp|png 整张；screen_effect / pic_action / effect 含义未知，记为未渲染指令（stats.raw）'],
  },
  meshiagirl: {
    title:'meshiagirl',kind:'meshiagirl',detector:'meshiagirl',autoOrder:134,
    bases:['resource/webdata/*/1/bin',''],searchDepth:7,
    anchors:['assets/adventure','assets/spineChara','index.html'],siblings:[],markers:['assets/audiosVoice','src'],
    adapters:['meshiagirl-json'],scriptRoots:[{id:'main',dir:'assets/adventure/import',label:'剧情'}],resourceRoots:['.'],
    adapterOptions:{'meshiagirl-json':{root:{path:['.']}}},ruleTables:['meshiagirl-json'],ruleOverrides:{},
    config:{scriptExtensions:['json'],namesFiles:[],thumbsDirs:[],hiddenDirs:[],labels:{},merge:[],sceneMarkers:[{label:'主体开始',kind:'cmd',op:'label',match:'^meshi-part:主体$',pick:'first',max:1},{label:'后篇开始',kind:'cmd',op:'label',match:'^meshi-part:后篇$',pick:'first',max:1},{label:'CG开始',kind:'cmd',op:'overlay',match:'^hs[0-9]+_[0-9]+_[0-9]+$',pick:'each',max:5}],views:[{as:'special',label:'特殊场景',dirs:['**'],match:'_(?:dekoEP|charaEP)_H[0-9]*$'}],groups:[],dirThumbs:[],scriptThumbs:[],scriptIndex:[],thumbFallback:{overlays:true,prefer:['cg','stand','bg']},pageSize:100},
    engine:{limits:{walkFiles:500000,sampleFiles:6000,walkDepth:8}},count:[],cover:[{dir:'.',match:'\\.(?:png|jpe?g|webp|ico)$',flags:'i',pick:'first',fromMedia:true}],
    notes:['Cocos Creator 活跃 bundle 清单索引；直接读取本地 JSON / PNG / MP3 / Spine，无运行时下载；粒子及部分滤镜保留诊断；中途开始与缩略图共用标准播放器'],
  },
  otogi: {
    title: 'Otogi Frontier R（离线网页版）', kind: 'otogi', detector: 'otogi', autoOrder: 135,   // <根>/list.json + typeadv/MScenes/<id>（没有扩展名的 JSON）+ json/<id>（成人剧情）
    bases: [''], searchDepth: 4,
    anchors: ['list.json', 'typeadv/MScenes', 'json'], siblings: [], markers: ['typeadv/CharaStand', 'VieableEpisodeList'],   // 没声明：还要有立绘和 VieableEpisodeList，并且 MScenes 里有 MSceneDetails 开头的文件（detectOtogi）
    scriptRoots: [{ id: 'game', dir: '.', label: '游戏目录' }],   // 脚本根 = 游戏目录本身：普通剧情在 typeadv/MScenes、成人剧情在 json，列表（catalog）里的脚本路径相对它（脚本根不同的话 catalog 只认第一个脚本根）
    resourceRoots: ['.'],
    adapters: ['otogi-json'],
    adapterOptions: { 'otogi-json': { root: { path: ['.'] } } },
    // ---- 规则配置（脚本是唯一来源）：ruleTables = 写哪些适配器的全表；ruleOverrides = 只对这个游戏改的子键（深度合并在全表之上，空 = 和全表一致）；engine = 引擎层配置字段，原样写进 config
    // 规则：otogi-json 全表。已验证（游戏自带的 000.js / spine-player.html / list.json + 真实数据样本）：剧情格式和路径（typeadv/MScenes、json、voice_adventure_<MSceneId>、othersounds/still/<Id>、bgm/<名>.m4a、CharaStand/Adventure/<角色>/body.png + 表情）、
    //   CharaAnimation → animation1..4、Motion 的速度公式（> 1 乘 0.75）、Effect Flash / Damage / "2"、list.json data[<Id>]["1"] = {X, Y, Z}、剧情文件没有扩展名（config.scriptExtensions ['']）。
    // 未验证（猜的）：Position 2 / 3 = 左 / 右（000.css 不在手上）、表情叠层和 body 同尺寸、_c 在下 / 表情在上、typeadv/bg 下背景是 adventure/ 子目录还是平铺（两个都试）、旁白行是否收立绘（stand.narration 默认 keep = 原页面的 JS）、
    //   still 的 X / Y / Z 怎么用（spine 指令带 x / y / scale，静态画面层目前不应用）、animation3 → animation4 的接续（spine 指令没有「接续」）、jsoncn / MScenes_TW 对应 cn / tw 的划分。
    ruleTables: ['otogi-json'], ruleOverrides: {},
    engine: {
      classify: [],
      // 真实数据：typeadv/voice 下约 10 万个语音文件、chara/still 几万个、剧情 3395 + 3474 个 MScenes（含 TW）+ 2277 + 2257 个 json / jsoncn；
      // 标题要读 3395 个普通剧情的开头 + 1418 个 VieableEpisodeList，超过引擎默认的 3000（抄的是 otogi-json 自己的 contextWalkLimit / contextSampleLimit）
      limits: { walkFiles: 800000, sampleFiles: 20000 },
    },
    // scriptExtensions ['']：剧情文件没有扩展名；真正的格式判断靠适配器的嗅探（只认 {"Id":N,"Title|Description":…,"MSceneDetails|MAdultDetails":[ 开头）
    config: { namesFiles: [], thumbsDirs: [], scriptExtensions: [''], hiddenDirs: [], labels: {}, merge: [], views: [], groups: [], dirThumbs: [], scriptThumbs: [], scriptIndex: [], pageSize: 100 },
    count: [],   // 数 typeadv/MScenes 和 json 里的剧情文件（detectOtogi）
    cover: [{ dir: 'title', files: ['3rd_title.png'], fromMedia: true, abs: true }, { dir: '*/title', files: ['3rd_title.png'], fromMedia: true, abs: true }, { dir: 'typeadv/bg/adventure', match: '\\.png$', flags: 'i', pick: 'first' }, { dir: 'typeadv/bg', match: '^bg_adventure_.*\\.png$', flags: 'i', pick: 'first' }, { dir: 'title', match: '\\.png$', flags: 'i', pick: 'first' }],   // 库封面：指定文件（路径从媒体目录起算，找不到再试外面包了一层的；都没有才用下面 / 探测函数找的）
    avatars: [], expectedDirs: ['typeadv/CharaStand', 'chara/still', 'VieableEpisodeList', 'MasterData'],
    nodes: [['main', 'main'], ['chars', 'chars'], ['all', 'all'], ['adult', 'adult']],
    notes: ['剧情文件没有扩展名（typeadv/MScenes/<id>、json/<id>）；列表（主线 / 角色 / 全部普通 / 全部成人）由 otogi-json 适配器读 list.json / Episode/Main / VieableEpisodeList / MasterData 现建', '语音只有一小部分在本地：找不到的语音不发指令，计入 stats.missing.voice（不算「缺少资源」）；语言切换用 adapterOptions[\'otogi-json\'].lang（jp / cn / tw）'],
  },
}

// 认不出的目录：整个目录当脚本根，脚本里的路径按媒体目录解析（再试一次去掉 download/ 前缀）；不认领（不写 game.id）。不是某个游戏，所以不在 LAYOUTS 里
const GENERIC_CONFIG = { scriptRoots: [{ id: '', dir: '', label: '' }], resourceRoots: [''], stripPrefixes: ['download/'], namesFiles: [], thumbsDirs: [], labels: {}, merge: [], dirThumbs: [], scriptThumbs: [] }

// ======================================================================
// 布局引擎：路径模式展开、表项规整（写坏了不崩）、按表候选 stat → 搜索回退
// ======================================================================

// 路径模式 → 段列表。字符串里以 / 开头的段是正则段（/re/flags）；数组 = 每个元素一段
function patternSegments(pattern) {
  if (Array.isArray(pattern)) return pattern.map(String).filter((seg) => seg && seg !== '.')
  const text = String(pattern ?? '')
  const segs = []
  let i = 0
  while (i < text.length) {
    if (text[i] === '/') {
      let close = i + 1
      while (close < text.length && !(text[close] === '/' && text[close - 1] !== '\\')) close++
      let end = close + 1
      while (end < text.length && /[a-z]/.test(text[end])) end++
      segs.push(text.slice(i, end))
      i = text[end] === '/' ? end + 1 : end
    } else {
      const close = text.indexOf('/', i)
      const end = close < 0 ? text.length : close
      segs.push(text.slice(i, end))
      i = end + 1
    }
  }
  return segs.filter((seg) => seg && seg !== '.')
}

const segmentCache = new Map()
function parseSegment(seg) {
  const cached = segmentCache.get(seg)
  if (cached) return cached
  let parsed
  const regexForm = /^\/(.+)\/([a-z]*)$/.exec(seg)
  if (regexForm) parsed = { re: new RegExp(regexForm[1], regexForm[2].replace(/[^gimsuy]/g, '').replace(/g/g, '')), capture: true }
  else if (seg.includes('*')) parsed = { re: new RegExp(`^${seg.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`), capture: false }
  else if (SAFE_SEGMENT.test(seg) && seg !== '..') parsed = { literal: seg }
  else throw new Error(`路径段不合法：${seg}`)
  segmentCache.set(seg, parsed)
  return parsed
}

// 展开路径模式：从 fromRel（相对 media）起，字面量段只拼接、通配 / 正则段读一次目录（只展开一级）；最后 stat 一次。返回 [{ rel（相对 media）, caps }]
async function expand(media, fromRel, pattern, want = 'any', limit = 60) {
  let segs
  try { segs = patternSegments(pattern).map((seg) => ({ seg, ...parseSegment(seg) })) } catch { return [] }
  let level = [{ rel: fromRel, caps: [] }]
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]
    const last = i === segs.length - 1
    const next = []
    for (const cur of level) {
      if (seg.literal !== undefined) { next.push({ rel: join(cur.rel, seg.literal), caps: cur.caps }); continue }
      let entries
      try { entries = await readdir(path.join(media, ...splitRel(cur.rel)), { withFileTypes: true }) } catch { continue }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.name.startsWith('.')) continue
        if (!last && !entry.isDirectory() && !entry.isSymbolicLink()) continue   // 中间段只能是目录
        const m = seg.re.exec(entry.name)
        if (m) next.push({ rel: join(cur.rel, entry.name), caps: seg.capture ? [...m] : [entry.name] })
      }
    }
    level = next.slice(0, limit)
  }
  const out = []
  for (const cur of level) {
    const abs = path.join(media, ...splitRel(cur.rel))
    if (want === 'dir' ? await isDir(abs) : want === 'file' ? await isFile(abs) : (await isDir(abs)) || (await isFile(abs))) out.push(cur)
  }
  return out
}
const existsAt = async (media, fromRel, pattern, want = 'any') => (await expand(media, fromRel, pattern, want)).length > 0
const fillCaps = (template, caps) => String(template ?? '').replace(/\{(\d+)\}/g, (_, n) => caps[Number(n)] ?? '')
const relFromBase = (base, rel) => (base && rel.startsWith(`${base}/`) ? rel.slice(base.length + 1) : rel)

// ---- 表项规整：任何一项写坏了（类型不对、正则不合法）都丢掉并记下来，不抛错
function validPattern(pattern) {
  try { patternSegments(pattern).forEach(parseSegment); return typeof pattern === 'string' || Array.isArray(pattern) } catch { return false }
}
function normalizeLayout(raw, problems, id) {
  const bad = (what) => problems.push(`布局表「${id}」：${what}`)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { bad('不是对象'); return null }
  const out = { ...raw }
  const list = (key) => {
    if (out[key] === undefined) { out[key] = []; return }
    if (!Array.isArray(out[key])) { bad(`${key} 不是数组，忽略这个字段`); out[key] = [] }
  }
  for (const key of ['bases', 'anchors', 'siblings', 'markers', 'resourceRoots', 'expectedDirs', 'adapters', 'notes', 'scriptRoots', 'count', 'cover', 'avatars', 'scriptIndexScan']) list(key)
  if (raw.nodes !== undefined) { if (Array.isArray(raw.nodes)) out.nodes = raw.nodes.filter((n) => Array.isArray(n) && typeof n[0] === 'string' && typeof n[1] === 'string') ; else { bad('nodes 不是数组，忽略'); delete out.nodes } }
  for (const key of ['bases', 'anchors', 'siblings', 'resourceRoots', 'expectedDirs']) {
    out[key] = out[key].filter((p) => { const ok = key === 'bases' || key === 'resourceRoots' ? (typeof p === 'string' && validPattern(p)) : validPattern(p); if (!ok) bad(`${key} 里有不合法的路径：${JSON.stringify(p)}，忽略这一项`); return ok })
  }
  out.markers = out.markers.filter((m) => { const ok = Array.isArray(m) && m.length && m.every((p) => typeof p === 'string' && validPattern(p)) || (typeof m === 'string' && validPattern(m)); if (!ok) bad(`markers 里有不合法的项：${JSON.stringify(m)}，忽略这一项`); return ok })
  out.adapters = out.adapters.filter((a) => typeof a === 'string' && a)
  out.notes = out.notes.filter((a) => typeof a === 'string' && a)
  out.scriptRoots = out.scriptRoots.filter((r) => { const ok = r && typeof r === 'object' && typeof r.id === 'string' && validPattern(r.dir); if (!ok) bad(`scriptRoots 里有不合法的项：${JSON.stringify(r)?.slice(0, 80)}，忽略这一项`); return ok })
  out.count = out.count.filter((c) => c && typeof c === 'object' && validPattern(c.dir) && typeof c.ext === 'string' && c.ext)
  out.cover = out.cover.filter((c) => c && typeof c === 'object' && validPattern(c.dir) && (Array.isArray(c.files) ? c.files.every((f) => typeof f === 'string') : typeof c.match === 'string' && regexOk(c.match, c.flags)))
  out.avatars = out.avatars.filter((a) => a && typeof a === 'object' && validPattern(a.dir) && typeof a.match === 'string' && regexOk(a.match, a.flags))
  out.scriptIndexScan = out.scriptIndexScan.filter((s) => s && typeof s === 'object' && validPattern(s.dir) && Array.isArray(s.rules) && s.rules.every((r) => r && typeof r.pattern === 'string' && regexOk(r.pattern)))
  out.config = raw.config && typeof raw.config === 'object' && !Array.isArray(raw.config) ? raw.config : {}
  out.adapterOptions = raw.adapterOptions && typeof raw.adapterOptions === 'object' && !Array.isArray(raw.adapterOptions) ? raw.adapterOptions : {}
  // 规则配置：ruleTables = 适配器 id 数组；ruleOverrides = { 适配器 id: 对象 }；engine = { classify / resourceResolve / indexSkip / limits / player }（原样写进 config，写坏的由引擎规整时丢掉并报告）
  if (out.ruleTables !== undefined && !Array.isArray(out.ruleTables)) { bad('ruleTables 不是数组，忽略这个字段'); out.ruleTables = [] }
  out.ruleTables = (out.ruleTables || []).filter((a) => { const ok = typeof a === 'string' && /^[a-z0-9-]{1,40}(?:::[a-z0-9-]{1,40}){0,2}$/.test(a); if (!ok) bad(`ruleTables 里有不合法的适配器 id：${JSON.stringify(a)}，忽略这一项`); return ok })
  out.ruleOverrides = isPlain(raw.ruleOverrides) ? Object.fromEntries(Object.entries(raw.ruleOverrides).filter(([id, v]) => { const ok = isPlain(v); if (!ok) bad(`ruleOverrides.${id} 不是对象，忽略`); return ok })) : {}
  if (raw.ruleOverrides !== undefined && !isPlain(raw.ruleOverrides)) bad('ruleOverrides 不是对象，忽略这个字段')
  out.engine = isPlain(raw.engine) ? Object.fromEntries(Object.entries(raw.engine).filter(([k]) => { const ok = ENGINE_FIELDS.includes(k); if (!ok) bad(`engine 里不认识的字段 ${k}（可用：${ENGINE_FIELDS.join(' / ')}），忽略`); return ok })) : {}
  if (raw.engine !== undefined && !isPlain(raw.engine)) bad('engine 不是对象，忽略这个字段')
  out.searchDepth = Math.max(0, Math.min(8, Math.floor(Number(raw.searchDepth)) || 6))
  if (!out.bases.length || !out.anchors.length) { bad('没有可用的 bases / anchors，这一项不能用'); return null }
  return out
}
// 引擎层通用配置字段（config.mjs 的 classify / resourceResolve / indexSkip / limits / player）：LAYOUTS 里的 engine 原样写进 config
const ENGINE_FIELDS = ['classify', 'resourceResolve', 'indexSkip', 'limits', 'player', 'dirCover', 'thumbRender', 'coverCrop', 'containers', 'compatibility']
// 深度合并：对象逐键递归，数组 / 标量整个替换（后者赢）；和适配器自己的 mergeOptions 同一个口径
function deepMerge(a, b) {
  if (!isPlain(a) || !isPlain(b)) return b === undefined ? structuredClone(a) : structuredClone(b)
  const out = structuredClone(a)
  for (const [k, v] of Object.entries(b)) out[k] = k in out ? deepMerge(out[k], v) : structuredClone(v)
  return out
}
function regexOk(source, flags) { try { new RegExp(source, String(flags || '').replace(/[^imsu]/g, '')); return true } catch { return false } }

// 解析 id 的布局：沿 extends 往上合并（子项的字段替换父项的），再叠上选项 layouts 里的覆盖；覆盖写坏了退回内置的；内置的也坏了返回 null
// Only known RPG Maker profile IDs have case-insensitive aliases. Preserve
// custom IDs and every other engine family's existing matching semantics.
const knownRpgLayoutKey = id => Object.prototype.hasOwnProperty.call(LAYOUTS,id)||!String(id).startsWith('rpgmaker::')?id:Object.keys(LAYOUTS).find(key=>key.startsWith('rpgmaker::')&&key.toLowerCase()===String(id).toLowerCase())||id

export function resolveLayout(id, overrides = {}, problems = []) {
  // 引擎家族：表里没有这个 id、但有一项声明了 family 前缀（advhd:: → LAYOUTS.advhd）且 id 以它开头 → 用家族项（新游戏不用在表里加一条）；选项 layouts 里家族 key 和这个 id 的覆盖都生效（id 的叠在家族的上面）
  const familyKey = (key) => (Object.prototype.hasOwnProperty.call(LAYOUTS, knownRpgLayoutKey(key)) ? '' : Object.entries(LAYOUTS).find(([, own]) => own && typeof own.family === 'string' && own.family && key.startsWith(own.family) && key.length > own.family.length)?.[0] || '')
  const table = (key, withOverride) => {
    const builtinKey=knownRpgLayoutKey(key),fam = familyKey(key)
    const base = Object.prototype.hasOwnProperty.call(LAYOUTS, builtinKey) ? LAYOUTS[builtinKey] : fam ? (({ family: _f, autoOrder: _a, ...rest }) => rest)(LAYOUTS[fam]) : null
    const pick = (k) => (withOverride && overrides && typeof overrides === 'object' ? overrides[k] : undefined)
    let over = pick(builtinKey)
    if(builtinKey!==key&&pick(key)!==undefined)over=isPlain(over)&&isPlain(pick(key))?{...over,...pick(key)}:pick(key)
    if (fam) { const famOver = pick(fam); if (famOver !== undefined && isPlain(famOver)) over = { ...famOver, ...(isPlain(over) ? over : {}) } }
    if (over === undefined) return base
    if (!over || typeof over !== 'object' || Array.isArray(over)) { problems.push(`选项 layouts.${key} 不是对象：忽略`); return base }
    return { ...(base || {}), ...over }
  }
  const build = (withOverride) => {
    const chain = []
    let cur = id
    const seen = new Set()
    while (cur && !seen.has(cur) && chain.length < 6) {
      seen.add(cur)
      const raw = table(cur, withOverride)
      if (!raw || typeof raw !== 'object') { problems.push(`布局表里没有「${cur}」`); return null }
      chain.unshift(raw)
      cur = typeof raw.extends === 'string' ? raw.extends : ''
    }
    const merged = Object.assign({}, ...chain)
    delete merged.extends
    return normalizeLayout(merged, problems, id)
  }
  let entry = build(true)
  if (!entry && overrides && typeof overrides === 'object' && overrides[id] !== undefined) {
    problems.push(`选项 layouts.${id} 写坏了：用内置的布局`)
    entry = build(false)
  }
  return entry
}

// ① 表里的 bases 候选（只 stat）→ ② 广度优先搜索。判据：anchors 全在、siblings 至少一个在
async function matchesAt(media, entry, rel) {
  for (const anchor of entry.anchors) if (!(await existsAt(media, rel, anchor, 'any'))) return false
  if (entry.siblings.length) {
    let any = false
    for (const sibling of entry.siblings) if (await existsAt(media, rel, sibling, 'dir')) { any = true; break }
    if (!any) return false
  }
  return true
}
async function locateBase(media, entry) {
  const tried = new Set()
  for (const pattern of entry.bases) {
    for (const hit of await expand(media, '', pattern, 'dir')) {
      if (tried.has(hit.rel)) continue
      tried.add(hit.rel)
      if (await matchesAt(media, entry, hit.rel)) return { base: hit.rel, via: 'table', pattern }
    }
  }
  const queue = [{ rel: '', depth: 0 }]
  while (queue.length) {
    const { rel, depth } = queue.shift()
    if (!tried.has(rel) && (await matchesAt(media, entry, rel))) return { base: rel, via: 'search', pattern: '' }
    if (depth >= entry.searchDepth) continue
    let entries
    try { entries = await readdir(path.join(media, ...splitRel(rel)), { withFileTypes: true }) } catch { continue }
    for (const entry2 of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry2.isDirectory() && !entry2.name.startsWith('.')) queue.push({ rel: join(rel, entry2.name), depth: depth + 1 })
    }
  }
  return null
}

// 解析布局 + 定位 base；没找到：声明了 game.id 就记一句日志。命中 / 搜索的日志在探测函数确认「就是它」之后才打（announce），免得自动探测时被后面否掉的候选刷屏
async function locateGame(scope, id) {
  const { media, declared, logs } = scope
  const problems = []
  const entry = resolveLayout(id, scope.layouts, problems)
  for (const line of problems) logs.push(line)
  if (!entry) { logs.push(`布局表里「${id}」不可用：不能探测这个游戏`); return null }
  const loc = await locateBase(media, entry)
  if (!loc) {
    if (declared) logs.push(`没找到 ${entry.anchors.map((a) => (Array.isArray(a) ? a.join('/') : a)).join(' + ')}${entry.siblings.length ? `（同级要有 ${entry.siblings.join('|')} 之一）` : ''}`)
    return null
  }
  return { entry, ...loc }
}
const announce = (logs, id, loc) => logs.push(loc.via === 'table' ? `已知布局命中：${id} → ${loc.base || '.'}（bases「${loc.pattern || '.'}」）` : `已知布局没命中，改用搜索：${id} → ${loc.base || '.'}`)

// markers（没声明 game.id 时才查）：每项必须存在，数组项 = 任意一个
async function markersOk(media, entry, base, declared) {
  if (declared) return true
  for (const marker of entry.markers) {
    const options = typeof marker === 'string' ? [marker] : marker
    let any = false
    for (const option of options) if (await existsAt(media, base, option, 'any')) { any = true; break }
    if (!any) return false
  }
  return true
}

// 候选里第一个存在的（都不存在 = 第一个不带通配的候选）；返回相对 media 的路径
const isLiteralPattern = (pattern) => typeof pattern === 'string' && patternSegments(pattern).every((seg) => !seg.includes('*') && !seg.startsWith('/'))
async function firstExisting(media, base, candidates, want = 'any') {
  for (const candidate of candidates) { const hit = (await expand(media, base, candidate, want))[0]; if (hit) return hit.rel }
  const literal = candidates.find(isLiteralPattern)
  return literal === undefined ? null : join(base, patternSegments(literal).join('/'))
}

// 表 → config 骨架：路径类字段相对 base 拼成相对条目目录的路径，其余固定字段原样复制。userBase：namesFiles / thumbsDirs 相对谁（默认 base）
async function buildConfig(media, entry, base, { userBase } = {}) {
  const join2 = (rel) => join(base, patternSegments(rel).join('/'))
  // 脚本根：存在的都写；一个都不存在就写第一个
  const scriptRoots = []
  for (const root of entry.scriptRoots) {
    for (const hit of await expand(media, base, root.dir, 'dir')) {
      if (!scriptRoots.some((r) => r.dir === hit.rel)) scriptRoots.push({ id: fillCaps(root.id, hit.caps), dir: hit.rel, label: fillCaps(root.label ?? root.id, hit.caps) })
    }
  }
  if (!scriptRoots.length && entry.scriptRoots[0]) scriptRoots.push({ id: entry.scriptRoots[0].id, dir: join2(entry.scriptRoots[0].dir), label: entry.scriptRoots[0].label ?? entry.scriptRoots[0].id })
  const resourceRoot = await firstExisting(media, base, entry.resourceRoots, 'dir')
  // resourceRootsAll: true = 候选里**每一个**存在的都写进去（按顺序；Kamihime：dmm/assets + dmm/portrait，头像在第二个根里，只写第一个的话头像路径 game/dmm/portrait/… 解析不了，目录卡片 404）；默认只写第一个存在的
  const roots = []
  if (entry.resourceRootsAll) for (const candidate of entry.resourceRoots) { const one = (await expand(media, base, candidate, 'dir'))[0]?.rel; if (one && !roots.includes(one)) roots.push(one) }
  if (entry.resourceRootsForce) for (const candidate of entry.resourceRoots) { const one = join2(candidate); if (one !== undefined && !roots.includes(one)) roots.push(one) }   // resourceRootsForce: true = 候选每个都写（不管磁盘上有没有；虚拟索引里的目录 arc/res 是第一次浏览才有的）
  const config = { scriptRoots, resourceRoots: roots.length ? roots : [resourceRoot ?? base] }
  const template = structuredClone(entry.config)
  for (const key of ['namesFiles', 'thumbsDirs']) if (Array.isArray(template[key])) template[key] = template[key].map((rel) => join(userBase ?? base, patternSegments(rel).join('/')))
  Object.assign(config, template)
  // 适配器参数模板
  const adapterOptions = {}
  for (const [adapterId, options] of Object.entries(entry.adapterOptions)) {
    if (!options || typeof options !== 'object') continue
    const out = {}
    for (const [name, spec] of Object.entries(options)) {
      if (spec && typeof spec === 'object' && !Array.isArray(spec) && Array.isArray(spec.path)) out[name] = (await firstExisting(media, base, spec.path, 'any')) ?? ''
      else if (spec && typeof spec === 'object' && !Array.isArray(spec) && Array.isArray(spec.paths)) {
        const list = []
        for (const item of spec.paths) {
          if (typeof item !== 'string') continue
          const optional = item.startsWith('?')
          const pattern = optional ? item.slice(1) : item
          const hits = await expand(media, base, pattern, 'any')
          if (hits.length) for (const hit of hits) list.push(hit.rel)
          else if (!optional) list.push(join2(pattern))
        }
        out[name] = list
      } else out[name] = structuredClone(spec)
    }
    adapterOptions[adapterId] = out
  }
  // 规则表：ADAPTER_RULES[适配器] < 本游戏的 ruleOverrides < 上面探测出来的值（detector 值赢）
  for (const adapterId of entry.ruleTables || []) {
    const table = deepMerge(Object.prototype.hasOwnProperty.call(ADAPTER_RULES, adapterId) ? ADAPTER_RULES[adapterId] : {}, entry.ruleOverrides?.[adapterId] || {})
    adapterOptions[adapterId] = deepMerge(table, adapterOptions[adapterId] || {})
  }
  if (Object.keys(adapterOptions).length) config.adapterOptions = adapterOptions
  for (const key of ENGINE_FIELDS) if (entry.engine && entry.engine[key] !== undefined) config[key] = structuredClone(entry.engine[key])
  return config
}

// 数脚本：表里 count 的各项相加
async function tableCount(media, entry, base, options) {
  let count = 0
  for (const item of entry.count) {
    for (const hit of await expand(media, base, item.dir, 'dir')) count += await countFiles(path.join(media, ...splitRel(hit.rel)), item.ext, options.countCap, Math.max(0, Math.floor(Number(item.depth)) || 3))
  }
  return count
}

// 封面规则：返回相对 base 的路径（= 相对资源根）
async function coverFromRules(media, entry, base) {
  for (const rule of entry.cover) {
    const dirs = await expand(media, rule.abs ? '' : base, rule.dir, 'dir', 400)   // abs: true = dir 从媒体目录（而不是游戏根 base）起算，配合 fromMedia：封面文件在资源根外面、位置固定的游戏
    for (const dir of dirs) {
      const dirAbs = path.join(media, ...splitRel(dir.rel))
      const out = (rel) => (rule.fromMedia ? `~/${dir.rel}/${rel.slice(rel.lastIndexOf('/') + 1)}` : rel)   // fromMedia：封面路径相对媒体目录（~/ 开头）——资源根不是 base 的时候用（Grenze：资源根是 assets/resources/patchres）
      if (Array.isArray(rule.files)) {
        for (const file of rule.files) if (await isFile(path.join(dirAbs, file))) return out(join(relFromBase(base, dir.rel), file))
      } else {
        const re = new RegExp(rule.match, String(rule.flags || '').replace(/[^imsu]/g, ''))
        const names = (await listNames(dirAbs)).filter((name) => re.test(name))
        if (names.length) return out(join(relFromBase(base, dir.rel), rule.pick === 'last' ? names[names.length - 1] : names[0]))
      }
    }
  }
  return ''
}

// ---- exe 图标封面：config.coverExe = { enabled, include, exclude }（正则，匹配 exe 文件名，不分大小写）；在游戏根目录里选：通过白名单（空 = 不限）、不在黑名单的 exe 里取最大的
const DEFAULT_COVER_EXE_EXCLUDE = ['^unin', 'uninst', '^setup', '^install', '^autorun', 'crash', 'redist', 'dxsetup', '^config', 'launcher']   // 和 web/library/gal/config.mjs 的 DEFAULT_COVER_EXE_EXCLUDE 一致
function coverExeRules(raw) {
  const rules = { enabled: true, include: [], exclude: [...DEFAULT_COVER_EXE_EXCLUDE] }
  if (isPlain(raw)) {
    if (typeof raw.enabled === 'boolean') rules.enabled = raw.enabled
    for (const key of ['include', 'exclude']) if (Array.isArray(raw[key])) rules[key] = raw[key].filter((x) => typeof x === 'string' && x && x.length <= 100).slice(0, 20)
  }
  return rules
}
async function pickExeCover(media, base, rules, logs) {
  const compile = (list) => list.map((source) => { try { return new RegExp(source, 'i') } catch { return null } }).filter(Boolean)
  const include = compile(rules.include)
  const exclude = compile(rules.exclude)
  const dir = path.join(media, ...splitRel(base))
  const found = []
  for (const name of await listNames(dir)) {
    if (!/\.exe$/i.test(name)) continue
    if (include.length && !include.some((re) => re.test(name))) continue
    if (exclude.some((re) => re.test(name))) continue
    try { const info = await stat(path.join(dir, name)); if (info.isFile()) found.push({ name, size: info.size }) } catch { /* 读不了就算没有 */ }
  }
  found.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name))
  if (!found.length) return ''
  logs.push(`exe 封面候选：${found.slice(0, 5).map((f) => f.name).join(' / ')}${found.length > 5 ? ' …' : ''}（取最大的）`)
  return `exe:${join(base, found[0].name)}`
}

// 头像：递归找第一张匹配的图；返回 { cover, dirThumb }
async function scanAvatars(media, entry, base) {
  for (const avatar of entry.avatars) {
    for (const dir of await expand(media, base, avatar.dir, 'dir')) {
      const icon = await findFirstFile(path.join(media, ...splitRel(dir.rel)), new RegExp(avatar.match, String(avatar.flags || '').replace(/[^imsu]/g, '')), 30000)
      if (!icon) continue
      const dirRel = icon.dir ? join(relFromBase(base, dir.rel), icon.dir) : relFromBase(base, dir.rel)
      const dirThumb = avatar.dirThumb && typeof avatar.dirThumb === 'object'
        ? { ...structuredClone(avatar.dirThumb), paths: (avatar.dirThumb.paths || []).map((p) => String(p).replace(/<dir>/g, dirRel).replace(/<ext>/g, icon.ext ?? '')) }
        : null
      return { cover: `${dirRel}/${icon.file}`, dirThumb }
    }
  }
  return { cover: '', dirThumb: null }
}

async function warnMissing(media, entry, base, logs) {
  for (const name of entry.expectedDirs) if (!(await existsAt(media, base, name, 'any'))) logs.push(`提示：没有 ${name}/（用到它的内容会缺资源）`)
}

// 探测函数的公共收尾：统一的 found 对象。finish = 数脚本（默认按表 count）
function makeFound(scope, entry, loc, config, { cover = '', nodes, count } = {}) {
  const { media, logs } = scope
  return {
    entry,
    id: scope.id,
    kind: entry.kind || scope.id,
    note: '',
    config,
    via: loc.via,
    base: loc.base,
    adapters: entry.adapters,
    nodes: nodes || (entry.nodes ? async () => autoNodes(entry.nodes) : undefined),
    async finish(m, _config, options) {
      const n = count ? await count(options) : await tableCount(media, entry, loc.base, options)
      logs.push(`脚本 ${n} 个${n ? '' : '——结构可能不对，可以用 overrides 覆盖 scriptRoots'}`)
      return { count: n, cover }
    },
  }
}

// 默认节点图（config.nodes）：首页下每个适配器目录的顶层项各是一个 auto 节点，用 catalog 引用适配器原来给的那份内容——
// 效果和不用节点图时一模一样，但每一项都可以改 / 挪 / 隐藏、加相关（related）、再接别的目录（dirs / expand）。
// auto: true = 本脚本生成的，重跑会重新生成；你手写的 nodes（home 不带 auto）重跑时原样保留。适配器没有某个目录时（比如没有 Stills）auto 节点静默跳过。
const autoNodes = (entries) => {
  const nodes = { home: { auto: true, children: entries.map(([id]) => id) } }
  for (const [id, catalog] of entries) nodes[id] = { auto: true, catalog }
  return nodes
}

// ======================================================================
// 入口
// ======================================================================
const DETECTORS = {
  djibril:scope=>detectDjibril(scope),
  unityNative: scope=>detectUnityNative(scope),
  age: scope => detectAge(scope),
  rpgmaker: scope => detectRpgMaker(scope),
  legeclo: (scope) => detectLegeclo(scope),
  monmusu: (scope) => detectMonmusu(scope),
  angelic: (scope) => detectAngelic(scope),
  girlscreation: (scope) => detectGirlsCreation(scope),
  tenkeiprdx: (scope) => detectTenkeiprdx(scope),
  misttrain: (scope) => detectMisttrain(scope),
  minashigo: (scope) => detectMinashigo(scope),
  minashigo_r: (scope) => detectMinashigoR(scope),
  artwhirl: (scope) => detectArtwhirl(scope),
  kamihime: (scope) => detectKamihime(scope),
  bokusen: (scope) => detectBokusen(scope),
  grenze: (scope) => detectGrenze(scope),
  meshiagirl: (scope) => detectMeshiagirl(scope),
  otogi: (scope) => detectOtogi(scope),
  advhd: (scope) => detectAdvhd(scope),
  bgi: (scope) => detectBgi(scope),
  artemis: (scope) => detectArtemis(scope),
  arcfam: (scope) => detectArcfam(scope),
  pac: (scope) => detectPac(scope),
  edo: (scope) => detectEdo(scope),
  silky: (scope) => detectSilky(scope),
  sakana:(scope)=>detectSakana(scope),
  nativeVn:scope=>detectNativeVn(scope),
  classicNative:scope=>detectClassicNative(scope),
  sas5Native:scope=>detectClassicNative(scope),
  cielNative:scope=>detectCielNative(scope),
  crowdNative:scope=>detectCrowdNative(scope),
  krkr: (scope) => detectKrkr(scope),
  rscript: (scope) => detectRscript(scope),
  unity: (scope) => detectUnity(scope),
  mahotan: (scope) => detectMahotan(scope),
  arcrecord: (scope) => detectArcrecord(scope),
  tomoe: (scope) => detectTomoe(scope),
  imys: (scope) => detectImys(scope),
  tsk: (scope) => detectTsk(scope),
  uviewer: (scope) => detectUviewerGame(scope),
}

// 表里每个 id 一个处理器：detector 沿 extends 往上找；autoOrder 只看自己（别名不写 = 只在声明了 game.id 时才走）
function gameHandlers() {
  const handlers = []
  for (const [id, own] of Object.entries(LAYOUTS)) {
    if (!own || typeof own !== 'object') continue   // 表里写坏的项（不是对象）：跳过，不崩
    let name = ''
    let cur = own
    for (let depth = 0; cur && depth < 6 && !name; depth++) {
      name = typeof cur.detector === 'string' ? cur.detector : ''
      cur = typeof cur.extends === 'string' && Object.prototype.hasOwnProperty.call(LAYOUTS, cur.extends) ? LAYOUTS[cur.extends] : null
    }
    let family = ''
    cur = own
    for (let depth = 0; cur && depth < 6 && !family; depth++) {
      family = typeof cur.family === 'string' ? cur.family : ''
      cur = typeof cur.extends === 'string' && Object.prototype.hasOwnProperty.call(LAYOUTS, cur.extends) ? LAYOUTS[cur.extends] : null
    }
    if (DETECTORS[name]) handlers.push({ id, detect: DETECTORS[name], detector: name, autoOrder: Number.isFinite(own.autoOrder) ? own.autoOrder : null, family })
  }
  return handlers
}

export async function generateTags(ctx) {
  const options = normalizeOptions(ctx.script?.options || {})
  const media = String(ctx.item?.source?.path || '')
  if (!media) throw new Error('条目没有记录来源目录（source.path）')
  const logs = [`探测 Gal 目录：${media}`]
  if (!(await isDir(media))) {
    logs.push('目录不存在或不可读：不改任何配置')
    return keepOwn(ctx, logs, { skipped: true })
  }
  const game = ctx.item?.config?.game
  const handlers = gameHandlers()
  const scopeOf = (handler, declared) => ({ media, logs, layouts: options.layouts, declared, game, id: handler.id, item: ctx.item })

  // 1) 认游戏、探测结构
  let found = null
  if (game?.id) {
    // 精确 id 优先；没有就按家族前缀（advhd::<游戏> → 家族 advhd）：新游戏不用在表里加一条，家族的默认配置直接用；某个游戏的差异写在选项 layouts['advhd::<游戏>'] 里（叠在家族项之上）
    const lookupId=knownRpgLayoutKey(game.id)
    let handler = handlers.find((g) => g.id === lookupId)
    let viaFamily = false
    if (!handler) { handler = handlers.find((g) => LAYOUTS[g.id]?.family && g.family && game.id.startsWith(g.family) && game.id.length > g.family.length); viaFamily = Boolean(handler) }
    if (!handler) {
      logs.push(`这个媒体的 config.game.id 是「${game.id}」，本脚本不认识这个游戏（认识：${handlers.map((g) => g.id).join(' / ')}）：跳过`)
      return keepOwn(ctx, logs, { skipped: true })
    }
    const scope = scopeOf(handler, true)
    if(lookupId!==game.id){scope.gameId=game.id;logs.push(`game.id「${game.id}」命中已知 RPG Maker 配置「${lookupId}」（忽略大小写）；保留原 game.id`)}
    if (viaFamily) {
      scope.gameId = game.id   // 布局按这个 id 解析（resolveLayout 会落到家族项，再叠上选项 layouts 里这个游戏 / 这个家族的覆盖）
      logs.push(`game.id「${game.id}」不在布局表里，按家族「${handler.id}」（${handler.family}*）处理${(options.layouts || {})[game.id] ? '，叠上选项 layouts 里这个游戏的覆盖' : ''}`)
    }
    found = await handler.detect(scope)
    if (!found && handler.detector === 'uviewer') found = genericLayout()   // 探测不到结构时 UViewer 系退回通用配置
    if (!found) {
      logs.push(`config.game.id 是「${game.id}」，但目录里没认出它的结构：不改任何配置（可以用 overrides 指定路径，或检查 rootDir）`)
      return keepOwn(ctx, logs, { skipped: true })
    }
  } else {
    for (const handler of handlers.filter((g) => g.autoOrder !== null).sort((a, b) => a.autoOrder - b.autoOrder)) {
      if (['pac','edo','sakana'].includes(handler.detector) && Array.isArray(ctx.item?.adapters) && ctx.item.adapters.length) {
        const entry = resolveLayout(handler.id, options.layouts, [])
        if (!entry?.adapters.some(id => ctx.item.adapters.includes(id))) continue
      }
      found = await handler.detect(scopeOf(handler, false))
      if (found) break
    }
    if (!found) found = genericLayout()
  }
  const config = { ...found.config }
  logs.push(`识别为：${found.kind}${found.note ? `（${found.note}）` : ''}`)
  if (found.id) config.game = { id: found.id, title: game?.title || '' }
  const itemAdapters = (Array.isArray(ctx.item?.adapters) ? ctx.item.adapters : []).map(String)
  if (found.adapters?.length && itemAdapters.length && !found.adapters.some((id) => itemAdapters.includes(id))) {
    logs.push(`提示：条目的适配器（${itemAdapters.join('、')}）和布局表里这个游戏的默认适配器（${found.adapters.join('、')}）没有交集——确认导入时选对了适配器`)
  }

  for (const [adapterId, table] of Object.entries(config.adapterOptions || {})) {
    const size = JSON.stringify(table).length
    if (size > ADAPTER_OPTIONS_BYTES) logs.push(`警告：adapterOptions['${adapterId}'] 序列化后 ${size} 字符，超过引擎的单个适配器上限 ${ADAPTER_OPTIONS_BYTES}，写进去会被整张丢掉——精简 ADAPTER_RULES / ruleOverrides`)
  }

  // 2) 覆盖（按媒体路径匹配）；记下每条覆盖改了哪些字段
  let title = String(game?.title || ctx.item?.title || path.basename(media))
  let coverOverride = ''
  const applied = []
  const appliedFields = []
  options.overrides.forEach((rule, i) => {
    if (!matchesPath(rule.path, media)) return
    applied.push(i + 1)
    const fields = []
    if (rule.config && typeof rule.config === 'object') {
      for (const [key, value] of Object.entries(rule.config)) {
        if (canonJson(config[key]) !== canonJson(value)) fields.push(`config.${key}`)
        config[key] = value
      }
    }
    if (typeof rule.cover === 'string' && rule.cover) { coverOverride = rule.cover; fields.push('cover') }
    if (typeof rule.title === 'string' && rule.title.trim()) { title = rule.title.trim(); fields.push('title') }
    appliedFields.push({ rule: i + 1, fields })
  })
  if (applied.length) logs.push(`命中覆盖项：第 ${applied.join('、')} 条`)
  // compatibility.silky / .tomoe：条目配置或路径覆盖项显式开启才写预设（覆盖项里写了 compatibility 就以覆盖项为准）
  {
    const compatOverridden = applied.some(i => Object.prototype.hasOwnProperty.call(options.overrides?.[i - 1]?.config || {}, 'compatibility'))
    const compat = (key) => (compatOverridden ? config.compatibility?.[key] : (config.compatibility?.[key] ?? ctx.item?.config?.compatibility?.[key]))
    if (found.silkyExplore) {
      if (compat('silky') === 'azurite-explore-v1') {
        config.compatibility = { ...config.compatibility, silky: 'azurite-explore-v1' }
        config.adapterOptions = config.adapterOptions || {}
        config.adapterOptions['silky::mes'] = { ...(config.adapterOptions['silky::mes'] || {}), storyPattern: '^(?:OPENIN|A[0-9]|ENDING)', specialPattern: '^EX_', cgMatch: '(?:^|/)(?:A[0-9]|EX_|E[0-9])', overlayModel: 'layers', stage: [1920, 1080], hotspots: { tests: [[4, 21], [4, 13]] }, menuNative: { id: 1, sub: 2 }, transferJumpMode: 0, explorationMenu: [], idleEnd: { instructions: 200000, repeat: true } }
        config.containers = { ...config.containers, emote: { ...config.containers?.emote, enabled: false } }
        config.sceneMarkers = [{ label: 'CG 切换', kind: 'cmd', op: 'bg', match: '(?:^|/)(?:A[0-9]|EX_|E[0-9])', pick: 'each', max: 8 }]
        found.silkyExplore.useStoryCount()
        logs.push('按 compatibility.silky = azurite-explore-v1 启用探索型 Azurite：开场/事件/结局为剧情，EX_ 为回想；立绘按层号叠加（1920×1080）；房间热点按脚本顺序逐个调查后走出口；道具×区域回应表（*_A）不展开')
      } else logs.push('结构像探索型 Azurite（FLOOR*/EX_* 脚本）：如需按探索型播放，在导入配置或路径覆盖项写 config.compatibility.silky = "azurite-explore-v1"')
    }
    if (found.tinkerDraw) {
      const draw = found.tinkerDraw
      if (compat('tomoe') === 'tinker-draw-v1') {
        config.compatibility = { ...config.compatibility, tomoe: 'tinker-draw-v1' }
        config.adapterOptions = config.adapterOptions || {}
        config.adapterOptions['tomoe::arc04'] = { ...(config.adapterOptions['tomoe::arc04'] || {}), ...draw }
        logs.push(`按 compatibility.tomoe = tinker-draw-v1 启用 TinkerBell 绘图指令：${Object.keys(draw.drawOps).map(op => '$' + op + (draw.drawOps[op].slots ? '（立绘，站位 ' + Object.keys(draw.drawOps[op].slots).join('/') + '）' : '')).join('、')}${draw.speakerLine ? '；说话人取【名字】行' : ''}；站位横坐标为估算值`)
      } else logs.push('TinkerBell：剧本用 ' + Object.keys(draw.drawOps).map(op => '$' + op).join('、') + ' 画图（不是友恵的 $204）：如需显示这些图，在导入配置或路径覆盖项写 config.compatibility.tomoe = "tinker-draw-v1"')
    }
    delete found.silkyExplore; delete found.tinkerDraw
  }
  if (found.kind === 'artemis') {
    const compatibilityOverridden=applied.some(i=>Object.prototype.hasOwnProperty.call(options.overrides?.[i-1]?.config||{},'compatibility'))
    const profile=compatibilityOverridden?config.compatibility?.artemis:(config.compatibility?.artemis ?? ctx.item?.config?.compatibility?.artemis)
    if (['imel-lua-v1','imel-text-v1'].includes(profile)) {
      config.compatibility={...config.compatibility,artemis:profile}
      config.containers={...config.containers,format:'imel',emote:{enabled:false},video:{enabled:true,crf:23}}
      config.resourceRoots=['']
      config.sceneMarkers=[{label:'CG 开始',kind:'cmd',op:'overlay',match:'imel:ev',pick:'each',max:12}]
      found.finish=async()=>({count:await countImelScripts(media,config.containers,profile),cover:''})
      logs.push('按本 G 路径配置启用 '+profile+'：原生剧本/回想/服装表；PNG 差分与视频按需加载')
    }
    if (['sequential-table-v1', 'native-table-v1'].includes(config.compatibility?.artemis)) {
      if (config.sceneMarkers === undefined) config.sceneMarkers = [{ label: 'CG 开始', kind: 'bg', match: '(?:^|/)image/ev/', pick: 'run', max: 5 }]
      logs.push('本 G 已开启 Artemis ' + config.compatibility.artemis + '：原生文本/回想/BGM 表、编号分卷优先；运行时按配置启用，不按游戏 ID')
      logs.push('PNG 立绘按原始位置叠加身体和表情；不支持的镜头/动作保留逐句诊断')
    } else for (const line of found.entry?.notes || []) logs.push(line)
  }

  if (options.rawIgnore.length && config.rawIgnore === undefined) config.rawIgnore = options.rawIgnore.slice()

  // 3) 脚本数、封面
  const result = await (found.finish ? found.finish(media, config, options, logs) : { count: 0, cover: '' })
  config.scriptCount = result.count
  // 布局表里写了 cover 规则的，不管探测函数有没有自己找封面，规则命中就用规则的（第一个有结果的）；没写 / 没命中才用探测函数找到的
  const ruled = found.entry?.cover?.length ? await coverFromRules(media, found.entry, found.base ?? '') : ''
  // 现在的封面是脚本下载的外部封面（vndb-v1 的 vndb:cv… / rj-dlsite-v1 的 dlsite:RJ…）：保留，不换回目录里的图
  // （覆盖项里显式写了 cover 的除外）。要主动写回去而不是「不写」：replace 整体替换配置时，没写的字段会被清掉
  const keptVndbCover = !coverOverride && /^(?:vndb:cv\d+|dlsite:(?:RJ|VJ|BJ|EJ)\d{6,8})$/.test(String(ctx.item?.config?.cover || '')) ? String(ctx.item.config.cover) : ''
  let cover = keptVndbCover || coverOverride || (found.kind === 'rpgmaker' ? await pickRpgIcon(media,found.base || '') : '') || ruled || result.cover
  // 都没有封面：用游戏根目录里 exe 的图标（config.coverExe 的 include 白名单 / exclude 黑名单匹配 exe 文件名；没写就用默认黑名单：卸载 / 安装 / 配置 / 崩溃上报之类）。服务端取封面时才从 exe 里提取图标（exe:<路径>）
  let exeRules = null
  if (!cover) {
    exeRules = coverExeRules(ctx.item?.config?.coverExe)
    const exe = exeRules.enabled ? await pickExeCover(media, found.base ?? '', exeRules, logs) : ''
    if (exe) cover = exe; else exeRules = null
  }
  if (cover) config.cover = cover
  if (exeRules) config.coverExe = exeRules
  logs.push(keptVndbCover ? `封面：保留${keptVndbCover.startsWith('vndb:') ? ' VNDB' : ' DLsite'} 封面 ${keptVndbCover}（${keptVndbCover.startsWith('vndb:') ? 'vndb-v1' : 'rj-dlsite-v1'} 设的；要换回目录里的图，把那个脚本的 cover.enabled 关掉，再在条目 config 里清掉 cover 后重跑）` : cover ? `封面：${cover}` : '没找到合适的封面')

  // 3.5) 默认节点图：没有手写的 nodes 才生成（手写的 = home 不带 auto）；replace 整体替换时手写的 nodes 也带上，不丢
  if (found.nodes) {
    const existing = ctx.item?.config?.nodes
    const handWritten = existing?.home && !existing.home.auto
    if (handWritten) {
      if (options.replace) config.nodes = existing
      logs.push('config.nodes 是手写的（home 不带 auto）：原样保留，不生成默认节点图')
    } else {
      config.nodes = await found.nodes()
      logs.push(`默认节点图：首页下 ${config.nodes.home.children.length} 个节点（${config.nodes.home.children.map((id) => config.nodes[id].catalog).join(' / ')}），引用适配器目录，内容和原来一样`)
    }
  }

  // 4) 记下是谁写的
  const version = String(ctx.script?.version || 'unknown')
  config.script = { id: ctx.script?.id || 'gal-layout', version, ranAt: new Date().toISOString() }

  const state = applied.length ? '自定义' : found.id || found.kind
  const itemTags = [`Gal配置: ${state}`, `Gal配置version: ${version}`, ...(found.id ? [`Gal游戏: ${found.id}`] : [])]

  // 5) 这次运行的改动情况（和条目现有 config / 标签对比）
  const report = changeReport({
    before: ctx.item?.config, patch: config, replace: options.replace, titleBefore: ctx.item?.title, titleAfter: title,
    tagsBefore: ownTags(ctx), tagsAfter: itemTags, gameBefore: game?.id || '', gameAfter: config.game?.id || '', overrides: appliedFields,
    dryRun: options.dryRun, lineBudget: Math.max(8, Math.min(60, 79 - logs.length - (options.dryRun ? 2 : 0))),
  })

  if (options.dryRun) {
    logs.push('【dryRun】只探测，不写配置；用完请关闭 dryRun 选项')
    logs.push(...report.lines)
    logs.push(`将写入：${JSON.stringify(config).slice(0, 1500)}`)
    return keepOwn(ctx, logs, { changes: report.changes })
  }
  logs.push(...report.lines)
  return {
    itemTags,
    unitTags: [],
    unitPatches: [],
    itemPatch: { gal: { config, replace: options.replace }, ...(title ? { title } : {}) },
    logs,
    details: fitDetails({ game: found.id || '', kind: found.kind, scripts: result.count, cover, overrides: applied, version, layout: found.via ? `${found.via}:${found.base || '.'}` : '', changes: report.changes }),
  }
}

// ======================================================================
// 这次运行的改动情况：和条目现有的 raw config 逐字段对比（合并语义：补丁里写了的顶层字段整个替换、没写的保留；replace = 整体替换；null = 删掉）
// 两边都先过一遍「引擎规整会补的默认值」（canonField），免得 views / thumbSources / nodes 里引擎补的空字段被当成改动
// ======================================================================
const isPlain = (v) => v && typeof v === 'object' && !Array.isArray(v)
const sortDeep = (v) => (Array.isArray(v) ? v.map(sortDeep) : isPlain(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortDeep(v[k])])) : v)
function canonJson(v) { try { return JSON.stringify(sortDeep(v)) ?? 'undefined' } catch { return String(v) } }
const clip = (text, n = 200) => (text.length > n ? `${text.slice(0, n)}…（共 ${text.length} 字符）` : text)
const showValue = (v, n = 200) => clip(canonJson(v), n)

function canonField(key, value) {
  const list = (fn) => (Array.isArray(value) ? value.map((item) => (isPlain(item) ? fn(item) : item)) : value)
  switch (key) {
    case 'scriptRoots': return list((r) => ({ ...r, id: r.id ?? '', dir: r.dir ?? '', label: r.label || r.id || '' }))
    case 'views': return list((r) => ({ ...r, parent: !r.parent || r.parent === '.' ? '' : r.parent, label: r.label ?? '', dirs: r.dirs ?? [], match: r.match ?? '', exclusive: Boolean(r.exclusive), badges: r.badges ?? {} }))
    case 'sceneMarkers': return list((r) => ({ label: r.label, kind: r.kind, ...(r.kind === 'cmd' && r.op ? { op: r.op } : {}), ...(r.match ? { match: r.match } : {}), pick: r.pick || (r.kind === 'bg' ? 'run' : 'each'), max: Math.max(1, Math.min(12, Math.floor(Number(r.max)) || 6)) }))
    case 'merge': return list((r) => ({ ...r, badges: r.badges ?? {} }))
    case 'dirThumbs': return list((r) => ({ ...r, parent: r.parent || '*', name: r.name ?? '' }))
    case 'scriptIndex': return list((r) => ({ ...r, key: r.key || '{1}', badge: r.badge ?? '' }))
    case 'thumbSources': return list((r) => {
      // forStrip：引擎存成正则数组（≤ 4 项，不合法的丢掉），空 = 不存这个键
      const strip = [r.forStrip].flat().filter((x) => typeof x === 'string' && x && (() => { try { new RegExp(x); return true } catch { return false } })()).slice(0, 4)
      const { forStrip: _drop, ...rest } = r
      return { ...rest, ...(strip.length ? { forStrip: strip } : {}), key: r.key || '{1}', for: ['script', 'dir'].includes(r.for) ? r.for : 'both', forKey: r.forKey ?? '', forMatch: r.forMatch ?? '', kind: r.kind === 'video' ? 'video' : 'image', limit: Math.max(1, Math.min(12, Math.floor(Number(r.limit)) || 12)), fallback: Boolean(r.fallback) }
    })
    // thumbFallback / thumbHover：引擎把没写的字段补成默认值（和 web/library/gal/config.mjs 的 DEFAULT_THUMB_FALLBACK / DEFAULT_THUMB_HOVER 一致），数字夹到范围里
    case 'thumbFallback': {
      if (!isPlain(value)) return value
      const num = (x, d, lo, hi) => (x === undefined || x === null || x === '' || typeof x === 'boolean' || !Number.isFinite(Math.floor(Number(x))) ? d : Math.max(lo, Math.min(hi, Math.floor(Number(x)))))
      const prefer = Array.isArray(value.prefer) ? [...new Set(value.prefer.map((k) => (k === 'bgOver' ? 'cg' : k)).filter((k) => ['cg', 'stand', 'movie', 'bg'].includes(k)))] : []
      return {
        enabled: typeof value.enabled === 'boolean' ? value.enabled : true,
        max: num(value.max, 6, 1, 12),
        prefer: prefer.length ? prefer : ['cg', 'stand', 'movie', 'bg'],
        skipBlack: typeof value.skipBlack === 'boolean' ? value.skipBlack : true,
        skip: Array.isArray(value.skip) ? value.skip : ['(?:^|[^a-z])(?:black|white|blank)(?:[^a-z]|$)'],
        scanSteps: num(value.scanSteps, 200, 10, 2000),
        scanFrom: Number.isFinite(Number(value.scanFrom)) && value.scanFrom !== null && value.scanFrom !== '' && typeof value.scanFrom !== 'boolean' ? Math.max(0, Math.min(0.95, Number(value.scanFrom))) : 0,
        only: Array.isArray(value.only) ? value.only : [],
        topUp: typeof value.topUp === 'boolean' ? value.topUp : false,
        overlays: typeof value.overlays === 'boolean' ? value.overlays : false,
        cgFirst: typeof value.cgFirst === 'boolean' ? value.cgFirst : false,
        kindMax: isPlain(value.kindMax) ? Object.fromEntries(Object.entries(value.kindMax).filter(([k, v]) => ['cg', 'stand', 'movie', 'bg'].includes(k) && Number.isFinite(Math.floor(Number(v))) && v !== null && v !== '' && typeof v !== 'boolean').map(([k, v]) => [k, Math.max(0, Math.min(12, Math.floor(Number(v))))])) : {},
      }
    }
    // dirCover：目录卡片的封面（和 config.mjs 的 DEFAULT_DIR_COVER / 校验一致：数字夹范围、prefer 规整成 { source, match, take } 对象、skip / only 留合法正则）
    case 'dirCover': {
      if (!isPlain(value)) return value
      const numIn = (x, d, lo, hi) => (x === undefined || x === null || x === '' || typeof x === 'boolean' || !Number.isFinite(Math.floor(Number(x))) ? d : Math.max(lo, Math.min(hi, Math.floor(Number(x)))))
      const okRe = (x) => typeof x === 'string' && x.length > 0 && x.length <= 120 && (() => { try { new RegExp(x, 'i'); return true } catch { return false } })()
      const tiers = (Array.isArray(value.prefer) ? value.prefer : []).slice(0, 10).map((one) => {
        const source = typeof one === 'string' ? one : isPlain(one) ? one.source : ''
        if (!['render', 'image'].includes(source)) return null
        return { source, match: isPlain(one) && okRe(one.match) ? one.match : '', take: isPlain(one) && one.take !== undefined ? Math.max(0, Math.min(24, Math.floor(Number(one.take)) || 0)) : 0 }
      }).filter(Boolean)
      return {
        enabled: value.enabled === true || value.enabled === false || value.enabled === 'auto' ? value.enabled : 'auto',
        scan: numIn(value.scan, 6, 1, 30), depth: numIn(value.depth, 3, 1, 5), max: numIn(value.max, 6, 1, 24),
        merge: typeof value.merge === 'boolean' ? value.merge : false, from: value.from === 'last' ? 'last' : 'first', leafScan: numIn(value.leafScan, 0, 0, 30),
        prefer: tiers.length ? tiers : [{ source: 'render', match: '', take: 0 }, { source: 'image', match: '', take: 0 }],
        skip: (Array.isArray(value.skip) ? value.skip : []).slice(0, 10).filter(okRe),
        only: (Array.isArray(value.only) ? value.only : []).slice(0, 10).filter(okRe),
        scriptOrder: (Array.isArray(value.scriptOrder) ? value.scriptOrder : []).slice(0, 10).filter(okRe),
        perScript: numIn(value.perScript, 0, 0, 6),
      }
    }
    // containers：容器展开（和 config.mjs 的 DEFAULT_CONTAINERS / 校验一致：没写的补默认值，规则里的默认值字段不存）
    case 'containers': {
      if (!isPlain(value)) return value
      const numIn = (x, d, lo, hi) => (x === undefined || x === null || x === '' || typeof x === 'boolean' || !Number.isFinite(Number(x)) ? d : Math.max(lo, Math.min(hi, Math.round(Number(x)))))
      const okRe = (x) => typeof x === 'string' && x.trim().length > 0 && x.trim().length <= 200 && (() => { try { new RegExp(x.trim(), 'i'); return true } catch { return false } })()
      const rules = (Array.isArray(value.rules) ? value.rules : []).slice(0, 20).filter((r) => isPlain(r) && okRe(r.match)).map((r) => {
        const out = { match: r.match.trim() }
        if (r.skip === true) out.skip = true
        const kinds = Array.isArray(r.kinds) ? [...new Set(r.kinds.filter((k) => ['script', 'res', 'pna'].includes(k)))] : []
        if (kinds.length) out.kinds = kinds
        for (const key of ['include', 'exclude']) { const list = (Array.isArray(r[key]) ? r[key] : []).slice(0, 10).filter(okRe).map((x) => x.trim()); if (list.length) out[key] = list }
        if (['raw', 'skip'].includes(r.pna)) out.pna = r.pna
        if (r.gallery !== undefined && r.gallery !== false) {
          const g = r.gallery === true ? {} : isPlain(r.gallery) ? r.gallery : null
          if (g) {
            const strs = (list, fallback) => { const ok = (Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && /^[A-Za-z0-9_.:-]{1,60}$/.test(x)).slice(0, 10); return ok.length ? ok : fallback }
            const flags = (Array.isArray(g.pageFlags) ? g.pageFlags : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < 100000).slice(0, 10)
            const mc = Math.floor(Number(g.minCalls))
            out.gallery = { functions: strs(g.functions, ['openCgBrowser']), pageFlags: flags.length ? flags : [105], minCalls: g.minCalls !== undefined && Number.isFinite(mc) && mc >= 1 ? Math.min(1000, mc) : 20, group: okRe(g.group) ? g.group.trim() : '_\\d+$' }
          }
        }
        return out
      })
      const scan = (Array.isArray(value.scan) ? value.scan : []).slice(0, 10).filter((x) => typeof x === 'string' && x)
      return {
        enabled: typeof value.enabled === 'boolean' ? value.enabled : false,
        dir: typeof value.dir === 'string' && value.dir ? value.dir : 'arc',
        scan: scan.length ? [...new Set(scan)] : ['.'],
        scriptDecoder: typeof value.scriptDecoder === 'string' && value.scriptDecoder ? value.scriptDecoder : 'advhd-ws2',
        scriptExt: typeof value.scriptExt === 'string' && /^[a-z0-9]{1,10}$/.test(value.scriptExt) ? value.scriptExt : 'advhd',
        format: ['buriko', 'pf8', 'arcfam', 'krkr', 'xfl', 'dsm', 'mhp', 'arcdrama', 'tomoe', 'imys', 'pac', 'edo', 'sakana', 'age', 'systemc', 'catsystem', 'exhibit', 'unity-native', 'nekopack', 'ypf', 'bishop', 'noncolor', 'kag', 'imel', 'qlie', 'fvp', 'ast', 'softpal', 'ciel', 'sas5', 'musica','catsystem2','crowd'].includes(value.format) ? value.format : 'willplus', flat: value.flat === true,
        mode: ['buriko', 'pf8', 'arcfam', 'krkr', 'xfl', 'dsm', 'mhp', 'arcdrama', 'tomoe', 'imys', 'pac', 'age', 'systemc', 'catsystem', 'exhibit', 'unity-native', 'nekopack', 'ypf', 'bishop', 'noncolor', 'kag', 'imel', 'qlie', 'fvp', 'ast', 'softpal', 'ciel', 'sas5', 'musica','catsystem2','crowd'].includes(value.format) || value.mode !== 'files' ? 'hybrid' : 'files',
        rules,
        maxEntries: numIn(value.maxEntries, 200000, 1, 1000000), maxTotalMB: numIn(value.maxTotalMB, 8192, 1, 65536),
        emote: (() => {   // 和 config.mjs 的 DEFAULT_CONTAINERS.emote / 校验一致
          const e = isPlain(value.emote) ? value.emote : {}
          return {
            enabled: typeof e.enabled === 'boolean' ? e.enabled : false,
            seed: e.seed === 'auto' || (e.seed !== undefined && e.seed !== null && e.seed !== '' && typeof e.seed !== 'boolean' && Number.isInteger(Number(e.seed)) && Number(e.seed) >= 0 && Number(e.seed) <= 0xffffffff) ? (e.seed === 'auto' ? 'auto' : Number(e.seed)) : 'auto',
            textureOrder: ['auto', 'rgba', 'bgra', 'argb', 'abgr'].includes(e.textureOrder) ? e.textureOrder : 'auto',
            driver: typeof e.driver === 'string' && e.driver && !e.driver.startsWith('/') && !e.driver.split('/').includes('..') ? e.driver : 'emotedriver.dll',
          }
        })(),
        video: (() => {   // 和 config.mjs 的 DEFAULT_CONTAINERS.video / 校验一致
          const e = isPlain(value.video) ? value.video : {}
          const crf = Math.floor(Number(e.crf))
          return { enabled: typeof e.enabled === 'boolean' ? e.enabled : false, crf: e.crf === undefined || e.crf === null || e.crf === '' || typeof e.crf === 'boolean' || !Number.isFinite(crf) ? 23 : Math.max(18, Math.min(35, crf)) }
        })(),
      }
    }
    // thumbRender：和 config.mjs 的 DEFAULT_THUMB_RENDER / 校验一致（没写的补默认值，数字夹范围）
    // coverCrop：和 config.mjs 的 DEFAULT_COVER_CROP / 校验一致
    case 'coverCrop': {
      if (!isPlain(value)) return value
      const numIn = (x, d, lo, hi) => (x === undefined || x === null || x === '' || typeof x === 'boolean' || !Number.isFinite(Number(x)) ? d : Math.max(lo, Math.min(hi, Number(x))))
      return { enabled: typeof value.enabled === 'boolean' ? value.enabled : true, tallRatio: numIn(value.tallRatio, 1.6, 1, 20), top: numIn(value.top, 0.6, 0.2, 2) }
    }
    case 'thumbRender': {
      if (!isPlain(value)) return value
      const numIn = (x, d, lo, hi) => (x === undefined || x === null || x === '' || typeof x === 'boolean' || !Number.isFinite(Number(x)) ? d : Math.max(lo, Math.min(hi, Number(x))))
      return {
        enabled: typeof value.enabled === 'boolean' ? value.enabled : true,
        width: Math.round(numIn(value.width, 640, 160, 1280)), scanSteps: Math.round(numIn(value.scanSteps, 150, 10, 1000)), concurrency: Math.round(numIn(value.concurrency, 1, 1, 3)),
        seek: numIn(value.seek, 0.5, 0, 0.95), film: typeof value.film === 'boolean' ? value.film : true, filmFrame: numIn(value.filmFrame, 0.5, 0, 0.99), filmMax: Math.round(numIn(value.filmMax, 4, 1, 12)),
        inner: typeof value.inner === 'boolean' ? value.inner : false, innerMax: Math.round(numIn(value.innerMax, 4, 1, 12)), innerRenders: Math.round(numIn(value.innerRenders, 3, 1, 6)),
      }
    }
    case 'thumbHover': {
      if (!isPlain(value)) return value
      const count = Number.isFinite(Math.floor(Number(value.count))) && value.count !== null && value.count !== '' && typeof value.count !== 'boolean' ? Math.max(1, Math.min(24, Math.floor(Number(value.count)))) : 4
      const range = Array.isArray(value.intervalMs) && value.intervalMs.length === 2 && value.intervalMs.every((x) => typeof x === 'number' && Number.isFinite(x))
        ? [Math.max(100, Math.min(10000, Math.round(Math.min(...value.intervalMs)))), Math.max(100, Math.min(10000, Math.round(Math.max(...value.intervalMs))))]
        : [700, 900]
      return { enabled: typeof value.enabled === 'boolean' ? value.enabled : true, mode: value.mode === 'auto' ? 'auto' : 'hover', count, order: value.order === 'sequential' ? 'sequential' : 'random', intervalMs: range }
    }
    case 'thumbCover':
      if (['random', 'first', 'last'].includes(value)) return value
      if (isPlain(value) && value.index !== undefined && value.index !== null && value.index !== '' && typeof value.index !== 'boolean' && Number.isFinite(Number(value.index)) && Math.floor(Number(value.index)) >= 0) return { index: Math.min(11, Math.floor(Number(value.index))) }
      return 'random'
    // 引擎规整：空的路径列表退回默认值（relList）——存进去的是默认值，所以写 [] 和存着默认值是同一回事
    case 'namesFiles': return Array.isArray(value) && !value.length ? ['user_data/character_names.json'] : value
    case 'thumbsDirs': return Array.isArray(value) && !value.length ? ['user_data/thumbnails'] : value
    case 'resourceRoots': return Array.isArray(value) && !value.length ? ['resources'] : value
    case 'game': return isPlain(value) ? { ...value, title: value.title ?? '' } : value
    case 'nodes':
      if (!isPlain(value)) return value
      return Object.fromEntries(Object.entries(value).map(([id, spec]) => [id, isPlain(spec)
        ? { title: '', subtitle: '', text: '', badge: '', thumb: '', children: [], related: [], catalog: '', auto: false, dirs: [], match: '', expand: null, ...spec }
        : spec]))
    default: return value
  }
}

// 数组的增删：按「规整后」的深度 JSON 相等比较（条目里没有顺序语义的重复项按个数算），返回的项是原来写的样子（beforeRaw / afterRaw 和 before / after 一一对应）
function arrayDelta(before, after, beforeRaw = before, afterRaw = after) {
  const left = new Map()
  before.forEach((item, i) => { const k = canonJson(item); if (!left.has(k)) left.set(k, []); left.get(k).push(i) })
  const added = []
  after.forEach((item, i) => {
    const slots = left.get(canonJson(item))
    if (slots?.length) slots.shift()
    else added.push(afterRaw[i])
  })
  const removed = [...left.values()].flat().sort((a, b) => a - b).map((i) => beforeRaw[i])
  return { added, removed }
}
const listShow = (items) => `${items.slice(0, 4).map((item) => showValue(item, 120)).join(' ')}${items.length > 4 ? ` …另 ${items.length - 4} 项` : ''}`
const sameLength = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length

// 两个值的差别，返回片段数组（数组：增删的项；对象：改了的键，嵌套最多 3 层；标量：旧 → 新）。ra / rb = 规整前的原值（显示用）
function deltaParts(a, b, prefix = '', depth = 0, ra = a, rb = b) {
  if (canonJson(a) === canonJson(b)) return []
  const tag = (text) => (prefix ? `${prefix}：${text}` : text)
  if (Array.isArray(a) && Array.isArray(b)) {
    const { added, removed } = arrayDelta(a, b, sameLength(a, ra) ? ra : a, sameLength(b, rb) ? rb : b)
    const out = []
    if (added.length) out.push(tag(`新增 ${added.length} 项 ${listShow(added)}`))
    if (removed.length) out.push(tag(`删除 ${removed.length} 项 ${listShow(removed)}`))
    if (!out.length) out.push(tag('内容相同，仅顺序变化'))
    return out
  }
  if (isPlain(a) && isPlain(b) && depth < 3) {
    const out = []
    const rawOf = (obj, k) => (isPlain(obj) && k in obj ? obj[k] : undefined)
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])]) {
      const p = prefix ? `${prefix}.${k}` : k
      if (!(k in a)) out.push(`${p}：新增 ${showValue(rawOf(rb, k) ?? b[k], 120)}`)
      else if (!(k in b)) out.push(`${p}：删除（原值 ${showValue(rawOf(ra, k) ?? a[k], 120)}）`)
      else out.push(...deltaParts(a[k], b[k], p, depth + 1, rawOf(ra, k) ?? a[k], rawOf(rb, k) ?? b[k]))
    }
    return out
  }
  return [tag(`${showValue(ra)} → ${showValue(rb)}`)]
}

// adapterOptions 的改动按适配器 id 汇总：新增 → 「N 个键」；修改 → 变了的子键（列几个、每个简短的差别）；删除 → 原 N 个键。返回 { lines, data }
function adapterOptionsSummary(before, after) {
  const lines = []
  const data = { added: {}, changed: {}, removed: [] }
  const keysOf = (v) => (isPlain(v) ? Object.keys(v) : [])
  for (const id of [...new Set([...Object.keys(before), ...Object.keys(after)])]) {
    const label = `adapterOptions['${id}']`
    if (!(id in before)) {
      const keys = keysOf(after[id])
      data.added[id] = keys.length
      lines.push(`+ ${label}（新增）：${keys.length} 个键（${clip(keys.slice(0, 6).join('、') + (keys.length > 6 ? '…' : ''), 80)}）`)
    } else if (!(id in after)) {
      data.removed.push(id)
      lines.push(`- ${label}（删除）：原 ${keysOf(before[id]).length} 个键`)
    } else if (canonJson(before[id]) !== canonJson(after[id])) {
      const a = before[id]
      const b = after[id]
      const changed = isPlain(a) && isPlain(b) ? [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => canonJson(a[k]) !== canonJson(b[k])) : []
      data.changed[id] = changed.slice(0, 20)
      const detail = changed.slice(0, 3).map((k) => (!(k in a) ? `${k}：新增` : !(k in b) ? `${k}：删除` : deltaParts(a[k], b[k], k, 1).join('；'))).map((t) => clip(t, 150))
      lines.push(`~ ${label}（修改）：${changed.length} 个键变了：${changed.slice(0, 8).join('、')}${changed.length > 8 ? ` 等 ${changed.length} 个` : ''}${detail.length ? `；${detail.join('；')}` : ''}`)
    }
  }
  return { lines, data }
}

function briefOf(kind, before, after) {
  const size = (v) => (Array.isArray(v) ? `${v.length} 项` : isPlain(v) ? `${Object.keys(v).length} 个键` : showValue(v, 40))
  if (kind === 'added') return `新增（${size(after)}）`
  if (kind === 'removed') return `删除（原 ${size(before)}）`
  if (Array.isArray(before) && Array.isArray(after)) {
    const { added, removed } = arrayDelta(before, after)
    return added.length || removed.length ? `+${added.length} −${removed.length}` : '仅顺序'
  }
  if (isPlain(before) && isPlain(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => canonJson(before[k]) !== canonJson(after[k]))
    return clip(`键 ${keys.slice(0, 5).join('、')}${keys.length > 5 ? ` 等 ${keys.length} 个` : ''}`, 60)
  }
  return clip(`${showValue(before, 28)} → ${showValue(after, 28)}`, 70)
}

const CHANGE_REPORT_BYTES = 8192
function changeReport({ before, patch, replace, titleBefore, titleAfter, tagsBefore, tagsAfter, gameBefore, gameAfter, overrides, dryRun, lineBudget }) {
  const existing = isPlain(before) ? before : {}
  const changes = { added: [], changed: [], removed: [], unchanged: [], kept: [] }
  const details = []   // { rank, line }
  const keys = [...new Set([...Object.keys(patch || {}), ...Object.keys(existing)])].filter((k) => k !== 'script')   // 运行标记（版本 / 运行时间）每次都更新，不算改动
  for (const key of keys) {
    const had = existing[key] !== undefined
    const written = patch && Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined
    if (!written) {
      if (!had) continue
      if (replace) {
        changes.removed.push({ field: key, info: briefOf('removed', canonField(key, existing[key])) })
        details.push({ rank: 2, line: `- ${key}（删除，replace 整体替换）：原值 ${showValue(canonField(key, existing[key]))}` })
      } else changes.kept.push(key)
      continue
    }
    if (patch[key] === null) {
      if (had) {
        changes.removed.push({ field: key, info: briefOf('removed', canonField(key, existing[key])) })
        details.push({ rank: 2, line: `- ${key}（删除，补丁里写了 null）：原值 ${showValue(canonField(key, existing[key]))}` })
      }
      continue
    }
    const after = canonField(key, patch[key])
    if (key === 'adapterOptions' && isPlain(after) && (!had || isPlain(existing[key]))) {   // 适配器参数表很大：按适配器 id 汇总，不倾倒整张表
      const summary = adapterOptionsSummary(had ? existing[key] : {}, after)
      changes.adapterOptions = summary.data
      if (!summary.lines.length) { changes.unchanged.push(key); continue }
      ;(had ? changes.changed : changes.added).push({ field: key, info: briefOf(had ? 'changed' : 'added', had ? existing[key] : undefined, after) })
      summary.lines.forEach((line, i) => details.push({ rank: had ? 1 : 0, line }))
      continue
    }
    if (!had) {
      changes.added.push({ field: key, info: briefOf('added', undefined, after) })
      const raw = patch[key]
      details.push({ rank: 0, line: `+ ${key}（新增）：${Array.isArray(raw) && raw.length ? `${raw.length} 项 ` : ''}${(Array.isArray(raw) && !raw.length) || (isPlain(raw) && !Object.keys(raw).length) ? '（空）' : showValue(raw)}` })
      continue
    }
    const old = canonField(key, existing[key])
    if (canonJson(old) === canonJson(after)) { changes.unchanged.push(key); continue }
    changes.changed.push({ field: key, info: briefOf('changed', old, after) })
    details.push({ rank: 1, line: `~ ${key}（修改）：${deltaParts(old, after, '', 0, existing[key], patch[key]).join('；')}` })
  }
  const counts = { added: changes.added.length, changed: changes.changed.length, removed: changes.removed.length, unchanged: changes.unchanged.length }
  const total = counts.added + counts.changed + counts.removed + counts.unchanged

  const tags = { added: tagsAfter.filter((t) => !tagsBefore.includes(t)), removed: tagsBefore.filter((t) => !tagsAfter.includes(t)), unchanged: tagsAfter.filter((t) => tagsBefore.includes(t)) }
  const tagsChanged = tags.added.length || tags.removed.length
  const titleChanged = Boolean(titleAfter) && titleAfter !== (titleBefore || '')
  const nothing = !counts.added && !counts.changed && !counts.removed && !tagsChanged && !titleChanged
  const summary = nothing
    ? '没有改动'
    : `本次改动：新增 ${counts.added} 项 / 修改 ${counts.changed} 项 / 删除 ${counts.removed} 项 / 未变 ${counts.unchanged} 项（共 ${total} 个字段）`

  // 页脚（短的、一定要看到的）和明细（长的、超出预算就截断）分开
  const foot = []
  if (nothing) foot.push(`本次写入的 ${total} 个字段都和原来一样（config.script 运行标记照常更新，不算改动）`)
  if (changes.unchanged.length && !nothing) foot.push(`未变：${changes.unchanged.join('、')}`)
  if (changes.kept.length) foot.push(`保留（本次没写，原值不动）：${changes.kept.join('、')}`)
  if (tagsChanged || !nothing) foot.push(`标签：${tags.added.length ? `新增 ${tags.added.join('、')}` : '无新增'}；${tags.removed.length ? `删除 ${tags.removed.join('、')}` : '无删除'}；未变 ${tags.unchanged.length} 个`)
  if (titleChanged) foot.push(`标题：${clip(titleBefore || '（空）', 60)} → ${clip(titleAfter, 60)}（覆盖项）`)
  if (gameAfter || gameBefore) {
    foot.push(!gameAfter ? `game.id：本次没认领（原来是「${gameBefore}」，不动）` : !gameBefore ? `game.id：写回「${gameAfter}」（原来没有）` : gameBefore === gameAfter ? `game.id：「${gameAfter}」未变` : `game.id：「${gameBefore}」→「${gameAfter}」`)
  }
  for (const item of overrides) foot.push(`覆盖项第 ${item.rule} 条改了：${item.fields.length ? item.fields.join('、') : '（和探测结果一样，没有实际改动）'}`)

  // 拼日志：标题 / 汇总 / 明细 / 页脚；明细按 新增 → 修改 → 删除 排，预算（行数和字节）用完就截断并写「… 另有 N 项」
  const head = [...(dryRun ? ['【dryRun】将要产生的改动'] : []), summary]
  details.sort((a, b) => a.rank - b.rank)
  const lines = [...head]
  let bytes = [...head, ...foot].reduce((n, line) => n + Buffer.byteLength(line) + 1, 0)
  const room = Math.max(0, lineBudget - head.length - foot.length - 1)
  let shown = 0
  for (const item of details) {
    const line = clip(item.line, 470)
    const size = Buffer.byteLength(line) + 1
    if (shown >= room || bytes + size > CHANGE_REPORT_BYTES - 64) break
    lines.push(line)
    bytes += size
    shown++
  }
  if (shown < details.length) lines.push(`… 另有 ${details.length - shown} 项没列出（共 ${details.length} 项明细；完整的在 details.changes）`)
  lines.push(...foot.map((line) => clip(line, 480)))

  return {
    lines: lines.slice(0, Math.max(head.length + 1, lineBudget)).map((line) => line.replace(/\r?\n/g, ' ')),
    changes: { summary, ...changes, tags, ...(titleChanged ? { title: { from: titleBefore || '', to: titleAfter } } : {}), game: { before: gameBefore, after: gameAfter }, overrides, replace: Boolean(replace), dryRun: Boolean(dryRun) },
  }
}

// details 进 4000 字符的限额（超了服务端会截成字符串）：先把每项说明缩短，再丢说明，最后只留字段名
function fitDetails(details) {
  const size = () => JSON.stringify(details).length
  const infoMap = (fn) => { for (const key of ['added', 'changed', 'removed']) details.changes[key] = details.changes[key].map((item) => fn(item)) }
  if (size() > 3800) infoMap((item) => ({ ...item, info: clip(item.info, 24) }))
  if (size() > 3800) infoMap((item) => ({ field: item.field }))
  if (size() > 3800 && details.changes.adapterOptions) details.changes.adapterOptions = { added: Object.keys(details.changes.adapterOptions.added || {}), changed: Object.keys(details.changes.adapterOptions.changed || {}), removed: details.changes.adapterOptions.removed || [] }
  if (size() > 3800) { details.changes.overrides = details.changes.overrides.map((o) => ({ rule: o.rule, fields: o.fields.slice(0, 3) })); details.changes.tags = { added: details.changes.tags.added.length, removed: details.changes.tags.removed.length, unchanged: details.changes.tags.unchanged.length } }
  return details
}

// ======================================================================
// 各游戏的探测函数：目录在哪、脚本根 / 资源根是什么都来自 LAYOUTS；这里只做依赖数据的事（标记文件内容、数脚本、挑封面、认头像 / 菜单按钮图、分类节点）
// scope = { media, logs, layouts, declared, game, id, item }
// ======================================================================

// ---- legeclo：目录结构和 monmusu 很像（都有 script/hscene、script/movie.rpy），所以靠名字区分：options.rpy 里写着 legeclo，或者游戏根旁边有 legeclo_py.*（启动器）。声明了 game.id 的不要求这个标记。
async function hasLegecloMarker(media, base) {
  try {
    const text = (await readFile(path.join(media, ...splitRel(join(base, 'options.rpy'))))).subarray(0, 32768).toString('utf8')
    if (/legeclo/i.test(text)) return true
  } catch { /* 没有 options.rpy */ }
  // 游戏根（game 的上一层）里有 legeclo_py.exe / .py / .sh；base 在媒体目录最上层（media 本身就是 game）时看 media 的上一层读不到，所以也看 media 自己
  for (const dir of [join(base ? base.split('/').slice(0, -1).join('/') : '', ''), '']) {
    try { if ((await readdir(path.join(media, ...splitRel(dir)))).some((name) => /^legeclo/i.test(name))) return true } catch { /* 下一个 */ }
  }
  return false
}

async function detectLegeclo(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!declared && !(await hasLegecloMarker(media, base))) return null   // 没声明又没有 legeclo 的标记：多半是 monmusu，让它去认
  if (!(await markersOk(media, entry, base, declared))) return null
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  const hasMovie = (config.adapterOptions?.['renpy-legeclo']?.aliasFiles || []).length > 0
  logs.push(`legeclo 游戏根：${base || '.'}${base ? '（目录里多了一层）' : ''}${hasMovie ? '' : '；没有 script/movie.rpy（视频别名表）'}`)
  for (const line of entry.notes) logs.push(line)
  const avatar = await scanAvatars(media, entry, base)
  if (!avatar.cover) logs.push('没找到 images/thumbnail/char/st_*.png：角色卡片没有头像（脚本卡片仍可用 images/thumbnail/st）')
  return makeFound(scope, entry, loc, config, { cover: avatar.cover })
}

// ---- monmusu（Ren'Py）
async function detectMonmusu(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!(await markersOk(media, entry, base, declared))) return null   // 没声明又没有视频别名表：不确定是 monmusu
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  const hasMovie = (config.adapterOptions?.['renpy-monmusu']?.aliasFiles || []).length > 0
  // 合并视图只收存在的目录（hscene_still 不一定有）
  const mergeDirs = []
  for (const name of config.views?.[0]?.dirs || []) if (await isDir(path.join(media, ...splitRel(join(base, 'script', name))))) mergeDirs.push(name)
  if (config.views?.[0]) config.views[0].dirs = mergeDirs
  logs.push(`monmusu 游戏根：${base || '.'}${base ? '（目录里多了一层）' : ''}${hasMovie ? '' : '；没有 script/movie.rpy（视频别名表）'}`)
  logs.push(`首页入口：动画 / 事件 / 总览（${mergeDirs.join(' + ')} 合并）；动画和总览按角色编号分组`)
  const avatar = await scanAvatars(media, entry, base)
  if (avatar.dirThumb) { config.dirThumbs = [avatar.dirThumb]; logs.push(`头像模板：${avatar.dirThumb.paths[0]}`) }
  else logs.push('没找到 icon_<编号>_0_idle 头像图（images 目录里）：角色卡片没有头像')
  // 脚本卡片封面：菜单按钮图可能分散在 images 的几个子目录里：整棵树扫一遍，每条规则对每个含匹配文件的目录各配一条 scriptIndex
  config.scriptIndex = []
  for (const scan of entry.scriptIndexScan) {
    for (const dir of await expand(media, base, scan.dir, 'dir')) {
      const hits = await findDirsWithFiles(path.join(media, ...splitRel(dir.rel)), scan.rules.map((r) => new RegExp(r.pattern)), 30000)
      scan.rules.forEach((rule, i) => {
        for (const sub of hits[i]) config.scriptIndex.push({ dir: join(dir.rel, sub), pattern: rule.pattern, key: rule.key, badge: '' })
      })
    }
  }
  logs.push(config.scriptIndex.length ? `脚本封面：${config.scriptIndex.length} 条规则（动画 / 静图卡片用菜单按钮图）` : '没找到菜单按钮图（<编号>_01_idle / r18_<编号>_stla1_idle）：动画 / 静图卡片没有封面')
  return makeFound(scope, entry, loc, config, { cover: avatar.cover })
}

// ---- angelic_py（Ren'Py 粉丝播放器，和 monmusu 同一类，视频 / 静图别名表在 script/movies.rpy、script/stills.rpy——注意是复数）
async function detectAngelic(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!(await markersOk(media, entry, base, declared))) return null   // 没声明又没有 movies.rpy / stills.rpy（复数）：不确定是 angelic（monmusu 的是 movie.rpy，它先认）
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  const options = config.adapterOptions?.['renpy-monmusu'] || {}
  logs.push(`angelic 游戏根：${base || '.'}${base ? '（目录里多了一层）' : ''}；别名表：${(options.aliasFiles || []).length ? options.aliasFiles.join('、') : '没有 script/movies.rpy / stills.rpy（视频 / 静图会缺资源）'}；图片目录：${(options.imageDirs || []).join('、') || '没有 images / resources'}`)
  for (const line of entry.notes) logs.push(line)
  return makeFound(scope, entry, loc, config)
}

// ---- Girls Creation R Viewer（NW.js，标签式脚本）：<root>/scenes/<场景 id>/script.txt（每个场景一个目录，资源都在场景目录里）+ <root>/data/audio/{bgm,se}。家族各游戏（aku / fruits / maid …）声明了什么 id 就写回什么
async function detectGirlsCreation(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  const scenesRel = join(base, 'scenes')
  const scenesAbs = path.join(media, ...splitRel(scenesRel))
  const names = (await listNames(scenesAbs)).slice(0, 400)
  let withScript = 0
  for (const name of names) {
    if ((await isFile(path.join(scenesAbs, name, 'script.txt'))) || (await isFile(path.join(scenesAbs, name, 'output_script.txt')))) { withScript += 1; continue }
    if ((await listNames(path.join(scenesAbs, name))).some((file) => /^h[ms]r_[^/]+\.txt$/i.test(file))) withScript += 1   // 只有行式脚本（hmr_ / hsr_<id>.txt）的场景
  }
  if (!withScript) {
    if (declared) logs.push('scenes/ 里没有 <场景>/script.txt')
    return null
  }
  if (!(await markersOk(media, entry, base, declared))) return null
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  const hasAudio = await existsAt(media, base, 'data/audio', 'dir')
  logs.push(`Girls Creation 根（package.nw）：${base || '.'}${base ? '（目录里多了一层）' : ''}；场景 ${withScript}${names.length >= 400 ? '+' : ''} 个${hasAudio ? '' : '；没有 data/audio（BGM / 音效会缺资源）'}`)
  for (const line of entry.notes) logs.push(line)
  const cover = await coverFromRules(media, entry, base)
  if (!cover) logs.push('没找到场景的 thumbnail.*：列表没有封面')
  return makeFound(scope, entry, loc, config, {
    cover,
    // 分类 = 场景 id 开头的字母（chmr / chsr …，数字开头的是「其他」），和适配器的列表一致；每个分类一个节点
    nodes: async () => {
      const categories = new Set()
      for (const name of await listNames(scenesAbs)) {
        const dir = path.join(scenesAbs, name)
        const has = (await isFile(path.join(dir, 'script.txt'))) || (await isFile(path.join(dir, 'output_script.txt'))) || (await listNames(dir)).some((file) => /^h[ms]r_[^/]+\.txt$/i.test(file))
        if (has) categories.add(/^[A-Za-z]+/.exec(name)?.[0] || '其他')
      }
      return autoNodes([...[...categories].sort(sortName).map((category, i) => [`cat${i + 1}`, `c/${category}`]), ...entry.nodes])
    },
    count: async () => { logs.push(`场景（有 script.txt / output_script.txt / hmr_·hsr_<id>.txt）${withScript} 个`); return withScript },
  })
}

// ---- tenkeiprdx（Unity 剧情查看器素材）：列表（活动 / 附加 / 角色 / 全部剧情）由适配器每次从数据文件现读
async function detectTenkeiprdx(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!(await markersOk(media, entry, base, declared))) return null
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  logs.push(`tenkeiprdx 素材根：${base || '.'}${base ? '（目录里多了一层）' : ''}`)
  await warnMissing(media, entry, base, logs)
  const cover = await coverFromRules(media, entry, base)
  return makeFound(scope, entry, loc, config, { cover })
}

// ---- misttrain（MistTrainGirls X，Unity 剧情查看器：UScenes/<id>/<id>.json、UScenes/Stills/<底号>/<id>.json）
async function detectMisttrain(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!(await markersOk(media, entry, base, declared))) return null
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  logs.push(`misttrain 数据根：${base || '.'}${base ? '（目录里多了一层）' : ''}`)
  await warnMissing(media, entry, base, logs)
  return makeFound(scope, entry, loc, config)
}

// ---- minashigo（Ren'Py，MinashigoViewer：game/scripts/scene_*.rpy）：没声明时靠 script.rpy 开头的 DynamicCharacter("name") 认（monmusu 没有 game/scripts，也没有它）
async function detectMinashigo(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  let marker = false
  try { marker = /DynamicCharacter\s*\(\s*["']name["']/.test((await readFile(path.join(media, ...splitRel(join(base, 'game/script.rpy'))))).subarray(0, 16384).toString('utf8')) } catch { /* 没有 script.rpy */ }
  if (!declared && !marker) return null
  if (!(await markersOk(media, entry, base, declared))) return null
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  logs.push(`minashigo 游戏根：${join(base, 'game') || '.'}；脚本 ${config.scriptRoots[0]?.dir || ''}${marker ? '' : '（没有认出 script.rpy 里的 DynamicCharacter("name")）'}`)
  for (const line of entry.notes) logs.push(line)
  return makeFound(scope, entry, loc, config)
}

// ---- ミナシゴノシゴトR：剧情脚本就是 UViewer 的 CSV 格式，用 uviewer-csv 适配器；资源根 = data
async function detectMinashigoR(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!(await markersOk(media, entry, base, declared))) return null
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  logs.push(`ミナシゴノシゴトR 数据根：${base || '.'}${base ? '（目录里多了一层）' : ''}；剧情 ${config.scriptRoots[0]?.dir || ''}（uviewer-csv 格式，资源相对 ${base || '.'}）`)
  for (const line of entry.notes) logs.push(line)
  return makeFound(scope, entry, loc, config)
}

// ---- 魔法学园的少女们（ArtWhirl）：game/episode_scripts/<组>/*.json（主线 / 角色剧情）和 game/hscripts/<组>/*.json（H 场景）
async function detectArtwhirl(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!(await markersOk(media, entry, base, declared))) return null
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  const hasStands = await existsAt(media, base, 'images/stands', 'dir')
  const hasAudio = await existsAt(media, base, 'audio', 'dir')
  logs.push(`魔法学园 游戏根：${base || '.'}；脚本根：${config.scriptRoots.map((r) => r.dir).join('、')}；立绘目录${hasStands ? '有' : '没有'}，音频目录${hasAudio ? '有' : '没有'}`)
  for (const line of entry.notes) logs.push(line)
  return makeFound(scope, entry, loc, config)
}

// ---- Twinkle Star Knights X（Unity + Utage）：<数据根>/Adventure/<剧情文件夹>/*.book.json + Adventure/Master.chapter.json
async function detectTsk(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!(await markersOk(media, entry, base, declared))) return null
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  logs.push(`TSK 数据根：${base || '.'}${base ? '（目录里多了一层）' : ''}`)
  await warnMissing(media, entry, base, logs)
  const cover = await coverFromRules(media, entry, base)
  if (!cover) logs.push('没找到 Adventure/BackGrounds/*：没有封面')
  const adventure = (name = '') => path.join(media, ...splitRel(join(base, 'Adventure', name)))
  return makeFound(scope, entry, loc, config, {
    cover,
    // 适配器的列表：每个含 *.book.json 的剧情文件夹一个节点 + 全部剧情
    nodes: async () => {
      const categories = []
      for (const name of await listNames(adventure())) {
        if (!(await isDir(adventure(name)))) continue
        if ((await listNames(adventure(name))).some((file) => /\.book\.json$/i.test(file))) categories.push(name)
      }
      return autoNodes([...categories.map((name, i) => [`cat${i + 1}`, `c/${name}`]), ...entry.nodes])
    },
  })
}

// ---- Grenze（GrenzeViewer）：<根>/TextAsset/easy_dialog-N.xml（每个文件几百个场景，next_id 串成链），资源在 <根>/assets/resources/patchres；场景列表由适配器从 XML 里现读
async function detectGrenze(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!(await markersOk(media, entry, base, declared))) return null
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  const hasResources = await existsAt(media, base, 'assets/resources/patchres', 'dir')
  const dialogs = (await listNames(path.join(media, ...splitRel(config.scriptRoots[0]?.dir || join(base, 'TextAsset'))))).filter((name) => /^easy_dialog-\d+\.xml$/i.test(name))
  logs.push(`Grenze 游戏根：${base || '.'}；对话 XML ${dialogs.length} 个；资源目录${hasResources ? '有' : '没有（背景 / 声音 / 立绘都会缺）'}`)
  for (const line of entry.notes) logs.push(line)
  const cover = await coverFromRules(media, entry, base)
  return makeFound(scope, entry, loc, config, {
    cover,
    count: async () => { logs.push(`对话 XML ${dialogs.length} 个${dialogs.length ? '' : '——结构可能不对'}`); return dialogs.length },
  })
}

// ---- ぼくらの放課後戦争（bokusen）：<根>/json/<脚本名>.json（KAG / Tyrano 编译表），资源在 <根>/resource/<脚本名>/images|sounds
const BOKUSEN_HEAD = /"data"\s*:\s*\{[\s\S]*?"code"\s*:\s*\{\s*"(?:images|sounds|articles|characters|tags|parameters|commands)"\s*:/   // 与 adapters/bokusen-json.mjs 的 HEAD 一致
async function detectBokusen(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  const jsonRel = join(base, 'json')
  if (!declared) {
    // 没声明：要求 json/ 里有脚本头 8KB 内出现 "data":{…"code":{"images|…"（真实文件 {"error":…,"data":{"user":…,"code":…}}，老的紧凑写法也认；只读开头 8KB，最多看 20 个、认到一个即止），并且同级有 resource/
    let hits = 0
    for (const name of (await listNames(path.join(media, ...splitRel(jsonRel)))).filter((n) => n.toLowerCase().endsWith('.json')).slice(0, 20)) {   // 真实目录里有空文件，多看几个，认到一个就够
      if (hits) break
      try {
        const head = (await readFile(path.join(media, ...splitRel(join(jsonRel, name))))).subarray(0, 8192).toString('utf8').replace(/^\uFEFF/, '')
        if (BOKUSEN_HEAD.test(head)) hits++   // 同 bokusen-json.sniff：真实文件的 code 在 data.user 之后
      } catch { /* 读不了就当不是 */ }
    }
    if (!hits || !(await markersOk(media, entry, base, declared))) return null
  }
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  const hasResource = await existsAt(media, base, 'resource', 'dir')
  logs.push(`bokusen 游戏根：${base || '.'}；脚本根：${jsonRel}；资源根：${join(base, 'resource')}${hasResource ? '' : '（目录不存在：图片 / 声音会缺，台词照常）'}`)
  for (const line of entry.notes) logs.push(line)
  return makeFound(scope, entry, loc, config)
}

// ---- WillPlus AdvHD 家族：见 LAYOUTS.advhd。id：声明了 game.id 就用它（advhd::<游戏>），没声明 = advhd::<目录名的小写字母数字>；arc 的展开由引擎做，这里只写配置（路径相对根）
async function detectAdvhd(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.gameId || scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!declared && !(await markersOk(media, entry, base, declared))) return null
  announce(logs, scope.gameId || scope.id, loc)
  const config = await buildConfig(media, entry, base)
  // 路径类设置相对根：容器目录 / 扫描目录跟着根走（根不是条目目录本身时）
  if (config.containers) config.containers = { ...config.containers, dir: join(base, config.containers.dir || 'arc'), scan: (config.containers.scan || ['.']).map((rel) => join(base, rel === '.' ? '' : rel) || '.') }
  // 游戏目录里的 movie（PlayMovie 的 .DAT 不在 arc 里）：有就加进资源根，并让适配器把它也索引进来
  const movie = (await expand(media, base, '/^movie$/i', 'dir'))[0]
  if (movie) {
    config.resourceRoots = [...(config.resourceRoots || []), movie.rel]
    config.adapterOptions = { ...(config.adapterOptions || {}), 'advhd::ws2': { ...(config.adapterOptions?.['advhd::ws2'] || {}), extraDirs: [movie.rel] } }
  }
  const found = makeFound(scope, entry, loc, config, { cover: await coverFromRules(media, entry, base) })
  const slug = path.basename(path.resolve(media)).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30)
  found.id = scope.gameId || `advhd::${slug || 'game'}`
  found.kind = entry.kind || 'advhd'
  const arcs = (await listNames(path.join(media, ...splitRel(base)))).filter((n) => /\.arc$/i.test(n))
  logs.push(`AdvHD 游戏根：${base || '.'}；容器 ${arcs.length} 个（${arcs.slice(0, 8).join(' / ')}${arcs.length > 8 ? ' …' : ''}）；game.id：${found.id}`)
  for (const line of entry.notes) logs.push(line)
  return found
}

// ---- BGI / Ethornell 家族：见 LAYOUTS.bgi。id：声明了 game.id 就用它（bgi::<游戏>），没声明 = bgi::<目录名的小写字母数字>；arc 的展开由引擎做，这里只写配置（路径相对根）
async function detectBgi(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.gameId || scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!declared && !(await markersOk(media, entry, base, declared))) return null
  announce(logs, scope.gameId || scope.id, loc)
  const config = await buildConfig(media, entry, base)
  if (config.containers) config.containers = { ...config.containers, dir: join(base, config.containers.dir || 'arc'), scan: (config.containers.scan || ['.']).map((rel) => join(base, rel === '.' ? '' : rel) || '.') }
  // Native label-dispatched scripts are recognized from the archive layout and BSE signature.
  // Ordinary BGI profiles keep the existing script exclusions and rendering path.
  const nativeArchive = path.join(media, ...splitRel(join(base, 'data01100.arc')))
  let native = false, handle
  try {
    handle = await open(nativeArchive, 'r')
    const header = Buffer.alloc(16); await handle.read(header,0,16,0)
    const count = header.readUInt32LE(12)
    if(header.toString('ascii',0,12)==='BURIKO ARC20' && count>0 && count<=8192){
      const table=Buffer.alloc(count*128); const r=await handle.read(table,0,table.length,16)
      if(r.bytesRead===table.length)for(let i=0;i<count;i++){
        const row=table.subarray(i*128,(i+1)*128),name=row.subarray(0,96).toString('ascii').split('\0')[0]
        if(!/^(?:ev\d|ep)/i.test(name))continue
        const h=Buffer.alloc(16);await handle.read(h,0,h.length,16+table.length+row.readUInt32LE(96))
        native=h.toString('ascii',0,7)==='BSE 1.1' && h.readUInt16LE(8)===0x101
        break
      }
    }
  }catch{}finally{await handle?.close()}
  if(native){
    config.containers.scriptDecoder='bgi-native'
    config.containers.scan=[base||'.']
    config.containers.rules=[]
    config.adapterOptions['bgi::bs'].nativeDir=config.containers.dir
    config.adapterOptions['bgi::bs'].nativeCharacters={chisato:'千里',isara:'衣更',mifuyu:'美冬',satsuki:'皐月',michiru:'未散',cs:'千里',is:'衣更',mf:'美冬',st:'皐月',mc:'未散',asu:'明日香',mis:'みさき',mas:'真白',rik:'莉佳'}
    config.views=[];config.groups=[]
    config.sceneMarkers=[{label:'CG 切换',kind:'cmd',op:'stand',match:'(?:vcg|kcev|akcg|ae[0-9])',pick:'each',max:8},{label:'CG 切换',kind:'cmd',op:'bg',match:'(?:vcg|kcev|akcg|ae[0-9])',pick:'each',max:4}]
    logs.push('识别 BSE 1.1 + data01 原生标签布局：完整剧本/指定标签回想、虚拟 CG 与组合立绘；使用 bgi::bs 原生分支，旧 BGI 路径不变')
  }
  const found = makeFound(scope, entry, loc, config, { cover: await coverFromRules(media, entry, base) })
  const slug = path.basename(path.resolve(media)).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30)
  found.id = scope.gameId || `bgi::${slug || 'game'}`
  found.kind = entry.kind || 'bgi'
  const arcs = (await listNames(path.join(media, ...splitRel(join(base, 'Archive'))))).filter((n) => /\.arc$/i.test(n))
  logs.push(`BGI 游戏根：${base || '.'}；Archive 里 ${arcs.length} 个容器；game.id：${found.id}`)
  for (const line of entry.notes) logs.push(line)
  return found
}

// ---- Artemis 家族：见 LAYOUTS.artemis。id：声明了 game.id 就用它（artemis::<游戏>），没声明 = artemis::<目录名的小写字母数字>；pf8 的展开由引擎做，这里只写配置（路径相对根）。没声明时要求 .pfs 的魔数是 pf8
// Structural opt-in for native PNG/table Artemis games. No publisher/game IDs.
// Reads bounded declarative evidence, never executes a Lua script or game binary.
async function artemisNativeProfile(media, base, archives) {
  if (archives.length > 32) return null
  const entries = new Map()
  let psb = false
  for (const archive of archives) {
    const file = path.join(media, ...splitRel(join(base, archive))), handle = await open(file, 'r')
    try {
      const h = Buffer.alloc(11), st = await handle.stat()
      if ((await handle.read(h, 0, 11, 0)).bytesRead !== 11 || h.toString('ascii', 0, 3) !== 'pf8') return null
      const n = h.readUInt32LE(3), count = h.readUInt32LE(7)
      if (n < 4 || n > 4 * 1024 * 1024 || n + 7 > st.size || count > 200000 || count * 16 > n) return null
      const b = Buffer.alloc(n)
      if ((await handle.read(b, 0, n, 7)).bytesRead !== n) return null
      const key = createHash('sha1').update(b).digest()
      let p = 4
      for (let i = 0; i < count; i++) {
        if (p + 4 > n) return null
        const len = b.readUInt32LE(p)
        if (!len || len > 1024 || p + len + 16 > n) return null
        const name = b.toString('utf8', p + 4, p + 4 + len).replace(/\\+/g, '/')
        const offset = b.readUInt32LE(p + 8 + len), size = b.readUInt32LE(p + 12 + len)
        p += len + 16
        if (offset + size > st.size) return null
        if (/^image\/fg\/.*\.psb$/i.test(name)) psb = true
        entries.set(name, { file, offset, size, key })
      }
    } finally { await handle.close() }
  }
  if (psb || ![...entries.keys()].some(n => /^image\/fg\/(?!_blog\/).*\.png$/i.test(n))) return null
  const table = entries.get('system/table/list_windows.tbl'), ast = [...entries].find(([n]) => /^script\/.*\.ast$/i.test(n))?.[1]
  if (!table || table.size > 2 * 1024 * 1024 || !ast) return null
  async function text(entry, limit) {
    const h = await open(entry.file, 'r')
    try {
      const b = Buffer.alloc(Math.min(entry.size, limit))
      if ((await h.read(b, 0, b.length, entry.offset)).bytesRead !== b.length) throw Error('Artemis native evidence truncated')
      for (let i = 0; i < b.length; i++) b[i] ^= entry.key[i % 20]
      return b.toString('utf8').replace(/^\uFEFF/, '')
    } finally { await h.close() }
  }
  const cfg = await text(table, table.size), head = await text(ast, 1024)
  const scale = /\bgame_scale\s*=\s*\{\s*(\d+)\s*,\s*(\d+)\s*,?\s*\}/.exec(cfg)
  if (!/\bcsv\s*=\s*\{/.test(cfg) || !/\bextra_scene\s*=\s*\{/.test(cfg) || !scale) return null
  const stage = scale.slice(1).map(Number)
  if (!stage.every(n => n > 0 && n <= 16384)) return null
  const profile = /^\s*astver\s*=/.test(head) ? 'native-table-v1' : /^\s*ast\s*=\s*\{/.test(head) ? 'sequential-table-v1' : ''
  return profile ? { profile, stage, variables: [...entries.keys()].some(n => /_r18\.ast$/i.test(n)) ? { 's.r18': 1 } : {} } : null
}

async function detectArtemis(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.gameId || scope.id)
  if (!loc) return null
  const { entry, base } = loc
  const pfs = (await listNames(path.join(media, ...splitRel(base)))).filter((n) => /\.pfs(\.\d+)?$/i.test(n)).sort()
  let magic = ''
  if (pfs.length) {
    try { const h = await open(path.join(media, ...splitRel(join(base, pfs[0]))), 'r'); try { const b = Buffer.alloc(3); await h.read(b, 0, 3, 0); magic = b.toString('latin1') } finally { await h.close() } } catch { /* 读不了 = 不是 */ }
  }
  if (magic !== 'pf8' && !(declared && magic === 'pf6')) { if (declared) logs.push(`Artemis：${pfs[0] || '.pfs'} 的魔数不是 pf8（${JSON.stringify(magic)}），这个版本只支持 pf8`); return null }
  announce(logs, scope.gameId || scope.id, loc)
  const config = await buildConfig(media, entry, base)
  try {
    const native = await artemisNativeProfile(media, base, pfs)
    if (native) {
      config.compatibility = { ...config.compatibility, artemis: native.profile }
      config.adapterOptions['artemis::ast'].stage = native.stage
      config.adapterOptions['artemis::ast'].variables = native.variables
      logs.push(`原生 PNG / 回想表布局：${native.profile}；舞台 ${native.stage.join('×')}；原生回想、BGM 映射、分卷覆盖去重；未执行游戏 Lua`)
    }
  } catch (error) { logs.push('Artemis 原生表探测失败：' + error.message) }
  const markers = pfs.map(name => entry.sceneMarkersByArchive?.[name.toLowerCase()]).find(Array.isArray)
  if (markers && config.sceneMarkers === undefined) {
    config.sceneMarkers = structuredClone(markers)
    logs.push('列表卡片跳转点：CG 开始 / 视频开始 / BGM 停止 / BGM 切换（按 yugamase.pfs 匹配）')
  }
  if (config.containers) config.containers = { ...config.containers, dir: join(base, config.containers.dir || 'arc'), scan: (config.containers.scan || ['.']).map((rel) => join(base, rel === '.' ? '' : rel) || '.') }
  const found = makeFound(scope, entry, loc, config, { cover: await coverFromRules(media, entry, base) })
  const slug = path.basename(path.resolve(media)).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30)
  found.id = scope.gameId || `artemis::${slug || 'game'}`
  found.kind = entry.kind || 'artemis'
  logs.push(`Artemis 游戏根：${base || '.'}；pf8 档案 ${pfs.length} 个（${pfs.slice(0, 4).join(' / ')}）；game.id：${found.id}`)
  return found
}

// ---- 自有 arc 家族：见 LAYOUTS.arcfam。id：声明了 game.id 就用它（arcfam::<游戏>），没声明 = arcfam::<目录名的小写字母数字>；没声明时要求 script.arc 的条目表对得上（头大小 = 条目表长度、名字解出来是可打印字符）
async function arcfamTableOk(file) {
  let handle
  try {
    handle = await open(file, 'r')
    const { size } = await handle.stat()
    const head = Buffer.alloc(4)
    await handle.read(head, 0, 4, 0)
    const hs = head.readUInt32LE(0)
    if (hs < 4 || hs > 64 * 1024 * 1024 || 4 + hs > size) return false
    const table = Buffer.alloc(hs)
    await handle.read(table, 0, hs, 4)
    let p = 0
    let good = 0
    let total = 0
    while (p < table.length) {
      const n = table[p]
      if (n === 0 || p + 1 + n + 12 > table.length) return false
      let name = ''
      for (let i = 0; i < n; i++) name += String.fromCharCode((table[p + 1 + i] + n - i) & 0xff)
      if (/^[\x20-\x7e]+$/.test(name)) good++
      total++
      p += 1 + n + 12
    }
    return total > 0 && good >= total * 0.8
  } catch { return false } finally { await handle?.close().catch(() => {}) }
}
async function detectCrowdNative(scope){
 const found=await detectClassicNative(scope);if(!found)return null
 const base=found.config.containers?.scan?.[0]||'.',dir=path.join(scope.media,...splitRel(base==='.'?'':base))
 let names=[];try{names=await readdir(dir)}catch{}
 const sce=names.find(n=>/_sce\.dat$/i.test(n))
 if(!sce)throw new Error('CROWD 布局失败：游戏根下没有 *_sce.dat；未写入配置或版本标签，原配置保留')
 const exes=[],programProblems=[]
 for(const n of names.filter(n=>/\.exe$/i.test(n)).sort((a,b)=>(a.toLowerCase().startsWith(sce.toLowerCase().replace(/_sce\.dat$/,''))?-1:1)-(b.toLowerCase().startsWith(sce.toLowerCase().replace(/_sce\.dat$/,''))?-1:1))){
  try{exes.push({name:n,data:await readCrowdProgram(path.join(dir,n))})}catch(e){programProblems.push(n+': '+e.message)}
 }
 const t0=Date.now()
 try{
  const op=await crowdLayoutOpcodes(await readFile(path.join(dir,sce)),exes)
  found.config.adapterOptions['crowd::sce']={...(found.config.adapterOptions['crowd::sce']||{}),opcodes:op}
  scope.logs.push(op.source==='exe'?`CROWD 操作码表：从 ${op.exe} 读取（${Object.keys(op.table).length} 个命令；Stack ${op.stackLayout||'classic'}）`:`CROWD 操作码表：按已验证版本 ${op.profile} 匹配，修正 ${JSON.stringify(op.repairs)}（字节码结构、跳转、字符串引用已校验；${Date.now()-t0}ms）`)
 }catch(e){
  throw new Error('CROWD 布局失败：尚未生成可用的剧本配置；未写入配置或版本标签，原配置保留。原因：'+e.message+(programProblems.length?'；读取程序：'+programProblems.slice(0,6).join(' / '):''),{cause:e})
 }
 return found
}
export async function readCrowdProgram(file) {
 const size=(await stat(file)).size
 if(size<=16*1024*1024)return readFile(file)
 if(size>192*1024*1024)throw new Error('CROWD program exceeds192MiB')
 const handle=await open(file,'r')
 try{
  const header=Buffer.alloc(Math.min(size,65536));const got=await handle.read(header,0,header.length,0)
  if(got.bytesRead!==header.length||header.toString('latin1',0,2)!=='MZ')throw new Error('CROWD program header invalid')
  const pe=header.readUInt32LE(60)
  if(pe+24>header.length||header.toString('latin1',pe,pe+4)!=='PE\0\0')throw new Error('CROWD PE header invalid')
  const count=header.readUInt16LE(pe+6),opt=header.readUInt16LE(pe+20),end=pe+24+opt+count*40
  if(count>32||end>header.length)throw new Error('CROWD PE sections out of bounds')
  const parts=[];let length=end
  for(let i=0;i<count;i++){
   const p=pe+24+opt+i*40,name=header.toString('latin1',p,p+8).split('\0',1)[0].trimEnd(),bytes=header.readUInt32LE(p+16),offset=header.readUInt32LE(p+20),flags=header.readUInt32LE(p+36)
   if((!['.text','.rdata','.data'].includes(name)&&!(flags&0x20000000))||!bytes)continue
   if(bytes>8*1024*1024||offset+bytes>size||offset+bytes>16*1024*1024)throw new Error('CROWD PE code section exceeds bounds')
   parts.push({bytes,offset});length=Math.max(length,offset+bytes)
  }
  const out=Buffer.alloc(length);header.copy(out,0,0,end)
  for(const{bytes,offset}of parts){if((await handle.read(out,offset,bytes,offset)).bytesRead!==bytes)throw new Error('CROWD PE source truncated')}
  return out
 }finally{await handle.close()}
}
async function detectCielNative(scope){
 const found=await detectClassicNative(scope);if(!found)return null
 for(const rule of found.entry.sharedRules||[]){if(new RegExp(rule.path,'i').test(scope.media.replaceAll('\\','/'))){found.config.adapterOptions['ciel::txt'].sharedResources=structuredClone(rule.sources);scope.logs.push('按本G路径规则配置Ciel合集共享资源；两个剧本命名空间独立')}}
 return found
}
async function detectClassicNative(scope){
 const loc=await locateGame(scope,scope.gameId||scope.id);if(!loc)return null
 const config=await buildConfig(scope.media,loc.entry,loc.base);config.containers.dir=join(loc.base,'arc');config.containers.scan=[loc.base||'.'];const found=makeFound(scope,loc.entry,loc,config,{cover:await coverFromRules(scope.media,loc.entry,loc.base)});found.id=scope.gameId||loc.entry.family+path.basename(scope.media).toLowerCase().replace(/[^a-z0-9]/g,'');for(const note of loc.entry.notes)scope.logs.push(note);return found
}
async function detectNativeVn(scope){
 const loc=await locateGame(scope,scope.gameId||scope.id);if(!loc)return null
 const family=loc.entry.kind,format={nekosdk:'nekopack',nekopack:'nekopack1',yuris:'ypf',bishop:'bishop'}[family],pattern=family==='nekosdk'?/\.pak$/i:family==='nekopack'?/^(?!unins).*\.dat$/i:family==='yuris'?/\.ypf$/i:/^bsxx\.dat$/i
 let source='',scan='';for(const sub of['.','pac','Pac','data']){const names=await listNames(path.join(scope.media,...splitRel(join(loc.base,sub==='.'?'':sub))));for(const name of names.filter(n=>pattern.test(n))){const f=await open(path.join(scope.media,...splitRel(join(loc.base,sub==='.'?'':sub,name))),'r').catch(()=>null);if(!f)continue;try{const b=Buffer.alloc(16);await f.read(b,0,16,0);const signature=b.toString('ascii');if(family==='nekosdk'?signature.startsWith('NEKOPACK4A'):family==='nekopack'?(signature.startsWith('NEKOPACK')&&!signature.startsWith('NEKOPACK4A')):family==='yuris'?signature.startsWith('YPF\0'):/^BSXScript\s*3\.[0-3]/.test(signature)){source=name;scan=sub;break}}finally{await f.close()}}if(source)break}
 if(!source)return null
 const config=await buildConfig(scope.media,loc.entry,loc.base);config.containers.dir=join(loc.base,'arc');config.containers.scan=[join(loc.base,scan==='.'?'':scan)||'.'];const found=makeFound(scope,loc.entry,loc,config,{cover:await coverFromRules(scope.media,loc.entry,loc.base)});found.id=scope.gameId||family+'::'+path.basename(scope.media).toLowerCase().replace(/[^a-z0-9]/g,'');
 if(family==='yuris'){
  const dir=path.join(scope.media,...splitRel(join(loc.base,scan==='.'?'':scan))),names=await listNames(dir),external=names.find(n=>/^sc\.ypf$/i.test(n));if(external){const h=await open(path.join(dir,external),'r');try{const b=Buffer.alloc(16);await h.read(b,0,b.length,0);if(b.toString('ascii',0,4)==='YPF\0'&&b.readUInt32LE(4)===500){config.adapterOptions['yuris::ystb'].runtime='eris-text';scope.logs.push('识别 YPF500 外部 scenario TXT 布局：语言目录分派、原生 ERIS 图声与独立剧情入口')}}finally{await h.close()}}
 }
 scope.logs.push(family+' 原始容器：'+source);for(const note of loc.entry.notes)scope.logs.push(note);return found
}
async function detectSakana(scope){
 const loc=await locateGame(scope,scope.gameId||scope.id);if(!loc)return null
 const dir=path.join(scope.media,...splitRel(join(loc.base,'pkg'))),names=await listNames(dir),name=names.find(x=>/\.sx$/i.test(x));if(!name)return null
 const f=await open(path.join(dir,name),'r');let valid=false;try{const b=Buffer.alloc(8);await f.read(b,0,8,0);valid=b.toString()==='SSXXDEFL'}finally{await f.close()}if(!valid)return null
 const config=await buildConfig(scope.media,loc.entry,loc.base);config.containers.scan=[join(loc.base,'pkg')];config.containers.dir=join(loc.base,'arc');const found=makeFound(scope,loc.entry,loc,config);found.id=scope.gameId||'sakana::'+path.basename(scope.media).toLowerCase().replace(/[^a-z0-9]/g,'');for(const line of loc.entry.notes)scope.logs.push(line);return found
}
async function countEdoStories(file){
 const f=await open(file,'r');try{const{size}=await f.stat();if(size<35)throw Error('Edoire archive truncated');const tail=Buffer.alloc(8);await f.read(tail,0,8,size-8);const at=Number(tail.readBigUInt64LE()),n=size-8-at;if(!Number.isSafeInteger(at)||at<23||n<4||n>16*1024*1024)throw Error('Edoire story index invalid');const b=Buffer.alloc(n);if((await f.read(b,0,n,at)).bytesRead!==n)throw Error('Edoire story index truncated');const count=b.readUInt32LE();if(count>200000)throw Error('Edoire story index count limit');let p=4,total=0
 const string=()=>{let len=0,mul=1;for(let j=0;j<5;j++){if(p>=b.length)throw Error('Edoire story name truncated');const v=b[p++];len+=(v&127)*mul;if(!(v&128)){if(len>4096||p+len>b.length)throw Error('Edoire story name invalid');const text=b.toString('utf8',p,p+len);p+=len;return text}mul*=128}throw Error('Edoire story name invalid')}
 for(let i=0;i<count;i++){const leaf=string();if(p+17>b.length)throw Error('Edoire story row truncated');p+=17;const dir=string().replace(/^\//,'');if(/^src\/game(?:\/|$)/i.test(dir)&&/\.txt$/i.test(leaf)&&!/^!?99_test/i.test(leaf))total++}if(p!==b.length)throw Error('Edoire story index trailing bytes');return total
 }finally{await f.close()}
}
async function detectEdo(scope){
 const loc=await locateGame(scope,scope.gameId||scope.id);if(!loc)return null
 const archivePath=path.join(scope.media,...splitRel(join(loc.base,loc.entry.archiveName||'base_div0_archive.arc')));const f=await open(archivePath,'r').catch(()=>null);if(!f)return null
 let valid=false;try{const b=Buffer.alloc(8);await f.read(b,0,8,0);valid=b.toString()==='@ARCH000'}finally{await f.close()}
 if(!valid)return null
 const config=await buildConfig(scope.media,loc.entry,loc.base)
 config.containers.scan=(config.containers.scan||['.']).map(rel=>join(loc.base,rel==='.'?'':rel)||'.');config.containers.dir=join(loc.base,'arc')
 const count=loc.entry.countNativeStories?async()=>countEdoStories(archivePath):undefined;const found=makeFound(scope,loc.entry,loc,config,{count});found.id=scope.gameId||(scope.id.includes('::')?scope.id:'')||'edo::'+(path.basename(scope.media).toLowerCase().replace(/[^a-z0-9]+/g,'').slice(0,40)||'game')
 for(const line of loc.entry.notes)scope.logs.push(line)
 return found
}
async function detectAge(scope) {
  const { media, logs } = scope, loc = await locateGame(scope, scope.gameId || scope.id)
  if (!loc) return null
  const { entry, base } = loc
  const file = path.join(media, ...splitRel(join(base, 'SYS4INI.BIN')))
  const handle = await open(file, 'r')
  try { const head = Buffer.alloc(4); await handle.read(head, 0, 4, 0); if (head.toString('ascii') !== 'S4IC') { logs.push('AGE：SYS4INI.BIN 不是 S4IC 索引'); return null } } finally { await handle.close() }
  const config = await buildConfig(media, entry, base)
  config.containers = { ...config.containers, dir: join(base, config.containers.dir || 'age'), scan: [base || '.'] }
  const found = makeFound(scope, entry, loc, config, { cover: await coverFromRules(media, entry, base) })
  found.id = scope.gameId || 'age::game'; found.kind = 'age'
  logs.push(`AGE 根：${base || '.'}；game.id：${found.id}`)
  for (const note of entry.notes) logs.push(note)
  return found
}

async function detectPac(scope){
 const loc=await locateGame(scope,scope.gameId||scope.id);if(!loc)return null
 const file=path.join(scope.media,...splitRel(join(loc.base,'Pac/Game.pac'))),handle=await open(file,'r').catch(()=>null)
 if(!handle)return null
 let valid=false;try{const b=Buffer.alloc(16);await handle.read(b,0,16,0);valid=b.subarray(0,4).equals(Buffer.from([0x82,0xcf,0x82,0xad]))&&Number(b.readBigUInt64LE(8))===16+b.readUInt32LE(4)*272}finally{await handle.close()}
 if(!valid)return null
 const config=await buildConfig(scope.media,loc.entry,loc.base)
 config.containers.scan=[join(loc.base,'Pac')];config.containers.dir=join(loc.base,'arc')
 const found=makeFound(scope,loc.entry,loc,config);found.id=scope.gameId||'pac::'+(path.basename(scope.media).toLowerCase().replace(/[^a-z0-9]+/g,'').slice(0,40)||'game')
 scope.logs.push('识别 PAC 索引及外置#MSG剧情；复用通用资源缓存/播放器/卡片，中途开始与特殊场景由原始CG指令生成')
 return found
}
async function detectSilky(scope){
 const loc=await locateGame(scope,scope.gameId||scope.id);if(!loc)return null
 const file=path.join(scope.media,...splitRel(join(loc.base,'script.arc')));if(!await arcfamTableOk(file))return null
 const f=await open(file,'r');let count=0;const names=[]
 try{const h=Buffer.alloc(4);await f.read(h,0,4,0);const size=h.readUInt32LE();if(size>64*1024*1024)return null;const table=Buffer.alloc(size);if((await f.read(table,0,size,4)).bytesRead!==size)return null;let p=0,mes=0;while(p<size){const n=table[p++];let name='';for(let i=0;i<n;i++)name+=String.fromCharCode((table[p+i]+n-i)&255);p+=n+12;names.push(name);if(/\.MES$/i.test(name))mes++;if(/^FK[0-9_].*\.MES$/i.test(name))count++}if(!mes)return null}finally{await f.close()}
 const config=await buildConfig(scope.media,loc.entry,loc.base);config.containers.dir=join(loc.base,'arc');config.containers.scan=[loc.base||'.']
 const chapter=names.some(n=>/^CHAPTER_.*\.MES$/i.test(n)),modern=chapter||names.some(n=>/^A01\.MES$/i.test(n));let exploreLike=false
 if(modern){
  count=names.filter(n=>(chapter?/^CHAPTER_.*\.MES$/i:/^(?:A[0-9]|H[0-9]).*\.MES$/i).test(n)).length
  Object.assign(config.adapterOptions['silky::mes'],{profile:chapter?'azurite-modern':'azurite-emote',emoteComposite:chapter?'native':'legacy-stencil',storyPattern:chapter?'^CHAPTER_':'^(?:A[0-9]|H[0-9])',specialPattern:chapter?'_H$':'^H[0-9]+$',entryFrom:{},cgMatch:'(?:^|/)(?:HG|EV_)'})
  config.containers.rules=[{match:'^(?:script|layer|data|voice|music|effect|movie)\\.arc$',kinds:['script','res']}]
  config.containers.emote={...config.containers.emote,enabled:!chapter,driver:'emotedriver.dll'}
  config.views=[];config.groups=[];config.sceneMarkers=[{label:'CG 切换',kind:'cmd',op:'bg',match:'(?:HG|EV_)',pick:'each',max:8},{label:'CG 切换',kind:'cmd',op:'overlay',match:'(?:HG|EV_)',pick:'each',max:8}]
  scope.logs.push('识别原生 Azurite MES 布局：按剧本章节/回想分组；图声、模型和视频按需读取')
  // compatibility.silky = azurite-explore-v1（遺作 re 类探索型）：这里只记结构，覆盖项合并后才决定（见 generateTags「覆盖」之后的 compatibility 段）
  exploreLike=!chapter&&names.some(n=>/^FLOOR[0-9]+\.MES$/i.test(n))&&names.some(n=>/^EX_[0-9]+-[0-9]+\.MES$/i.test(n))
 }
 const found=makeFound(scope,loc.entry,loc,config,{count:async()=>count,cover:await coverFromRules(scope.media,loc.entry,loc.base)});found.id=scope.gameId||(modern?'silky::game':'silky::fuyukuru');if(exploreLike)found.silkyExplore={useStoryCount:()=>{count=names.filter(n=>/^(?:OPENIN|A[0-9]|ENDING)[^.]*\.MES$/i.test(n)).length}};if(!modern)for(const note of loc.entry.notes)scope.logs.push(note);return found
}

async function detectArcfam(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.gameId || scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!declared && !(await markersOk(media, entry, base, declared))) return null
  const scriptArc = path.join(media, ...splitRel(join(base, 'script.arc')))
  if (!(await arcfamTableOk(scriptArc))) { if (declared) logs.push('自有 arc：script.arc 的条目表对不上（头大小 / 名字），不是已知的自有 arc'); return null }
  announce(logs, scope.gameId || scope.id, loc)
  const config = await buildConfig(media, entry, base)
  const systemInfo=await readFile(path.join(media,...splitRel(join(base,'systeminfo.json'))),'utf8').then(JSON.parse).catch(()=>null)
  const size=systemInfo?.Screen?.Size
  if(Number.isInteger(size?.width)&&Number.isInteger(size?.height)&&size.width>=320&&size.height>=240&&size.width<=8192&&size.height<=8192)config.adapterOptions['arcfam::scre'].stage=[size.width,size.height]
  const systemProfile=entry.systemProfiles?.[systemInfo?.System?.UniqueGameID]
  if(systemProfile)for(const field of ['sceneMarkers','views'])if(systemProfile[field])config[field]=structuredClone(systemProfile[field])
  if (config.containers) config.containers = { ...config.containers, dir: join(base, config.containers.dir || 'arc'), scan: (config.containers.scan || ['.']).map((rel) => join(base, rel === '.' ? '' : rel) || '.') }
  const found = makeFound(scope, entry, loc, config, { cover: await coverFromRules(media, entry, base) })
  const slug = path.basename(path.resolve(media)).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30)
  found.id = scope.gameId || (systemProfile?.id || `arcfam::${slug || 'game'}`)
  found.kind = entry.kind || 'arcfam'
  const arcs = (await listNames(path.join(media, ...splitRel(base)))).filter((n) => /\.arc$/i.test(n))
  logs.push(`自有 arc 游戏根：${base || '.'}；${arcs.length} 个 arc（${arcs.slice(0, 6).join(' / ')}）；game.id：${found.id}`)
  for (const line of entry.notes) logs.push(line)
  return found
}

// ---- KiriKiri Z（Hxv4）家族：见 LAYOUTS.krkr。id：声明了 game.id 就用它（krkr::<游戏>），没声明 = krkr::<目录名的小写字母数字>；没声明时要求 scn.xp3 是 Hxv4 加密的（XP3 索引里有 Hxv4 描述符）
async function xp3IsHxv4(file) {
  let handle
  try {
    handle = await open(file, 'r')
    const head = Buffer.alloc(19)
    await handle.read(head, 0, 19, 0)
    if (!head.subarray(0, 11).equals(Buffer.from([0x58, 0x50, 0x33, 0x0d, 0x0a, 0x20, 0x0a, 0x1a, 0x8b, 0x67, 0x01]))) return false
    let pointerPos = 11
    for (let block = 0; block < 8; block++) {
      const pb = Buffer.alloc(8)
      await handle.read(pb, 0, 8, pointerPos)
      const pointer = Number(pb.readBigUInt64LE(0))
      const flag = Buffer.alloc(1)
      await handle.read(flag, 0, 1, pointer)
      const method = flag[0] & 7
      let decoded
      let end
      if (method === 0) { const size = Buffer.alloc(8); await handle.read(size, 0, 8, pointer + 1); const n = Number(size.readBigUInt64LE(0)); if (n > 64 * 1024 * 1024) return false; decoded = Buffer.alloc(n); await handle.read(decoded, 0, n, pointer + 9); end = pointer + 9 + n }
      else if (method === 1) { const sizes = Buffer.alloc(16); await handle.read(sizes, 0, 16, pointer + 1); const stored = Number(sizes.readBigUInt64LE(0)); if (stored > 64 * 1024 * 1024) return false; const raw = Buffer.alloc(stored); await handle.read(raw, 0, stored, pointer + 17); decoded = (await import('node:zlib')).inflateSync(raw); end = pointer + 17 + stored }
      else return false
      if (decoded.includes(Buffer.from('Hxv4', 'latin1'))) return true
      if (!(flag[0] & 0x80)) return false
      pointerPos = end   // 0x80 = 后面还有一块：下一个指针紧跟在这块数据后面
    }
    return false
  } catch { return false } finally { await handle?.close().catch(() => {}) }
}
async function detectKrkr(scope) {
  const { media, declared, logs } = scope
  let loc = await locateGame(scope, scope.gameId || scope.id)
  // Declared KiriKiri Z without scn.xp3: when data.xp3 is Hxv4, the scenario archive is data.xp3 (the krkr::twiv
  // layout). Only for an explicit krkr:: id — undeclared auto-detection keeps its old scope.
  if (!loc && declared && String(scope.gameId || scope.id || '').startsWith('krkr::')) {
    const alt = await locateGame({ ...scope, declared: false }, 'krkr::twiv')
    if (alt && !(await xp3IsHxv4(path.join(media, ...splitRel(join(alt.base, 'scn.xp3'))))) && await xp3IsHxv4(path.join(media, ...splitRel(join(alt.base, 'data.xp3'))))) {
      loc = alt
      logs.push('KiriKiri Z：没有 scn.xp3，data.xp3 是 Hxv4 加密：剧本包改用 data.xp3（沿用 krkr::twiv 的布局规则）；需要这个游戏自己的 Hxv4 密钥包（gal-krkr-keys.json）')
    }
  }
  if (!loc) return null
  let repairedLegacy = false
  if(loc.entry.scriptArchive==='data.xp3' && await xp3IsHxv4(path.join(media,...splitRel(join(loc.base,'scn.xp3'))))){
    logs.push('发现原版 scn.xp3；撤回误命中的ツヴァイトリガー布局，恢复 KiriKiri 家族脚本规则')
    loc=await locateGame({...scope,gameId:undefined},'krkr');if(!loc)return null;repairedLegacy=true
  }
  const { entry, base } = loc
  if (!declared && !(await markersOk(media, entry, base, declared))) return null
  const scn = path.join(media, ...splitRel(join(base, entry.scriptArchive||'scn.xp3')))
  if (!(await xp3IsHxv4(scn))) { if (declared) logs.push('KiriKiri：scn.xp3 不是 Hxv4 加密的 xp3（没有 Hxv4 描述符），不是已知的 KiriKiri Z'); return null }
  announce(logs, scope.gameId || scope.id, loc)
  const config = await buildConfig(media, entry, base)
  if (config.containers) config.containers = { ...config.containers, dir: join(base, config.containers.dir || 'arc'), scan: (config.containers.scan || ['.']).map((rel) => join(base, rel === '.' ? '' : rel) || '.') }
  const found = makeFound(scope, entry, loc, config, { cover: await coverFromRules(media, entry, base) })
  const slug = path.basename(path.resolve(media)).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30)
  found.id = repairedLegacy ? `krkr::${slug || 'game'}` : scope.gameId || (declared&&scope.id.startsWith('krkr::')?scope.id:entry.scriptArchive==='data.xp3'?'krkr::twiv':`krkr::${slug || 'game'}`)
  found.kind = entry.kind || 'krkr'
  const xp3s = (await listNames(path.join(media, ...splitRel(base)))).filter((n) => /\.xp3$/i.test(n))
  logs.push(`KiriKiri Z 游戏根：${base || '.'}；${xp3s.length} 个 xp3（${xp3s.slice(0, 6).join(' / ')}）；game.id：${found.id}`)
  for (const line of entry.notes) logs.push(line)
  return found
}

// ---- Liar-soft codeX RScript：见 LAYOUTS.rscript。id：声明了 game.id 就用它（rscript::<游戏>），没声明 = rscript::<目录名的小写字母数字>；没声明时要求 scr.xfl 是 LB 档案
async function detectRscript(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.gameId || scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!declared && !(await markersOk(media, entry, base, declared))) return null
  const scr = path.join(media, ...splitRel(join(base, 'scr.xfl')))
  let isLb = false
  try { const h = await open(scr, 'r'); try { const head = Buffer.alloc(4); await h.read(head, 0, 4, 0); isLb = head[0] === 0x4c && head[1] === 0x42 && head[2] === 1 } finally { await h.close() } } catch { /* 读不了 = 不是 */ }
  if (!isLb) { if (declared) logs.push('RScript：scr.xfl 不是 LB 档案（开头不是 4C 42 01），不是已知的 Liar-soft codeX RScript'); return null }
  announce(logs, scope.gameId || scope.id, loc)
  const config = await buildConfig(media, entry, base)
  if (config.containers) config.containers = { ...config.containers, dir: join(base, config.containers.dir || 'arc'), scan: (config.containers.scan || ['.']).map((rel) => join(base, rel === '.' ? '' : rel) || '.') }
  const found = makeFound(scope, entry, loc, config, { cover: await coverFromRules(media, entry, base) })
  const slug = path.basename(path.resolve(media)).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30)
  found.id = scope.gameId || `rscript::${slug || 'game'}`
  found.kind = entry.kind || 'rscript'
  const xfls = (await listNames(path.join(media, ...splitRel(base)))).filter((n) => /\.xfl$/i.test(n))
  logs.push(`RScript 游戏根：${base || '.'}；${xfls.length} 个 xfl（${xfls.slice(0, 6).join(' / ')}）；game.id：${found.id}`)
  for (const line of entry.notes) logs.push(line)
  return found
}

// ---- Unity GameMaterial：见 LAYOUTS.unity。id：声明了 game.id 就用它（unity::<游戏>），没声明 = unity::<目录名的小写字母数字>；没声明时要求 data.dsm 是 base64 文本
async function detectUnity(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.gameId || scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!declared && !(await markersOk(media, entry, base, declared))) return null
  const dsm = path.join(media, ...splitRel(join(base, 'data.dsm')))
  let isB64 = false
  try { const h = await open(dsm, 'r'); try { const head = Buffer.alloc(256); const { bytesRead } = await h.read(head, 0, 256, 0); isB64 = bytesRead >= 64 && /^(?:\xEF\xBB\xBF)?[A-Za-z0-9+/=\r\n]+$/.test(head.subarray(0, bytesRead).toString('latin1')) } finally { await h.close() } } catch { /* 读不了 = 不是 */ }
  if (!isB64) { if (declared) logs.push('Unity GameMaterial：data.dsm 不是 base64 文本（应该是加密后再 base64 的脚本）'); return null }
  announce(logs, scope.gameId || scope.id, loc)
  const config = await buildConfig(media, entry, base)
  if (config.containers) config.containers = { ...config.containers, dir: join(base, config.containers.dir || 'arc'), scan: (config.containers.scan || ['.']).map((rel) => join(base, rel === '.' ? '' : rel) || '.') }
  const found = makeFound(scope, entry, loc, config, { cover: await coverFromRules(media, entry, base) })
  const gameDir = path.basename(path.dirname(path.resolve(media, ...splitRel(base)))) || path.basename(path.resolve(media))
  const slug = gameDir.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30)
  found.id = scope.gameId || `unity::${slug || 'game'}`
  found.kind = entry.kind || 'unity'
  logs.push(`Unity GameMaterial 根：${base || '.'}；game.id：${found.id}`)
  for (const line of entry.notes) logs.push(line)
  return found
}

// ---- MahotanArchive：见 LAYOUTS.mahotan。id：声明了 game.id 就用它（mahotan::<游戏>），没声明 = mahotan::<根目录名的小写字母数字>；没声明时要求 assets 里有 .mhp 且开头是 ZIP（PK）
async function detectMahotan(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.gameId || scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!declared && !(await markersOk(media, entry, base, declared))) return null
  const assetsDir = path.join(media, ...splitRel(join(base, 'assets')))
  const mhps = (await listNames(assetsDir)).filter((n) => /\.mhp$/i.test(n))
  let isZip = false
  if (mhps.length) { try { const h = await open(path.join(assetsDir, mhps[0]), 'r'); try { const head = Buffer.alloc(4); await h.read(head, 0, 4, 0); isZip = head[0] === 0x50 && head[1] === 0x4b } finally { await h.close() } } catch { /* 读不了 = 不是 */ } }
  if (!isZip) { if (declared) logs.push('MahotanArchive：assets 里没有 .mhp，或者开头不是 ZIP（PK）'); return null }
  announce(logs, scope.gameId || scope.id, loc)
  const config = await buildConfig(media, entry, base)
  if (config.containers) config.containers = { ...config.containers, dir: join(base, config.containers.dir || 'arc'), scan: (config.containers.scan || ['.']).map((rel) => join(base, rel === '.' ? '' : rel) || '.') }
  const found = makeFound(scope, entry, loc, config, { cover: await coverFromRules(media, entry, base) })
  const gameDir = path.basename(path.resolve(media, ...splitRel(base)))
  const slug = gameDir.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30)
  found.id = scope.gameId || `mahotan::${slug || 'game'}`
  found.kind = entry.kind || 'mahotan'
  logs.push(`MahotanArchive 根：${base || '.'}；${mhps.length} 个 .mhp（${mhps.slice(0, 6).join(' / ')}）；game.id：${found.id}`)
  for (const line of entry.notes) logs.push(line)
  return found
}

// ---- ArcRecord_D：见 LAYOUTS.arcrecord。id：声明了 game.id 就用它（arcrecord::<游戏>），没声明 = arcrecord::<最外层目录名的小写字母数字>；没声明时要求 Dialog.txt 首行是 ID@DramaID…
async function detectArcrecord(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.gameId || scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!declared && !(await markersOk(media, entry, base, declared))) return null
  const dialog = path.join(media, ...splitRel(join(base, 'Game/StaticData/Dialog.txt')))
  let ok = false
  try { const h = await open(dialog, 'r'); try { const head = Buffer.alloc(64); const { bytesRead } = await h.read(head, 0, 64, 0); ok = /^(?:\xEF\xBB\xBF)?ID@DramaID@/.test(head.subarray(0, bytesRead).toString('latin1')) } finally { await h.close() } } catch { /* 读不了 = 不是 */ }
  if (!ok) { if (declared) logs.push('ArcRecord_D：Game/StaticData/Dialog.txt 首行不是 ID@DramaID@…'); return null }
  announce(logs, scope.gameId || scope.id, loc)
  const config = await buildConfig(media, entry, base)
  if (config.containers) config.containers = { ...config.containers, dir: join(base, config.containers.dir || 'arc'), scan: (config.containers.scan || ['.']).map((rel) => join(base, rel === '.' ? '' : rel) || '.') }
  const found = makeFound(scope, entry, loc, config, { cover: await coverFromRules(media, entry, base) })
  const outer = splitRel(base)[0] || path.basename(path.resolve(media))
  const slug = outer.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30)
  found.id = scope.gameId || `arcrecord::${slug || 'game'}`
  found.kind = entry.kind || 'arcrecord'
  logs.push(`ArcRecord_D 根：${base || '.'}；game.id：${found.id}`)
  for (const line of entry.notes) logs.push(line)
  return found
}

// Native Unity families use separate anchors and never broaden GameMaterial/TSK matching.
async function detectUnityNative(scope){
  const loc=await locateGame(scope,scope.gameId||scope.id);if(!loc)return null
  const{entry,base}=loc;announce(scope.logs,scope.gameId||scope.id,loc)
  const config=await buildConfig(scope.media,entry,base)
  config.containers={...config.containers,dir:join(base,config.containers.dir),scan:[base||'.']}
  if(config.containers.scriptDecoder!=='rpgmaker-unite')config.resourceRoots=['']
  const found=makeFound(scope,entry,loc,config,{cover:await coverFromRules(scope.media,entry,base)})
  found.id=scope.gameId||entry.kind+'::'+path.basename(scope.media);found.kind=entry.kind
  for(const line of entry.notes)scope.logs.push(line)
  return found
}

// ---- Imys：见 LAYOUTS.imys。id：声明了 game.id 就用它，否则 imys::<目录名>
async function detectImys(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.gameId || scope.id)
  if (!loc) return null
  const { entry, base } = loc
  const dir = path.join(media, ...splitRel(join(base, 'bundles/scenarios')))
  let found = 0
  const walk = async (d, depth) => {
    let items = []
    try { items = await readdir(d, { withFileTypes: true }) } catch { return }
    for (const item of items) { if (found) return; if (item.isDirectory()) { if (depth < 3) await walk(path.join(d, item.name), depth + 1) } else if (/\.encrypted$/i.test(item.name)) found += 1 }
  }
  await walk(dir, 0)
  if (!found) { if (declared) logs.push('Imys：bundles/scenarios 下没有 .encrypted'); return null }
  announce(logs, scope.gameId || scope.id, loc)
  const config = await buildConfig(media, entry, base)
  if (config.containers) config.containers = { ...config.containers, dir: join(base, config.containers.dir || 'arc'), scan: (config.containers.scan || ['.']).map((rel) => join(base, rel === '.' ? '' : rel) || '.') }
  const found2 = makeFound(scope, entry, loc, config, { cover: await coverFromRules(media, entry, base) })
  const gameDir = path.basename(path.resolve(media, ...splitRel(base)))
  const slug = gameDir.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30)
  found2.id = scope.gameId || `imys::${slug || 'game'}`
  found2.kind = entry.kind || 'imys'
  logs.push(`Imys 根：${base || '.'}；game.id：${found2.id}`)
  for (const line of entry.notes) logs.push(line)
  return found2
}

// ---- 友恵の探偵物語（TinkerBell）：见 LAYOUTS.tomoe。id：声明了 game.id 就用它（tomoe::<游戏>），没声明 = tomoe::<目录名的小写字母数字>；没声明时要求 Arc04.dat 开头是 [u32 长度][正文][u32 9999] 记录
// ---- TinkerBell（友恵 / ユメウツツ）绘图指令：gal-layout 看 Arc01 描述表 + Arc04 里实际用到的 $ 指令，写 tomoe::arc04 drawOps；服务端只照做。
// 下面 TINKER 里是 web/library/gal/tomoe.mjs 的逐字副本（gal-tomoe-layout-drawops-selftest 把关漂移）
const TINKER = (() => {
  const N = 4096
  const F = 18
  const THRESHOLD = 2

  // Okumura LZSS。outSize 给了就解到够为止
  function lzssDecode(src, outSize = 0) {
    const ring = new Uint8Array(N)
    let r = N - F
    const out = outSize > 0 ? Buffer.alloc(outSize) : []
    let o = 0
    const push = (c) => { if (outSize > 0) out[o] = c; else out.push(c); o += 1; ring[r] = c; r = (r + 1) & (N - 1) }
    let i = 0
    let flags = 0
    while (i < src.length) {
      flags >>= 1
      if (!(flags & 0x100)) {
        flags = src[i++] | 0xff00
        if (i >= src.length) break
      }
      if (flags & 1) push(src[i++])
      else {
        if (i + 1 >= src.length) break
        const a = src[i++]
        const b = src[i++]
        const pos = a | ((b & 0xf0) << 4)
        const len = (b & 0x0f) + THRESHOLD
        for (let k = 0; k <= len; k++) { if (outSize > 0 && o >= outSize) break; push(ring[(pos + k) & (N - 1)]) }
      }
      if (outSize > 0 && o >= outSize) break
    }
    return outSize > 0 ? out.subarray(0, o) : Buffer.from(out)
  }

  const dec8 = (buf, at) => { let v = 0; for (let i = 0; i < 8; i++) { const c = buf[at + i]; v = v * 10 + (c === 0xff ? 0 : c ^ 0x7f) }; return v }
  // Arc0x.dat → 解压后的内容
  function decodeArc(buf) {
    if (buf.length < 16) throw new Error('文件太小，不是 Arc')
    const a = dec8(buf, 0)
    const b = dec8(buf, 8)
    if (!a || !b || 16 + b > buf.length + 8) throw new Error(`头里的大小不合理（${a} / ${b}）`)
    return lzssDecode(buf.subarray(16, 16 + b), a)
  }

  // Arc01/03 use 27-byte rows. Keep native type and stored length, not just table position.
  function parseResourceTable(table) {
    if (table.length % 27) throw new Error('TinkerBell 资源表长度无效')
    const rows = []
    for (let p = 0; p < table.length; p += 27) {
      if (table.readUInt32LE(p) !== 0x17) throw new Error('TinkerBell 资源表记录无效')
      rows.push({ id: p / 27, nativeId: table.readUInt32LE(p + 4), decodedSize: table.readUInt32LE(p + 8), size: table.readUInt32LE(p + 12), offset: table.readUInt32LE(p + 16), type: String.fromCharCode(table.readUInt16LE(p + 20) ^ 0x3000) })
    }
    return rows
  }
  // Every f descriptor whose payload is a key table [u32 n][n × u32 (file+1)*1e7+k]: draw op N reads table N
  // (友恵 $204 → f[204]; ユメウツツ $133–$136 → f[133]–f[136]). Tables that are not key tables are skipped.
  function parseDrawTables(indexTable, script) {
    const out = new Map()
    parseResourceTable(indexTable).filter(row => row.type === 'f').forEach((descriptor, table) => {
      if (!descriptor.size || descriptor.offset + descriptor.size > script.length) return
      let data
      try { const stored = script.subarray(descriptor.offset, descriptor.offset + descriptor.size); data = descriptor.decodedSize !== descriptor.size ? lzssDecode(stored, descriptor.decodedSize) : stored } catch { return }
      if (data.length < 4) return
      const count = data.readUInt32LE(0)
      if (!count || count > 100000 || 4 + count * 4 !== data.length && 4 + count * 4 > data.length) return
      const keys = Array.from({ length: count }, (_, i) => data.readUInt32LE(4 + i * 4))
      if (keys.every(k => k >= 10000000)) out.set(table, keys)
    })
    return out
  }
  function parseScriptRecords(buf) {
    const records = []
    let pos = 0
    while (pos + 8 <= buf.length) {
      const len = buf.readUInt32LE(pos)
      if (len < 4 || pos + len + 4 > buf.length) break
      if (buf.readUInt32LE(pos + len) !== 9999) break
      records.push({ at: pos, body: buf.subarray(pos + 4, pos + len) })
      pos += len + 4
    }
    return records
  }
  function readText(b, i) {
    const n = b.readUInt32LE(i + 5)
    if (n > 100000 || i + 9 + 2 * n > b.length) throw new Error('文本令牌越界')
    let s = ''
    for (let k = 0; k < n; k++) s += String.fromCharCode(b.readUInt16LE(i + 9 + 2 * k) ^ (n & 0xffff))
    return { text: s, end: i + 9 + 2 * n }
  }
  // 一条记录的正文 → { kind: 'T', text } | { kind: '#'|'$'|'L', args: [数字 | 字符串] }
  function parseRecord(body) {
    if (!body.length) return null
    if (body[0] === 0x54) { const t = readText(body, 0); return { kind: 'T', text: t.text } }
    if (body[0] !== 0x4d) return null
    const kind = String.fromCharCode(body[1])
    const args = []
    let i = 2
    while (i < body.length) {
      const t = body[i]
      if (t === 0x4e && i + 5 <= body.length) { args.push(body.readInt32LE(i + 1)); i += 5 }
      else if (t === 0x41 && i + 5 <= body.length) { args.push(body.readUInt32LE(i + 1)); i += 5 }
      else if (t === 0x54 && i + 9 <= body.length) { const x = readText(body, i); args.push(x.text); i = x.end }
      else break
    }
    return { kind, args }
  }
  return { decodeArc, parseResourceTable, parseDrawTables, parseScriptRecords, parseRecord }
})()
// 站位横坐标（相对画面中心，1920 宽）：exe 加壳读不到表，按共现规律估算——三人 0/2/4，两人 1/3，单人 11（10 与 1 同侧）
const TINKER_SLOTS = { 0: -560, 1: -320, 2: 0, 3: 320, 4: 560, 10: -320, 11: 0 }
export function tomoeLayoutDrawOps(arc01, arc04) {
  const tables = TINKER.parseDrawTables(TINKER.decodeArc(arc01), arc04), stats = new Map()
  let names = 0
  for (const rec of TINKER.parseScriptRecords(arc04)) {
    let r = null
    try { r = TINKER.parseRecord(rec.body) } catch { r = null }
    if (!r) continue
    if (r.kind === 'T') { if (/^【[^】]+】\n?$/.test(r.text)) names++; continue }
    if (r.kind !== '$' || !tables.has(r.args[0])) continue
    const op = r.args[0], a = r.args.slice(1), st = stats.get(op) || { n: 0, argc: new Set(), slot: new Set() }
    st.n++; st.argc.add(a.length); if (a.length === 6) st.slot.add(a[3]); stats.set(op, st)
  }
  const used = [...stats].filter(([, st]) => st.n >= 4).map(([op]) => op).sort((x, y) => x - y)
  if (!used.length || used.includes(204)) return null   // 友恵：默认 $204 就对
  const drawOps = {}
  for (const op of used) {
    const st = stats.get(op), slot = st.slot.size > 1, forms = { 6: slot ? { id: 2, layer: 4, slot: 3 } : { id: 2, layer: 4 } }
    if (slot && st.argc.has(5)) forms[5] = { id: 1, slot: 2 }
    if (st.argc.has(3)) forms[3] = slot ? { clearSlot: 1 } : { clearLayer: 1 }
    drawOps[op] = { forms, ...(slot ? { slots: Object.fromEntries([...st.slot].sort((x, y) => x - y).map(v => [v, TINKER_SLOTS[v] ?? 0])) } : {}) }
  }
  return { drawOps, clearFrom: 100000, ...(names >= 100 ? { speakerLine: '^【(.+)】$' } : {}) }
}
async function detectTomoe(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.gameId || scope.id)
  if (!loc) return null
  const { entry, base } = loc
  if (!declared && !(await markersOk(media, entry, base, declared))) return null
  const script = path.join(media, ...splitRel(join(base, 'Arc04.dat')))
  let ok = false
  try {
    const h = await open(script, 'r')
    try {
      const head = Buffer.alloc(4)
      await h.read(head, 0, 4, 0)
      const len = head.readUInt32LE(0)
      if (len >= 4 && len < 65536) { const tail = Buffer.alloc(4); const { bytesRead } = await h.read(tail, 0, 4, len); ok = bytesRead === 4 && tail.readUInt32LE(0) === 9999 }
    } finally { await h.close() }
  } catch { /* 读不了 = 不是 */ }
  if (!ok) { if (declared) logs.push('友恵の探偵物語：Arc04.dat 开头不是 [长度][正文][9999] 记录流（不是 TinkerBell 剧本）'); return null }
  announce(logs, scope.gameId || scope.id, loc)
  const config = await buildConfig(media, entry, base)
  let tinkerDraw = null
  try {
    const arc01 = await readFile(path.join(media, ...splitRel(join(base, 'Arc01.dat')))), arc04 = await readFile(script)
    tinkerDraw = tomoeLayoutDrawOps(arc01, arc04)   // 覆盖项合并后按 compatibility.tomoe 决定是否写（见 generateTags「覆盖」之后的 compatibility 段）
  } catch (e) { logs.push('TinkerBell 绘图指令：读 Arc01 / Arc04 失败，用默认 $204（' + String(e.message).slice(0, 80) + '）') }
  if (config.containers) config.containers = { ...config.containers, dir: join(base, config.containers.dir || 'arc'), scan: (config.containers.scan || ['.']).map((rel) => join(base, rel === '.' ? '' : rel) || '.') }
  const found = makeFound(scope, entry, loc, config, { cover: await coverFromRules(media, entry, base) })
  const gameDir = path.basename(path.resolve(media, ...splitRel(base)))
  const slug = gameDir.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30)
  found.id = scope.gameId || `tomoe::${slug || 'game'}`
  found.kind = entry.kind || 'tomoe'
  if (tinkerDraw) found.tinkerDraw = tinkerDraw
  logs.push(`友恵の探偵物語 根：${base || '.'}；game.id：${found.id}`)
  for (const line of entry.notes) logs.push(line)
  return found
}

// ---- Kamihime Player（TyranoScript）：<根>/game/dmm/raw_scenario/<类别>/<目录>/<id>_script.ks，资源在 game/dmm/assets；列表由 tyrano-ks 适配器的 catalog 每次现读
async function detectKamihime(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  const scriptsAbs = path.join(media, ...splitRel(join(base, 'dmm/raw_scenario')))
  if (!declared && !((await markersOk(media, entry, base, declared)) && (await countFiles(scriptsAbs, '.ks', 1, 6)) > 0)) return null   // 没声明：要求有 assets 和至少一个 .ks（免得认走别的 raw_scenario）
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  const hasAssets = await existsAt(media, base, 'dmm/assets', 'dir')
  logs.push(`Kamihime 数据根：${join(base, 'dmm') || '.'}；脚本根：${join(base, 'dmm/raw_scenario')}；assets 目录${hasAssets ? '有' : '没有（背景 / 立绘 / 语音都会缺资源）'}`)
  for (const line of entry.notes) logs.push(line)
  return makeFound(scope, entry, loc, config)
}

// ---- Otogi Frontier R：<根>/list.json + typeadv/MScenes/<id> + json/<id>（都没有扩展名）；列表由 otogi-json 适配器的 catalog 现读
async function detectOtogi(scope) {
  const { media, declared, logs } = scope
  const loc = await locateGame(scope, scope.id)
  if (!loc) return null
  const { entry, base } = loc
  const dirOf = (rel) => path.join(media, ...splitRel(join(base, rel)))
  const idsIn = async (rel) => (await listNames(dirOf(rel))).filter((name) => /^\d+$/.test(name))
  const normal = await idsIn('typeadv/MScenes')
  if (!declared) {
    // 没声明：要求有立绘和 VieableEpisodeList，并且 MScenes 里至少一个文件开头是 {"Id":N,…"MSceneDetails"（只读开头 8KB，最多看 3 个）
    let hits = 0
    for (const name of normal.slice(0, 3)) {
      try {
        const head = (await readFile(path.join(dirOf('typeadv/MScenes'), name))).subarray(0, 8192).toString('utf8').replace(/^\uFEFF/, '')
        if (/^\s*\{\s*"Id"\s*:\s*\d+\s*,[\s\S]*?"MSceneDetails"\s*:\s*\[/.test(head)) hits++
      } catch { /* 读不了就当不是 */ }
    }
    if (!hits || !(await markersOk(media, entry, base, declared))) return null
  }
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, base)
  const adult = await idsIn('json')
  logs.push(`Otogi 游戏根：${base || '.'}；普通剧情 ${normal.length} 个（typeadv/MScenes）、成人剧情 ${adult.length} 个（json）、TW ${(await idsIn('typeadv/MScenes_TW')).length} 个、jsoncn ${(await idsIn('jsoncn')).length} 个`)
  await warnMissing(media, entry, base, logs)
  for (const line of entry.notes) logs.push(line)
  const cover = await coverFromRules(media, entry, base)
  return makeFound(scope, entry, loc, config, {
    cover,
    count: async () => { logs.push(`剧情文件 ${normal.length + adult.length} 个${normal.length + adult.length ? '' : '——结构可能不对'}`); return normal.length + adult.length },
  })
}

// ---- UViewer（txt 脚本）和通用布局
const UV_EXT = 'txt'

// UViewer 资源包：user_data/settings.json 里的 resource_path（默认 resources，见表里 bases）下有 download/adv/text；
// 多套了一层的（用户传的是外面的目录）由布局引擎搜索。user_data 在资源根的上一层（settings.json 里的 resource_path 是相对条目目录的，那时 user_data 就在条目目录）
async function detectUviewerGame(scope) {
  const { media, declared, game, logs } = scope
  let configured = ''
  try {
    const settings = JSON.parse(await readFile(path.join(media, 'user_data', 'settings.json'), 'utf8'))
    configured = cleanRel(settings?.resource_path)
  } catch { /* 没有 settings.json：用表里的默认 */ }
  const problems = []
  const entry = resolveLayout(scope.id, scope.layouts, problems)
  for (const line of problems) logs.push(line)
  if (!entry) { logs.push(`布局表里「${scope.id}」不可用：不能探测这个游戏`); return null }
  const withSettings = configured && !entry.bases.includes(configured) ? { ...entry, bases: [configured, ...entry.bases] } : entry
  const loc = await locateBase(media, withSettings)
  if (!loc) {
    if (declared) logs.push('没找到 download/adv/text')
    return null
  }
  const fromSettings = Boolean(configured) && loc.via === 'table' && loc.base === configured
  const prefix = fromSettings || !loc.base ? '' : loc.base.split('/').slice(0, -1).join('/')   // 资源根的上一层（user_data 通常在那里）
  announce(logs, scope.id, loc)
  const config = await buildConfig(media, entry, loc.base, { userBase: prefix })
  const found = {
    id: scope.id,
    kind: entry.kind || 'uviewer',
    note: loc.via === 'search' ? `目录里多了一层「${prefix || '.'}」` : '',
    config,
    via: loc.via,
    base: loc.base,
    adapters: entry.adapters,
    finish: uviewerFinish,
  }
  if (declared && game?.id) found.id = game.id   // deepone 等 UViewer 系游戏声明了自己的 id 就保留
  return found
}

function genericLayout() {
  return {
    id: '',
    kind: '通用',
    note: '没有认出已知布局：整个目录当脚本根',
    config: structuredClone(GENERIC_CONFIG),
    finish: uviewerFinish,
  }
}

async function uviewerFinish(media, config, options, logs) {
  const scriptRoot = (config.scriptRoots || [])[0]
  const rootAbs = scriptRoot ? path.join(media, ...splitRel(scriptRoot.dir)) : media
  const walked = await walkScripts(rootAbs, options.countCap)
  logs.push(`脚本根「${scriptRoot?.dir || '.'}」下有 ${walked.count} 个 .${UV_EXT} 文件${walked.capped ? '（达到上限）' : ''}`)
  if (!walked.count) logs.push('警告：脚本根下一个脚本都没有——目录结构可能不对，可以用 overrides 覆盖 scriptRoots')
  const cover = await pickCover(media, config, walked.files.slice(0, options.coverScanLimit))
  if (!cover) logs.push('（脚本里没有存在的背景图，也没有缩略图缓存）')
  return { count: walked.count, cover }
}

async function isDir(p) { try { return (await stat(p)).isDirectory() } catch { return false } }
async function isFile(p) { try { return (await stat(p)).isFile() } catch { return false } }
const splitRel = (rel) => String(rel || '').split('/').filter(Boolean)
const join = (...parts) => parts.filter(Boolean).join('/')
const sortName = (a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true })
function cleanRel(value) {
  const rel = String(value ?? '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+|\/+$/g, '')
  if (!rel) return ''
  return rel.split('/').some((part) => !SAFE_SEGMENT.test(part) || part === '.' || part === '..') ? '' : rel
}

async function listNames(dirAbs) {
  try { return (await readdir(dirAbs)).filter((name) => !name.startsWith('.')).sort(sortName) } catch { return [] }
}

async function countFiles(rootAbs, ext, cap, maxDepth) {
  let count = 0
  async function walk(dir, depth) {
    if (depth > maxDepth || count >= cap) return
    let entries
    try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || count >= cap) continue
      if (entry.isDirectory()) await walk(path.join(dir, entry.name), depth + 1)
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(ext)) count++
    }
  }
  await walk(rootAbs, 0)
  return count
}

// 目录下（递归，按名字排序）第一个匹配 re 的文件：返回 { dir（相对 rootAbs）, file, ext }
async function findFirstFile(rootAbs, re, cap) {
  let seen = 0
  async function walk(rel, depth) {
    if (depth > 6 || seen >= cap) return null
    let entries
    try { entries = (await readdir(path.join(rootAbs, ...splitRel(rel)), { withFileTypes: true })).sort(sortName2) } catch { return null }
    for (const entry of entries) {
      seen++
      if (entry.isFile()) {
        const m = re.exec(entry.name)
        if (m) return { dir: rel, file: entry.name, ext: m[2] }
      }
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith('.') && SAFE_SEGMENT.test(entry.name)) {
        const hit = await walk(join(rel, entry.name), depth + 1)
        if (hit) return hit
      }
    }
    return null
  }
  return walk('', 0)
}
const sortName2 = (a, b) => sortName(a.name, b.name)

// 在 rootAbs 下（深度 ≤ 4）扫文件名，返回每个正则各自命中的目录（相对 rootAbs，根 = ''）。最多看 cap 个条目
async function findDirsWithFiles(rootAbs, regexes, cap) {
  const hits = regexes.map(() => new Set())
  let seen = 0
  async function walk(rel, depth) {
    if (depth > 4 || seen >= cap) return
    let entries
    try { entries = await readdir(path.join(rootAbs, ...splitRel(rel)), { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (++seen > cap) return
      if (entry.isFile()) regexes.forEach((re, i) => { if (re.test(entry.name)) hits[i].add(rel) })
      else if (entry.isDirectory() && !entry.name.startsWith('.') && SAFE_SEGMENT.test(entry.name)) await walk(join(rel, entry.name), depth + 1)
    }
  }
  await walk('', 0)
  return hits.map((set) => [...set].sort())
}

async function walkScripts(rootAbs, cap) {
  const files = []
  let count = 0
  async function walk(dir, depth) {
    if (depth > 12 || count >= cap) return
    let entries
    try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }))
    for (const entry of entries) {
      if (entry.name.startsWith('.') || count >= cap) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(full, depth + 1)
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(`.${UV_EXT}`)) { count++; if (files.length < 400) files.push(full) }
    }
  }
  await walk(rootAbs, 0)
  return { count, files, capped: count >= cap }
}

// 封面：前几个脚本里，先看有没有 UViewer 自己生成的缩略图（user_data/thumbnails/<脚本名>.webp），再看脚本里第一张存在的背景图
async function pickCover(media, config, files) {
  const roots = config.resourceRoots?.length ? config.resourceRoots : ['']
  const prefixes = config.stripPrefixes || []
  const exists = async (rel) => {
    for (const root of roots) {
      const candidates = [rel, ...prefixes.filter((p) => rel.startsWith(p)).map((p) => rel.slice(p.length))]
      for (const candidate of candidates) if (await isFile(path.join(media, ...splitRel(root), ...splitRel(candidate)))) return true
    }
    return false
  }
  for (const file of files) {
    const stem = path.basename(file, path.extname(file))
    for (const dir of config.thumbsDirs || []) {
      for (const rel of [`${dir}/${stem}.webp`, `${dir}/scripts/${stem}.webp`]) if (await isFile(path.join(media, ...splitRel(rel)))) return `~/${rel}`
    }
    let text = ''
    try { text = (await readFile(file)).toString('utf8') } catch { continue }
    for (const match of text.matchAll(/^bg,([^,\r\n]+),/gm)) {
      const src = cleanRel(match[1].trim())
      if (!src || /^color_/i.test(src)) continue
      if (await exists(src)) return src
    }
  }
  return ''
}

function matchesPath(pattern, target) {
  const text = String(pattern || '')
  if (!text) return false
  const regexForm = /^\/(.+)\/([a-z]*)$/.exec(text)
  try {
    if (regexForm) return new RegExp(regexForm[1], regexForm[2].replace(/[^gimsuy]/g, '')).test(target)
    const escaped = text.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')
    return new RegExp(`^${escaped}$`).test(target)
  } catch { return false }
}

function normalizeOptions(raw = {}) {
  return {
    dryRun: raw.dryRun === true,
    replace: raw.replace === true,
    coverScanLimit: Math.max(1, Math.min(400, Math.floor(Number(raw.coverScanLimit) || 40))),
    countCap: Math.max(1, Math.floor(Number(raw.countCap) || 200000)),
    rawIgnore: (Array.isArray(raw.rawIgnore) ? raw.rawIgnore : []).map((p) => String(p ?? '').trim()).filter((p) => { if (!p) return false; try { new RegExp(p, 'i'); return true } catch { return false } }).slice(0, 50),
    overrides: (Array.isArray(raw.overrides) ? raw.overrides : []).filter((r) => r && typeof r === 'object' && typeof r.path === 'string'),
    layouts: isPlain(raw.layouts) ? raw.layouts : {},
  }
}

// 条目上现有的本脚本 tag（标签组 Gal配置 / Gal配置version / Gal游戏），名字列表
function ownTags(ctx) {
  return (Array.isArray(ctx.item?.tags) ? ctx.item.tags : [])
    .map((tag) => (typeof tag === 'string' ? tag : String(tag?.name ?? tag?.tag ?? '')).trim())
    .filter((tag) => TAG_GROUPS.includes(tag.slice(0, Math.max(0, tag.indexOf(':'))).trim()))
}

// dryRun / 目录不可读 / 跳过时：服务端会先删掉本脚本上次生成的 tag 再写这次返回的，所以把现有的本脚本 tag 原样回传，保证什么都不变
function keepOwn(ctx, logs, { skipped = false, changes } = {}) {
  if (skipped) logs.push('没有改动（未识别 / 已跳过）')
  const kept = isPlain(ctx.item?.config) ? Object.keys(ctx.item.config).filter((key) => key !== 'script') : []
  return {
    itemTags: ownTags(ctx),
    unitTags: [],
    unitPatches: [],
    logs,
    details: { changes: changes || { summary: '没有改动（未识别 / 已跳过）', added: [], changed: [], removed: [], unchanged: [], kept, skipped: true } },
  }
}

// Engine mechanics are shared; profile selection and matching remain table data.
async function pickRpgIcon(media,base){
  for(const dir of [...new Set([join(base,'icon'),'icon',base,'.'])]){
    const entries=await readdir(path.join(media,...splitRel(dir)),{withFileTypes:true}).catch(()=>[])
    const names=entries.filter(e=>e.isFile()&&(/\.ico$/i.test(e.name)||/^(?:icon|gameicon)\.(?:png|jpe?g|webp)$/i.test(e.name))).map(e=>e.name).sort((a,b)=>Number(!/^icon\./i.test(a))-Number(!/^icon\./i.test(b))||a.localeCompare(b))
    if(names[0])return 'icon:'+join(dir==='.'?'':dir,names[0])
  }
  return ''
}
function configureRpgAnimationMarkers(config){
  if(!config.adapterOptions?.['rpgmaker-json']?.plugins?.koakumaAnimation?.enabled)return
  const marker=config.sceneMarkers?.find(r=>r.op==='label');if(marker)Object.assign(marker,{match:'^rpg-action:|^动作 [0-9]|^动态CG$',max:12})
}
async function detectRpgMaker(scope) {
  let loc = await locateGame(scope, scope.gameId || scope.id)
  if (!loc) {
    const packed = await findPackedRpg(scope.media)
    if (!packed) return null
    const prefix = packed.root ? packed.root + '/' : ''
    const system = JSON.parse((await packed.read(prefix + 'data/System.json')).toString('utf8').replace(/^\uFEFF/, ''))
    const common = JSON.parse((await packed.read(prefix + 'data/CommonEvents.json')).toString('utf8').replace(/^\uFEFF/, ''))
    const family=resolveLayout('rpgmaker',scope.layouts,[]),profile=(family.profiles||[]).find(p=>new RegExp(p.match,'i').test(scope.media+'/'+system.gameTitle))
    const packedId=scope.gameId||profile?.id||'rpgmaker::'+path.basename(scope.media).toLowerCase().replace(/[^a-z0-9]+/g,'')
    const entry = resolveLayout(packedId, scope.layouts, [])
    loc = { base: packed.root, entry }
    const config = await buildConfig(scope.media, entry, packed.root)
    config.adapterOptions['rpgmaker-json'].packedExe = packed.exe
    configureRpgAnimationMarkers(config)
    config.scriptCount = common.filter(e => e?.list?.some(c => c.code === 401)).length
    const found = makeFound(scope, entry, loc, config, {count: async () => config.scriptCount})
    found.gameTitle = system.gameTitle
    found.id = packedId
    scope.logs.push(`RPG Maker 封装：${packed.exe}；${system.gameTitle}；${packed.files.size}个索引文件；事件缓存到应用cache，媒体按请求读取；原目录只读`)
    return found
  }
  const system = JSON.parse((await readFile(path.join(scope.media, ...splitRel(join(loc.base, 'data/System.json'))), 'utf8')).replace(/^\uFEFF/, ''))
  const common = JSON.parse((await readFile(path.join(scope.media, ...splitRel(join(loc.base, 'data/CommonEvents.json'))), 'utf8')).replace(/^\uFEFF/, ''))
  if (!Array.isArray(common) || !common.some(e => e && Array.isArray(e.list))) return null
  let id = scope.gameId || ''
  if (!id) {
    const profile = (loc.entry.profiles || []).find(p => { try { return new RegExp(p.match, 'i').test(scope.media + '/' + system.gameTitle) } catch { return false } })
    id = profile?.id || 'rpgmaker::' + (path.basename(scope.media).toLowerCase().replace(/[^a-z0-9]+/g, '') || createHash('sha1').update(path.basename(scope.media)).digest('hex').slice(0, 12))
    if (profile) loc = { ...loc, entry: resolveLayout(id, scope.layouts, []) }
  }
  announce(scope.logs, id, loc)
  const config = await buildConfig(scope.media, loc.entry, loc.base)
  configureRpgAnimationMarkers(config)
  const cgMarker=config.sceneMarkers.find(rule=>rule.op==='overlay')
  if(cgMarker)cgMarker.match = config.adapterOptions['rpgmaker-json'].pictures.cgMatch
  scope.logs.push('RPG Maker: ' + system.gameTitle + '；公共事件槽位 ' + (common.length - 1) + '；原始媒体按请求解密到 cache，不全量解包')
  for (const line of loc.entry.notes) scope.logs.push(line)
  const found = makeFound(scope, loc.entry, loc, config)
  found.gameTitle = id.toLowerCase()==='rpgmaker::rj01007726'&&/^\{.*\}$/.test(system.gameTitle)?'苍蓝魔导士露娜 ～天才魔导士与传奇魔导士～':system.gameTitle
  found.id = id
  return found
}

// Cocos Creator2 web cache; only the explicitly named asset families are matched.
async function detectMeshiagirl(scope){
 const loc=await locateGame(scope,scope.id);if(!loc)return null
 const{entry,base}=loc,root=path.join(scope.media,...splitRel(base))
 const html=await readFile(path.join(root,'index.html'),'utf8'),setting=/\bsettings\.[a-z0-9]+\.js\b/.exec(html)?.[0]
 if(!setting)return null
 const settings=await readFile(path.join(root,'src',setting),'utf8'),table=/bundleVers\s*:\s*\{([^}]+)\}/.exec(settings)?.[1]||'',version=/(?:"adventure"|adventure)\s*:\s*"([a-z0-9]+)"/.exec(table)?.[1]
 if(!version)return null
 const manifest=JSON.parse(await readFile(path.join(root,'assets/adventure','config.'+version+'.json'),'utf8'))
 const config=await buildConfig(scope.media,entry,base),excluded=config.adapterOptions['meshiagirl-json'].excludeScripts
 const count=Object.values(manifest.paths||{}).filter(x=>manifest.types?.[x[1]]==='cc.JsonAsset'&&x[0].startsWith('json/')&&!excluded.includes(x[0].split('/').at(-1))).length
 if(!count)return null
 announce(scope.logs,scope.id,loc)
 scope.logs.push('meshiagirl: Cocos Creator2；当前 adventure '+version+'；剧情 '+count+' 个；配置排除内部测试脚本：'+(excluded.join(' / ')||'无'))
 for(const line of entry.notes)scope.logs.push(line)
 return makeFound(scope,entry,loc,config,{cover:await coverFromRules(scope.media,entry,base),count:async()=>count})
}

async function detectDjibril(scope){
 const loc=await locateGame(scope,scope.id);if(!loc)return null
 const config=await buildConfig(scope.media,loc.entry,loc.base)
 announce(scope.logs,scope.id,loc)
 for(const note of loc.entry.notes)scope.logs.push(note)
 const found=makeFound(scope,loc.entry,loc,config,{cover:await coverFromRules(scope.media,loc.entry,loc.base)})
 found.id=scope.gameId||scope.id
 return found
}

async function countImelScripts(media,cfg,profile){
 const ids=new Set();for(const dir of cfg.scan||['.'])for(const name of(await listNames(path.join(media,dir))).filter(n=>/\.pfs(?:\.\d+)?$/i.test(n))){const f=await open(path.join(media,dir,name),'r');try{const h=Buffer.alloc(11);await f.read(h,0,11,0);const n=h.readUInt32LE(3),count=h.readUInt32LE(7);if(n>64*1024*1024||count>200000)throw Error('PFS count bounds');const b=Buffer.alloc(n+7);await f.read(b,0,b.length,0);let p=11;for(let i=0;i<count;i++){const len=b.readUInt32LE(p);const raw=b.subarray(p+4,p+4+len);p+=4+len+12;const rel=new TextDecoder(profile==='imel-text-v1'?'shift_jis':'utf-8').decode(raw).replaceAll('\\','/');if(/^scenario\//.test(rel)&&rel.endsWith(profile==='imel-text-v1'?'.txt':'.lua')&&!/\/(?:label|_test[^/]*)\.lua$/.test(rel))ids.add(rel)}}finally{await f.close()}}return ids.size
}

// ---- CROWD / ANIM：操作码表在 layout 阶段确定（服务端只按配置解码）。下面这段与 web/library/gal/crowd-assets.mjs 的
//      解密 / exe 读表 / 字节码解码 / 已知版本推断 / 字符串覆盖校验逐字同源（main.js 不能 import 服务端模块），
//      一致性由 scripts/dev/gal-crowd-layout-opcodes-selftest.mjs 比对两边结果把关。
const CROWD_PROFILES = [{"id":"p1","from":["mama_siyo.exe","mamahaha.exe"],"table":{"AnimeStart":153,"AnimeStartNR":155,"AnimeStartBack":154,"AnimeStop":156,"AnimeStopClear":157,"Program":221,"AnimeStage":164,"AnimeStageEnd":165,"Wait":151,"WordInit":152,"ScriptChange":158,"ShowWindow":160,"SelectThumbOn":162,"SelectThumbOff":163,"MessageWindowChange":161,"CSL":210,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":146,"MoviePlayLoop":147,"MoviePlayLoopFade":148,"MovieStop":149,"MovieStopFade":150,"KeyWait":208,"KeyWaitMovie":209,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":99,"CgEmoteUnion":96,"CgEmoteUnionMove":97,"CgEmoteUnionAnimSet":98,"EMOTESizeSetLocal":100,"CgMidAuto":82,"MovieBlendMode":200,"CgMidBlendMode":201,"AnimeBlendMode":202,"AnimeBlendModeWide":203,"CgMidBokashi":101,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":129,"EmoteStop":130,"EmoteWaitTime":131,"CgEmoteAnimSet":127,"CgEmoteWaitAnimSet":128,"Zoom":119,"ZoomIn":124,"CFSC":126,"MoveAll":123,"MoveAllEnd":125,"CgMidSizeChange":120,"EmoteSizeChange":122,"CutIn":102,"CutOut":103,"StackCommandPlayStop":197,"StackCommandStop":195,"StackCommandLoopStop":196,"StackCommandLoopCount":185,"StackCommandSingle":183,"StackCommand":182,"CycloneSet":176,"CycloneGet":177,"CycloneStop":178,"TimeGet":166,"GSEPN":167,"SkipGet":168,"ClickGet":173,"CtrlGet":169,"MemoryGet":170,"EndingListNoGet":171,"ScriptFind":172,"DicwordButton":175,"PrincessSelect":211,"DebugCgListOn":179,"DebugMovieListOn":180,"DebugMemoryListOn":181,"EffectNowait":106,"EffectShakeStop":111,"EffectBokashi":108,"EFENV":112,"EFENVSTOP":113,"EFENVSTOPNR":114,"ColorFill":116,"Dark":117,"Light":118,"MusicPlay":132,"MusicStop":133,"MusicStopFade":134,"WPD":142,"WS":143,"SoundEffectPlayLoopStop":137,"SoundEffectPlayLoopABCD":138,"SEPLADTalk":139,"SoundEffectPlayLoopStopABCD":140,"SoundEffectPlayLoopStopABCDALL":141,"VOICEPLAY":144,"VOICESTOP":145,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":205,"SelectDefault":206,"SelectSwitch":174,"ClearT":159,"TextSet":217,"TextEnd":218,"TST":219}},{"id":"p2","from":["data/kitumiko.exe"],"table":{"AnimeStart":155,"AnimeStartNR":157,"AnimeStartBack":156,"AnimeStop":158,"AnimeStopClear":159,"Program":229,"AnimeStage":166,"AnimeStageEnd":167,"Wait":153,"WordInit":154,"ScriptChange":160,"ShowWindow":162,"SelectThumbOn":164,"SelectThumbOff":165,"MessageWindowChange":163,"CSL":213,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":148,"MoviePlayLoop":149,"MoviePlayLoopFade":150,"MovieStop":151,"MovieStopFade":152,"KeyWait":211,"KeyWaitMovie":212,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"ColorLayerChange":96,"ColorLayerChangeMid":97,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":101,"CgEmoteUnion":98,"CgEmoteUnionMove":99,"CgEmoteUnionAnimSet":100,"EMOTESizeSetLocal":102,"CgMidAuto":82,"MovieBlendMode":203,"CgMidBlendMode":204,"AnimeBlendMode":205,"AnimeBlendModeWide":206,"CgMidBokashi":103,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":131,"EmoteStop":132,"EmoteWaitTime":133,"CgEmoteAnimSet":129,"CgEmoteWaitAnimSet":130,"Zoom":121,"ZoomIn":126,"CFSC":128,"MoveAll":125,"MoveAllEnd":127,"CgMidSizeChange":122,"EmoteSizeChange":124,"CutIn":104,"CutOut":105,"StackCommandPlayStop":199,"StackCommandStop":197,"StackCommandLoopStop":198,"StackCommandLoopCount":187,"StackCommandSingle":185,"StackCommand":184,"CycloneSet":178,"CycloneGet":179,"CycloneStop":180,"TimeGet":168,"GSEPN":169,"SkipGet":170,"ClickGet":175,"CtrlGet":171,"MemoryGet":172,"EndingListNoGet":173,"ScriptFind":174,"DicwordButton":177,"PrincessSelect":214,"DebugCgListOn":181,"DebugMovieListOn":182,"DebugMemoryListOn":183,"EffectNowait":108,"EffectShakeStop":113,"EffectBokashi":110,"EFENV":114,"EFENVSTOP":115,"EFENVSTOPNR":116,"ColorFill":118,"Dark":119,"Light":120,"MusicPlay":134,"MusicStop":135,"MusicStopFade":136,"WPD":144,"WS":145,"SoundEffectPlayLoopStop":139,"SoundEffectPlayLoopABCD":140,"SEPLADTalk":141,"SoundEffectPlayLoopStopABCD":142,"SoundEffectPlayLoopStopABCDALL":143,"VOICEPLAY":146,"VOICESTOP":147,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":208,"SelectDefault":209,"SelectSwitch":176,"SelectCustomOn":216,"SelectCustomOff":217,"SelectCustomParts":218,"SelectCustomItem":219,"SelectCustomTextColor":220,"ClearT":161,"TextSet":225,"TextEnd":226,"TST":227}},{"id":"p3","from":["mamahaha2.exe","mamalove2.exe"],"table":{"AnimeStart":153,"AnimeStartNR":155,"AnimeStartBack":154,"AnimeStop":156,"AnimeStopClear":157,"Program":226,"AnimeStage":164,"AnimeStageEnd":165,"Wait":151,"WordInit":152,"ScriptChange":158,"ShowWindow":160,"SelectThumbOn":162,"SelectThumbOff":163,"MessageWindowChange":161,"CSL":210,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":146,"MoviePlayLoop":147,"MoviePlayLoopFade":148,"MovieStop":149,"MovieStopFade":150,"KeyWait":208,"KeyWaitMovie":209,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":99,"CgEmoteUnion":96,"CgEmoteUnionMove":97,"CgEmoteUnionAnimSet":98,"EMOTESizeSetLocal":100,"CgMidAuto":82,"MovieBlendMode":200,"CgMidBlendMode":201,"AnimeBlendMode":202,"AnimeBlendModeWide":203,"CgMidBokashi":101,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":129,"EmoteStop":130,"EmoteWaitTime":131,"CgEmoteAnimSet":127,"CgEmoteWaitAnimSet":128,"Zoom":119,"ZoomIn":124,"CFSC":126,"MoveAll":123,"MoveAllEnd":125,"CgMidSizeChange":120,"EmoteSizeChange":122,"CutIn":102,"CutOut":103,"StackCommandPlayStop":197,"StackCommandStop":195,"StackCommandLoopStop":196,"StackCommandLoopCount":185,"StackCommandSingle":183,"StackCommand":182,"CycloneSet":176,"CycloneGet":177,"CycloneStop":178,"TimeGet":166,"GSEPN":167,"SkipGet":168,"ClickGet":173,"CtrlGet":169,"MemoryGet":170,"EndingListNoGet":171,"ScriptFind":172,"DicwordButton":175,"PrincessSelect":211,"DebugCgListOn":179,"DebugMovieListOn":180,"DebugMemoryListOn":181,"EffectNowait":106,"EffectShakeStop":111,"EffectBokashi":108,"EFENV":112,"EFENVSTOP":113,"EFENVSTOPNR":114,"ColorFill":116,"Dark":117,"Light":118,"MusicPlay":132,"MusicStop":133,"MusicStopFade":134,"WPD":142,"WS":143,"SoundEffectPlayLoopStop":137,"SoundEffectPlayLoopABCD":138,"SEPLADTalk":139,"SoundEffectPlayLoopStopABCD":140,"SoundEffectPlayLoopStopABCDALL":141,"VOICEPLAY":144,"VOICESTOP":145,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":205,"SelectDefault":206,"SelectSwitch":174,"SelectCustomOn":213,"SelectCustomOff":214,"SelectCustomParts":215,"SelectCustomItem":216,"SelectCustomTextColor":217,"ClearT":159,"TextSet":222,"TextEnd":223,"TST":224}},{"id":"p4","from":["kabef.exe"],"table":{"AnimeStart":155,"AnimeStartNR":157,"AnimeStartBack":156,"AnimeStop":158,"AnimeStopClear":159,"Program":230,"AnimeStage":166,"AnimeStageEnd":167,"Wait":153,"WordInit":154,"ScriptChange":160,"ShowWindow":162,"SelectThumbOn":164,"SelectThumbOff":165,"MessageWindowChange":163,"CSL":213,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":148,"MoviePlayLoop":149,"MoviePlayLoopFade":150,"MovieStop":151,"MovieStopFade":152,"KeyWait":211,"KeyWaitMovie":212,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"ColorLayerChange":96,"ColorLayerChangeMid":97,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":101,"CgEmoteUnion":98,"CgEmoteUnionMove":99,"CgEmoteUnionAnimSet":100,"EMOTESizeSetLocal":102,"CgMidAuto":82,"MovieBlendMode":203,"CgMidBlendMode":204,"AnimeBlendMode":205,"AnimeBlendModeWide":206,"CgMidBokashi":103,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":131,"EmoteStop":132,"EmoteWaitTime":133,"CgEmoteAnimSet":129,"CgEmoteWaitAnimSet":130,"Zoom":121,"ZoomIn":126,"CFSC":128,"MoveAll":125,"MoveAllEnd":127,"CgMidSizeChange":122,"EmoteSizeChange":124,"CutIn":104,"CutOut":105,"StackCommandPlayStop":199,"StackCommandStop":197,"StackCommandLoopStop":198,"StackCommandLoopCount":187,"StackCommandSingle":185,"StackCommand":184,"CycloneSet":178,"CycloneGet":179,"CycloneStop":180,"TimeGet":168,"GSEPN":169,"SkipGet":170,"ClickGet":175,"CtrlGet":171,"MemoryGet":172,"EndingListNoGet":173,"ScriptFind":174,"DicwordButton":177,"PrincessSelect":214,"DebugCgListOn":181,"DebugMovieListOn":182,"DebugMemoryListOn":183,"SaiminPartLoad":215,"EffectNowait":108,"EffectShakeStop":113,"EffectBokashi":110,"EFENV":114,"EFENVSTOP":115,"EFENVSTOPNR":116,"ColorFill":118,"Dark":119,"Light":120,"MusicPlay":134,"MusicStop":135,"MusicStopFade":136,"WPD":144,"WS":145,"SoundEffectPlayLoopStop":139,"SoundEffectPlayLoopABCD":140,"SEPLADTalk":141,"SoundEffectPlayLoopStopABCD":142,"SoundEffectPlayLoopStopABCDALL":143,"VOICEPLAY":146,"VOICESTOP":147,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":208,"SelectDefault":209,"SelectSwitch":176,"SelectMinigame":216,"SelectCustomOn":217,"SelectCustomOff":218,"SelectCustomParts":219,"SelectCustomItem":220,"SelectCustomTextColor":221,"ClearT":161,"TextSet":226,"TextEnd":227,"TST":228}},{"id":"p5","from":["macho.exe"],"table":{"AnimeStart":152,"AnimeStartNR":154,"AnimeStartBack":153,"AnimeStop":155,"AnimeStopClear":156,"Program":220,"AnimeStage":161,"AnimeStageEnd":162,"Wait":150,"WordInit":151,"ScriptChange":157,"ShowWindow":159,"MessageWindowChange":160,"CSL":205,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":143,"MoviePlayLoop":144,"MoviePlayLoopFade":145,"MovieStop":146,"MovieStopFade":147,"KeyWait":203,"KeyWaitMovie":204,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"CgEmoteUnion":95,"CgEmoteUnionMove":96,"CgEmoteUnionAnimSet":97,"EMOTESizeSetLocal":98,"CgMidAuto":82,"CgMidBokashi":99,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":127,"EmoteStop":128,"EmoteWaitTime":129,"CgEmoteAnimSet":125,"CgEmoteWaitAnimSet":126,"Zoom":117,"ZoomIn":122,"CFSC":124,"MoveAll":121,"MoveAllEnd":123,"CgMidSizeChange":118,"EmoteSizeChange":120,"CutIn":100,"CutOut":101,"StackCommandPlayStop":194,"StackCommandStop":192,"StackCommandLoopStop":193,"StackCommandLoopCount":182,"StackCommandSingle":180,"StackCommand":179,"CycloneSet":173,"CycloneGet":174,"CycloneStop":175,"TimeGet":163,"GSEPN":164,"SkipGet":165,"ClickGet":170,"CtrlGet":166,"MemoryGet":167,"EndingListNoGet":168,"ScriptFind":169,"DicwordButton":172,"PrincessSelect":206,"DebugCgListOn":176,"DebugMovieListOn":177,"DebugMemoryListOn":178,"SaiminPartLoad":207,"EffectNowait":104,"EffectShakeStop":109,"EffectBokashi":106,"EFENV":110,"EFENVSTOP":111,"EFENVSTOPNR":112,"ColorFill":114,"Dark":115,"Light":116,"MusicPlay":130,"MusicStop":131,"MusicStopFade":132,"WPD":139,"WS":140,"SoundEffectPlayLoopStop":135,"SoundEffectPlayLoopABCD":136,"SoundEffectPlayLoopStopABCD":137,"SoundEffectPlayLoopStopABCDALL":138,"VOICEPLAY":141,"VOICESTOP":142,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":200,"SelectDefault":201,"SelectSwitch":171,"ClearT":158,"TextSet":214,"TextEnd":215,"TST":216}},{"id":"p6","from":["musu_mam3.exe"],"table":{"AnimeStart":153,"AnimeStartNR":155,"AnimeStartBack":154,"AnimeStop":156,"AnimeStopClear":157,"Program":219,"AnimeStage":162,"AnimeStageEnd":163,"Wait":151,"WordInit":152,"ScriptChange":158,"ShowWindow":160,"MessageWindowChange":161,"CSL":208,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":146,"MoviePlayLoop":147,"MoviePlayLoopFade":148,"MovieStop":149,"MovieStopFade":150,"KeyWait":206,"KeyWaitMovie":207,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":99,"CgEmoteUnion":96,"CgEmoteUnionMove":97,"CgEmoteUnionAnimSet":98,"EMOTESizeSetLocal":100,"CgMidAuto":82,"MovieBlendMode":198,"CgMidBlendMode":199,"AnimeBlendMode":200,"AnimeBlendModeWide":201,"CgMidBokashi":101,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":129,"EmoteStop":130,"EmoteWaitTime":131,"CgEmoteAnimSet":127,"CgEmoteWaitAnimSet":128,"Zoom":119,"ZoomIn":124,"CFSC":126,"MoveAll":123,"MoveAllEnd":125,"CgMidSizeChange":120,"EmoteSizeChange":122,"CutIn":102,"CutOut":103,"StackCommandPlayStop":195,"StackCommandStop":193,"StackCommandLoopStop":194,"StackCommandLoopCount":183,"StackCommandSingle":181,"StackCommand":180,"CycloneSet":174,"CycloneGet":175,"CycloneStop":176,"TimeGet":164,"GSEPN":165,"SkipGet":166,"ClickGet":171,"CtrlGet":167,"MemoryGet":168,"EndingListNoGet":169,"ScriptFind":170,"DicwordButton":173,"PrincessSelect":209,"DebugCgListOn":177,"DebugMovieListOn":178,"DebugMemoryListOn":179,"MapLoad":209,"OsawariLoad":210,"EffectNowait":106,"EffectShakeStop":111,"EffectBokashi":108,"EFENV":112,"EFENVSTOP":113,"EFENVSTOPNR":114,"ColorFill":116,"Dark":117,"Light":118,"MusicPlay":132,"MusicStop":133,"MusicStopFade":134,"WPD":142,"WS":143,"SoundEffectPlayLoopStop":137,"SoundEffectPlayLoopABCD":138,"SEPLADTalk":139,"SoundEffectPlayLoopStopABCD":140,"SoundEffectPlayLoopStopABCDALL":141,"VOICEPLAY":144,"VOICESTOP":145,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":203,"SelectDefault":204,"SelectSwitch":172,"ClearT":159,"TextSet":215,"TextEnd":216,"TST":217}},{"id":"p7","from":["kabe3 - コピー.exe"],"table":{"AnimeStart":154,"AnimeStartNR":156,"AnimeStartBack":155,"AnimeStop":157,"AnimeStopClear":158,"Program":221,"AnimeStage":163,"AnimeStageEnd":164,"Wait":152,"WordInit":153,"ScriptChange":159,"ShowWindow":161,"MessageWindowChange":162,"CSL":209,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":147,"MoviePlayLoop":148,"MoviePlayLoopFade":149,"MovieStop":150,"MovieStopFade":151,"KeyWait":207,"KeyWaitMovie":208,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"ColorLayerChange":96,"ColorLayerChangeMid":97,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":101,"CgEmoteUnion":98,"CgEmoteUnionMove":99,"CgEmoteUnionAnimSet":100,"EMOTESizeSetLocal":102,"CgMidAuto":82,"MovieBlendMode":199,"CgMidBlendMode":200,"AnimeBlendMode":201,"AnimeBlendModeWide":202,"CgMidBokashi":103,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":131,"EmoteStop":132,"EmoteWaitTime":133,"CgEmoteAnimSet":129,"CgEmoteWaitAnimSet":130,"Zoom":121,"ZoomIn":126,"CFSC":128,"MoveAll":125,"MoveAllEnd":127,"CgMidSizeChange":122,"EmoteSizeChange":124,"CutIn":104,"CutOut":105,"StackCommandPlayStop":196,"StackCommandStop":194,"StackCommandLoopStop":195,"StackCommandLoopCount":184,"StackCommandSingle":182,"StackCommand":181,"CycloneSet":175,"CycloneGet":176,"CycloneStop":177,"TimeGet":165,"GSEPN":166,"SkipGet":167,"ClickGet":172,"CtrlGet":168,"MemoryGet":169,"EndingListNoGet":170,"ScriptFind":171,"DicwordButton":174,"PrincessSelect":210,"DebugCgListOn":178,"DebugMovieListOn":179,"DebugMemoryListOn":180,"SaiminPartLoad":211,"EffectNowait":108,"EffectShakeStop":113,"EffectBokashi":110,"EFENV":114,"EFENVSTOP":115,"EFENVSTOPNR":116,"ColorFill":118,"Dark":119,"Light":120,"MusicPlay":134,"MusicStop":135,"MusicStopFade":136,"WPD":143,"WS":144,"SoundEffectPlayLoopStop":139,"SoundEffectPlayLoopABCD":140,"SoundEffectPlayLoopStopABCD":141,"SoundEffectPlayLoopStopABCDALL":142,"VOICEPLAY":145,"VOICESTOP":146,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":204,"SelectDefault":205,"SelectSwitch":173,"SelectMinigame":212,"ClearT":160,"TextSet":217,"TextEnd":218,"TST":219}},{"id":"p8","from":["tsumakan1_3.exe"],"table":{"AnimeStart":154,"AnimeStartNR":156,"AnimeStartBack":155,"AnimeStop":157,"AnimeStopClear":158,"Program":222,"AnimeStage":163,"AnimeStageEnd":164,"Wait":152,"WordInit":153,"ScriptChange":159,"ShowWindow":161,"MessageWindowChange":162,"CSL":210,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":147,"MoviePlayLoop":148,"MoviePlayLoopFade":149,"MovieStop":150,"MovieStopFade":151,"KeyWait":208,"KeyWaitMovie":209,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"ColorLayerChange":95,"ColorLayerChangeMid":96,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":97,"CgEmoteUnionSize":101,"CgEmoteUnion":98,"CgEmoteUnionMove":99,"CgEmoteUnionAnimSet":100,"EMOTESizeSetLocal":102,"CgMidAuto":82,"MovieBlendMode":200,"CgMidBlendMode":201,"AnimeBlendMode":202,"AnimeBlendModeWide":203,"CgMidBokashi":103,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":131,"EmoteStop":132,"EmoteWaitTime":133,"CgEmoteAnimSet":129,"CgEmoteWaitAnimSet":130,"Zoom":121,"ZoomIn":126,"CFSC":128,"MoveAll":125,"MoveAllEnd":127,"CgMidSizeChange":122,"EmoteSizeChange":124,"CutIn":104,"CutOut":105,"StackCommandPlayStop":197,"StackCommandStop":195,"StackCommandLoopStop":196,"StackCommandLoopCount":184,"StackCommandSingle":182,"StackCommand":181,"CycloneSet":175,"CycloneGet":176,"CycloneStop":177,"TimeGet":165,"GSEPN":166,"SkipGet":167,"ClickGet":172,"CtrlGet":168,"MemoryGet":169,"EndingListNoGet":170,"ScriptFind":171,"DicwordButton":174,"PrincessSelect":211,"DebugCgListOn":178,"DebugMovieListOn":179,"DebugMemoryListOn":180,"SaiminPartLoad":212,"EffectNowait":108,"EffectShakeStop":113,"EffectBokashi":110,"EFENV":114,"EFENVSTOP":115,"EFENVSTOPNR":116,"ColorFill":118,"Dark":119,"Light":120,"MusicPlay":134,"MusicStop":135,"MusicStopFade":136,"WPD":143,"WS":144,"SoundEffectPlayLoopStop":139,"SoundEffectPlayLoopABCD":140,"SoundEffectPlayLoopStopABCD":141,"SoundEffectPlayLoopStopABCDALL":142,"VOICEPLAY":145,"VOICESTOP":146,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":205,"SelectDefault":206,"SelectSwitch":173,"SelectMinigame":213,"ClearT":160,"TextSet":218,"TextEnd":219,"TST":220},"stackLayout":"union"},{"id":"p9","from":["crowd::anetumami2"],"table":{"AnimeStart":153,"AnimeStartNR":155,"AnimeStartBack":154,"AnimeStop":156,"AnimeStopClear":157,"Program":227,"AnimeStage":164,"AnimeStageEnd":165,"Wait":151,"WordInit":152,"ScriptChange":158,"ShowWindow":160,"SelectThumbOn":162,"SelectThumbOff":163,"MessageWindowChange":161,"CSL":211,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":146,"MoviePlayLoop":147,"MoviePlayLoopFade":148,"MovieStop":149,"MovieStopFade":150,"KeyWait":209,"KeyWaitMovie":210,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":99,"CgEmoteUnion":96,"CgEmoteUnionMove":97,"CgEmoteUnionAnimSet":98,"EMOTESizeSetLocal":100,"CgMidAuto":82,"MovieBlendMode":201,"CgMidBlendMode":202,"AnimeBlendMode":203,"AnimeBlendModeWide":204,"CgMidBokashi":101,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":129,"EmoteStop":130,"EmoteWaitTime":131,"CgEmoteAnimSet":127,"CgEmoteWaitAnimSet":128,"Zoom":119,"ZoomIn":124,"CFSC":126,"MoveAll":123,"MoveAllEnd":125,"CgMidSizeChange":120,"EmoteSizeChange":122,"CutIn":102,"CutOut":103,"StackCommandPlayStop":198,"StackCommandStop":195,"StackCommandLoopStop":197,"StackCommandLoopCount":185,"StackCommandSingle":183,"StackCommand":182,"CycloneSet":176,"CycloneGet":177,"CycloneStop":178,"TimeGet":166,"GSEPN":167,"SkipGet":168,"ClickGet":173,"CtrlGet":169,"MemoryGet":170,"EndingListNoGet":171,"ScriptFind":172,"DicwordButton":175,"PrincessSelect":212,"DebugCgListOn":179,"DebugMovieListOn":180,"DebugMemoryListOn":181,"EffectNowait":106,"EffectShakeStop":111,"EffectBokashi":108,"EFENV":112,"EFENVSTOP":113,"EFENVSTOPNR":114,"ColorFill":116,"Dark":117,"Light":118,"MusicPlay":132,"MusicStop":133,"MusicStopFade":134,"WPD":142,"WS":143,"SoundEffectPlayLoopStop":137,"SoundEffectPlayLoopABCD":138,"SEPLADTalk":139,"SoundEffectPlayLoopStopABCD":140,"SoundEffectPlayLoopStopABCDALL":141,"VOICEPLAY":144,"VOICESTOP":145,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":206,"SelectDefault":207,"SelectSwitch":174,"SelectCustomOn":214,"SelectCustomOff":215,"SelectCustomParts":216,"SelectCustomItem":217,"SelectCustomTextColor":218,"ClearT":159,"TextSet":223,"TextEnd":224,"TST":225}},{"id":"p10","from":["crowd::musu_mama4"],"table":{"AnimeStart":152,"AnimeStartNR":154,"AnimeStartBack":153,"AnimeStop":155,"AnimeStopClear":156,"Program":218,"AnimeStage":161,"AnimeStageEnd":162,"Wait":150,"WordInit":151,"ScriptChange":157,"ShowWindow":159,"MessageWindowChange":160,"CSL":207,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":143,"MoviePlayLoop":144,"MoviePlayLoopFade":145,"MovieStop":146,"MovieStopFade":147,"KeyWait":205,"KeyWaitMovie":206,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"CgEmoteUnion":95,"CgEmoteUnionMove":96,"CgEmoteUnionAnimSet":97,"EMOTESizeSetLocal":98,"CgMidAuto":82,"MovieBlendMode":197,"CgMidBlendMode":198,"AnimeBlendMode":199,"AnimeBlendModeWide":200,"CgMidBokashi":99,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":127,"EmoteStop":128,"EmoteWaitTime":129,"CgEmoteAnimSet":125,"CgEmoteWaitAnimSet":126,"Zoom":117,"ZoomIn":122,"CFSC":124,"MoveAll":121,"MoveAllEnd":123,"CgMidSizeChange":118,"EmoteSizeChange":120,"CutIn":100,"CutOut":101,"StackCommandPlayStop":194,"StackCommandStop":192,"StackCommandLoopStop":193,"StackCommandLoopCount":182,"StackCommandSingle":180,"StackCommand":179,"CycloneSet":173,"CycloneGet":174,"CycloneStop":175,"TimeGet":163,"GSEPN":164,"SkipGet":165,"ClickGet":170,"CtrlGet":166,"MemoryGet":167,"EndingListNoGet":168,"ScriptFind":169,"DicwordButton":172,"PrincessSelect":208,"DebugCgListOn":176,"DebugMovieListOn":177,"DebugMemoryListOn":178,"EffectNowait":104,"EffectShakeStop":109,"EffectBokashi":106,"EFENV":110,"EFENVSTOP":111,"EFENVSTOPNR":112,"ColorFill":114,"Dark":115,"Light":116,"MusicPlay":130,"MusicStop":131,"MusicStopFade":132,"WPD":139,"WS":140,"SoundEffectPlayLoopStop":135,"SoundEffectPlayLoopABCD":136,"SoundEffectPlayLoopStopABCD":137,"SoundEffectPlayLoopStopABCDALL":138,"VOICEPLAY":141,"VOICESTOP":142,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":202,"SelectDefault":203,"SelectSwitch":171,"ClearT":158,"TextSet":214,"TextEnd":215,"TST":216}},{"id":"p11","from":["crowd::musu_mam"],"table":{"AnimeStart":152,"AnimeStartNR":154,"AnimeStartBack":153,"AnimeStop":155,"AnimeStopClear":156,"Program":218,"AnimeStage":161,"AnimeStageEnd":162,"Wait":150,"WordInit":151,"ScriptChange":157,"ShowWindow":159,"MessageWindowChange":160,"CSL":207,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":145,"MoviePlayLoop":146,"MoviePlayLoopFade":147,"MovieStop":148,"MovieStopFade":149,"KeyWait":205,"KeyWaitMovie":206,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":99,"CgEmoteUnion":96,"CgEmoteUnionMove":97,"CgEmoteUnionAnimSet":98,"EMOTESizeSetLocal":100,"CgMidAuto":82,"MovieBlendMode":197,"CgMidBlendMode":198,"AnimeBlendMode":199,"AnimeBlendModeWide":209,"CgMidBokashi":101,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":129,"EmoteStop":130,"EmoteWaitTime":131,"CgEmoteAnimSet":127,"CgEmoteWaitAnimSet":128,"Zoom":119,"ZoomIn":124,"CFSC":126,"MoveAll":123,"MoveAllEnd":125,"CgMidSizeChange":120,"EmoteSizeChange":122,"CutIn":102,"CutOut":103,"StackCommandPlayStop":194,"StackCommandStop":192,"StackCommandLoopStop":193,"StackCommandLoopCount":182,"StackCommandSingle":180,"StackCommand":179,"CycloneSet":173,"CycloneGet":174,"CycloneStop":175,"TimeGet":163,"GSEPN":164,"SkipGet":165,"ClickGet":170,"CtrlGet":166,"MemoryGet":167,"EndingListNoGet":168,"ScriptFind":169,"DicwordButton":172,"PrincessSelect":208,"DebugCgListOn":176,"DebugMovieListOn":177,"DebugMemoryListOn":178,"EffectNowait":106,"EffectShakeStop":111,"EffectBokashi":108,"EFENV":112,"EFENVSTOP":113,"EFENVSTOPNR":114,"ColorFill":116,"Dark":117,"Light":118,"MusicPlay":132,"MusicStop":133,"MusicStopFade":134,"WPD":141,"WS":142,"SoundEffectPlayLoopStop":137,"SoundEffectPlayLoopABCD":138,"SoundEffectPlayLoopStopABCD":139,"SoundEffectPlayLoopStopABCDALL":140,"VOICEPLAY":143,"VOICESTOP":144,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":202,"SelectDefault":203,"SelectSwitch":171,"ClearT":158,"TextSet":214,"TextEnd":215,"TST":216}},{"id":"p12","from":["crowd::bokudaka"],"table":{"AnimeStart":152,"AnimeStartNR":154,"AnimeStartBack":153,"AnimeStop":155,"AnimeStopClear":156,"Program":220,"AnimeStage":161,"AnimeStageEnd":162,"Wait":150,"WordInit":151,"ScriptChange":157,"ShowWindow":159,"MessageWindowChange":160,"CSL":205,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":143,"MoviePlayLoop":144,"MoviePlayLoopFade":145,"MovieStop":146,"MovieStopFade":147,"KeyWait":203,"KeyWaitMovie":204,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"CgEmoteUnion":95,"CgEmoteUnionMove":96,"CgEmoteUnionAnimSet":97,"EMOTESizeSetLocal":98,"CgMidAuto":82,"CgMidBokashi":99,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":127,"EmoteStop":128,"EmoteWaitTime":129,"CgEmoteAnimSet":125,"CgEmoteWaitAnimSet":126,"Zoom":117,"ZoomIn":122,"CFSC":124,"MoveAll":121,"MoveAllEnd":123,"CgMidSizeChange":118,"EmoteSizeChange":120,"CutIn":100,"CutOut":101,"StackCommandPlayStop":194,"StackCommandStop":192,"StackCommandLoopStop":193,"StackCommandLoopCount":182,"StackCommandSingle":180,"StackCommand":179,"CycloneSet":173,"CycloneGet":174,"CycloneStop":175,"TimeGet":163,"GSEPN":164,"SkipGet":165,"ClickGet":170,"CtrlGet":166,"MemoryGet":167,"EndingListNoGet":168,"ScriptFind":169,"DicwordButton":172,"PrincessSelect":206,"DebugCgListOn":176,"DebugMovieListOn":177,"DebugMemoryListOn":178,"SaiminPartLoad":207,"EffectNowait":104,"EffectShakeStop":109,"EffectBokashi":106,"EFENV":110,"EFENVSTOP":111,"EFENVSTOPNR":112,"ColorFill":114,"Dark":115,"Light":116,"MusicPlay":130,"MusicStop":131,"MusicStopFade":132,"WPD":139,"WS":140,"SoundEffectPlayLoopStop":135,"SoundEffectPlayLoopABCD":136,"SoundEffectPlayLoopStopABCD":137,"SoundEffectPlayLoopStopABCDALL":138,"VOICEPLAY":141,"VOICESTOP":142,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":200,"SelectDefault":201,"SelectSwitch":171,"ClearT":158,"TextSet":214,"TextEnd":215,"TST":216,"SelectMinigame":208}},{"id":"p13","from":["crowd::rintuma"],"table":{"AnimeStart":155,"AnimeStartNR":157,"AnimeStartBack":156,"AnimeStop":158,"AnimeStopClear":159,"Program":228,"AnimeStage":164,"AnimeStageEnd":165,"Wait":153,"WordInit":154,"ScriptChange":160,"ShowWindow":162,"MessageWindowChange":163,"CSL":211,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":148,"MoviePlayLoop":149,"MoviePlayLoopFade":150,"MovieStop":151,"MovieStopFade":152,"KeyWait":209,"KeyWaitMovie":210,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"ColorLayerChange":96,"ColorLayerChangeMid":97,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":101,"CgEmoteUnion":98,"CgEmoteUnionMove":99,"CgEmoteUnionAnimSet":100,"EMOTESizeSetLocal":102,"CgMidAuto":82,"MovieBlendMode":201,"CgMidBlendMode":202,"AnimeBlendMode":203,"AnimeBlendModeWide":204,"CgMidBokashi":103,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":131,"EmoteStop":132,"EmoteWaitTime":133,"CgEmoteAnimSet":129,"CgEmoteWaitAnimSet":130,"Zoom":121,"ZoomIn":126,"CFSC":128,"MoveAll":125,"MoveAllEnd":127,"CgMidSizeChange":122,"EmoteSizeChange":124,"CutIn":104,"CutOut":105,"StackCommandPlayStop":197,"StackCommandStop":195,"StackCommandLoopStop":196,"StackCommandLoopCount":185,"StackCommandSingle":183,"StackCommand":182,"CycloneSet":176,"CycloneGet":177,"CycloneStop":178,"TimeGet":166,"GSEPN":167,"SkipGet":168,"ClickGet":173,"CtrlGet":169,"MemoryGet":170,"EndingListNoGet":171,"ScriptFind":172,"DicwordButton":175,"PrincessSelect":212,"DebugCgListOn":179,"DebugMovieListOn":180,"DebugMemoryListOn":181,"SaiminPartLoad":213,"EffectNowait":108,"EffectShakeStop":113,"EffectBokashi":110,"EFENV":114,"EFENVSTOP":115,"EFENVSTOPNR":116,"ColorFill":118,"Dark":119,"Light":120,"MusicPlay":134,"MusicStop":135,"MusicStopFade":136,"WPD":144,"WS":145,"SoundEffectPlayLoopStop":139,"SoundEffectPlayLoopABCD":140,"SEPLADTalk":141,"SoundEffectPlayLoopStopABCD":142,"SoundEffectPlayLoopStopABCDALL":143,"VOICEPLAY":146,"VOICESTOP":147,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":206,"SelectDefault":207,"SelectSwitch":174,"SelectMinigame":214,"SelectCustomOn":215,"SelectCustomOff":216,"SelectCustomParts":217,"SelectCustomItem":218,"SelectCustomTextColor":219,"ClearT":161,"TextSet":224,"TextEnd":225,"TST":226}},{"id":"p14","from":["mamalove-embedded"],"table":{"AnimeStart":153,"AnimeStartNR":155,"AnimeStartBack":154,"AnimeStop":156,"AnimeStopClear":157,"Program":226,"AnimeStage":164,"AnimeStageEnd":165,"Wait":151,"WordInit":152,"ScriptChange":158,"ShowWindow":160,"SelectThumbOn":162,"SelectThumbOff":163,"MessageWindowChange":161,"CSL":210,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":146,"MoviePlayLoop":147,"MoviePlayLoopFade":148,"MovieStop":149,"MovieStopFade":150,"KeyWait":208,"KeyWaitMovie":209,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":99,"CgEmoteUnion":96,"CgEmoteUnionMove":97,"CgEmoteUnionAnimSet":98,"EMOTESizeSetLocal":100,"CgMidAuto":82,"MovieBlendMode":200,"CgMidBlendMode":201,"AnimeBlendMode":202,"AnimeBlendModeWide":203,"CgMidBokashi":101,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":129,"EmoteStop":130,"EmoteWaitTime":131,"CgEmoteAnimSet":127,"CgEmoteWaitAnimSet":128,"Zoom":119,"ZoomIn":124,"CFSC":126,"MoveAll":123,"MoveAllEnd":125,"CgMidSizeChange":120,"EmoteSizeChange":122,"CutIn":102,"CutOut":103,"StackCommandPlayStop":197,"StackCommandStop":195,"StackCommandLoopStop":196,"StackCommandLoopCount":185,"StackCommandSingle":183,"StackCommand":182,"CycloneSet":176,"CycloneGet":177,"CycloneStop":178,"TimeGet":166,"GSEPN":167,"SkipGet":168,"ClickGet":173,"CtrlGet":169,"MemoryGet":170,"EndingListNoGet":171,"ScriptFind":172,"DicwordButton":175,"PrincessSelect":211,"DebugCgListOn":179,"DebugMovieListOn":180,"DebugMemoryListOn":181,"MapLoad":211,"OsawariLoad":212,"EffectNowait":106,"EffectShakeStop":111,"EffectBokashi":108,"EFENV":112,"EFENVSTOP":113,"EFENVSTOPNR":114,"ColorFill":116,"Dark":117,"Light":118,"MusicPlay":132,"MusicStop":133,"MusicStopFade":134,"WPD":142,"WS":143,"SoundEffectPlayLoopStop":137,"SoundEffectPlayLoopABCD":138,"SEPLADTalk":139,"SoundEffectPlayLoopStopABCD":140,"SoundEffectPlayLoopStopABCDALL":141,"VOICEPLAY":144,"VOICESTOP":145,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":205,"SelectDefault":206,"SelectSwitch":174,"SelectCustomOn":213,"SelectCustomOff":214,"SelectCustomParts":215,"SelectCustomItem":216,"SelectCustomTextColor":217,"ClearT":159,"TextSet":222,"TextEnd":223,"TST":224}},{"id":"p15","from":["g01"],"table":{"AnimeStartNR":153,"AnimeStartBack":152,"AnimeStop":154,"AnimeStopClear":155,"Program":225,"AnimeStage":162,"AnimeStageEnd":163,"Wait":151,"ScriptChange":156,"ShowWindow":158,"SelectThumbOn":160,"SelectThumbOff":161,"MessageWindowChange":159,"CSL":209,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":146,"MoviePlayLoop":147,"MoviePlayLoopFade":148,"MovieStop":149,"MovieStopFade":150,"KeyWait":207,"KeyWaitMovie":208,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":99,"CgEmoteUnion":96,"CgEmoteUnionMove":97,"CgEmoteUnionAnimSet":98,"EMOTESizeSetLocal":100,"CgMidAuto":82,"MovieBlendMode":199,"CgMidBlendMode":200,"AnimeBlendMode":201,"AnimeBlendModeWide":202,"CgMidBokashi":101,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":129,"EmoteStop":130,"EmoteWaitTime":131,"CgEmoteAnimSet":127,"CgEmoteWaitAnimSet":128,"Zoom":119,"ZoomIn":124,"CFSC":126,"MoveAll":123,"MoveAllEnd":125,"CgMidSizeChange":120,"EmoteSizeChange":122,"CutIn":102,"CutOut":103,"StackCommandPlayStop":196,"StackCommandStop":193,"StackCommandLoopStop":195,"StackCommandLoopCount":183,"StackCommandSingle":181,"StackCommand":180,"CycloneSet":174,"CycloneGet":175,"CycloneStop":176,"TimeGet":164,"GSEPN":165,"SkipGet":166,"ClickGet":171,"CtrlGet":167,"MemoryGet":168,"EndingListNoGet":169,"ScriptFind":170,"DicwordButton":173,"PrincessSelect":210,"DebugCgListOn":177,"DebugMovieListOn":178,"DebugMemoryListOn":179,"EffectNowait":106,"EffectShakeStop":111,"EffectBokashi":108,"EFENV":112,"EFENVSTOP":113,"EFENVSTOPNR":114,"ColorFill":116,"Dark":117,"Light":118,"MusicPlay":132,"MusicStop":133,"MusicStopFade":134,"WPD":142,"WS":143,"SoundEffectPlayLoopStop":137,"SoundEffectPlayLoopABCD":138,"SEPLADTalk":139,"SoundEffectPlayLoopStopABCD":140,"SoundEffectPlayLoopStopABCDALL":141,"VOICEPLAY":144,"VOICESTOP":145,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":204,"SelectDefault":205,"SelectSwitch":172,"SelectCustomOn":212,"SelectCustomOff":213,"SelectCustomParts":214,"SelectCustomItem":215,"SelectCustomTextColor":216,"ClearT":157,"TextSet":221,"TextEnd":222,"TST":223}},{"id":"p16","from":["g04"],"table":{"AnimeStart":152,"AnimeStartNR":154,"AnimeStartBack":153,"AnimeStop":155,"AnimeStopClear":156,"Program":220,"AnimeStage":161,"AnimeStageEnd":162,"Wait":150,"WordInit":151,"ScriptChange":157,"ShowWindow":159,"MessageWindowChange":160,"CSL":205,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":143,"MoviePlayLoop":144,"MoviePlayLoopFade":145,"MovieStop":146,"MovieStopFade":147,"KeyWait":203,"KeyWaitMovie":204,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"CgEmoteUnion":95,"CgEmoteUnionMove":96,"CgEmoteUnionAnimSet":97,"EMOTESizeSetLocal":98,"CgMidAuto":82,"CgMidBokashi":99,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":127,"EmoteStop":128,"EmoteWaitTime":129,"CgEmoteAnimSet":125,"CgEmoteWaitAnimSet":126,"Zoom":117,"ZoomIn":122,"CFSC":124,"MoveAll":121,"MoveAllEnd":123,"CgMidSizeChange":118,"EmoteSizeChange":120,"CutIn":100,"CutOut":101,"StackCommandPlayStop":194,"StackCommandStop":192,"StackCommandLoopStop":193,"StackCommandLoopCount":182,"StackCommandSingle":180,"StackCommand":179,"CycloneSet":173,"CycloneGet":174,"CycloneStop":175,"TimeGet":163,"GSEPN":164,"SkipGet":165,"ClickGet":170,"CtrlGet":166,"MemoryGet":167,"EndingListNoGet":168,"ScriptFind":169,"DicwordButton":172,"PrincessSelect":206,"DebugCgListOn":176,"DebugMovieListOn":177,"DebugMemoryListOn":178,"EffectNowait":104,"EffectShakeStop":109,"EffectBokashi":106,"EFENV":110,"EFENVSTOP":111,"EFENVSTOPNR":112,"ColorFill":114,"Dark":115,"Light":116,"MusicPlay":130,"MusicStop":131,"MusicStopFade":132,"WPD":139,"WS":140,"SoundEffectPlayLoopStop":135,"SoundEffectPlayLoopABCD":136,"SoundEffectPlayLoopStopABCD":137,"SoundEffectPlayLoopStopABCDALL":138,"VOICEPLAY":141,"VOICESTOP":142,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":200,"SelectDefault":201,"SelectSwitch":171,"ClearT":158,"TextSet":214,"TextEnd":215,"TST":216,"SelectMinigame":208,"OsawariLoad":207}},{"id":"p17","from":["g07"],"table":{"AnimeStartNR":153,"AnimeStartBack":152,"AnimeStop":154,"AnimeStopClear":155,"Program":219,"AnimeStage":162,"AnimeStageEnd":163,"Wait":151,"ScriptChange":156,"ShowWindow":158,"SelectThumbOn":160,"SelectThumbOff":161,"MessageWindowChange":159,"CSL":208,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":146,"MoviePlayLoop":147,"MoviePlayLoopFade":148,"MovieStop":149,"MovieStopFade":150,"KeyWait":206,"KeyWaitMovie":207,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":99,"CgEmoteUnion":96,"CgEmoteUnionMove":97,"CgEmoteUnionAnimSet":98,"EMOTESizeSetLocal":100,"CgMidAuto":82,"MovieBlendMode":198,"CgMidBlendMode":199,"AnimeBlendMode":200,"AnimeBlendModeWide":201,"CgMidBokashi":101,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":129,"EmoteStop":130,"EmoteWaitTime":131,"CgEmoteAnimSet":127,"CgEmoteWaitAnimSet":128,"Zoom":119,"ZoomIn":124,"CFSC":126,"MoveAll":123,"MoveAllEnd":125,"CgMidSizeChange":120,"EmoteSizeChange":122,"CutIn":102,"CutOut":103,"StackCommandPlayStop":195,"StackCommandStop":193,"StackCommandLoopStop":194,"StackCommandLoopCount":183,"StackCommandSingle":181,"StackCommand":180,"CycloneSet":174,"CycloneGet":175,"CycloneStop":176,"TimeGet":164,"GSEPN":165,"SkipGet":166,"ClickGet":171,"CtrlGet":167,"MemoryGet":168,"EndingListNoGet":169,"ScriptFind":170,"DicwordButton":173,"PrincessSelect":209,"DebugCgListOn":177,"DebugMovieListOn":178,"DebugMemoryListOn":179,"EffectNowait":106,"EffectShakeStop":111,"EffectBokashi":108,"EFENV":112,"EFENVSTOP":113,"EFENVSTOPNR":114,"ColorFill":116,"Dark":117,"Light":118,"MusicPlay":132,"MusicStop":133,"MusicStopFade":134,"WPD":142,"WS":143,"SoundEffectPlayLoopStop":137,"SoundEffectPlayLoopABCD":138,"SEPLADTalk":139,"SoundEffectPlayLoopStopABCD":140,"SoundEffectPlayLoopStopABCDALL":141,"VOICEPLAY":144,"VOICESTOP":145,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":203,"SelectDefault":204,"SelectSwitch":172,"ClearT":157,"TextSet":215,"TextEnd":216,"TST":217}},{"id":"p18","from":["g19"],"table":{"AnimeStartNR":153,"AnimeStartBack":152,"AnimeStop":154,"AnimeStopClear":155,"Program":220,"AnimeStage":162,"AnimeStageEnd":163,"Wait":151,"ScriptChange":156,"ShowWindow":158,"SelectThumbOn":160,"SelectThumbOff":161,"MessageWindowChange":159,"CSL":209,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":146,"MoviePlayLoop":147,"MoviePlayLoopFade":148,"MovieStop":149,"MovieStopFade":150,"KeyWait":207,"KeyWaitMovie":208,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":95,"CgEmoteUnionSize":99,"CgEmoteUnion":96,"CgEmoteUnionMove":97,"CgEmoteUnionAnimSet":98,"EMOTESizeSetLocal":100,"CgMidAuto":82,"MovieBlendMode":199,"CgMidBlendMode":200,"AnimeBlendMode":201,"AnimeBlendModeWide":202,"CgMidBokashi":101,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":129,"EmoteStop":130,"EmoteWaitTime":131,"CgEmoteAnimSet":127,"CgEmoteWaitAnimSet":128,"Zoom":119,"ZoomIn":124,"CFSC":126,"MoveAll":123,"MoveAllEnd":125,"CgMidSizeChange":120,"EmoteSizeChange":122,"CutIn":102,"CutOut":103,"StackCommandPlayStop":196,"StackCommandStop":193,"StackCommandLoopStop":195,"StackCommandLoopCount":183,"StackCommandSingle":181,"StackCommand":180,"CycloneSet":174,"CycloneGet":175,"CycloneStop":176,"TimeGet":164,"GSEPN":165,"SkipGet":166,"ClickGet":171,"CtrlGet":167,"MemoryGet":168,"EndingListNoGet":169,"ScriptFind":170,"DicwordButton":173,"PrincessSelect":210,"DebugCgListOn":177,"DebugMovieListOn":178,"DebugMemoryListOn":179,"EffectNowait":106,"EffectShakeStop":111,"EffectBokashi":108,"EFENV":112,"EFENVSTOP":113,"EFENVSTOPNR":114,"ColorFill":116,"Dark":117,"Light":118,"MusicPlay":132,"MusicStop":133,"MusicStopFade":134,"WPD":142,"WS":143,"SoundEffectPlayLoopStop":137,"SoundEffectPlayLoopABCD":138,"SEPLADTalk":139,"SoundEffectPlayLoopStopABCD":140,"SoundEffectPlayLoopStopABCDALL":141,"VOICEPLAY":144,"VOICESTOP":145,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":204,"SelectDefault":205,"SelectSwitch":172,"ClearT":157,"TextSet":216,"TextEnd":217,"TST":218}},{"id":"p19","from":["g27"],"table":{"AnimeStart":154,"AnimeStartNR":156,"AnimeStartBack":155,"AnimeStop":157,"AnimeStopClear":158,"Program":222,"AnimeStage":163,"AnimeStageEnd":164,"Wait":152,"ScriptChange":159,"ShowWindow":161,"MessageWindowChange":162,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":147,"MoviePlayLoop":148,"MoviePlayLoopFade":149,"MovieStop":150,"MovieStopFade":151,"KeyWait":208,"KeyWaitMovie":209,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"EmoteRotSet":97,"CgEmoteUnionSize":101,"CgEmoteUnion":98,"CgEmoteUnionMove":99,"CgEmoteUnionAnimSet":100,"EMOTESizeSetLocal":102,"CgMidAuto":82,"MovieBlendMode":200,"CgMidBlendMode":201,"AnimeBlendMode":202,"AnimeBlendModeWide":203,"CgMidBokashi":103,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":131,"EmoteStop":132,"EmoteWaitTime":133,"CgEmoteAnimSet":129,"CgEmoteWaitAnimSet":130,"Zoom":121,"ZoomIn":126,"CFSC":128,"MoveAll":125,"MoveAllEnd":127,"CgMidSizeChange":122,"EmoteSizeChange":124,"CutIn":104,"CutOut":105,"StackCommandPlayStop":197,"StackCommandStop":195,"StackCommandLoopStop":196,"StackCommandLoopCount":184,"StackCommandSingle":182,"StackCommand":181,"CycloneSet":175,"CycloneGet":176,"CycloneStop":177,"TimeGet":165,"GSEPN":166,"SkipGet":167,"ClickGet":172,"CtrlGet":168,"MemoryGet":169,"EndingListNoGet":170,"ScriptFind":171,"DicwordButton":174,"PrincessSelect":211,"DebugCgListOn":178,"DebugMovieListOn":179,"DebugMemoryListOn":180,"SaiminPartLoad":212,"EffectNowait":108,"EffectShakeStop":113,"EffectBokashi":110,"EFENVSTOPNR":116,"ColorFill":118,"MusicPlay":134,"MusicStop":135,"MusicStopFade":136,"WPD":143,"WS":144,"SoundEffectPlayLoopStop":139,"SoundEffectPlayLoopABCD":140,"SoundEffectPlayLoopStopABCD":141,"SoundEffectPlayLoopStopABCDALL":142,"VOICEPLAY":145,"VOICESTOP":146,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectSwitch":173,"SelectMinigame":213,"SelectDefault":206,"ClearT":160,"TextSet":218,"TextEnd":219,"TST":220,"SelectPrint":205},"stackLayout":"union"},{"id":"p20","from":["g32"],"table":{"AnimeStart":152,"AnimeStartNR":154,"AnimeStartBack":153,"AnimeStop":155,"AnimeStopClear":156,"Program":219,"AnimeStage":161,"AnimeStageEnd":162,"Wait":150,"WordInit":151,"ScriptChange":157,"ShowWindow":159,"MessageWindowChange":160,"CSL":208,"Label":10,"Goto":11,"Gosub":12,"Return":13,"SkipStop":14,"AutoStop":15,"SaveStatus":20,"AutoSave":21,"FlagListOn":72,"FlowAutoSave":22,"FlagRand":38,"F2FRand":57,"FlagAdd":25,"FlagMul":27,"FlagDiv":28,"FlagExc":29,"FlagSub":26,"FlagSet":30,"FlagGetMovie":34,"FlagCg":31,"FlagDic":32,"FlagAnime":33,"MoviePlay":143,"MoviePlayLoop":144,"MoviePlayLoopFade":145,"MovieStop":146,"MovieStopFade":147,"KeyWait":206,"KeyWaitMovie":207,"CgFull":75,"CgFullBokashi":79,"CgFullMove":77,"CgFullAxeMove":78,"CgFullRep":76,"CgFullLoop":80,"CgFullLoopStop":81,"ColorFilter":93,"ColorFilterColor":94,"CgMidPos":83,"EmoteCgMidPos":84,"CgMidRow":85,"CgEmoteUnion":95,"CgEmoteUnionMove":96,"CgEmoteUnionAnimSet":97,"EMOTESizeSetLocal":98,"CgMidAuto":82,"MovieBlendMode":197,"CgMidBlendMode":198,"AnimeBlendMode":199,"AnimeBlendModeWide":200,"CgMidBokashi":99,"CgMidReplace":86,"CgMidClear":87,"CgMidShow":88,"CgMidMove":89,"CgMidAxeMove":90,"EmoteCgMidMove":91,"CgMidMoveBR":92,"EmoteStack":127,"EmoteStop":128,"EmoteWaitTime":129,"CgEmoteAnimSet":125,"CgEmoteWaitAnimSet":126,"Zoom":117,"ZoomIn":122,"CFSC":124,"MoveAll":121,"MoveAllEnd":123,"CgMidSizeChange":118,"EmoteSizeChange":120,"CutIn":100,"CutOut":101,"StackCommandPlayStop":194,"StackCommandStop":192,"StackCommandLoopStop":193,"StackCommandLoopCount":182,"StackCommandSingle":180,"StackCommand":179,"CycloneSet":173,"CycloneGet":174,"CycloneStop":175,"TimeGet":163,"GSEPN":164,"SkipGet":165,"ClickGet":170,"CtrlGet":166,"MemoryGet":167,"EndingListNoGet":168,"ScriptFind":169,"DicwordButton":172,"PrincessSelect":209,"DebugCgListOn":176,"DebugMovieListOn":177,"DebugMemoryListOn":178,"EffectNowait":104,"EffectShakeStop":109,"EffectBokashi":106,"EFENV":110,"EFENVSTOP":111,"EFENVSTOPNR":112,"ColorFill":114,"Dark":115,"Light":116,"MusicPlay":130,"MusicStop":131,"MusicStopFade":132,"WPD":139,"WS":140,"SoundEffectPlayLoopStop":135,"SoundEffectPlayLoopABCD":136,"SoundEffectPlayLoopStopABCD":137,"SoundEffectPlayLoopStopABCDALL":138,"VOICEPLAY":141,"VOICESTOP":142,"VideoStart":2,"VideoEnd":3,"EndingEnd":4,"FlowChartEnd":5,"SelectPrint":202,"SelectDefault":203,"SelectSwitch":171,"ClearT":158,"TextSet":215,"TextEnd":216,"TST":217}}]
const CROWD = (() => {
  const MAX = 512 * 1024 * 1024
  const sjis = new TextDecoder('shift_jis')

  const isCrowdEncrypted = (b) => b?.length >= 20 && b[0] === 0 && b[1] === 0 && b[2] === 0 && b[3] === 1

  function crowdDecrypt(input) {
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
  function crowdOpcodes(exe) {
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

  function crowdSpec(table, { valueTypeBase = 0x40, stackLayout = 'classic' } = {}) {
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
  function decodeSce(plain, table, { maxOps = 400000, valueTypeBase = 0x40, stackLayout = 'classic', textEncoding } = {}) {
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

  // ---------- opcode table without a readable exe ----------
  // Protected (packed) exes hide the compiler table. Engine builds differ by a few contiguous renumbered runs, so
  // start from the known build profiles and repair: move one run of opcodes so that the instruction where decoding
  // stopped becomes valid, keep the variant that decodes furthest, and repeat until the whole program decodes with
  // every jump on an instruction. Each attempt re-decodes only from the first instruction whose opcode changed meaning.
  // Semantic check for inferred tables: the string pool is built from the script (deduplicated), so a correct decode
  // references every string (0 unreferenced on all verified builds); misaligned decodes that still parse leave some unreferenced.
  // string-argument positions per command, from the operand layouts (Text / Select handled separately)
  const STR_ARGS = Object.assign(Object.fromEntries(Object.entries(A).map(([k, kinds]) => [k, kinds.flatMap((x, i) => (x === 'str' ? [i] : []))]).filter(([, v]) => v.length)), { Text: 'text', Select: 'select' })
  function crowdStringCoverage(program) {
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
  function crowdInferTable(plain, profiles, { rounds = 14, maxDelta = 10, beam = 4, budgetMs = 180000 } = {}) {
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

  return { crowdDecrypt, crowdOpcodes, decodeSce, crowdInferTable, crowdStringCoverage }
})()
export const crowdLayoutEngine = CROWD
export async function crowdLayoutOpcodes(sce, exes, { budgetMs = 120000 } = {}) {
  // sce: Buffer of *_sce.dat; exes: [{ name, data }]. Returns { source, exe?, profile?, repairs, table }.
  const plain = CROWD.crowdDecrypt(sce)
  if (plain.length < 8 || plain.readUInt32LE(0) < 8 || plain.readUInt32LE(0) > plain.length || plain.readUInt32LE(4) > plain.length) throw new Error('早期 CROWD 剧本格式（sce.dat 没有标签表 / 字符串池头）暂不支持')
  const exeTables = [],diagnostics=[]
  for (const exe of exes) {
    let table
    try { table = CROWD.crowdOpcodes(exe.data) } catch(e) {diagnostics.push(exe.name+': '+e.message); continue }
    let furthest={at:-1,message:''}
    for(const valueTypeBase of[0x40,0x3f])for(const stackLayout of['classic','union'])try{
      const program=CROWD.decodeSce(plain,table,{valueTypeBase,stackLayout})
      if(CROWD.crowdStringCoverage(program).unreferenced===0)return{source:'exe',exe:exe.name,repairs:[],table,valueTypeBase,stackLayout,textEncoding:program.textEncoding||'shift_jis'}
    }catch(e){const at=Number(/@(\d+)/.exec(e.message)?.[1]||0);if(at>furthest.at)furthest={at,message:e.message}}
    diagnostics.push(exe.name+': 命令表 '+Object.keys(table).length+' 项；'+furthest.message)
    exeTables.push({ id: 'exe:' + exe.name, table })
  }
  let r
  try{r=CROWD.crowdInferTable(plain, [...exeTables, ...CROWD_PROFILES], { budgetMs })}catch(e){throw new Error(e.message+(diagnostics.length?'；程序检查：'+diagnostics.slice(0,6).join(' / '):''),{cause:e})}
  return { source: 'inferred', profile: r.profile, repairs: r.repairs, table: r.table, valueTypeBase:r.valueTypeBase, stackLayout:r.stackLayout, textEncoding:r.program.textEncoding||'shift_jis' }
}
