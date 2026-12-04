# アンラベル・トリガー：CatSystem Unity 接入

新增家族 `catsystem::cstx`。导入方案的“刷新 JSON”下拉新增 **CatSystem Unity CSTX / ATX / E-mote**，布局脚本 2.94.0。需要更新镜像；仅更新 tag 包不会安装新增解析器。

```json
{
  "rootDir": "/data/library/gal/[G]/Archive/アンラベル・トリガー",
  "adapters": ["catsystem::cstx"],
  "defaultMetadataActions": ["gal-layout"],
  "dryRun": false,
  "config": {
    "game": {"id": "catsystem::unravel", "title": "アンラベル・トリガー"}
  }
}
```

## 数据路径

- 原始 `CatSystem/*.dat` 是加密 ZIP；读取完整中央目录，按数据包/补丁数字顺序覆盖同名条目。ZIP32、stored/deflate、传统 ZipCrypto；每个载荷验证长度和 CRC。
- 从游戏自己的 `*_Data/Managed/Assembly-CSharp.dll` 读取 ECMA-335 字符串，利用原始小配置的 CRC 验证资源密钥。不执行 DLL、不启动游戏、不把密钥写入配置、日志或缓存索引。
- CSTX 是计数组的 UTF-8 字符串，不是另一种 CatSystem2 的编译操作码格式。入口匹配原生标签，排除宏定义。文件后缀 a/x 等与主标签不同的情况保留；跨文件标签通过 `::标签` 定位，避免复制整篇剧本或从错误位置开始。
- 原生 `scene/rc.cstx` 给出回想入口、初始化及跳转标签。生成“特殊场景”，不拿所有包含 H 图片的整章冒充原生回想。
- ATX 是内层 ZIP；按 `atlas.json` 的块优先级、UV、画布位置组合 PNG。`hsop39,1,x,b` 选择 `0_1/1_x/2_b`，透明块按 alpha 叠加。原图缓存键包含差分路径，防止同一 ATX 不同表情共用错误图片。`@` 继承上次差分，虚拟资源按需生成。
- PSZ 解开 zlib/PSB 头，读原有模型树和外部 PNG，转换为内嵌 RGBA 纹理的 common PSB；浏览器复用已有 FreeMote SDK。PFL/DIF/INC/CNF 配置决定模型、服装、表情变量和坐标。原生位移与图片内部偏移分开，旋转角度转换为 SDK 的弧度；换表情保留槽位变换。
- Ogg 语音/BGM/音效按原文件读取。原档案只读；规范剧本写入生成的 `arc/`，媒体请求走已有 `cache/gal-arc-res` 原子写入缓存。重建剧本移入 `arc/cache/script-backups`，不删除源文件。大模型转换串行，转换内存缓存限 128 MiB（单个模型可独占），没有运行时下载或新增 npm/Python/CLR 依赖。

## 验证证据

采集轮次 3.69–3.71：376 个 CSTX，完整配置和 13 个档案目录；最终 859 个原始范围、54,575,852 字节，范围 SHA-256 全部核对，采集遗漏 0。仅采目录/配置和指定媒体，未复制整个游戏。NAS 源只读、目录别名按 realpath 去重。中央目录原文完整保留；本地稀疏副本的 22 字节 ZIP 尾记录根据完整目录重建，未把未采区域的零数据当成原始资源。

- 最终枚举 295 个有原生入口的源脚本（包含 a0/trialend 控制脚本），18 个原生回想入口。`#test` 和 `zzz_test` 为调试脚本，不进入剧情列表。
- 全部 313 个规范脚本遍历解析，无抛错、无执行上限；这只是静态遍历结果，**不是全篇原生游戏通关验证**。
- 浏览器实测导入 → gal-layout → 剧情/特殊场景列表 → `11_01_01`：74 步，73 条文本、42 次语音引用；真实模型画布有不透明像素，前进/后退可操作。首句语音浏览器解码 2.162 秒。
- `bg31d.atx` 完整重建；`hsop391.atx` 的两组原始差分经资源接口输出 PNG，验证尺寸及不同差分的输出/缓存隔离。
- `stmil01dbl.psz` 两张纹理分别 4096×2072 / 4096×3736，内嵌后约 95 MB。真实浏览器出画，并非仅检查 PSB 魔数。大立绘本身比较重。
- `gal-catsystem-selftest.mjs`：CSTX 边界、UTF-8、宏排除、文件/标签差异、图片与平面变换、对白/语音、清图、诊断位置、ZIP CRC 拒绝损坏。
- `fe-gal-catsystem-selftest.mjs`：真实样本完整导入和显示链路；本地样本必须包含所需媒体，输出和服务日志保留在测试目录。
- 采集自测、参数漂移守卫、导入下拉自测、SystemC/ExHIBIT/WAdv/PSB 相关回归通过。总 Gal 自测的前半纯逻辑通过，后半旧测试夹具因本地缺 ImageMagick `convert` 未跑完；没有为此增加镜像依赖。

## 仍未完整还原

基本文本、语音、ATX 差分、E-mote 模型/服装/表情参数及槽位变换已经接入。复杂 arc/quake/spline、马赛克过渡、原生 FES 界面/字幕演出、视频播放，以及原生 M2 控制的完整眨眼/口型/等待行为尚非等价实现。未支持指令按脚本、原始偏移和当前句数记录 raw 诊断，不把静态可见当成完整动态演出。

全量静态审核还有少量资源引用无法匹配，包含原始包中没有对应目录项的引用和特殊命令形态；它们会显示在逐句诊断中。本次不是“所有场景零差异”承诺。现场问题请提供具体脚本和句数，再核对原始命令。

独立 Node 格式实现参照原始 managed 元数据/静态 CIL 与原始数据，并参考公开格式实现：
[GameEngineTools CatSystem2 CSTX/ATX](https://github.com/rewjx/GameEngineTools/tree/main/CatSystem2)、[atxImageTool](https://github.com/hiroshil/atxImageTool)。不捆绑、运行这些第三方工具。
