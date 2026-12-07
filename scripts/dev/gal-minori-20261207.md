# minori / Musica 接入与验证（2026-12-07）

新增共享适配器 `musica::sc`，配套 gal-layout **2.107.0**。导入方案 → 刷新 JSON 左侧新增 **Musica / minori 原生 PAZ / SC**。八作共 64 个 PAZ 索引、699 个剧本/包含文件已用原始采集数据解密验证；识别出 830 个剧情/回想入口，其中 253 个为原生回想及其子入口。这里只表示这些入口可以解析并浏览，不表示已还原原引擎所有演出效果。

## 实际目录与入口

| minori 下目录 | 作品 | 签名 | 剧本/包含文件 | 列表入口 | 特殊场景入口 |
| --- | --- | --- | ---: | ---: | ---: |
| 12eve | 12の月のイヴ | 12eve | 97 | 126 | 47 |
| beast | その日の獣には、 | beast | 86 | 110 | 40 |
| genesis | トリノライン：ジェネシス | genesis | 66 | 63 | 8 |
| perseus | 夏空のペルセウス | perseus | 89 | 83 | 14 |
| rendezvous | 罪ノ光ランデヴー | rendezvous | 121 | 152 | 48 |
| trinoline | トリノライン | trinoline | 135 | 162 | 50 |
| yorino | ソレヨリノ前奏詩 | yorino | 102 | 131 | 45 |
| ソレヨリノ前奏詩　アペンドH | ソレヨリノ前奏詩 アペンドH | yorino_bugbug | 3 | 3 | 1 |

追加 H 自带独立资源组，作为单独的 G；不自动合并进 yorino。本体回想来自 `mem*.sc` 的 include/label，perseus 来自禁止存取档的 `fb_*.sc` 原生包装。追加 H 没有上述回想包装，使用其原始 `test.sc` 唯一 chain 指向的 `AP01H.sc` 作为独立入口。没有按所有文件名带 H 就直接猜回想。角色分组取实际有声对白的说话人；回想子入口保留原始标签，不补造剧情名。

## 配置

八作都选同一个适配器，改 rootDir、game.id、title 即可。用户设置的 title 优先。

```json
{
  "rootDir": "/data/library/gal/[G]/minori/12eve",
  "adapters": ["musica::sc"],
  "defaultMetadataActions": ["gal-layout"],
  "dryRun": false,
  "config": {
    "game": { "id": "musica::12eve", "title": "12の月のイヴ" }
  }
}
```

每个 G 可单独修改 `config.adapterOptions["musica::sc"]` 的 `encoding`、`stage`、`animation`、`initialVariables`、`maxCommands`、`maxVisits`、`maxBranches`、`maxWait`、`fade`、`followChain`。默认逻辑舞台 1280×720；八作的图片样本与原始影片/剧本坐标一致。默认编码 shift_jis。未知签名不会套别作密钥，可通过该 G 的 `profile` 明确提供 v2 的分组 index/data keys 和 png/ogg/sc/avi 密码。

新增服务端解析器，需更新**镜像和统一 tag 脚本包**，然后导入并执行 gal-layout。没有增加 npm/Python/Rust 运行时依赖，也不会在容器运行时下载解码器；影片转换使用镜像现有 FFmpeg。

## 已实现

- PAZ v2 目录、XOR、Blowfish、RC4、压缩、音频无扩展名键、AVI 视频分组算法；图声按需读取。追加 H 的 PNG/对白密码分别用真实 PNG/Ogg 签名验证，未照抄未经验证的候选。
- `.pazA`…分卷和跨卷读取，保留 64 位偏移。12eve 背景组 **4,452,273,828** 字节；真实合成样本含 4 GiB 以上的资源。所有物理分卷大小、mtime、配置进入缓存指纹。
- SC 的空字段、正文、说话人、逐句语音、BGM、分通道音效、include、label、goto、chain、条件、位掩码变量和有界选项分支。空 voice 不会错吃角色名或正文。
- stage 背景/立绘/前景顺序、前景冒号/逗号/加号组合、screen/add 混合；人物原始 PNG 的 ol/ot/or/ob 几何与原生裁剪，char 槽位、保留、清除、宏 define/load/update/finish；常用切换渐变。
- 原生回想按角色组织，回想子入口可进入；CG 变化中途开始按钮，人物/CG 合成缩略图及角色列表封面。
- SQZ 同名 PNG 动画采用独立帧 URL 和现有画布动画机制；按 header 的帧对数计算周期，避免把动画 WebP 当成画布静态图。索引只补读每个 SQZ 的 **24 字节**时序头，不提前解密完整动画资源。
- 原生剧情内引用的 AVI 转换为浏览器 MP4；原始文件保持不变，不执行 EXE/DLL。
- 未支持命令在场景诊断中记录原脚本、源行、当前句和参数；有解析/分支上限，不 eval 游戏脚本。

## 实际验证及边界

本地证据位于 `.cache/minori-20261207/`，游戏资源与解密剧本不提交到 Git。

- `native-check.json`：八作实际导入、执行 layout、进入首页/角色/回想列表及实际场景 reader；253 个回想入口都有正文及语音命令。八个选定 CG/对白检查点与八个原始 stand/char 组合实际读取、解密、合成成功。
- `browser-check.json`：使用仓库真实 Gal 播放器，不用假图片替代；八作 CG/对白样本显示并实际播放 Ogg，八个 stand/char 组合显示；另验 SQZ 帧序列及剧情 AVI。截图保留在该报告标出的本地工作目录。选定检查点通过，不等于逐句玩完八作。
- `animation-check.json`：独立检查原始 SQZ 帧像素有变化、解析器输出的帧时长及动态 URL；四个剧情 AVI 样本完成原始 RIFF/AVI 校验、FFmpeg 转换及浏览器播放。这是组件/选定检查点验证，不称作全部原生动态演出已验收。
- `gal-musica-format-selftest.mjs`：标准 RC4/CRC 向量、超过 4 GiB 的跨卷读取、无扩展名语音、空字段、include/label/chain/位掩码状态、保留图层、损坏/越界输入。
- 导入下拉实际浏览器守卫、layout 参数漂移守卫，以及原 CatSystem2 的真实格式/VM 回归通过。旧适配器的匹配范围不变。

**仍未完整还原**：WScroll/WScrollST 等复合演出、原生滚动/缩放时序、粒子、特殊滤镜及遮罩转场、char parent 和部分移动时序。移动目前主要采用终点状态配合切换；未知内容显示源行诊断，不声称与原生逐帧一致。ANI 当前使用 PNG 基态/开眼补丁，尚未连接原生随机眨眼和随语音口型时序。影片槽位按原生位置与静态角色一起叠放，复杂父子层与裁剪尚未完整还原；没有做游戏操作或存档系统。

SQZ、ANI 和影片的存在不等于“特殊场景有动态 CG”。本轮 H 剧本没有发现 `.movie` / `.char movie` 引用；已确认的影片样本属于普通剧情。SQZ 中有背景、天气、立绘/前景序列，ANI 多为眼口差分；不据资源扩展名把八作回想统称成动态 HCG。

## 采集与格式参考

所有轮次均校验 SHA256、原包大小及索引签名，只读源目录；不采存档、不执行原生程序、不全量展开图声包。

- 4.59：`gal-collect-20261206-174430-90f6197a`，目录和引擎头尾。
- 4.60：`gal-collect-20261206-221141-e33494cd`，64 个索引、完整小型 scr.paz、EXE 的静态数据/资源节。没有执行 EXE。
- 4.62：`gal-collect-20261206-222839-854b39f1`，八作定向 CG/立绘/对白。
- 4.63：`gal-collect-20261206-223556-0f2063ec`，明确引用的动画与影片检查点。
- 4.64：`gal-collect-20261206-223941-84fe825e`，398 个 SQZ 的 24 字节头。
- 4.65：`gal-collect-20261206-224650-ffeb4374`，补齐较大 SQZ 及 Trinoline 原始人物检查点；仍分段、有预算，源只读。

参考：[GARbro Musica](https://github.com/morkt/GARbro/tree/master/ArcFormats/Musica)（MIT）、[ShinkiEMU Musica](https://github.com/Project-Shinkirou/shinki-emu-musica)（MIT/Apache-2.0）；相关署名见 `web/library/gal/MUSICA-NOTICES.txt`。使用已有独立实现的 Blowfish，不引入 GARbro GPL 的 Blowfish 源码。早期研究也查看过 [ReMinori](https://github.com/luoyily/ReMinori)，未复制其 AGPL 引擎实现或将其加入运行时。
