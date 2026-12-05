# 自宅すたじお两款游戏解密分析（2026-12-05）

## 当前结论

两款的剧本解密均已成功。这里只完成采集、解密和格式分析，未接入生产适配器，也未验证网页完整场景播放。两款均不能套用二代 Artemis sequential-table-v1 配置。

| 游戏 | 解密结果 | 接入方向 |
| --- | --- | --- |
| Honey＊Honey＊Honey！ | script.dat 全部 47 条记录成功解密，zlib 流与内置校验全部通过 | 新增 ACV 资源读取及 NonColor 类脚本解析，图片可复用 TLG |
| リアルエロゲシチュエーション！一代 | 405 个剧本/配置和 12 个媒体样本，417/417 长度及 XP3 Adler32 校验通过 | 复用 XP3/TLG/声音底层，补 KAG 宏、角色组合及原生回想目录解析 |

## 本地证据及复现

原始采集：`.cache/gal-jitaku-two-20261205/`、`followup/`、`full-kag/`、`media-check/`。
解密输出：`.cache/gal-jitaku-two-20261205/decrypted-media/`（最新，含两款媒体样本）；`decrypted-full/` 另保留一代完整文本及额外媒体/回想目录验证报告。
解密工具 `scripts/dev/gal-jitaku-decrypt-audit.py` 仅使用 Python 标准库，仅读源目录，输出到独立缓存。不执行游戏、EXE、DLL 或 TJS，不安装/引入镜像运行时依赖。

```sh
python3 scripts/dev/gal-jitaku-decrypt-audit.py \
  .cache/gal-jitaku-two-20261205/media-check \
  .cache/gal-jitaku-two-20261205/decrypted-media
```

原始范围按采集清单 SHA256 校验；XP3 每段验证解压长度、每个完整条目验证 Adler32。Honey 验证完整 zlib 流、结束位置、无尾随内容及内置 Adler32，不用“能看到中文/日文”代替校验。

## Honey＊Honey＊Honey！

### 解密与剧本结构

- 根目录 arc0/arc1/arc3/arc4.dat 都是 ACV1，分别 3209/5491/10/216 条资源记录，共 8926 条。
- script.dat 398014 字节，也是 ACV1，共 47 条 flags=6 记录。
- master key 是 CP932 编码的原始全角游戏标题 `Honey＊Honey＊Honey！` 的 CRC64 低 32 位：`0x230872a9`。
- 压缩剧本按 32 位字异或“条目哈希低 32 位 XOR master key”，再 zlib 解压；不足一个字的末尾字节保持原样。47 条全部通过 zlib 内置校验。
- 文本为 CP932，可读到系统宏、初始化及剧情；其中 37 条剧情记录以 A1_01、B1_01、Bh1_01 等标签开头，另有系统及启动记录。当前只确认 3 个原始脚本文件名，其余按哈希/编号保留，不能凭首标签虚构文件名。
- 剧情使用 BG、EV、EV.C、ST、ST.DEL、MW.FC、BGM、SE0、CG 等命令；说话人/对白语音编号写在同一行前缀中。系统宏说明了背景/CG 路径、立绘底图及表情层拼接规则，以及 `vo/角色编号/语音编号.ogg` 路径。
- 有缩放、位置变化、差分更新及 CG.AN 命令；不能把静图差分一律当成视频或骨骼动画。系统虽支持 AVI/Theora，剧情实际还需逐入口分析动态命令。

### 资源映射范围

从已解密剧本的字面量和宏规则生成候选名，并用 CRC64 精确匹配原始索引，目前匹配 5978 条：

| 档案 | 总数 | 已匹配 | 未匹配 |
| --- | ---: | ---: | ---: |
| arc0.dat | 3209 | 559 | 2650 |
| arc1.dat | 5491 | 5416 | 75 |
| arc3.dat | 10 | 1 | 9 |
| arc4.dat | 216 | 2 | 214 |

已匹配的类型包括语音 5416、立绘层 256、CG 199、背景 60、音效 29、BGM 17、系统图片 1。`resource-map.json` 保留资源名、档案、哈希、还原偏移、长度；所有未匹配记录仍计数。这不是全资源文件名字典，特别是系统图及其他动态构造路径仍需补齐。

### 图片/声音正文验证

补采的 6 项资源均按已匹配文件名正确解密：现有 decodeTlg 成功读取 1920×1080 背景、54×24 CG 差分、184×140 表情层；1 个 BGM 与 2 个语音 OGG 均经本地 ffmpeg 实际完整解码成功，Vorbis 格式。

CG 差分 `EV_003_24_1B.tlg` 的 TLG0 标签明确指向底图 `EV_003_24_1A.tlg`，同时带位置元数据（598、306）。所以“小图片解码成功”不等于 CG 完整：生产接入必须按底图和偏移重建，不能把这张 54×24 差分直接缩放为全屏。现有 TLG 像素解码可复用，标签组合逻辑仍需新增。

### 一个需要保留的异常

47 条记录的索引 declaredOriginal 与解压后的实际长度均不一致，但完整 zlib 流的校验和、结束标志及有效日文/命令结构都成立。该字段的具体含义/是否保留打包前长度尚未证实，不把它冒充“原始长度验证通过”，也不根据该字段截断或填充真实剧本。全部差异写入 audit.json。

## リアルエロゲシチュエーション！一代

### 解密已确认

索引：data.xp3 2687 条；evimage.xp3 5286 条（PNG 5285 + 提示文本）；voice.xp3 12612 条（OGG 12537、SLI 74、提示文本 1）。

过滤算法对应 NekoWorksCrypt 的零默认密钥形式：用条目 Adler32 清最高位并按 32 位规则轮转，生成 31 字节 key，再按完整条目偏移循环异或。不是改文字编码，也不是 SCN/PSB 解码。

405 个文本/配置包括 KS 248、TJS 89、STAND 9、STAGE 1、FUNC 24、INI 4、CSV 30；加上 TLG 2、MPG 2、OGG 4、PNG 4 共 417 条，全部原始 SHA256、解压长度、最终 Adler32 验证通过。语音包的完整目录也已恢复，未批量采集声音正文。

### 原生目录和演出

- `main/scenelist.csv` 原生列出 52 个回想入口：彩愛 17、環奈 16、ゆり 16、恋 3。52/52 的目标 KS 文件及标签均已核对存在，可以据此分类和建立特殊场景入口，不依赖猜文件名。
- `main/cglist.csv` 有 71 组 CG 目录条目，不能与 52 个回想场景混为一个数量。
- `.stand`、standlevel.tjs、StandImage.tjs 与 `.stage` 描述姿势、表情组件和背景环境；大量宏是日文角色/场景名，直接套 Tyrano 的 chara_show 等标签会漏画面。
- 剧情中有 voice 属性与真实语音文件引用；231 个 scenario/*.ks 的初步扫描有 12285 次直接 voice 引用，需结合角色语音映射及 Windows 大小写语义整理。不能把全部 OGG 都当对白，也不能只接背景音。
- 有明确的动态 CG：envinit.tjs 中有 movie/loop 定义，剧情中有 Hアニメ 调用。不是仅凭 .mpg 扩展名判断。样本实为 MPEG-1 视频，需播放/循环/结束清理及叠加层支持；当前尚未接入网页播放。

### 实际媒体验证

12 个媒体样本均通过 XP3 校验：2 张 TLG 用现有项目 decodeTlg 成功解码；4 张 PNG、4 个 OGG、2 段 MPG 用本地已安装 ffmpeg 实际解码到空输出，10/10 无错误。ffprobe 确认视频为 MPEG-1、声音为 Vorbis。TLG 样本是 32×32 的表情组件，不能拿小组件的解码成功当作整张立绘组合验证。

这证明样本已正确解密且现有部分底层可复用，不代表网页完整剧情已经支持。

## 实现前剩余工作

Honey：补齐实际剧情需要的资源名展开和补丁优先级；补齐底图依赖和坐标组合；实现标签/宏、立绘组合、CG 差分和语音同步。未知资源必须可诊断，不能默默丢弃。
一代：基于已取得的完整宏/角色/场景定义实现 KAG 解析，再接 52 个原生回想入口、组合立绘和 MPEG 演出。保留旧 krkr::scn 的 PSB 路径，不能将其强行改为此游戏的 KS 方言。

两款均不需要为了“解密研究”更新用户镜像。真正接入网页适配器后才需要构建发布；本轮不宣称已经可导入播放。

## 参考源码

- https://github.com/morkt/GARbro/blob/master/ArcFormats/NonColor/ArcACV.cs
- https://github.com/morkt/GARbro/blob/master/ArcFormats/NonColor/ArcDAT.cs
- https://github.com/morkt/GARbro/blob/master/ArcFormats/Crc64.cs
- https://github.com/morkt/GARbro/blob/master/ArcFormats/KiriKiri/CryptAlgorithms.cs

采集验证：`python3 scripts/dev/gal-collect-jitaku-two-selftest.py` 通过；精确目标、全角标点、二代/相似目录排除、启动器目录和符号链接去重、原始样本/索引 SHA256、源文件未改变。
