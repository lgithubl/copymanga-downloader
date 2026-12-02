# KKC1 / KKC3 / DA2 的 WAdv 正式兼容修复

2026-12-02。本轮重新采集三款，并将旧版布局、单角色槽、旧 Spine 组件读取修复写入正式代码。上一轮 DA2 只是 .cache 中的本地原型；a6b630d / Action 46910137128 发布的镜像不包含这三款的完整支持。

## 真实复现

采集器 3.50 回包 `gal-collect-20261202-073939-ff610e3a-truenas_` 找到全部三款。上轮按目录名未找到 KKC1 / KKC3 的结论已经过时。

三款均为 Unity 2021.3.21f1 / serialized v22，但控制器字段不同，不能依据 Unity 版本共享同一 WAdv schema。

- KKC3：level0:2081，WAdvSystem 1,508 字节。旧 extended 在 128、compact 在 1504 抛 truncated，与用户报错完全一致。
- KKC1：level0:2115，WAdvSystem 1,708 字节，原模板报 boolean invalid；它开头多了 language 字符串，另有英/中文跳转和语言界面字段。
- DA2：WAdvSystem 1,540 字节，原模板在 124 / 1536 失败。

| 类型 | KKC6 | WH3 | DA2 | KKC3 | KKC1 |
| --- | ---: | ---: | ---: | ---: | ---: |
| WAdvSystem | 147 | 139 | 127 | 125 | 138 |
| CGCtrl | 33 | 31 | 25 | 23 | 23 |
| SceneMasterTable | 45 | 45 | 30 | 30 | 30 |
| BustupMasterTable | 24 | 24 | 22 | 20 | 20 |
| MovieMasterTable | 10 | 10 | 10 | 10 | 10 |

正式代码中各布局与三款 Assembly-CSharp.dll 提取的完整序列化字段逐项深比较相等。继续严格读取至对象末尾，不跳过未知字节。布局名 extended / compact / legacy / early / multilingual，按两个控制器的完整匹配选择，不按游戏 id 特判。

## 修复内容

- 旧版只有一个角色槽、较少的 SE 通道；可选列不再被强制按三角色版本访问。
- 旧 CGCtrl 没有 reCollectionModeExecutionFileName：原生 startReCollectionMode 使用 reCollectionModeCheckFileName，本轮以此建立正式回想入口，避免加载成功但特殊场景为空。
- KKC1 原生脚本包含日/英/中独立的 `_en` / `_zh` 表及跳转，三种语言的有效入口均导出，保留原始脚本名和各自目标，8 个回想 × 3 语言 = 24 个特殊场景入口。
- 旧互动表没有 type，原生 startTouchIvent 只递增选定部位、不清零其他部位。保持各部位独立累计；现代 type=1 的重置逻辑不变，并有行为回归测试。
- SpineAtlasAsset 旧布局直接存 atlasFile / materials；新版多了加载模式/loader。按完整记录长度和非空引用验证两种布局，修复 old atlas 被错当新版指针读取的问题。
- KKC1 / KKC3 使用 Spine 4.1。其 SkeletonGraphic 在 initialSkinName 前没有 4.2 的 m_SkeletonColor（16 字节）；按已验证的 4.1/4.2 字段读取皮肤、翻转、动画、速度，验证皮肤/动画真实存在。
- 空 SkeletonGraphic 模板不再当成有骨架的预制体；实际使用的角色若缺预制体仍会保留场景诊断，未用静默跳过掩盖资源缺失。
- 更新 WAdv 原生缓存版本，更新镜像后自动重建旧索引。

仍使用已有 `wadv::table` / 刷新 JSON 中的 WAdvSystem 方案，无新增 adapter、运行时依赖或运行时下载。

## 验证结果

全部运行正式 layout → clean/normalize → 导出 → 上下文 → 列表 → 所有场景解析：

| G | 特殊场景 | 剧情 | 互动 | 总入口 | 步数 | 语音指令引用校验 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| KKC1 | 24 | 45 | 18 | 87 | 4,647 | 2,433 |
| KKC3 | 8 | 15 | 6 | 29 | 1,731 | 930 |
| DA2 | 8 | 17 | 8 | 33 | 1,707 | 771 |

所有场景 unresolved 资源为空；无 prefab / animation / resource / jump 缺失诊断。KKC1 有 3 条原生 extra 指令提示，DA2 有 1 条依赖原生存档/回想条件的提示，仍保留 raw 诊断，没有改成无条件跳转。未宣称导入原生存档或完整执行所有存档条件。

正式原始数据回归入口：`GAL_WADV_FIXTURES_ROOT=/path/to/local/copies node scripts/dev/gal-wadv-native-compat-selftest.mjs`。测试会写正常 arc 缓存，只应指向测试副本；不修改原游戏资源。

采集器 3.51 补取 Spine.Unity 程序集和纹理描述；3.52 回包 `gal-collect-20261202-075409-34e7ce93-truenas_` 按原始流偏移只补每款一张人物贴图，zlib 压缩后上传，保留压缩前后长度与 SHA256。原始资源只读；没有整包收取游戏图片/声音。

真实浏览器使用生产 createSpineLayer、原始骨架/atlas/贴图，在 1280×720 舞台验证：

| G | 原生来源 | 模型 | Spine | 可见像素 | 相隔 650ms 变化像素 |
| --- | --- | --- | --- | ---: | ---: |
| KKC1 | m000_00 | sora_SkeletonData | 4.1.17 | 192,969 | 133,060 |
| KKC3 | m000_00 | mio_SkeletonData | 4.1.17 | 257,210 | 165,518 |
| DA2 | m000_00 | くノ一_SkeletonData | 4.2.27 | 243,425 | 208,248 |

三款 loaded=true，无 missing pages/animations、无浏览器异常；已人工查看截图确认人物组件完整可见。截图和详细结果保留在 `.cache/gal-compat-audit-20261202/`。这证明选定的真实人物骨架显示和动画播放，不等于逐句核验所有 CG 或逐条试听全部语音。

旧 KKC6、WH3 的导入/场景/骨架索引回归通过，旧 WBC2、straysheep1 的导入/场景/图片读取通过。编解码/多版本字段、旧互动累计、流程、采集只读及压缩贴图校验、导入下拉检查通过；58 个方案仍覆盖全部 49 个既有适配器。

## 发布

正式运行时提交 `72c9797`，Action `46921346255` 成功（构建、容器冒烟、统一包上传均完成）。`build-gal-download` 中 `copymanga-downloader-web-gal-download.tar.gz` 于 2026-12-02T16:03:16Z 更新。使用该统一镜像包更新服务；仍选 `wadv::table`，WAdv 缓存版本会触发重建。
