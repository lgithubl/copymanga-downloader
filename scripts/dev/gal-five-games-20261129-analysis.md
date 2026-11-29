# 2026-11-29 五作采集与接入分析

本轮范围是采集和分析，没有新增或修改产品适配器。结论：两作能复用已有引擎家族但必须补功能，三作需要新增家族；五作均不能仅添加一条 layout 配置便宣称接入完成。

## 结论与建议顺序

| 游戏目录 | 实际格式 / 引擎证据 | 接入方式 | 必须补齐的主要部分 |
| --- | --- | --- | --- |
| bokukano2 | Artemis，两个独立 pf8 索引的 PFS 卷，AST + Lua | 复用 `artemis::ast` 和已有 pf8 读取 | mode=3 立绘、身体/表情/脸红合成与坐标、演出命令、原生回想映射 |
| yumemiruappli | Electron 外壳，app.asar 内明确为 TyranoScript 5 | 复用 Tyrano 家族；新增只读 ASAR 容器，现有注册名 `tyrano-ks` | 通用项目路径、宏、自动配音编号、BMP 背景/CG、回想入口 |
| TODAYS2X | NEKOPACK4A，NEKOSDK_ADVSCRIPT2 编译脚本 | 新增 NekoSDK 家族，暂拟 `nekosdk::advscript2` | 二进制指令、调用/跳转、BMP+ALP 透明层、音频、帧动画、回想索引 |
| futagonokoihaminukenai | YU-RIS，YPF 494，YSTB / YSCM 等 YBN 数据 | 新增 YU-RIS 家族，暂拟 `yuris::ystb` | 指令和属性、资源引用、流程/变量/分支、立绘与 CG、配音和回想 |
| mkmp | BISHOP BSXX，BSXScript3.3，BSA v3 | 新增 BISHOP 家族，暂拟 `bishop::bsx` | BSX 执行语义、BSG 图片/差分、link 别名、音频与回想 |

暂拟的三个 ID 尚未注册。mkmp 不是已有的 Buriko/BGI，不能选择 `bgi::bs` 冒充兼容。

建议先做 bokukano2，再做 yumemiruappli；之后分别实现 YU-RIS、NekoSDK、BISHOP 的最小真实场景闭环。后三者的精确工期要以指令语义验证为准，不能用成功解包的速度估算。实现新家族时同步增加“刷新 JSON”左侧导入方案选项，复用家族只增加对应探测/布局规则。

## 采集范围与证据位置

通过既有自动采集流程完成三轮；远端分支 `vibe-test-20261008`，最终提交 `6b546b1`，采集脚本 3.10。源目录只读，没有执行游戏 EXE 或内嵌 JS，没有完整搬运 GB 级图片/声音包。

1. probe：五作完整目录清单、配置、包头/包尾，约 7 MiB。
2. detail：五作资源索引、小型完整脚本包、样本脚本。原始范围合计约 16 MiB；元数据另计。
3. defs：只补 bokukano2 的 54 个 Lua 定义（808,687 字节）和 yumemiruappli 的 66 个脚本/宏/配音定义（902,889 字节）。读取前校验源包大小及原索引 SHA256，变化则失败，不按过期偏移读取。

本地材料在 `.cache/gal-five-20261129/`：`round1` / `round2` / `round3` 为原始采集，`defs` 为解出的定义文件，`existing-adapter-audit.json` 为现有适配器实际解析结果，`native-audit.json` 为原始包解包统计。这些游戏材料不提交 Git。

对应私有 Release `gal-collect-20261116-scenes` 的资产前缀：

- `gal-collect-20261128-192329-1a4eb638-truenas_`
- `gal-collect-20261128-193017-5f6d819f-truenas_`
- `gal-collect-20261128-193342-ebc645f2-truenas_`

## bokukano2

主包 6,219 项，含 72 AST、54 Lua、4,857 OGG；`.pfs.000` 是另一个独立索引，含 1,042 PNG，不能忽略第二卷。索引路径的反斜杠需要统一规范化。

已将 18 个实际 AST 样本交给当前 `artemis::ast`：没有解析异常，输出 3,745 条消息，1,037 个语音引用全部能匹配原始资源索引；图片引用 682 个，679 个匹配。但立绘输出为 0，忽略了 806 个 `fg:mode=3`、78 个 `fg:mode=1` 和 119 个 `fgact`。

这是明确的兼容缺口，不是游戏没有立绘。原生 `system/image/image_fg.lua` 说明 mode=3 会同时维护立绘与消息框头像，并按身体、面部等部件绘制；尺寸、位置、镜像和旧层清理也有独立逻辑。需要按原生定义补齐，不能简单把 mode=3 改名当成现有 mode=2。

原生 `system/extra/scene.lua`、`cg.lua` 可用于回想/CG 分组。音频“匹配成功”只证明路径可解析，本轮未完整采集声音，也未完成实际播放或画面验证。

## yumemiruappli

真正内容在 1,606,514,297 字节的 `resources/app.asar`，共 4,369 项，含 45 KS、2,770 OGG、829 PNG、219 BMP；包内项目声明 TyranoScript 5，窗口为 1920×1080。Electron 是外壳，接入不需要引入整个 Electron 运行时。

现有 `tyrano-ks` 带有既有游戏的路径和语法假设。15 个采集样本的审计中，`kaisou_001.ks` 可以产生 107 个步骤，但自动探测为 false，语音命令为 0，并有 6 个 CG 背景未解析；`scenario_top`、`voice_index`、`voconfig`、`vostart`、`cg` 等仍为 raw。这不是可正常播放的状态。

原生宏确认：根据场景 prefix 和说话人生成 `speak/A/…`、`speak/B/…` 的 OGG 路径，编号从 0 开始，并由 `voice_padding.js` 补齐四位数字。因此需要实现受限、可审计的宏和配音配置语义，不执行任意嵌入 JS。背景、CG 和声音必须按 Tyrano 的 data 子目录查找，不能沿用旧游戏的扁平路径。

`replay.ks` 明确列出 `kaisou_001` 到 `kaisou_011` 共 11 个入口，并有各自缩略图，可直接作为特殊场景索引。项目中的 Live2D 系统库本身不证明场景使用 Live2D，本轮没有证据可以宣布有动态 CG；应继续在实现时按实际场景引用确认。

## TODAYS2X

配置标题为“今日の２－Ｘ”，舞台 1920×1080。已成功解包完整 SCR、CFG、FLOW 小包，SCR 内 242 项虽然后缀为 `.txt`，实际均是 NEKOSDK_ADVSCRIPT2 二进制脚本，不能用文本行解析器直接加载。

NEKOPACK4A 的索引和压缩条目已本地验证可读。接下来需要实现脚本节点/操作码、流程调用、资源层和音频引用。BMP 和 ALP 分离透明层需要合成。`anime_cfg.ini` 有明确的多帧动画定义（含帧数、帧文件和音效），说明存在原生帧动画资源；这不等于已有 Spine 或 Live2D 支持。

特别注意：`cg_view.ini` 明确含临时/占位数据说明，并引用 dummy 图片，不可不加核对就作为正式回想目录。要对照真实 FLOW/SCR 和可用资源建立入口。

## futagonokoihaminukenai

完整 Scripts.ypf 解出 164 项，其中 157 个 YSTB 剧情编译脚本，另有 YSCF、YSTD、YSER、YSTL、YSCM、YSVR、YSLB 各一项。Graphics 索引 12,805 PNG，Sounds 索引 6,723 OGG。

YPF 版本 494 的索引记录结构已按真实包验证；该版本记录多出的字段必须计入，不能照搬旧版本记录宽度。原生 YSCM 提供指令/属性表，YSTL、YSLB 提供脚本/标签信息，可作为可靠的解码依据。当前仅完成容器和脚本分类，尚未实现完整 YSTB 执行、表达式和音画命令，不宣称场景已可播放。

## mkmp

BSXScript3.3 脚本完整采到，按头表校验得到 42 项角色表记录、29,737 项消息表记录，均在文件边界内；消息记录数不等于场景数或最终台词数。舞台 1024×768。

18 个 BSA v3 索引中，6 个 Voice 包共有 9,239 OGG 条目；这证明有较多语音资源，但仍需从实际脚本关联到台词。图像主要是 BSG，GraphicsBU 还有 696 个 link 条目，必须处理别名/差分和绘制位置。目录标记也不能误算为图片。

公开 BSXScript_Tool 能解释本版脚本头及文本表，但其本身是文本导入/导出工具，不是完整的演出播放器。接入还要补齐绘图、音频、控制流及回想语义。

## 实现验收边界

每个家族先选择真实剧情和真实回想场景，检查背景、立绘/表情、CG 清理、对白语音、舞台比例和缩略图；有动画则验证实际动态。对特殊场景从原生入口追踪调用/分支，避免仅抽正文造成漏场景。未知指令须记录位置和数量，不能静默丢弃后报告“完成”。复用家族要保留旧游戏行为并做回归。

本轮是分析结果，尚无这五作的浏览器完整画面验收，也未发布新镜像；没有引入新的生产依赖或运行时下载。

## 公开格式参考

- [GARbro NekoSDK NEKOPACK](https://github.com/morkt/GARbro/blob/master/ArcFormats/NekoSDK/ArcPAK.cs)
- [NEKOSDK_ADVSCRIPT2 格式参考](https://github.com/adsf0427/nekosdk_tools)
- [GARbro YPF](https://github.com/morkt/GARbro/blob/master/ArcFormats/YuRis/ArcYPF.cs)
- [VNTranslationTools YU-RIS 格式笔记](https://github.com/arcusmaximus/VNTranslationTools/blob/main/VNTextPatch.Shared/Scripts/Yuris/Notes.txt)
- [BSXScript_Tool](https://github.com/crskycode/BSXScript_Tool)
- [GARbro BSA](https://github.com/morkt/GARbro/blob/master/ArcFormats/Bishop/ArcBSA.cs)
- [Electron ASAR](https://github.com/electron/asar)

公开资料用于核对格式，不替代本作真实素材的解包、执行语义和显示验证。
