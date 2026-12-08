# sprite 目录采集与接入分析（2026-12-08）

## 实际目录

采集版本 4.68，批次 `gal-collect-20261208-043702-631e4c0b`。精确命中 `[G]/sprite`，共 5 个游戏根；各作完整文件清单加最多 4 MiB 引擎证据，总原始 16,401,933 字节，上传压缩包约 11 MB。源目录只读，未执行 EXE/DLL，未收存档或完整大图声包。

| gid | 实际目录名 | 引擎 / 建议复用 | 已确认的剧本包 |
|---|---|---|---|
| g01 | 恋と選挙とチョコレート HR | BGI/Ethornell；扩展 `bgi::bs` | data01100.arc：384 条；data01200.arc：26 条 |
| g02 | 蒼の彼方のフォーリズム HR | BGI/Ethornell；扩展 `bgi::bs` | data01100.arc：35 条；data01200.arc：87 条 |
| g03 | 蒼の彼方のフォーリズム ULTIMATE EDITION_DL版 | BGI/Ethornell；扩展 `bgi::bs` | data01100.arc：140 条 |
| g04 | 蒼の彼方のフォーリズムEXTRA1 ULTIMATE EDITION_DL版 | BGI/Ethornell；扩展 `bgi::bs` | data01100.arc：23 条 |
| g05 | 蒼の彼方のフォーリズムEXTRA2 ULTIMATE EDITION_DL版 | BGI/Ethornell；扩展 `bgi::bs` | data01100.arc：44 条 |

上表是容器条目数，包括主线、回想包装、画廊、启动和辅助程序，不能当实际剧情/特殊场景数。索引名字及边界已对照原文件长度核验。

## 已确认的复用条件与缺口

1. 外层均为 `BURIKO ARC20`，现有索引器可复用；剧本条目有 `BSE 1.1` 头包装。静态分析按 GARbro 的 BSE 算法解包后，再经现有 DSC 解压，226 个完整采样条目确认得到 `BurikoCompiledScriptVer1.00`。这不等于 226 个场景播放通过。当前仓库读取路径没有 BSE 支持，不能声称选择已有适配器即可使用。
2. 当前 BGI 默认 containers.rules 跳过 `data01[0-4]xx.arc`，会漏掉这 5 作真正的剧本。应为这类包布局增加明确 profile / 配置，保留旧游戏的规则；不能整体取消旧规则让系统菜单当正文。
3. 剧本通常从开头跳到尾部的标签分发。现有 VM 对此样本直接执行时落入 `指定されたラベルは見つかりませんでした。` / quit。实际代码区有正文，例如 g01 `ev0000` 的对白与 `sp01_30007` 等语音，g02 `ep01` 的 `_PlayVoice(0, ASUKA_00001, ...)`、`_DrawScene(BG00K_s01, ...)`。需要正确处理默认标签及回想指定标签、跨脚本调用，不能用线性提取或“只有两句”当完整场景。
4. g04 / g05 可见 `_DrawBS` 的 `masB16S+masH03Sa`、`mizI01L+mizJ19La+mizJ29Lb` 组合名；当前适配器先按整串图片名查找。这需要按原生 framework/virtualbitmap 定义建立合成及位置规则，参数也应按本作 framework 核对，不能直接沿用旧作的位置假定。
5. 静态图片有 CompressedBG，至少部分样本为 v1；仓库已有 v1/v2 解码器。现有图片部件、缩略图、场景跳转、收藏和语音框架可复用，但背景、CG 别名、组合图、素材尺寸及音频字节仍需定向采样并做真实显示/播放验收。

## 回想入口与分类

- g01 可确认 15 个 `evh_` 入口，按 chisato / isara / michiru / mifuyu / satsuki 分组，每组 3 个。例如 `evh_chisato1` 指向 `ev1310` 的 `Hreplay_cs1` 标签。
- g02 有 67 个 `rpfc_` 条目，包括飞行演出回放等；不能把它们全部标成成人特殊场景。需核对原生回想菜单/标签表。
- g03 可确认 13 个 `evh_` 入口（asu / mis / mas / rik），另有 67 个 `rpfc_`，应分开归类。
- g04 可确认 5 个 `evh_ex1mas*_pe`；首个指向 `epPEex1_add1` 的 `HreplayEX1_PE1`。
- g05 可确认 5 个 `evh_ex2mis*_pe`，另有 16 个 `rpfc_`；首个 H 入口指向 `epPEex2_01` 的 `HreplayEX2_1`。

以上是入口条目，不保证一条对应唯一且完整的可播放场景。分类应来自原生表和跳转目标；场景缩略图应使用其实际 CG 合成结果。

## 动态内容与下一步

索引有 `.bm`、带 `@` 后缀的演出资源，以及 OP/ED 影片；采样剧本可见 `_MoveBS`、`FloatBustshot` 和底层移动指令。这足以确认有演出/运动资源，尚不足以认定特殊场景有循环动态 CG。必须追踪 H 入口实际调用的动画/影片后验证，不能从 OP/ED 或文件名直接推出。

若开始接入，优先补采每作小型完整剧本包、system.arc 内 framework/virtualbitmap/原生回想配置和所有媒体包的索引，随后按真实脚本引用取少量背景、组合立绘、CG 和对白音频。共用扩展分为：BSE 解包装、标签与跨脚本执行、虚拟组合图、原生回想分类；各游戏差异通过配置管理。实施后再验证完整导入、列表、回想、图片和声音，并回归旧 BGI 游戏。

本轮只修改采集脚本并做静态分析，没有修改 BGI 运行逻辑、layout 或镜像，不需要更新 Release。

## 证据与公开参考

本地：`.cache/sprite-20261208/probe/extracted/{games.tsv,manifest.tsv,g01..g05/}`；分析原型 `.cache/sprite-20261208/analysis/probe.mjs`，结果 `probe.json`。原始游戏字节只保留在本地缓存，不提交仓库。

BSE 算法参考 [GARbro ArcBGI.cs](https://github.com/morkt/GARbro/blob/master/ArcFormats/Ethornell/ArcBGI.cs) 的 Arc2Opener / DecryptBse / BseGenerator101（MIT，morkt 2014–2015）。此处仅静态验证格式与解包路径，未下载或执行 GARbro。

## 已实现与验证：gal-layout 2.108.0

五作共用已有 `bgi::bs`，没有新增适配器选项。`gal-layout` 根据原始 `data01100.arc` 的 ARC20 索引、剧情条目和 BSE 1.1 标志选择 `bgi-native` 解码分支；不按发行商目录或 game.id 特判。普通 BGI 的容器排除规则、旧事件流和渲染路径保持原样。

已接入 BSE 1.0/1.1 解包装、DSC、默认与指定标签入口、跨脚本调用、带标签的主线续接、回想原生 F5 结束边界、`virtualbitmap` 的底图/差分配方、身体+表情组合名、原图尺寸和原生中心偏移。组合图按请求读取合成；旧导出脚本在本 G 的 `arc/cache/script-backups` 保留，未删除源档案。不下载运行时、外部工具或解码器，使用项目已有 Node/Sharp 和音频能力。

| 实际游戏 | 正式/原生 H 标签回想 | 角色分组 | 另外保留的演出回放 |
|---|---:|---|---:|
| 恋と選挙とチョコレート HR | 15 | 千里、衣更、皐月、美冬、未散 | 0 |
| 蒼の彼方のフォーリズム HR | 5 | 莉佳、明日香、みさき、真白 | 67 |
| 蒼の彼方のフォーリズム ULTIMATE EDITION_DL版 | 13 | 莉佳、明日香、みさき、真白 | 67 |
| 蒼の彼方のフォーリズムEXTRA1 ULTIMATE EDITION_DL版 | 5 | 真白 | 0 |
| 蒼の彼方のフォーリズムEXTRA2 ULTIMATE EDITION_DL版 | 5 | みさき | 16 |

有原生回想登记表时只展示登记的包装入口，保留包装中的预置背景/立绘，再跟随真实脚本和标签；不把内部续接标签重复列成场景。HR 本篇没有 UE 的 13 个 evh 包装，不能拿 UE 数量套到 HR。非成人 `rpFC` 单列“演出回放”，不混入特殊场景。所有 43 个特殊场景都有原生 CG 缩略图，角色卡片取内部回想缩略图。CG 变化写入中途开始标记，保留浏览器已有的开关/收藏/缓存功能。

验证：

- `gal-bgi-native-selftest.mjs`：5 作真实导入 → layout → 列表 → 回想；43 个回想共 17,688 句，全部有语音引用，未发现缺失调用目标、调用循环或执行超限；原生缩略图、角色分类和主线 next 节点均检查。另核对演出回放条目未遗漏，并检查代表性入口。
- `gal-bgi-native-media-selftest.mjs`：原始采集 SHA 覆盖的图声材料，8 个场景检查点、5 份完整原生虚拟 CG 配方经正式资源接口成功读取；PNG 解码及 Ogg 字节检查通过。
- `fe-gal-bgi-native-selftest.mjs`：生产播放器中 8 个真实检查点显示及配音实际播放通过，无 JS 错误或缺失 HTTP 资源；已人工查看立绘和画面截图。它验证这些检查点，不代表每句所有特效都与原游戏逐帧一致。
- 旧 BGI 全链路 58 项与 SPR/立绘生命周期 8 项回归通过（含新增的局部表情与同批立绘检查）；layout 参数规则 8 项、导入方案下拉检查通过。原有 BGI 选项继续使用，无须新增下拉条目。

### 当前演出边界

常规背景、CG/立绘/表情、对白/语音、BGM/音效和回想流已接入。复杂原生 Film、Float/Shake/Quake、旋转及部分底层调度指令仍未完整还原，会在 `stats.raw` 和 raw 命令中记录名称、源脚本、偏移及当前步号，进入右下诊断；没有通过忽略错误宣称完整播放。`.bm`、OP/ED 或移动资源的存在不作为“特殊场景有完整动态 CG”的结论。演出回放可进入查看基础画面与台词，复杂飞行演出也受此边界限制。

### 更新与导入

本次有服务端实现，需更新镜像及统一 tag 脚本包，然后对条目重跑 `gal-layout`。保留自定义 game.id/title，家族为 `bgi::` 即可；其它四作只改路径、id 和标题：

```json
{
  "rootDir": "/data/library/gal/[G]/sprite/恋と選挙とチョコレート HR",
  "adapters": ["bgi::bs"],
  "defaultMetadataActions": ["gal-layout"],
  "dryRun": false,
  "config": {
    "game": {"id": "bgi::koichoco_hr", "title": "恋と選挙とチョコレート HR"}
  }
}
```

后续采集：4.69 批次 `gal-collect-20261208-044729-dcf29b2d`，4.70 批次 `gal-collect-20261208-045504-39df681e`。全部源只读，资源未以完整大包采集；媒体头和明确引用的少量载荷在本地重建稀疏样本。少数超预算的非检查点 BGM 明确列在 manifest 的 omitted，未当作已取得。

最终全量引用检查另覆盖全部 43 个回想：图片、对白语音及其它声音引用 0 缺失。`+表情` 更新按当前身体/部件图层继承，并保持当前位置；未预列出的合法组合通过同一虚拟资源接口按需合成。同一底图的不同差分使用含完整配方路径的独立缓存键，已加入资源键冲突回归，避免表情切换复用旧图。

## 2026-12-09：列表缩略图路径修复

用户报告 sprite 列表没有缩略图。实际复现：`catalog` 给出的角色卡片和特殊场景卡片带 `arc/res/...png`，直接请求资源接口返回「资源不存在」。场景内图片已经经过 `toResourcePath` 映射，而 catalog 的 `thumbnail` 没做相同转换，导致资源根重复拼接。此前测试仅检查 context 中有 thumbnail 字段，没有请求卡片实际使用的图片地址，是验证遗漏。

在 BGI native context prepare 时映射缩略图路径；保留脚本路径和原始 media 索引路径。普通 BGI 没有 native context，不受影响。无需改 layout 或导入配置，只更新镜像。浏览缓存版本由服务端代码内容计算，更新镜像后自动重建；如仍看到旧列表，可点「缓存」手动刷新，无需清理素材。

补采 collector 4.78 / `64ba758`，批次 `gal-collect-20261208-080736-73834f07`，只读索引和精确命中的原图部件，不收整套档案、声音或程序。五作采集均无遗漏；逐段 SHA256 校验后还原稀疏 fixture。

实际验证：

- 路径回归先失败、修复后通过：特殊场景根、角色分组、场景、剧情、演出回放的缩略图都走资源根映射；空映射和普通 BGI 保持行为。
- 五作完整导入 / layout / catalog / replay 回归通过，43 个特殊场景保持图片和声音索引可解析。
- 43 张特殊场景缩略图（15 / 5 / 13 / 5 / 5）全部经过实际资源接口 `width=320`，检查图像解码、尺寸和非纯色像素，包含原图及 virtualbitmap 合成图；角色分组图片也使用这些已成功请求的地址。
- 实际 `createGalBrowser` 组件读取真实 reader payload，五作角色列表、各作首个角色的场景列表共 10 页，31 个图片元素全部加载，零资源失败、零页面异常；截图在本地 `.cache/sprite-20261208/thumbnails-gXX-{groups,cards}.png`。
- 普通 BGI 回归 58/58；导入下拉 70 个模板覆盖 61 个注册适配器，通过。

回归入口：`gal-bgi-catalog-thumbs-selftest.mjs`（无需真实素材）、`gal-bgi-native-selftest.mjs`、`gal-bgi-native-thumbs-selftest.mjs`、`fe-gal-bgi-thumbs-selftest.mjs`。后三项需要本地采集 fixture，原始素材不提交。资源和浏览器报告分别在 `.cache/sprite-20261208/thumbnail-check.json`、`thumbnail-browser-check.json`。
