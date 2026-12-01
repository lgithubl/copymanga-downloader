# KKC6 / WBC2 / straysheep1：采集与通用接入分析

2026-12-02。当前完成格式/数据分析，**尚未新增播放适配器，不代表三作已能导入播放**。

## 采集范围与证据

- 采集分支 `vibe-test-20261008`，首轮 `b553639`（v3.26）、定向补件 `8f4d041`（v3.27）。NAS 目录只读，不执行游戏或 DLL。
- 首轮上传 `gal-collect-20261201-092901-3a022638-truenas_`；补件 `gal-collect-20261201-093527-1e71dee0-truenas_`。已下载到 `.cache/gal-dec02-three/`，逐段校验 SHA-256。
- 补件原始字节：KKC6 15,990,242；WBC2 9,786,787；straysheep1 11,260,644。只采元数据/剧本、少量图像及必要静态代码，没有全收纹理/语音包。没有新增项目依赖或运行时下载。

## KKC6：Unity / WAdvSystem 表驱动

- 目录实际标题：くりくりクリニック～恵体女医の躾け方～。Unity 2021.3.45f2，Mono 程序集，Addressables + Spine。
- 已用项目现有 Unity 读取器解析真实 `resources.assets`、`sharedassets0.assets`、level0 和一个小型 bundle；程序集只做静态元数据/IL 分析。
- 精确读出 156 张原生 ScriptableObject 表：130 张 `SceneMasterTable`、25 张 `BustupMasterTable`、1 张 `MovieMasterTable`；剧情表共有16,053条数组记录（包含命令/空文本，不是16,053句对白）。
- 字段包括 f_label、背景、三组立绘/表情/优先级、Spine、视频、BGM、三组音效、配音、选项目标、下一场景。f_voice非空6,831行是字段引用数，不等于已验证6,831个音频文件。
- `Common.sceneSet` 从 `scene/<场景>` 取表；`bustUpTouchSet` 从 `bustup/<定义>` 取互动表。互动表有头/嘴/胸/臀的反馈、配音、次数阈值和场景目标；电影表有可点矩形和事件目标。原控制器还维护 touchCount 等累计状态。
- 可以复用 Unity 元数据/按需资源读取、Spine/视频播放、互动区域/累计条 UI；**不能直接套 `unityspine::gallery`**：现有图库解析的是另一套场景节点/控制器，该作的剧情和互动由 WAdvSystem 表决定。
- 建议新增 WAdvSystem 家族解析层（候选 id `wadv::table`，尚未注册）；以类名与字段签名识别，支持字段版本/别名、资源根与布局配置。场景、动画轨道、表情、坐标及触摸阈值读原生数据，避免硬编码 Mxxx、目录名或具体角色。
- 待实现/验证：原生效果字段、所有贴图流与配音实际读取、Spine初始动画/坐标、视频切换、触摸与阈值分支、原回想入口。当前分析不是动态CG完整播放验证。

## WBC2：Interheart / SystemC

- `id.ddf` 确认 TITLE=WBC2，注册目录 DESSERTSOFT/WBC2。包结构匹配 Interheart FPK，而非其他同后缀格式。
- 已读出加密索引并解开 ZLC2 压缩：data.fpk 387条全成功，解压后7,613,400字节。其中359个 `.spt`；**359/359均为4字节条目数 + 每条32字节的二进制指令**。不是能直接当纯文本播放的剧本。
- 对白另在 ACT_A/B/C/D/E/W.txt，配套 DAT，不能只读 spt；有 bmp/se/bgm/movie/charaid 表、CG.DEF、specialscene.txt、kgv.conf 等资源/回想定义。
- 图片有标准PNG与KG，另有kgdeco装饰图和JSON定义；需要图片合成及原尺寸/位置解析。声音分散在CV包，必须按资源表关联，不能按文件序号猜。
- 存在patch01、patchdlc01及DLC目录重复文件；接入时必须建立明确补丁优先级与去重。00.fpk/01.fpk另有ASF媒体头：**不能把所有.fpk都当档案**。
- 建议新增 SystemC 家族容器/指令层（候选 id `systemc::spt`，尚未注册），复用通用场景播放器、语音、动画叠加和缩略图。以实际包头/索引、SPT结构识别，抽象资源映射、补丁优先级及指令版本，避免按WBC2单作硬编码。
- 当前缺口：SPT操作码执行语义、ACT文本/语音索引、KG解码和装饰/立绘合成、回想入口及跳转。FPK/ZLC2读取已在本地分析脚本验证，但尚未加入生产代码。

格式参考：[GARbro Interheart FPK](https://github.com/morkt/GARbro/blob/master/ArcFormats/Interheart/ArcFPK.cs)、[FPK 2.00变体](https://github.com/morkt/GARbro/blob/master/ArcFormats/Interheart/ArcFPK2.cs)。仅作结构参考，不引入GARbro运行时。

## straysheep1：ExHIBIT

- ExHIBIT.ini、RLD、GYU、GRP和原生DLL共同确认引擎；配置画布1920×1080。实际标题：ストレイ・シープと死者の声 Vol.1。
- 65个 `.rld` 全部是 `00 44 4c 52` 头、版本3；已有 start/def/defChara、replay/cgMode/musicMode/voiceMode、library以及主线和h后缀剧本。原始剧情正文仍加密，尚未把解密/指令解释完整验证。
- 1,688张GYU全部检查文件头：1,667张携带自己的混淆seed，21张不混淆，**没有seed=0而必须另取图片key表的样本**。因此不能把“RLD解密尚未完成”笼统说成全部图片不可读。
- 立绘是F/P等分件，CG还有mask/waku/tatie等组合，需按原生图层命令合成；直接单图展示容易重现碎片、残留等问题。有DLT文件和1个WMV，但不能据此认定所有特殊场景都有动态CG。
- 配音主要在 res2000.grp索引 + res2001.grp；松散wav多为音效，不能只数wav后断言没有配音。
- 建议新增 ExHIBIT 家族层（候选 id `exhibit::rld`，尚未注册），包含版本化RLD解密/指令、GYU/GRP/DLT资源读取和图层状态。优先从原DLL静态分析密钥/表，不将Windows注入工具作为正常运行依赖。
- 当前缺口：本作RLD密钥与完整指令语义、立绘差分/过渡、GRP配音定位及原回想映射。尚未播放验证。

格式参考：[GARbro GYU](https://github.com/morkt/GARbro/blob/master/ArcFormats/ExHibit/ImageGYU.cs)、[GRP](https://github.com/morkt/GARbro/blob/master/ArcFormats/ExHibit/ArcGRP.cs)、[ExHIBIT脚本工具源码](https://github.com/regomne/chinesize/tree/master/ExHIBIT)。公共工具能辅助分析，不等于已能重现原游戏演出。

## 接入边界

三个不同格式家族，共用现有 gal-scene 播放、特殊场景目录、合成缩略图、中途开始、语音/字幕、诊断与互动设置。家族解析器不硬编码目录/场景/角色；游戏配置只承载布局和明确的格式变体。不能以“都叫Unity/FPK”扩大旧适配器认领范围。

建议先做KKC6的WAdvSystem表，再做SystemC，ExHIBIT并行研究静态解密路线但不宣称就绪。每家族至少验证一个真实主线、一个特殊场景、一次图层切换和真实配音；有互动的再验证命中/阈值/姿势与音频。新增家族时必须同步gal-layout和“刷新JSON”下拉；未实现指令需带位置诊断，不能静默跳过后称完整支持。
