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
