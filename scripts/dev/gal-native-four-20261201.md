# 四作原生脚本基础接入（2026-12-01）

本轮按要求排除 yumemiruappli。实现按引擎家族组织，没有在解析器中按这四个游戏 ID 分支，也没有新增生产依赖或运行时下载。它们使用 Node 自带的文件读取、zlib、TextDecoder，以及仓库已有 PNG 编码和浏览器播放器。

| 游戏 | 导入适配器 | game.id 示例 | 原生特殊场景入口 |
| --- | --- | --- | --- |
| TODAYS2X | `nekosdk::advscript2` | `nekosdk::todays2x` | 19；从 scene_select.ini + FLOW 关联 SCR |
| futagonokoihaminukenai | `yuris::ystb` | `yuris::futakoi` | 23；从原生 RPMODE 定义关联 YSLB 标签 |
| mkmp | `bishop::bsx` | `bishop::mkmp` | 80；从 BSX 回想登记目标生成 |
| bokukano2 | 复用 `artemis::ast` | `artemis::bokukano2` | 12；从原生回想 wrapper 的 excall/label 生成 |

新的三个家族已进入导入方案“刷新 JSON”下拉；Artemis 继续复用原有选项。layout 版本 2.90.0。新容器按脚本与资源分开处理：脚本展开到 `arc/script`，图片和声音保留在原包，访问时转换并使用现有资源缓存。游戏原包只读。更新镜像后导入或重跑 gal-layout；只更新 tag 脚本不能给旧镜像添加这些解析器。

## 实现内容

- NekoSDK：NEKOPACK4A 索引和压缩、ADVScript2 精确节点边界、按 next 图行进、BMP 与 ALP 合成、图层属性/清理、正文/语音/BGM/音效、原生角色回想目录。补丁资源同路径以后面的包覆盖，未映射到角色菜单的脚本仍可从“全部脚本”进入。
- YU-RIS：YPF 494 真实包验证、YSCM/YSTL/YSLB/YSVR 元数据、YSTB 分区解密及表达式、标量/数组引用、LET 和 IF、常用 E-ris 音画桥接、原生 CG 锚点。IF 跳转描述符不再误当作表达式长度读取。
- BISHOP：BSXScript3.x 的表与指令、有限执行和选择入口、BSA v3、BSG 通道解码及原生裁剪坐标、link 别名、身体/表情合成。回想登记不是场景结束，负值回想返回与登记分开处理。
- Artemis：保持旧 `_blog`/E-mote 路径；识别带 PNG `pos` 元数据的原生分层立绘，按身体、脸、脸红和附加部件合成。mode=1/-1/-2 清理与 mode=3 显示分开；回想按实际 label 打开。
- 同一句含多个说话人的语音使用多个一次性槽位，下句清理；不会被单语音通道相互覆盖。
- 未实现指令记录脚本、节点或字节位置、步骤和原因；未解决的控制流停止该路径，避免把不相关正文串成一个场景。

## 实际验证

源材料在本地 `.cache/gal-five-20261129/`，不提交原游戏文件。自动采集脚本 3.13 已同步，按原索引 hash 和文件大小验证精确范围，只读源包。本地用于重放的文件是原索引加已采范围的稀疏副本，空洞不代表 NAS 原包损坏。

1. 真实导入 API → gal-layout → 目录 → 首个原生回想：四作均成功；回想数量见上表。TODAYS2X 本地补丁包未采全的正文范围会在稀疏副本中报告解压警告，不把这些警告解释为原包错误。
2. Chrome 实际显示并播放原 OGG：TODAYS2X `ep_001_001_100`、双子 `RP_001`、mkmp `Makoto_ev01`、bokukano2 `file_18_h::scene`。前两作选择的句子各有两段同时语音，实际两路均进入 playing 状态。
3. Chrome 合成显示：mkmp `Makoto_ev01_02` 第 8 个文本步骤，身体 link 与表情 BSG 合成；bokukano2 `file_02` 第 28 个步骤，三个原 PNG 部件合成。已人工检查截图：头部、表情和身体对齐；大尺寸立绘没有仅显示下半身。
4. 本地浏览器证据：`browser/verification.json` 与截图；服务端导入证据：`provider-verification.json`。浏览器测试抽取的是原场景对应步骤的已解析画面状态，不是原 EXE 运行截图。
5. 正式资源接口缓存：同一个 BSA 中 `g20110.png` / `g20111.png` 分别返回不同的原始转换图（1,100,992 / 1,034,968 字节），再次取第一张仍与首次一致。资源键包含条目偏移/大小、源包签名和图像/坐标 JSON 表示，避免同包资源或元数据串缓存。证据：`resource-cache-verification.json`。
6. 可移植回归：`gal-native-vn-selftest.mjs` 检查节点顺序、截断拒绝、IF 描述符、分支、回想登记后的正文、身体/表情、缺失 label 与多路语音。旧 Artemis 36 项、BGI、旧 KiriKiri layout、规则表漂移及真实导入下拉检查通过。

可重跑浏览器检查：

```sh
GAL_NATIVE_FIXTURES=/absolute/path/to/local/browser-fixtures.json \
PLAYWRIGHT_PATH=/absolute/path/to/playwright \
CHROME_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
node scripts/dev/fe-gal-native-vn-selftest.mjs
```

## 明确边界

这是可浏览、可播放已验证基础音画的接入，不是四个原引擎的完整模拟。

- NekoSDK 的部分震动、模糊、CSV 运动和动画时序仍以带位置诊断报告；EX 变换目前显示最终姿态，不声称原生帧动画已完整播放。
- YU-RIS 未实现完整 E-ris 运行库；未知宏、动态目标或未支持控制流会报告。没有把系统初始化脚本或所有 YSTB 文件都冒充为可播放场景。
- BISHOP 的 BSS-Composition 目前解码第一帧，没有据此宣称原生多帧动画完整。姓名替换等原引擎个别控制语义也还需继续核对。
- Artemis 的原生 PNG 眨眼条带目前取首帧，fgact/转场等演出并未完整复刻。旧游戏的 `_blog` 与 E-mote 路径保留。
- 浏览器验证覆盖所列真实场景和部件，不等于逐句验收四作全部内容。

格式参考和此前采集记录见 [五作分析](gal-five-games-20261129-analysis.md)。

后续动画实现及验收状态见 [原生动画补充](gal-native-animation-20261201.md)，其中明确区分原游戏素材与格式合成测试。
