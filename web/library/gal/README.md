# Gal（视觉小说 / 剧情脚本）库类型

一个**目录 = 一个媒体条目，条目里只有一个单元（`main`）**。单元里是一棵由后端按需给出的**浏览节点树**（真实目录树）：
首页 → 一层层目录 → 脚本卡片 → 播放页。目录本身就是数据：导入只建元数据 JSON，不 mv、不拷贝、不改原文件。

## 分层：导入只存路径，配置全在 `config`，特化靠 tag 脚本

```
导入        只存：来源路径 source.path、adapters（脚本格式适配器）、标题。不扫描目录。
config      条目元数据里唯一的配置字段（gal/config.mjs）。引擎只认它；缺的字段用默认 = 「标准结构」（UViewer 资源包布局），
            所以按标准结构放的目录导入完不用脚本就能浏览/播放。
tag 脚本    gal-layout（scripts/tag-scripts，三种游戏合一，按 config.game.id 分发）：目录没按标准结构放时，探测实际结构、把 config 里的参数调对，再挑封面、数脚本。
            导入后自动跑一次；上传新版本脚本重跑即可，不用改镜像。版本和运行时间写进 config.script，并打「Gal配置version」标签。
节点提供者  gal/browse.mjs：按 config 把目录树变成节点（卡片 / 播放页），翻页、合并目录、来源标记、返回页码、上下话。
脚本适配器  gal/adapters：脚本文本 → 规范场景 gal-scene/1（含 select / if 分支）。
前端        gal-browse.js（卡片）、gal-player.js（播放）；沉浸等页面状态两者共用。
```

### Djibril 与 RexEX 原生资源包

- `djibril-json` / `djibril::自定义id`：读取本地 `res/json/adv` 与角色图集。列表按角色 → 服装 → 场景组织；角色和服装用各自头像，场景用原始剧情缩略图，重复序章只保留一份。主目录和外层 `dennou-djibril` 目录均可探测。使用“导入方案 → 刷新 JSON”的 Djibril 选项。
- `rexex::event` / `rexex::自定义id`：读取 RexEX 的 `asset_00_text` / 追加包 TSV 与原生 Unity bundle；脚本导出到 Data 目录的 `arc/script`，图片和音频按需读取，不执行游戏程序集。回想表生成“特殊场景”和角色分类，保留未实现指令的事件 Seq / EventNo 诊断。目前验证静态分层 CG、立绘、背景、原始对白语音；原版动作/高潮动画等演出仍有未还原项，不能视作原游戏完整执行。
- `RJ01234887` 复用 `rpgmaker-json`，使用 `game.id: "rpgmaker::RJ01234887"` 后 layout 写入该游戏的 `plugins.skipCommonEventNames`：跳过结算 / 睡觉等玩法公共事件，并在 raw 诊断记录调用。默认值为空，其他 RPG Maker 游戏保持原行为。

新增适配器需要更新镜像，再执行新版 `gal-layout`。用户传入的 `config.game.title` 优先于目录名。运行时没有新增下载、安装依赖或执行游戏 JS 的步骤。

### config 字段（全是数据，没有代码）

| 字段 | 含义（默认值 = 标准结构） |
|---|---|
| `encoding` | 当前 G 的文本编码；默认空值沿用引擎默认。目前用于 ExHIBIT 的 RLD 和 replay RNF；汉化版可设 `"gbk"`，支持 `shift_jis` / `gbk` / `gb18030` / `utf-8` / `big5`。修改后自动重建对应文本索引，不影响其他 G |
| `scriptRoots` | 脚本根 `[{id, dir, label}]`，相对媒体目录；多个 = 可切换的文本版本（比如中/日），第一个是默认。默认 `resources/download/adv/text` |
| `resourceRoots` / `namesFiles` / `thumbsDirs` | 资源根（脚本里的 `download/...` 从这里起算）、名称文件（`{目录名: 显示名}`）、缩略图缓存目录——**都是数组，按顺序查找** |
| `labels` | 目录名 → 中文标签（cabin→纪念馆…） |
| `merge` | 合并目录：`[{parent: 通配, dirs: [子目录名…], badges: {子目录名: 标记}}]`。列 `parent` 下的目录时，把 `dirs` 里这几个子目录的内容合进同一个列表（不再显示这几个子目录），每张卡片右上角带来源标记（默认 `character/*` 合并 `adultr`+`extra`，标记 `adu` / `ext`）；合并后按文件名自然序混排 |
| `views` | 虚拟目录（视图）：`[{parent, as, label, dirs, match, exclusive, badges}]`。在 `parent`（`.` = 脚本根）下多出一个叫 `as` 的目录（磁盘上没有，路径 `<parent>/<as>`，有内容才列出）；内容 = `dirs` 里这几个子目录（不写 = `parent` 自己）里 stem 匹配 `match`（正则，不写 = 全部）的脚本，`badges` 按来源目录给角标。`exclusive: true`（只对来源是 `parent` 自己的有效）= 被它收走的脚本不再平铺在 `parent` 的列表里，脚本的「上一级」「上一话/下一话」也算在这个视图里。分组 `groups`、封面 `dirThumbs`、标签 `labels` 都按视图路径配（比如 `groups: [{parent: 'chars', …}]`）。monmusu：首页 动画 / 事件 / 总览（总览 = `hscene` + `hscene_still`）；minashigo：角色 / 活动 / 主线 |
| `dirThumbs` | 目录卡片头像规则：`{parent, name(正则), paths(模板，{name} {parent})}`；匹配的规则里**所有存在的**路径都进缩略图数组（见「卡片缩略图」），路径的目录 / 文件名段可带通配 `*` `?` |
| `scriptThumbs` | 脚本缩略图模板（`{stem}` `{thumbsDir}`；`~/` = 相对媒体目录；可带通配），之后才是「脚本里第一张背景图」（前面都没有才用） |
| `thumbSources` | 按文件名规律提取缩略图的规则列表（接在 `dirThumbs` / `scriptThumbs` 后面），见「卡片缩略图」 |
| `thumbSkip` | 缩略图黑名单（每个游戏自己配；轮播 / 封面的每张候选图都过一遍，命中就跳过、换下一张）：`[{ match, minStoredMB, maxStoredMB, minMB, maxMB, minWidth, minHeight, maxWidth, maxHeight }]`（≤ 10 条）。**`minStoredMB` / `maxStoredMB` = 解压前（容器里的原始）大小**（磁盘上本来就有的图 = 文件大小；量不出来 = 不命中、不过滤），和 `match` 一样**不用解压**就能判断；`minMB` / `maxMB`（转换后大小）和宽高四项要先把图取出来转好格式才能量。**一阶段（选候选图）只在「有规则带这些要解压的条件、且这张图先通过了 match / 解压前大小」时才解压**；没配规则、或规则只有 match / 解压前大小，一阶段完全不解压容器里的图（诊断窗口自己要看的除外）。一条规则里写了几个条件要**全部满足**才命中，规则之间任一命中就丢；`min*` = 小于它丢、`max*` = 大于它丢；`match` 是对图片路径的正则（不分大小写）；大小是文件大小（MB = 1024²，虚拟容器里的图按转成 PNG 之后的），尺寸只读 PNG / JPEG / WebP 的文件头（读不出尺寸的图，尺寸条件当不命中）。例：`[{ "minMB": 1.3 }]` = 小于 1.3MB 的都不要；`[{ "match": "cha", "minWidth": 800 }]` = 路径带 cha 且宽小于 800 的不要。命中的原因会写进卡片的缩略图诊断（`thumbWhy`）；**容器（BGI / krkr 的 .arc / .xp3）里还没解压的图**：配了 thumbSkip 的游戏会先把这些候选图取出来再量（每个引擎最多解压 200 张，超了的不过滤并在诊断里说明；没配 thumbSkip 的游戏不解压任何图）。以前这类图一律不过滤（stat 失败就当没命中）。 |
| `thumbFallback` | 兜底封面（没有任何缩略图规则命中时从脚本里收几张图）：`{enabled, max, prefer, skipBlack, skip, scanSteps, topUp}`，见「卡片缩略图 → 兜底封面」 |
| `thumbMode` | 卡片有多张图时怎么显示：`random`（默认）/ `first` / `hover` |
| `thumbCover` / `thumbHover` | 卡片封面选哪张：`random`（默认）/ `first` / `last` / `{ index: N }`；悬停轮播：`{ enabled, count, order, intervalMs }`。`thumbMode` 是旧名（别名），见「卡片缩略图 → 封面与悬停轮播」 |
| `cover` / `scriptCount` / `script` | 封面路径（`~/` 开头 = 相对媒体目录，只给封面用）/ 脚本数 / 谁写的这份配置 `{id, version, ranAt}` |
| `groups` | 分组：`[{parent: 通配或 '.', pattern}]`。列 `parent` 下的目录时，脚本名（无扩展名）匹配 `pattern` 的按**第 1 个捕获组**归进虚拟目录（一个键一张卡片，节点 id `g:<键>:<路径>`），不匹配的照常列出；名字/头像和真实目录一样查 `labels` / `namesFiles` / `dirThumbs`。`parent: '.'` = 脚本根本身（`merge` 也认） |
| `game` | `{id, title}`：这个媒体是哪个游戏/资源包（`id` 只含字母数字 `_-`；引擎家族用 `::` 分段，如 `advhd::lpsl`，最多 3 段）。**导入时在 config 里写**，tag 脚本按它分发——同一个 adapter、配置不同的两个媒体靠它区分；脚本同时打 `Gal游戏: <id>` 标签方便搜索（以 config 为准） |
| `adapterOptions` | `{<adapter id>: {…}}`，原样交给适配器（每个适配器序列化后 ≤ 16 KB，合计 ≤ 64 KB，最多 10 个适配器；规则表会放在这里）；需要查别的文件的适配器用它指路径。适配器从 `prepare({options})` 或 **`parse` 的 `meta.options`** 拿到，见「适配器契约」 |
| `scriptIndex` | 脚本索引（给脚本配缩略图 + 来源角标）：`[{dir, pattern, key, badge}]`。`dir`（相对媒体目录）里的文件名匹配 `pattern` 时，按 `key` 模板（`{1}{2}…` = 捕获组）算出它对应哪个脚本（脚本名，无扩展名），这个文件就是那个脚本的缩略图，`badge` 显示在卡片右上角 |
| `containers` | 容器（打包格式）：服务端自己读 `.arc`、展开到媒体目录下的缓存目录，见「WillPlus AdvHD / 容器」。`{enabled（默认 false）, dir, scan, scriptDecoder, scriptExt, rules[{match, skip, kinds, include, exclude, pna}], maxEntries, maxTotalMB}` |
| `hiddenDirs` | 列目录时不显示的目录名（任意层级，精确匹配） |
| `classify` / `resourceResolve` / `indexSkip` / `limits` / `player` | 引擎层的通用能力（只读配置、按配置匹配；脏知识由元数据脚本写进来）：音频指令重分类 / 资源路径解析规则 / 文件索引跳过的名字 / 上限 / 播放器默认值，见下「引擎层通用配置」 |
| `stripPrefixes` `scriptExtensions` `pageSize` | 资源找不到时去掉的前缀 / 脚本扩展名（`''` = 没有扩展名的文件，`['']` 只认无扩展名的、`['', 'json']` 两种都认；Otogi 的剧情文件是 `typeadv/MScenes/10001` 这样的）/ 每页卡片数 |

元数据里只存**写过的字段**（没写的随引擎默认值走）；补丁默认合并（写了的顶层字段整个替换，`null` = 删掉回默认），`replace` = 整体替换。
所有路径都是相对媒体目录、不许绝对路径和 `..`；模板只做占位符替换，读文件前仍要通过存在性检查和「只认媒体目录内的真实路径」——
脚本写进去的 config 再坏，也读不到媒体目录以外。

### 适配器契约：`meta.options` / `meta.config`

`adapter.parse(text, ctx, meta)` 的 `meta`（`buildScene(adapterId, text, ctx, meta)` 的第 4 个参数；浏览、列表摘要、随机语音三处都一样）：

```js
meta = {
  rel, stem, scene?,          // 脚本路径 / 文件名（无扩展名）/ <文件>::<场景> 里的场景号
  options,                    // config.adapterOptions[适配器 id]，没有 = {}（和 prepare({options}) 同一个对象；没有 prepare 的适配器只能从这里拿）
  config,                     // 引擎配置的只读视图（深度冻结）：{ classify, resourceResolve, player, limits, indexSkip }
}
```

适配器只做「读配置、按配置匹配」；脚本（`scripts/tag-scripts/gal-layout`，管理员运行）把路径 / 正则 / 命名规则 / 猜出来的映射写进 `adapterOptions` 和上面这几个字段。
`prepare({ options, texts, files, toResourcePath, truncated, sampleTruncated, mediaDir })` 不变（多了 `sampleTruncated`）。
适配器按文件索引查资源时用 `gal/resolve.mjs` 的 `createIndexResolver({ index, cfg: meta.config.resourceResolve, preferDirs })`（见下），不要自己写大小写 / 扩展名 / 重复文件名的逻辑。
`parse` 之后 `buildScene` 统一过一遍 `meta.config.classify`（适配器不用管）。

### 适配器参数（`adapterOptions`）：tenkeiprdx-json / misttrain-json / artwhirl-json / girlscreation-tag

四个适配器（girlscreation 的行式脚本 `girlscreation-line.mjs` 共用 `girlscreation-tag` 的参数）都只做「读参数、按参数匹配」：路径模板、字段位置、命名规则、猜出来的数字全写成 `DEFAULT_OPTIONS`（适配器文件里导出，也是参数的 schema + 默认值，头部注释逐项说明），**不写 = 以前的行为**；`gal-layout` 的 `LAYOUTS` 表把需要的项写进 `adapterOptions[<适配器 id>]`。
合并规则（`adapters/options-merge.mjs` 的 `mergeOptions`，宽容、不抛错）：对象逐键递归合并（站位表、动画表这类映射可以加项）；**数组整体替换**（要关掉某一项：数组写空 / `['','']`，字符串写 `''`）；数字 / 字符串 / 布尔类型不符就用默认值；`null` 默认值的项是可选项，给什么收什么；不认识的键保留。正则一律走 `compileSafeRegex`（不合格 = 这条规则没有）。
`prepare` 现在还收到 `resourceResolve`（= `config.resourceResolve`），按文件索引查名字的地方（artwhirl 的资源 / 语音、tenkeiprdx 的背景 / BGM、misttrain 的语音）都走 `createIndexResolver`：大小写忽略、`preferDirs` 挑同名文件、`caseInsensitive: false` 回到精确匹配。

- **tenkeiprdx-json**：`root` / `unknownName` / `stillPng` / `userPlaceholder`；`positions`（站位 → 横向位置，`positionX` 是旧名）+ `defaultX` + `facial`（表情 → 动画名）；`fieldMap`（数组形各字段的位置：`scene` / `frame` / `character` / `skip` / `master`，游戏版本变了只改这里）；`dirs` / `files`；`paths`（`background` / `bgm` / `se` / `voice` 候选模板，`backgroundMissing` 规则，`thumbStill`）；`still`（`backgroundRe` / `animationRe` / `animationName`）；`hse`（`stillRe` + `effects`：背景名触发的音效 / 闪白 / 白屏，指令原样发出）；`animations`（`noLoop` / `slow` / `speed` / `linked` / `flash` / `wash`）；`animationSpeed`（`msThreshold` / `msDivisor`）；`camera`；`stand`；`bgm`（停 BGM 的写法）；列表：`kinds`（分类 + 缩略图目录）、`idRules`（缩略图名 → 剧情 id：`segments` / `prefix` / `lastDigit` / `forms`）、`catalog`（缩略图前缀、角色号、角色 still 前缀、标题）。
- **misttrain-json**：`root` / `showMosaic`；`dirs` / `master`（名称表文件与键）/ `scenes`（`dirs` 剧情目录、`stillsDir`、`collision: 'last'|'first'` 同名剧情谁赢）；`fieldMap`（`row` 行内位置、`detail` stillDetail 内位置）；`paths`（bgm / se / bgse / background / voiceFallback 模板）；`backgrounds.ext`；`voice`（`dir` / `ext` / `preferDirs` / `duplicates: 'first'|'skip'`）；`titleLookup`（`trim` / `tryAsIs` / `tryMinusOne`）；`still`；`camera`（`positionScale` 0.84、`zoomAdd` 0.03、`zoomUnit` 1.3、…，都是没真机对照的估值）；`effects`（`fadeSeconds` / `flashSeconds` / `flashCount` 估值、`map` effect 取值 → wash / flash、`oneShotRule` 一次性动画、`linkedBgSe` 联动背景音效表、`fastSpeed` / `loopExcept`）；`emoji`。
- **artwhirl-json**：`root`（默认 `game`）/ `dirs` / `standZoom`；`dic.indexFields`（哪些字段的整数是 dic 下标）；`assets`（资源名 → 路径的规则表：`{ match, replace }`，第一条命中的生效）；`extPrefer`（`.mp3` → `.ogg`）；`stand`（`path` 模板、`fields` 立绘字典的键名、`defaults`、`hSuffix`、`fallback` 有序的替换组 `[['h->'], ['brow->b'], …]`）；`hcg`（`match` / `imageExts`）；`video`（`ext` / `noLoopFrames` / `frameSplit`）；`voice`（`dir` / `preferDirs` / `ext` / `fallback`）。。新增：`stand.clearOnBgChange`（默认 `true`）、`others`（`{ <cmd>: { <type>: 映射, default } }`）、`bgChange`（`{ f|c|s: { fade }, default }`）、`audioExtFallback`、`voice.nameFields` / `voice.extFallback`，`'voices'` 进了 `dic.indexFields` 默认值；见下面「魔法学园」一节。
- **girlscreation-tag（+line）**：`root` / `categoryLabels` / `player.names`（数组；旧写法 `player: '館長'` 也认）；`dialect`（`window` / `headWindow` / `markers.aku|display|branch`）；`stand`（`akuOffset` 450、`akuDirections`、`fruitsDim` 0.6）；`animation.maxFrames`；`line`（`expressionPrefix` / `imageIdRe`）；`category`（`re` / `other` / `unknownSpeaker`）；`titleLines`、`speaker.suffixRe`；`dirs` / `sceneDirs` / `audioKinds`；`scenes`（`script` 优先级列表 / `lineScript` / `thumb`）；`sample.files`（读开头的文件；字节数由引擎 `limits.sampleBytes` 管）。

测试：`node scripts/dev/gal-adapter-options-selftest.mjs`（node 即可）：每个参数「默认值整份显式写出来结果不变 / 覆盖后结果按上面变」，每个适配器一条 `adapterOptions → loadAdapterContext → buildScene` 的完整链路。

### 引擎层通用配置（`config` 的新字段，全部可选；没写 = 原来的行为）

写错的部分**丢掉并报告**：规整时每处被丢掉 / 夹住 / 退回默认的内容都进 `warnings`（`{field, reason, snippet}`；`normalizeGalConfigWithWarnings(raw)` 返回 `{config, warnings}`，`normalizeGalConfig(raw)` 的返回值上有不可枚举的 `warnings`）。
导入 / 元数据脚本补丁里丢掉的内容记在条目的 `configWarnings`（落盘，下一次干净的补丁清掉）；条目 JSON 里手写坏的也会报；不认识 / 写坏的适配器 id 也报。列表页（所有非播放页节点）的**渲染诊断**里每条一行
`code: config-dropped`（最多 10 行，多的汇总一行）。

- **`classify`**（数组 ≤ 50）：`[{ match, on?, from?, as }]`。`match` = 正则源码（不分大小写，≤ 200 字符，和随机语音同一套安全检查：量词套量词 / 反向引用 / 编译错误 = 丢掉并报告）；
  `on` = `src`（默认，指令的资源路径）| `speaker`（当前说话人 = 这一步之前最近一条 speaker 指令，跨步沿用）| `text`（这一步第一句有字的台词，台词在语音之后也行）；
  `from` = 只处理这些 op，`se` `voice` `bgm` `bgse` `bgvoice` 的子集（默认全部音频 op）；`as` = `voice` `se` `bgm` `bgse` `bgvoice` | `drop`（删掉）。
  `scene.mjs` 的 `buildScene` 在适配器 `parse` 之后对所有音频指令过一遍，**第一条命中的规则生效**；改类型时字段保持合理：`se` / `voice` / `bgm` = `{src}`（bgm 的 loop / fade 丢掉），`bgse` 要 `loop`（原来没有 = `true`），
  `bgvoice` 要 `slot`（默认 `classified`）/ `volume`（默认 1）；指令上的 `when` 条件保留。命中但类型没变的不改。改动条数写进 `scene.stats.classified`（有规则才有这个字段）。
  例：`classify: [{ match: '/voice/', as: 'voice' }, { match: '^narrator$', on: 'speaker', from: ['voice'], as: 'drop' }]`
- **`resourceResolve`**（对象；资源路径解析规则，`gal/resolve.mjs` 只实现一次，磁盘层 `resolveAsset` 和内存索引层 `createIndexResolver` 共用）：
  `extensionFallbacks`：`{ '.m4a': ['.wav', '.ogg'] }`（键小写；≤ 30 项、每项 ≤ 10 个）；`rewrites`：`[{ match, replace, flags? }]`（≤ 30 条，`replace` 里 `$1` 引用捕获组，`flags` 只能是 `'i'`，默认区分大小写；**每条规则各自对原路径替换**，按顺序各出一个候选；替换出的 `..` / 绝对路径丢掉）；
  `normalizeUnicode`：`['NFC', 'NFD']`（对每个候选再试这些形式）；`preferDirs`：`['dir/a', …]`（索引里同名文件不止一个时，按这些目录前缀的顺序挑，没有就取字典序第一个）；
  `caseInsensitive`：默认 `true`（= 以前的行为），`false` 只认大小写完全一致；`allowedRoots`：`['/abs/dir', …]`（**管理员专用**，绝对目录，≤ 20 个，不许 `..` / `/`；realpath 确认时，目标在媒体目录内**或**这些目录内都放行，默认 `[]` = 只认媒体目录）。
  **解析顺序**：原路径（资源根依次，`stripPrefixes` 去前缀的变体）→ `rewrites` → `extensionFallbacks`（对前面每个候选）→ `normalizeUnicode`（对前面每个候选）→ 按路径段忽略大小写（`caseInsensitive`）；每一步找到的真实路径都要在媒体目录或 `allowedRoots` 内，目录穿越（`..`）一律 400。`~/` 路径（缩略图 / 封面）不套任何规则。
  例：`resourceResolve: { extensionFallbacks: { '.m4a': ['.wav'] }, rewrites: [{ match: '^bgm/(.*)\\.mp3$', replace: 'sound/$1.ogg' }], preferDirs: ['voice/jp'], allowedRoots: ['/data/shared-assets'] }`
- **`indexSkip`**（数组 ≤ 20，正则源码，对**文件 / 目录名**匹配，区分大小写）：文件索引（`context.mjs` 遍历）跳过的名字。**默认（没写）= 以前写死的规则**，写成默认值 `['^\\.', '\\|', '#']`（`.` 开头 / 含 `|` / 含 `#`）；可以覆盖，写 `[]` = 一个都不跳过（索引 `#` 的名字）。浏览列表（节点 id 里不能有 `|` `#`）不受它影响。
- **`limits`**：`{ walkFiles ≤ 2,000,000（默认 40 万）, sampleFiles ≤ 20,000（默认 3000）, sampleBytes 256..256KB（默认 24KB）, scriptBytes ≤ 64MB（默认 4MB，超过的脚本不被识别）, walkDepth ≤ 12（默认 6） }`。超出范围夹住并报告，不是数字丢掉并报告。适配器自己的 `contextWalkLimit` / `contextSampleLimit` 仍是适配器的默认，`config.limits` 覆盖两者。缓存键含这些值。
- **索引截断的诊断**：目录遍历超过 walk 上限 → `truncated`（`index-truncated` 问题）；脚本抽样（`contextTextFilter`）超过 sample 上限 → **新的 `sampleTruncated`**（`stats` / 节点的 `index.sampleTruncated` / `sample-truncated` 问题；控制台也打日志；传给 `prepare({ sampleTruncated })`），以前这里是悄悄丢的。
- **`player`**（这个游戏的播放器**默认值**，只在用户浏览器里没存过对应设置时生效；经节点的 `node.player` 下发，前端白名单 + 夹范围再来一次）：`fontScale` 0.6..2（`copymanga.gal.fontScale`）、`textOpacity` 0..1（`copymanga.gal.boxOpacity`）、`autoDelay` 0..30 秒（`copymanga.gal.autoVoiceDelay`）、
  `cameraMode` `'auto'` | `'fixed'`（角色摆放；没有按媒体存过时）、`zoom` 0.5..4（静图 / 角色放大，没有按媒体存过时）、`minFitScale` 0.3..1（台词太长最多缩到的倍数，没有浏览器设置项）、`fastInterval` 20..500 毫秒（快进每步间隔，没有浏览器设置项）。例：`player: { fontScale: 1.2, cameraMode: 'fixed' }`。

**适配器用的内存索引解析器**（`web/library/gal/resolve.mjs`）：

```js
import { createIndexResolver, candidatePaths } from '../resolve.mjs'
const r = createIndexResolver({ index, cfg: meta.config.resourceResolve, preferDirs })   // index：Map / Set / 数组 / 普通对象 / { has(), keys()? }
r.resolve('audio/a.m4a')    // → 索引里真实存在的路径（原样的键），没有 ''（精确 → rewrites → 扩展名回退 → unicode → 忽略大小写）
r.resolveByName('a.m4a')    // → 只知道文件名：索引里 basename 匹配的路径，按 preferDirs（参数覆盖 cfg.preferDirs）的顺序挑，没有 ''
r.has(path)                 // → resolve(path) !== ''
candidatePaths(path, cfg)   // → 按顺序要试的候选路径（含原路径，去重，都是安全相对路径）
```

测试：`node scripts/dev/gal-engine-config-selftest.mjs`（node 即可）；播放器默认值的浏览器检查：`node scripts/dev/fe-gal-player-defaults-selftest.mjs`（端口 8171）。

### 适配器的列表（catalog）

适配器可以实现 `catalog(ctx) → { children: [节点] }`，节点 = `{ id, title, subtitle?, thumb?, badge?, children? | script? }`（`script` = 相对媒体目录的脚本路径）。有它时首页和所有列表都由它给（节点 id `v:<编码后的 id>[#页码]`），
脚本卡片仍是 `s:<路径>`；`ctx` 来自 `prepare`，所以列表数据（名称表、缩略图目录…）和脚本解析用同一套「上下文」，文件变了就跟着变。没有 catalog 的适配器仍按真实目录树浏览（UViewer / monmusu）。

适配器可声明 `catalogViews: true`，将首页的 `config.views` 同样应用到目录树的脚本叶子。视图按名称、路径或场景标记匹配，读取时使用「更多」里的当前覆盖规则；只提供额外入口，脚本 ID、进度和原目录父子关系不变。显式 `config.nodes` 仍由用户独立管理，不自动追加视图。AGE 默认按原生 SP 脚本匹配「特殊场景」，包含主包和追加包及字母后缀；可改用 CG 标记匹配。

### 适配器的媒体上下文（context）

适配器本身只做 `text → scene`。有些格式的脚本里只写别名（Ren'Py 的 `scene 10001A1-10` 要查 `script/movie.rpy` 才知道是哪个 webm），
适配器可以声明 `contextFiles(options)`（要读的文本）/ `contextDirs(options)`（要递归列文件名的目录）/ `prepare(…) → ctx`，引擎读好后把 `ctx` 传给 `parse(text, ctx)`
（`gal/context.mjs`）：按文本文件 mtime+size、目录（自己和下一层子目录）mtime 缓存，目录里新增/删除文件马上生效，更深层的最多缓存 5 分钟；路径在 `config.adapterOptions[适配器 id]` 里配（相对媒体目录）。

### Girls Creation 的 FRAME_ANIM

`<FRAME_ANIM>前缀,起始帧,结束帧,速度`：场景自己的 `animations/<前缀>_<帧号>.jpg`，从起始帧到结束帧循环播放，当背景（换背景 / 退出时停）。第 4 项速度不用——速度统一在播放器「设置 → 画面 → 帧动画速度」里设（帧/秒，默认 30，存在浏览器里）。
缺的帧跳过并记 `stats.unresolved`。`SPINE_ACTOR_TRACK 槽,轨道,动画,循环` 和 `PLAY` 一样给轨道设动画（参数顺序不同）；`SPINE_ACTOR_SHAKE 槽,x,y,时长` 让角色衰减地来回晃（时长按 60 = 1 秒折，单位没有对照样本）。

### 适配器 misttrain-json（MistTrainGirls X，Unity 剧情查看器）

- 适配器认：`[null, [<场景 id>, [行…], …]]` 的位置数组（`UScenes/<id>/<id>.json`、`UScenes/Stills/<角色底号>/<id>.json`）。一行 19 项（说话人、台词、语音、背景、BGM、音效、effect、stillDetail…），
  字段位置和播放规则（没台词的行并进下一句、effect 1 白屏淡入 / 3 白色闪烁、联动背景音效 Hse1~4 的选法、一次性动画降速、镜头缩放 / 平移 / 旋转）都写在 `adapters/misttrain-json.mjs` 的头注释里，来自反编译的 `Assembly-CSharp.dll`。
- 静态画面 = `Spines/**/<场景 id>/`：按 `still_configuration.json` 的 `Parts` 叠层，`IsMosaic` 的层默认不叠（`adapterOptions['misttrain-json'].showMosaic` 打开才叠）。
- 导入页选「MistTrainGirls X」点「刷新 json」，或自己写：`adapters: ['misttrain-json']`、`config: {"game": {"id": "misttrain"}}`、勾元数据脚本 `gal-layout`。
  脚本探测「有 `UScenes/`，同级有 `Spines` / `Sounds` / `MasterData` / `BackGrounds`」的目录（多一层自动带前缀），写：脚本根 `<数据根>/UScenes`、资源根 `<数据根>`、扩展名 `json`、适配器参数 `root`。
- 列表（`catalog`）：角色（名字查 `MasterData/MCharacterBaseViewModel.json`，剧情标题查 `MSceneViewModel.json`，场景 id = 文件名去掉末 2 位）/ 其它剧情 / 全部剧情，每次从文件现读。
- 没验证的（没有真机对照）：镜头位置的换算（×0.84）、effect 的时长（1 秒 / 0.3 秒 × 2）、Hse1 / 其余联动音效的循环标志。

### 适配器 renpy-monmusu-monmusu

- 适配器认：`scene black|<视频别名>|<图片名> [with 转场]`、`play music/sound`、`stop music`、`voice`、`"名字" "台词"`、`pause 秒`；一句台词一步。
  视频别名来自 `image X = Movie(play=…)`，图片名来自 `images/` 下的文件名（或 `image X = "文件"`）；查不到的 `scene` 保留成 raw。翻译叠加（`tl/*`）暂不处理。
- 导入时自己填：`adapters: ['renpy-monmusu']`、路径、`config: {"game": {"id": "monmusu"}}`、导入页勾元数据脚本 `gal-layout`。
- 脚本探测 `script/hscene`（+ `script/movie.rpy`），多一层目录（如 `game/`）自动带前缀；写：脚本根 `<游戏根>/script`、资源根 `<游戏根>`、
  合并 `hscene`+`hscene_still`（角标 `anim`/`still`）、按文件名前 5 位角色编号分组、隐藏 `sub_nav`/`tl`、`adapterOptions`（别名表、图片目录）、
  头像模板（`images` 里找 `icon_<编号>_0_idle.*`）、封面、脚本数。只处理 `config.game.id` 为 `monmusu`（或没有 game 且认出结构）的媒体；
  （探测逻辑在合一的 `gal-layout` 脚本里，见下。）

### 适配器 tenkeiprdx-json-tenkeiprdx

- 输入是 Unity 剧情查看器素材（`StreamingAssets/Tenkeiprdx X/Imported`）里的剧情 JSON（对象形 `result.sceneDetails[].sceneFrameDetails[]`，取 `assetId` = 文件名那一项）。一帧 = 一步。
  背景（`Backgrounds/adventure|still|eventstill`）、BGM（`BGM/<名>.ogg`，没有就找 `_loop`）、音效、语音（`AdventureVoice/<场景id>/`）、说话人（`%username%` ← `Masterdata/username.txt`）、台词；
  站位立绘（`Spines/<角色id>/`，表情 0..6 → idle_normal/joy/sad/angry/surprise/shy/unique，站位 1 左 / 2 右 / 其余居中，动作 1 跳 / 2 抖 / 3 沉，空数组 = 全隐藏）；
  静态画面（`Stills/<名>/` 下所有骨架按数字前缀叠起来，animation2/3/4 联动背景音效 Hse2/3/4，animation4 闪白两次，animation5 白屏渐退，animation3 倍速 1.5）；镜头（起止位置 + Z 缩放千分比 + 毫秒时长）。
  只做对象形；`frameEffect` 的取值不明，原样记在 `scene.stats.frameEffects`；对象形里没有「谁在说话」的站位字段，所以不做说话人高亮。
- **列表（adapter.catalog）**：照原查看器的三个列表页，由适配器每次从数据文件现读（上下文按文件 / 目录 mtime 失效，所以新增剧情、缩略图、改名称表马上生效，不用重跑脚本、不用重新导入）：
  活动 = `EpisodeThumbnails/event`（新的在前，剧情 id = `2`+文件名第 3、4 段）；附加 = `EpisodeThumbnails/extra`（同上，id 以 1 结尾的末位换成 2，标题查 `Masterdata/masterdata_32.json`）；
  角色 = `CharacterIcons/<8 位角色号>*.png`（名字、称号查 `masterdata_4.json`）→ 点进去是这个角色的 EX 剧情（`masterdata_32.json` 里按 `<角色号>_01|02_still` 找，缩略图 `Backgrounds/still/<key>.png`）；
  全部剧情 = `scenes/` 下所有 JSON。点剧情卡片 = 进播放页，标题、面包屑、「↑ 列表」、上一话/下一话都按收它的那个列表来；进度仍按剧情路径记（和从哪个列表进来无关）。
- 适配器参数 `adapterOptions['tenkeiprdx-json']`（完整列表见上面「适配器参数」）：`root`（Imported 目录，相对媒体目录）、`positionX`（站位 → 横向位置 0..1）、`unknownName`（`%username%` 没有 username.txt 时的名字）。
- 脚本探测 `scenes/` + `Backgrounds|Spines|Stills|Masterdata`（外面多套几层目录自动带前缀），写：脚本根 `<素材根>/scenes`、资源根 `<素材根>`、扩展名 `json`、
  `scriptIndex`（`EpisodeThumbnails/event|extra` 的 `ep_eventstill_<a>_<b>…` → 剧情 id `2<a><b>`，缩略图 + 角标 event / extra）、适配器参数、封面、脚本数。只处理 `game.id = tenkeiprdx`（或没有 game 且认出结构）的媒体。

### Spine 骨骼动画（播放器 `web/static/gal-spine.js`）

- 规范场景新增指令：`spine`（slot / kind: chara|still / skel / atlas / anim / loop / speed / x / dim / action / order）、`spineOff`（slot 或 prefix 或全部）、`camera`（from / to / seconds）、`bgse` / `bgseStop`（背景音效声道）、`flash` / `wash`（闪屏 / 整屏渐退）。
  `spine` 按 slot 进状态（同 slot 再来一条 = 更新动画/颜色/位置，同一个骨架不重新加载）；后退/续播一步到位恢复。
- 渲染：一个叠在背景上的 WebGL canvas，官方 spine-webgl 运行时（3.6 / 3.8 / 4.0 / 4.2，见下），骨骼文件二进制（`.skel.bytes`）和 JSON 都认；站位立绘按舞台高度 95% 底部对齐，静态画面 contain 居中；镜头作用在整个画面（背景 + 视频 + Spine）上。
- **运行时不在仓库里**（Spine Runtimes License 限制）：`Dockerfile.web` 构建时跑 `scripts/fetch-spine-runtime.sh`（固定提交 + sha256 校验）下载到 `web/static/vendor/`；本地开发手动跑一次。没有运行时：播放器栏里提示「Spine 运行时缺失」，其余照常。
- **四个版本的运行时（3.6 / 3.8 / 4.0 / 4.2）**：`spine-webgl-3.6.js`（spine-runtimes 3.6 分支固定提交 `654c20e`）、`spine-webgl.js`（3.8）、`spine-webgl-4.0.js`（npm 4.0.31）、`spine-webgl-4.2.js`（npm 4.2.100），都由 `scripts/fetch-spine-runtime.sh` 下载并校验。
  每个骨骼先读文件头认版本（二进制：头里的版本字符串；JSON：`skeleton.spine`）再选运行时；每个版本一块 canvas（`data-runtime` 标了版本），同一幅画面里不同版本的骨骼各画各的、共用同一套变换。
  3.7 / 4.3 等没有对应运行时的版本，右下角提示「Spine 版本不支持」，诊断面板写「识别：Spine 4.1.55 → 没有对应的运行时」和「版本不对：…」；
  文件都取到了但解析失败写「骨骼解析失败（Spine x.y.z，运行时 …）」，**不再**冒充成缺 png；浏览器 console 里每个骨骼有一行 `[gal-spine] <路径>：识别为 Spine x.y.z → 运行时 …`。
- 贴图预乘 alpha（Spine 导出勾了 Premultiply Alpha）：按原始尺寸分块检测（半透明像素的 RGB 都不超过 alpha），预乘的走预乘混合；4.x 的 atlas 带 `pma: true` 也认。按普通贴图画预乘贴图会让半透明处（脸颊渐变、关节接缝）发黑。
- 静态画面各层共用一套变换，基准是最底下那一层（序号最小）的包围盒。
- 4.0 / 4.2 只用 JSON 骨骼做过浏览器测试（没有真实 4.x 二进制样本可测）；二进制走同一套官方运行时。
- **Spine 3.6（GrenzeViewer：`3.6.38` 二进制 `*.skel.asset` / `*.skel.bytes` + 旧格式 atlas `*.atlas.asset` / `*.atlas.txt`）**：
  - 官方 3.6 的 Web 运行时（`spine-ts/build/spine-webgl.js`）**只有 `SkeletonJson`，没有 `SkeletonBinary`**（spine-ts 的二进制加载器 3.7 才有）。所以二进制的 3.6 骨骼先由 `web/static/gal-spine36-binary.js` 按 3.6 二进制格式（对照 3.6 分支 libgdx 版 SkeletonBinary 的读取顺序）转成 3.6 JSON 结构，再交给官方 `SkeletonJson` 建骨架（附件 / 网格 / UV / 约束都由官方运行时建）。JSON 的 3.6 骨骼直接走官方 `SkeletonJson`。转换器读不对（截断 / 不是 3.6）会抛错，播放器报「骨骼解析失败（Spine 3.6.x，运行时 3.6）」，不会静默画空。
  - 3.6 和 3.8 都是全局 `var spine = …`，所以 3.6 取文本后包进函数里隔离执行，不覆盖 3.8 的全局 `spine`，同一页可以共存。
  - 3.6 的 `Skeleton` 没有 `scaleX / scaleY`（3.8 起才有），布局缩放改为乘到根骨骼的局部 x / y / scale 上再更新世界变换。
  - 已知取舍：转成 JSON 对象后纯整数的名字（动画 / 皮肤叫 `1`、`2`）会被排到最前面，动画列表顺序可能和文件不同。3.7 仍不支持。
  - 测试：`node scripts/dev/fe-gal-spine36-selftest.mjs`（需要 `PLAYWRIGHT_PATH`）。用官方 3.6 示例里成对的 `.skel` / `.json`（测试时下载到临时目录）逐项比对过转换结果；**没有真实的 Grenze 3.6.38 文件测过**（只测过合成骨架和官方 3.6.32 / 3.6.52 示例）。

### 渲染诊断里的 Spine / 渲染问题（以前静默的）
`createSpineLayer().info()` 每项多了 `problems: [中文行]`（`gal-spine.js` 的纯函数 `spineProblemLines(item)`，播放器渲染诊断在骨架名下以 `⚠ ` 列出；右下角提示多一项「骨骼渲染提示 N 条」）：
(a) **要的动画骨架里没有**（单动画：「要播的动画「run」骨架里没有，改播「idle」（骨架里有 N 个动画：…）」；多轨道按轨道：「轨道 1 要播的动画「x」骨架里没有，这条轨道没有播」）；
(b) **要的皮肤没有**（`spec.skin`，utage 的 Skin 列；有就用它，没有退回原来的选择并报「要的皮肤「x」骨架里没有，改用「y」/ 用默认皮肤（骨架里的皮肤：…）」）；
(c) **多轨道里没应用的轨道**：「多轨道：要 0:a 1:b → 实际应用 0:a；没应用的轨道原因：动画名在骨架里不存在」（分层脸骨架的表情预设名走预设表 / 默认脸，行里写「已按表情预设 / 默认脸处理」）；
(d) **图集贴图 / atlas 页缺失**：所有缺的页一次报全（「图集贴图缺失：a.png, b.png（atlas 声明 N 页，缺 K 页）——骨架整个没有加载」，`onMissing` 每页都报）；atlas 里没有任何页 = 解析失败「atlas 里没有找到任何图集页」；
(e) **加载成功但没有可见附件**：「初始姿势没有可见附件，已按动画首帧计算包围盒」/「…按骨骼文件头的宽高估算（x y w h）」/「包围盒为空：骨架加载成功，但初始姿势和动画首帧都没有可见附件（共 N 个槽，附件 0 个可见）…」/「骨架里没有任何槽」。
同一个渲染诊断里还有：**适配器统计**（`scene.stats` 里除 raw / unresolved / notes 以外的非空字段，所有游戏统一列出）和 **配置 / 索引提示**（`node.problems`，见「列表阶段的问题」）；只有这类信息时右下角也出「适配器诊断（点开查看）」，不再因为没有「未渲染指令」就打不开。测试：`scripts/dev/fe-gal-spine-diag-selftest.mjs`（端口 8181：纯函数 + 3.8 二进制 / 3.8 JSON / 4.0 JSON / 3.6 JSON 图层 + Aku 结构的 Em06 + 整个播放器）、`fe-gal-spine36-selftest.mjs` 的 Aku 结构用例。

### 脚本 gal-layout（所有 Gal 游戏合一）

- **分发**：`config.game.id` 填了（导入时写的）就只走那个游戏的探测（`uviewer` / `monmusu` / `tenkeiprdx`）；认不出结构：uviewer 退回通用配置，别的跳过（不乱改）；不认识的 id 跳过。
  没填 `game.id`：按 monmusu → tenkeiprdx → uviewer 的顺序探测，谁认出来谁认领（把 `game.id` 写回 config，并打 `Gal游戏: <id>` 标签）；都认不出 → 通用配置，不认领。
- 加新游戏 = 在 `LAYOUTS` 表里加一项（目录配置）+ 写一个探测函数并在 `DETECTORS` 里登记；不用新建脚本、不用多勾一个。
- **已知布局表 `LAYOUTS`**（`scripts/tag-scripts/gal-layout/main.js` 开头，单文件，上传一个 main.js 就够）：「游戏 id → 目录配置」只在这一处。发现某个游戏的目录配置不对，改这张表（或者在脚本选项 `layouts` 里按 id 覆盖某几个字段：`{"legeclo": {"bases": ["", "game", "weird/game"]}}`，整个字段替换），上传新版本重跑，不用改镜像。探测函数只做依赖数据的事（数脚本、挑封面、从真实文件里认头像模板 / 菜单按钮图、分类节点、读标记文件内容）。
  - 每项的字段（**所有列表都是数组**，哪怕现在只有一个元素）：`bases`（相对条目目录的候选 base，`''` = 条目目录本身，如 `['', 'game']`、`['', '*_Data/StreamingAssets/*']`）、`anchors`（base 下必须全在）、`siblings`（至少一个在）、`markers`（没声明 `game.id` 时才查；数组项 = 任选其一）、`scriptRoots`（`[{id, dir, label}]` 候选，存在的都写）、`resourceRoots`（候选，第一个存在的）、`adapters`（默认适配器 id）、`adapterOptions`（适配器参数模板，各适配器的选项形状不变：字符串 / 数组原样，`{path: [候选…]}` = 单个路径，`{paths: ['a', '?b']}` = 路径数组，`?` 开头 = 存在才写）、`config`（固定的引擎字段：`scriptExtensions` / `hiddenDirs` / `labels` / `merge` / `views` / `groups` / `thumbSources` / `namesFiles` / `thumbsDirs` …）、`count`（数脚本：`[{dir, ext, depth}]`）、`cover` / `avatars` / `scriptIndexScan`（封面 / 头像 / 菜单按钮图的规则）、`expectedDirs`、`nodes`、`notes`。
  - 路径写法：字面量只 stat；`*` 展开一级目录（段内也行，`text*`）；`/re/flags` 正则段（捕获组在 `scriptRoots` 的 `id` / `label` 里写 `{0}` `{1}`），带正则的路径写成数组 `['TextAsset', '/^easy_dialog-\\d+\\.xml$/i']`。
  - 别名用 `extends`：`aster` / `jaxin` / `maid` / `aku` / `fruits` → `girlscreation`，`deepone` → `uviewer`（只写 `{ extends, title }`，不拷贝）；写回 `config.game.id` 的是条目声明的 id。
  - 解析顺序：① 先按 `bases` 候选（只 stat，不遍历）依次查，`anchors` 全在、`siblings` 至少一个在就算命中，日志「已知布局命中：…」；② 都没命中才在条目目录下广度优先搜索（深度 `searchDepth`，判据相同），日志「已知布局没命中，改用搜索：…」（所以多套了一层 / 挪了位置的目录照样认）。没填 `game.id` 时按 `autoOrder` 顺序探测、再看 `markers`；声明了 id 就不看 markers。
  - 表项写坏了（类型不对 / 正则不合法 / 非数组）不会崩：坏的项丢掉、日志说明；整项不可用就退回内置的。
- **规则配置也在脚本里（2.13.0）**：系统层 + 适配器只读 `config`、按 config 匹配；每个游戏的脏知识（路径模板 / 正则 / 命名规则 / 槽位号 / 猜的映射）都是 `main.js` 里的数据，由脚本写进条目的 `config`。哪里不对：改脚本里的表、上传新版本（`manifest.version` 加一）、重跑，不用重建镜像。
  - **`ADAPTER_RULES`**（`main.js` 开头，字面量数据）：每个适配器一张**完整**的 `adapterOptions` 表（抄自适配器的 `DEFAULT_OPTIONS`，`main.js` 线上只加载自己，不能 import 适配器）。适配器按子键在自己的默认值上合并，所以写满整张表和不写行为完全一致，但改的地方变成了脚本。`bokusen-json` / `tyrano-ks` 也导出了 `DEFAULT_OPTIONS`（和另外几个适配器一样）。
  - **每个游戏的规则字段**（`LAYOUTS` 里）：`ruleTables`（数组，写哪些适配器的全表；比如 girlscreation 家族写 `girlscreation-tag` + `girlscreation-line`）、`ruleOverrides`（`{ <适配器 id>: { 子键: 值 } }`，只对这个游戏改的差异）、`engine`（`{ classify, resourceResolve, indexSkip, limits, player }`，原样写进 config 顶层；要清掉某个字段写 `[]` / `{}`，引擎合并是顶层字段整个替换）、`pending`（等真实数据的占位，只是文档，从不写进 config）。每个游戏块的注释写明哪些已被真实数据验证、哪些是猜的。别名用 `extends` 继承，只写自己的差异。
  - **合并顺序**（后者覆盖前者；对象逐键递归，数组 / 标量整个替换）：`ADAPTER_RULES[适配器]` < 游戏的 `ruleOverrides[适配器]` < 探测函数写的值（`root` / `aliasFiles` / `imageDirs` 等，真实目录里认出来的永远赢）。每张表 ≤ 16 KB、合计 ≤ 64 KB（引擎上限）；超了脚本在日志里警告「会被整张丢掉」。
  - **`layouts` / `overrides` 选项怎么和它们互动**：选项 `layouts.<id>` 里写的字段整个替换表里同名字段（`ruleTables` / `ruleOverrides` / `engine` 也是）。只想改一个适配器的一个子键：`{"layouts": {"bokusen": {"ruleOverrides": {"bokusen-json": {"bgm": {"index": 3}}}}}}`（深度合并，`bgm.patterns` 等别的子键保留）。`overrides[].config` 是写完之后对**顶层字段**的整个替换：写 `adapterOptions` 会换掉整张（含规则表），写 `limits` 换掉整个 `limits`。
  - **目前每个游戏写了什么**（全部和适配器默认值逐字节一致；`ruleOverrides` 都是空的——ミナシゴノシゴトR 例外，见「ミナシゴノシゴトR」一节）：uviewer / deepone / minashigo_r → `uviewer-csv`；legeclo → `renpy-legeclo`；monmusu / angelic → `renpy-monmusu`；minashigo → `renpy-minashigo`；girlscreation 家族 → `girlscreation-tag` + `girlscreation-line`；tenkeiprdx / misttrain / tsk / artwhirl / kamihime / bokusen / grenze → 各自的适配器（`tenkeiprdx-json` / `misttrain-json` / `utage-book` / `artwhirl-json` / `tyrano-ks` / `bokusen-json` / `grenze-xml`）。`classify` 全部 `[]`（没有可证明的声道规则）。`limits`：bokusen `walkFiles 1000000`、kamihime `walkFiles 800000 / sampleFiles 20000`、grenze `walkFiles 2000000`、tsk `walkFiles 800000`、girlscreation 家族 `walkFiles 400000 / sampleFiles 20000`（这些抄的是适配器自己的 `contextWalkLimit` / `contextSampleLimit`；girlscreation 的 `sampleFiles 20000` 是未验证的猜测，比适配器默认 3000 宽，防止场景多时脚本抽样悄悄截断）。`resourceResolve`：bokusen `extensionFallbacks {'.m4a': ['.wav']}`（磁盘上是 `.wav`、列表写 `.m4a`，适配器的 `sound.ext` 已经先试 `.wav`，这是冗余的保险）。没有写 `player`（只有 Girls Creation R Viewer 的相机常数读过源码，而且那是浏览器里按媒体存的设置，不是 `config.player`）。minashigo / misttrain 缩略图、legeclo `voice ×39` 仍等真实数据，只以 `pending` 占位记录（见 `scripts/dev/gal-pending-plan.md`），不启用任何猜测。
  - **目前每个游戏写了什么**（全部和适配器默认值逐字节一致；`ruleOverrides` 都是空的）：uviewer / deepone / minashigo_r → `uviewer-csv`；legeclo → `renpy-legeclo`；monmusu / angelic → `renpy-monmusu`；minashigo → `renpy-minashigo`；girlscreation 家族 → `girlscreation-tag` + `girlscreation-line`；tenkeiprdx / misttrain / tsk / artwhirl / kamihime / bokusen / grenze / otogi → 各自的适配器（`tenkeiprdx-json` / `misttrain-json` / `utage-book` / `artwhirl-json` / `tyrano-ks` / `bokusen-json` / `grenze-xml` / `otogi-json`）。`classify` 全部 `[]`（没有可证明的声道规则）。`limits`：bokusen `walkFiles 1000000`、kamihime `walkFiles 800000 / sampleFiles 20000`、grenze `walkFiles 2000000`、otogi `walkFiles 800000 / sampleFiles 20000`、tsk `walkFiles 800000`、girlscreation 家族 `walkFiles 400000 / sampleFiles 20000`（这些抄的是适配器自己的 `contextWalkLimit` / `contextSampleLimit`；girlscreation 的 `sampleFiles 20000` 是未验证的猜测，比适配器默认 3000 宽，防止场景多时脚本抽样悄悄截断）。`resourceResolve`：bokusen `extensionFallbacks {'.m4a': ['.wav']}`（磁盘上是 `.wav`、列表写 `.m4a`，适配器的 `sound.ext` 已经先试 `.wav`，这是冗余的保险）。没有写 `player`（只有 Girls Creation R Viewer 的相机常数读过源码，而且那是浏览器里按媒体存的设置，不是 `config.player`）。minashigo / misttrain 缩略图、legeclo `voice ×39` 仍等真实数据，只以 `pending` 占位记录（见 `scripts/dev/gal-pending-plan.md`），不启用任何猜测。
  - **漂移守卫**：`node scripts/dev/gal-layout-rules-selftest.mjs`（纯 node）。对表里每个适配器 import 它的 `DEFAULT_OPTIONS` 和 `ADAPTER_RULES` 深度比较；每个游戏的有效表和默认值的差异必须声明在它的 `ruleOverrides`（或全局的 `RULE_DEVIATIONS`，点路径）里；`RULE_DEVIATIONS` 里过期的豁免也会报错。适配器改了默认值而脚本没跟上 → 测试红。
- **这次运行的改动情况**：返回的日志里有一段（汇总行在前，如 `本次改动：新增 3 项 / 修改 2 项 / 删除 0 项 / 未变 9 项（共 14 个字段）`，完全一样就是 `没有改动`；dryRun 前面加 `【dryRun】将要产生的改动`，仍然不写）。逐字段和条目现有 config 对比（合并语义：本次写了的顶层字段整个替换、没写的「保留」；`replace: true` 时没写的是「删除」；补丁里的 `null` = 删除）：数组列出增删的项（深度 JSON 相等比较）、标量 旧 → 新、对象列出改了的键；`adapterOptions` 按适配器 id 汇总、不倾倒整张表（新增 → `+ adapterOptions['bokusen-json']（新增）：10 个键（root、resourceDir、paths、image、sound、slotMap…）`；修改 → `~ adapterOptions['bokusen-json']（修改）：2 个键变了：bgm、animation；bgm.index：7 → 0；animation：新增`，结构化版本在 `details.changes.adapterOptions = { added: {id: 键数}, changed: {id: [键…]}, removed: [id…] }`）；`config.script`（版本 / 运行时间）不算改动；另有标签增删、`game.id` 是否写回 / 变化、命中的覆盖项改了哪些字段。长值截断（约 200 字，写明总字数），改动段 ≤ 8 KB 且不超过服务端对日志的限额（80 行 / 每行 500 字），放不下写「… 另有 N 项」。结构化版本在 `details.changes = { summary, added, changed, removed, unchanged, kept, tags, game, overrides, … }`（`added` / `changed` / `removed` 是 `{field, info}`，`unchanged` / `kept` 是字段名）。没识别 / 跳过的路径输出 `没有改动（未识别 / 已跳过）`。
- 改动报告示例（bokusen，空条目第一次运行，节选）：

  ```
  本次改动：新增 19 项 / 修改 0 项 / 删除 0 项 / 未变 1 项（共 20 个字段）
  + scriptRoots（新增）：1 项 [{"dir":"json","id":"json","label":"脚本"}]
  + adapterOptions['bokusen-json']（新增）：10 个键（root、resourceDir、paths、image、sound、slotMap…）
  + classify（新增）：（空）
  + resourceResolve（新增）：{"extensionFallbacks":{".m4a":[".wav"]}}
  + limits（新增）：{"walkFiles":1000000}
  …
  ```
- 测试：`node scripts/dev/gal-layout-selftest.mjs`（表的 schema、20 个 id 都在、别名、各游戏 fixture 的探测结果和 `gal-layout-golden.json` 逐项一致、decoy 目录、搜索回退、改动报告；规则表：体量 ≤ 16 KB / 64 KB、写满规则表和关掉时 82 个脚本场景逐字节一致、`gal-layout-rules-golden.json` 逐字段一致、合并顺序、`layouts` / `overrides` 互动、报告里 `adapterOptions` 的汇总行）。探测结果有意改变时用 `--update-golden`（只含探测函数写的字段，规则表关掉后生成）；规则表 / `engine` 有意改变时用 `--update-rules-golden`（只含规则字段），看 `git diff` 审。漂移守卫见上。
- 下面是 UViewer 的探测细节（别的游戏见上面各自的小节）。

- 探测：`user_data/settings.json` 的 `resource_path`（默认 `./resources`）下有 `download/adv/text` → UViewer；同级 `text*` 目录当作另一套文本；
  路径多套了一层就往下找（深度 ≤ 6）；都不认识 → 通用配置（整个目录当脚本根，找不到的资源去掉 `download/` 再试）。
- 封面：前几个脚本里，先找 UViewer 自己生成的缩略图，再找脚本里第一张存在的背景图；统计脚本数。
- 选项 `overrides`：`[{path, config?, cover?, title?}]`，按媒体目录的真实路径（通配或 `/正则/`）给个别媒体单独覆盖任何配置；
  其他选项：`dryRun`、`replace`、`coverScanLimit`、`countCap`。
- 状态标签：`Gal配置: uviewer / 通用 / 自定义`、`Gal配置version: <脚本版本>`。
- 脚本通过配置页的「上传元数据脚本」安装（覆盖同 id 的旧版本）。注意 `TAG_SCRIPTS_DIR` 要是持久目录（默认是数据目录下的 `tag-scripts`），指到镜像里的目录会在重建容器后丢掉上传的版本。

## 卡片缩略图：数组、随机封面、悬停轮播、`thumbSources`、视频帧

- **数组模型**：浏览节点里每张卡片带 `thumbs: [路径…]`（所有存在的候选，按真实文件去重，最多 12 张）；`thumb` 仍然 = `thumbs[0]`（旧客户端 / 旧测试照常）。一张图都没有时 `thumbs: []`、`thumb: ''`，`thumbWhy` 写每个来源试了什么（列表页「渲染诊断」里看）。
  - 脚本卡片的来源顺序：`scriptThumbs` 模板（通配全展开）→ `thumbSources`（`for` 含 script 的）→ `scriptIndex` → 兜底封面（`thumbFallback`：脚本里的事件图 / 立绘 / 背景，**前面都没有才用**）。目录 / 分组卡片：`dirThumbs`（parent、name 匹配的全部规则）→ `thumbSources`（`for` 含 dir 的）。
  - 通配（`dirThumbs.paths` / `scriptThumbs` 里）：`*` = 段内任意字符，`?` = 单个字符，不跨 `/`；匹配到的全部都算，按自然序；目录列表按目录 mtime 缓存（每个目录最多读 2 万项，一次展开最多 400 个路径）。
- **前端**（`web/static/gal-browse.js` + `thumb-cycle.js`）：`thumbMode` = `random`（默认）每次渲染随机一张当封面（一次渲染内稳定，刷新才换）；`first` = 永远第一张（旧行为）；`hover` = 封面第一张、悬停才轮播。有多张图的卡片鼠标悬停 → 其余图随机顺序轮播（每张 700–900ms，先预加载下一张再换），移开立刻停并还原封面。不悬停的卡片不做任何事；`prefers-reduced-motion`、触摸、标签页在后台、封面还没加载好都不轮播。封面的首次加载仍走 `thumbLoader`（`data-src` 分批），轮播只在它加载完之后改 `src`；封面加载失败先换同一张卡片的下一张，都失败才报「加载失败」。
- **封面与悬停轮播**（`thumbCover` / `thumbHover`，引擎字段，规整见 `config.mjs`；后端把规整后的值放在每个浏览节点上，`node.thumbCover` / `node.thumbHover`）：
  - `thumbCover`：卡片有多张候选图时封面选哪张。`'random'`（默认，每次渲染随机，一次渲染内稳定）| `'first'` | `'last'` | `{ index: N }`（第 N 张，从 0 数，0–11；超出张数取最后一张）。只有一张图的卡片不受影响。写错的值退回 `random` 并报 `config-dropped`。
  - `thumbHover`：`{ enabled（默认 true）, count（默认 4，1–12：一次悬停最多轮几张，**含封面**）, order: 'random' | 'sequential'（默认 random）, intervalMs: [最短, 最长]（默认 [700, 900]，100–10000 毫秒，小的在前；写单个数字 = 固定间隔）}`。只有候选图多于 1 张的卡片才轮播。`random` = 封面 + 随机挑的 `count-1` 张、每一轮洗牌；`sequential` = 封面之后按候选顺序（到头绕回开头）。没写的字段 = 默认，非法字段退回默认并报警。
  - 旧的 `thumbMode` 仍然认（别名，`thumbCover` / `thumbHover` 没写时才用它推）：`random` → `thumbCover: 'random'`；`first` → `thumbCover: 'first'` + `thumbHover.enabled: false`（不轮播）；`hover` → `thumbCover: 'first'`（悬停轮播）。默认配置的行为和以前一样（随机封面、悬停轮播）。
  - **浏览器里的本地开关**：列表页底部「更多」菜单里有「悬停轮播」复选框和「封面」下拉（跟随配置 / 随机 / 第一张 / 最后一张），存在浏览器 localStorage（`gal.thumbHover` = `on` / `off`、`gal.thumbCover` = `random` / `first` / `last`；「跟随配置」= 清掉）。本地选择优先于配置，只影响这个浏览器；改封面会重绘列表，改轮播立刻生效。
- **`thumbSources`**：`[{ dir, match, key, for, forKey, forMatch, forStrip, kind, limit, fallback }]`（最多 10 条）。每条规则只列一次 `dir`（相对资源根；`~/` = 相对媒体目录，只有 `thumbsDirs` 读得到；可带通配 `*` `?`，**最多展开 3000 个目录**，每个目录最多读 2 万项），建成 `键 → 文件[]` 的索引（按目录 mtime 缓存）；卡片用自己的键去查。键可以来自文件名，也可以来自**目录结构**。
  - `match`：正则，对 `dir` 里的**文件名**（含扩展名）；`key`：文件的键（模板，默认 `{1}`）。
  - `for`：`script` | `dir` | `both`（默认）；`forKey`：卡片的键（模板）；`forMatch`（可选正则）：先对 stem / name 匹配，不匹配 = 规则不适用；`forStrip`（可选，正则或正则数组）：`forKey` 展开后依次把匹配到的部分删掉再去查索引。
  - `kind`：`image`（默认，png jpg jpeg webp gif avif bmp）| `video`（mp4 mkv webm mov m4v）；`limit`：每张卡片最多几张（≤12）；`fallback: true`：前面都没找到图时才用。
  - **占位符一览**（`config` 校验时 `key` / `forKey` 里写了不在这张表里的名字会报 `config-dropped` 警告，规则保留、该占位符展开成空）：

    | 位置 | 占位符 | 含义 |
    |---|---|---|
    | `key`（文件侧） | `{1}` `{2}`… | `match` 的捕获组 |
    | | `{名字}` | `match` 里的命名捕获组 `(?<名字>…)` |
    | | `{file}` / `{base}` | 文件名（含 / 不含扩展名） |
    | | `{dirname}`（= `{dir1}`） | 文件所在目录的名字（通配 `dir` 匹配到的那一个，比如 `scenes/*` → 场景目录名） |
    | | `{dir2}` / `{dir3}` | 再上一级 / 两级目录名；`{dirpath}` = 目录完整路径（相对资源根） |
    | `forKey`（卡片侧） | `{stem}` | 脚本名（无扩展名） |
    | | `{name}` | 目录卡片名（分组卡片 = 分组键）；脚本卡片里 = `{stem}` |
    | | `{parent}` | 父目录名：脚本 = 脚本所在目录的名字（相对**脚本根**，直接放在脚本根下 = 空 = 规则不适用）；目录卡片 = 上一级目录名 |
    | | `{parent2}` | 再上一级目录名 |
    | | `{1}` `{2}`… / `{名字}` | `forMatch` 的捕获组 |

    **切片**：任何占位符都能写 `{x:起:止}` / `{x:起}`——和 JS 的 `slice` 一样（从 0 数、**止不含**、可为负、可省略）：`{stem:0:9}` = 前 9 个字符，`{stem:1:7}` = 第 1～6 个字符（`120090312` → `200903`），`{stem:3}` = 从第 3 个起，`{stem:-3}` = 末 3 位。
    **顺序**：`forMatch` → `forKey`（含切片）→ `forStrip`。键为空 = 这张卡片这条规则不适用。
  - **三条示例**（真实目录结构，工具脚本 `gal-layout` 的 LAYOUTS 表负责写这些，引擎只读配置）：
    - Girls Creation 家族（Aster / R Viewer / maid / jaxin：`scenes/<场景>/thumbnail.png` + `scenes/<场景>/script.txt`，脚本名永远是 `script`，键只能是父目录名）：
      `{ dir: 'scenes/*', match: '^thumbnail\\.(png|jpe?g|webp)$', key: '{dirname}', for: 'script', forKey: '{parent}' }`；目录卡片再来一条 `{ …同上…, for: 'dir', forKey: '{name}' }`。
    - minashigo（`game/images/thumb/<12 位>_360.jpg` ↔ `scene_<9 位>`，前 9 位 = scene 编号；一个场景可以有好几张）：
      `{ dir: 'game/images/thumb', match: '^(\\d{9})\\d{3}_360\\.jpg$', key: '{1}', for: 'script', forKey: '{stem}', forStrip: '^scene_' }`。
    - ミナシゴノシゴトR（脚本 `data/adv/textfiles/story/<9 位>.txt`；本集图 `data/image/episode/story/<9 位>.png`；角色头像 `data/image/character/thumb/<6 位>.png`，角色 id = 脚本名第 [1:7] 位，`120090312` → `200903`）：
      `{ dir: 'data/image/episode/story', match: '^(\\d{9})\\.png$', key: '{1}', for: 'script', forKey: '{stem}' }` + `{ dir: 'data/image/character/thumb', match: '^(\\d{6})\\.png$', key: '{1}', for: 'script', forKey: '{stem:1:7}' }`（等价写法 `forMatch: '^\\d(\\d{6})', forKey: '{1}'`；头像想只在没有本集图时用 → 加 `fallback: true`）。
  - **`forStrip`**（可选，正则或正则数组，≤ 4 项）：**先**从脚本 / 目录名上删掉匹配到的部分（`'^scene_'`、`'^@'`、`'_ex$'`），`forMatch` / `forKey`（含 `{stem:0:9}` 这样的切片）看到的是去掉之后的名字；`forKey` 展开后的键上还会再去一次（兼容旧写法，比如 `forKey: '{parent}'`）。去完是空 = 这条规则对这张卡片不适用。非法正则丢掉并报 `config-dropped`。
  - **多来源合并**：一张卡片的 `thumbs` 来自 `scriptThumbs` 模板 → 每条 `thumbSources`（按数组顺序）→ `scriptIndex` → 兜底封面；全部按**真实文件**去重、保持先后顺序、最多 12 张；每条规则各自的 `limit` 只管自己。
  - 例（legeclo，gal-layout 写的）：`{dir:'images/thumbnail/st', match:'^hs_(.+)_st_(\\d\\d)\\d\\d(?:_(?:idle|hover))?\\.png$', key:'{1}_{2}', for:'script'}`——`hs_artemis_halloween_st_0301.png` → 键 `artemis_halloween_03` ↔ 脚本 `artemis_halloween_03.rpy`；同一话的 `0201` / `0202_idle` / `0203_hover` 全进数组；再来一条 `dir: 'images/st'` + `fallback: true` 退回整张场景图；角色卡片 `{dir:'images/thumbnail/char', match:'^st_(.+?)(?:_(?:idle|hover))?\\.(?:png|webp)$', key:'{1}', for:'dir'}`。
  - deepone / UViewer：默认 `dirThumbs` 的路径是 `download/character/{name}00/adv/image/{name}00.png`、`…_100.png`，再加 `download/character/{name}??/adv/image/{name}??.png` / `…_100.png`——资源目录是 `<4 位编号><2 位变体>`（`100181`、`102307`、`102309`…，几乎没有 `00`），`??` 把每个变体都收进数组，有 `00` 的排最前。
  - misttrain 的 `Textures/Characters/Bases/<id>201.png` 映射还没确认；确认后只要写 `thumbSources` 就行，不用改代码。
- **兜底封面 `thumbFallback`**：脚本卡片**没有任何规则命中**（`scriptThumbs` / `thumbSources` / `scriptIndex` 都没有图）时，从解析好的场景里收几张图（`gal/fallback-thumbs.mjs`，和适配器无关：只看规范场景里的指令，复用 `scriptInfo` 已经解析的结果、随它缓存，只扫前 `scanSteps` 步，大脚本也只花固定的时间）。
  - **`topUp: true`**（默认 `false`）：规则（`scriptThumbs` / `thumbSources` / `scriptIndex`）命中了图、但不足 `max` 张时，再从脚本自己的 cg → stand → bg 补到 `max` 张（**规则的图排在前面**，同一个真实文件去重）；规则的图已经够 `max` 张就不补，也不会截掉规则的图。`enabled: false` 时 `topUp` 不生效。没有规则命中时和以前一样走兜底。
  - 配置 `thumbFallback: { enabled: true, max: 6, prefer: ['cg', 'stand', 'bg'], skipBlack: true, skip: [正则…], scanSteps: 200 }`，全部可选（没写的字段 = 默认；类型不对 / 越界的字段退回默认或夹住，并报 `config-dropped`）：`enabled: false` = 旧行为（只取脚本里第一张背景图，单图）；`max` 1–12；`prefer`：优先级数组，只收写了的几类（`bgOver` 是 `cg` 的别名）；`skipBlack`：文件名（无扩展名）命中 `skip` 里任一正则（不分大小写）的不要，默认 `black` / `white` / `blank` 按单词（`bg_black`、`white_fade` 跳过，`blackboard` 不跳）；`scanSteps` 10–2000；`topUp` 只认 true / false。
  - 三类图：**cg** = 事件图（`bg` 指令带 `over`：`over` 先、`src` 后；带 `cg: true` / `still: true` / `kind: 'cg'|'still'|'event'` 标记的指令；静态画面 spine 指令上的 `thumb` 字段）→ **stand** = 立绘（每个 `stand` 指令取第一个有图片扩展名的部件）→ **bg** = 背景（纯色背景没有 `src`，自然跳过）。每类按出现顺序、整体去重；候选逐个验证文件存在，凑够 `max` 张为止。视频 / 非图片扩展名不要。
  - 结果有多张图，卡片可以悬停轮播（以前只有一张背景）。没找到图时 `thumbWhy` 写「扫了前 N 步，事件图 a / 立绘 b / 背景 c 张，k 张是黑白占位图被跳过，…」。
- **视频帧缩略图**：候选（`thumbSources` 的 `kind: 'video'`，或模板解析到 mp4 / mkv / webm / mov 文件）在 `thumbs` 里仍是视频的路径；前端取图时带 `frame=1`（`…/resource?path=…&frame=1`），服务端用 ffmpeg 截一帧 JPEG（视频时长的 10%，最多 30 秒，读不到时长用第 1 秒；宽度 ≤640）缓存到 `<DATA_DIR>/cache/gal-thumbs/<hash 前两位>/<sha1(真实路径, mtime, size, 参数版本)>.jpg`（`gal/video-thumb.mjs`）。路径照常经过 `resolveAsset`（只认媒体目录内的真实路径），非视频 → 415；同时最多 2 个 ffmpeg、20 秒超时、同一视频并发只截一次，失败 30 秒内不重试（422，说明原因：ffmpeg 没装 / 超时 / 视频损坏），卡片显示无图状态并在诊断里报「加载失败」；缓存命中 = 按文件发送（ETag / 304，`max-age=7 天`）。ffmpeg 不在 PATH 里就是上面的失败路径（Dockerfile.web 装了 ffmpeg）。
  - 扩展点：骨架（spine / live2d）截图暂不做；以后在 `thumbSources` 加 `kind: 'skeleton'`，在 `gal/thumbs.mjs` 的 `collectSources` 里接渲染器、结果同样缓存到 `cache/gal-thumbs`。
- 测试：`scripts/dev/gal-selftest.mjs`（键提取 / 数组 / 去重封顶 / deepone 变体 / legeclo 映射 / thumbMode / 帧缓存）、`scripts/dev/gal-engine-thumbs-diag-selftest.mjs`（占位符 / 切片 / forStrip / 目录当键 / 多来源合并 / 通配超过 50 个目录 / 兜底封面 / 列表诊断，只用 node）、`scripts/dev/fe-gal-thumbs-selftest.mjs`（端口 8162：随机封面、悬停轮播、reduced-motion、thumbMode、加载失败、视频帧）、`scripts/dev/gal-thumb-display-selftest.mjs`（只用 node：thumbCover / thumbHover 规整、封面 / 轮播计划、forStrip、topUp）、`scripts/dev/fe-gal-thumb-display-selftest.mjs`（端口 8165：last / index 封面、sequential / count / intervalMs、「更多」菜单里的本地开关）、`scripts/dev/gal-renpy-composite-selftest.mjs`（Composite 多行定义）。

## 浏览节点（取数接口 = 通用的 reader）

前端不认识目录，只认节点。取节点就是通用的 `GET /api/library/items/gal/<id>/reader/main?sectionId=<节点 id>`
（`sectionId` 是 epub 就有的参数，路由 `#/media/gal/<id>/main?section=…`、进度、历史都是现成的）。
取到的是文本（`player`）就按文本渲染，取到的是选项（`cards`）就继续按选项渲染。

| 节点 id | kind | 内容 |
|---|---|---|
| `''` | `cards` | 首页：默认脚本根下的目录 |
| `d:<相对路径>[#页]` | `cards` | 目录：目录卡片在前、脚本卡片在后（缩略图、第一句台词、来源标记 `badge`），每页 `pageSize` 张 |
| `s:<相对路径>` | `player` | 播放页：带规范场景；`sectionNavigation` = 列表里（合并目录时跨来源）相邻的上/下一个脚本 |
| `@<脚本根 id>\|…` | | 非默认的文本版本（另一种语言）；节点带 `sets` 列表，前端做下拉 |

每个节点带 `parent`（返回上一级，卡片列表带页码，所以返回会回到点进来的那一页）和 `breadcrumb`（被合并掉的目录不出现）。
脚本节点 id 始终是真实路径，所以合并目录不影响进度/历史。
脚本根读不到时（目录没按标准结构放）首页是空的，带一条 `notice` 提示去跑脚本。
**以后加新的渲染方式 = 新增一个 kind + 前端一个渲染函数**，取数接口不变。
大目录靠翻页和按需读取：只列当前目录，读脚本头/内容只对当前页做，并按 mtime 缓存；子目录只显示直接数量。
进度只记播放页（`s:…`），每个脚本各记各的（`progress.nodes`，含选项的选择），在列表里逛不会冲掉「上次看到哪」。

## 分支（select / if）

适配器把 `select,選項1　甲,選項2　乙` 变成 `choice` 指令（选的序号 1 起，记进变量 `select`），把 `if / elseif / else / endif`
变成每条指令上的 `when` 条件（不配对的 `endif` 忽略）。播放时只执行条件成立的指令，没选中的分支整步跳过；变量没设过（还没选）时带它的条件都不成立。
选项出现在画面正中、竖排；数字键 1–9 也能选。选择按 `choice.id` 存进进度，所以回看 / 刷新续播能重放同一条路；
往回走到选项那一步 = 重选（这一步起的选择作废）。工具栏「自选」开关：「设置」里设 `-1` 关 / `0` 随机 / `1 2 3…` 选对应项（没有该项就随机）。

## 数据流（不落地、不缓存）

```
作品目录/脚本文件 ──读──▶ 适配器 parse() ──▶ 规范场景 gal-scene/1 ──HTTP──▶ 前端播放器（static/gal-player.js）
                                              (library/gal/scene.mjs)
```

- 适配器只做「原始文本 → 规范场景」：`web/library/gal/adapters/*.mjs`，在 `adapters/index.mjs` 登记。
  现在只有 `uviewer-csv`。**接新格式 = 新写一个适配器（id / label / sniff / parse）**，播放器不用改。可选钩子 `explainSniff(text, options) → string`：sniff 没认时一句话说明原因，给列表页 `unrecognized-scripts` 诊断用（见「列表阶段的问题」）。
- 规范场景的指令集见 `scene.mjs`。适配器认得但播放器还没实现的指令（立绘 `spriteatlas`、`anm`、`mask`、`imgconf`、`spine`…）
  以 `raw` 原样保留（带参数），后面加对应渲染方式时直接用，不用重新解析。
- 以后要缓存：只需要在 `getReaderContent` 里给 `buildScene()` 外面套一层。

## 安全

- 资源解析和脚本读取都只认媒体目录之内的真实路径（`..` 和指出去的符号链接都拒绝）。
- 资源接口的 `~/` 只放行缩略图缓存目录（`thumbsDirs`），读不了 `user_data` 里别的文件（比如授权文件）；封面接口可以指到媒体目录里的任意文件。
- config 的每个字段都在读/写时规整：路径不许绝对/`..`，数量有上限，非法的丢掉或退回默认。

## 播放器（第一期）

背景（渐变/纯色）、说话人和台词（描边/颜色/粗斜体/`<size>` 相对字号/`<ruby>` 注音）、BGM/语音/音效、黑场、wait、视频、点击/键盘推进、后退、自动、回看记录、续播。
快捷键：空格/回车/→ 下一句，←/Backspace 上一句，A 自动，X 快进开关，L 记录，F 全屏，I 沉浸（默认进入，和其他类型一致，Esc 退出并记住）。
按钮在文本框底部（小号）。「设置 ▾」是**一个**弹层（原来的 ⚙ 设置和「更多」菜单合并；按钮上 `.gal-cfg` 和 `.gal-more-btn` 两个类名都留着），分四组（标题是 `data-title`，不占子元素位置）：
- **显示**：字体大小（60%–200%，脚本里的 `<size>` 跟着一起缩放）、文本框背景透明度、沉浸、全屏；
- **音频**：BGM 音量、语音/音效音量（滑块旁显示百分比，见下「音量曲线」）；
- **翻译**（工具栏「翻译」按钮 + 设置 → 播放里的「自动翻译」「阻塞最大 N 秒」；服务端设置页「Gal 翻译」配模型）：**原文永远先显示，译文在后台翻好了再填**（原文下面单独一行，翻好之前是淡色的「翻译中…」，失败 / 不可用有提示），任何情况下都不会拖慢原文。
  - 后端（`library/gal-translate.mjs`，`POST /api/gal/translate`）：调 OpenAI 兼容的 `/v1/chat/completions`（和 `ai-translate-subtitle-v1` 同一类，默认 sakura，`galTranslate*` 一组设置：地址 / key / 模型 / 源语言 / 目标语言 / 提示词 / 每批句数 15 / 上文句数 2 / **最大并发 1** / 预加载 40 / 超时 / 重试）。缓存 = 内存 LRU + 磁盘（`<DATA_DIR>/cache/gal-translate`），key = 模型 + 目标语言 + 提示词 + 原文；相同的句子同时被多处要 = 只打一次模型；**两档优先级**：`now`（玩家正看的这一句）永远排在 `ahead`（预加载）前面，排在预加载里的句子被 now 要到会被提到前面；**并发上限** = 同时打到模型的批数（本地模型 / GPU 扛不住乱打）；**取消**：客户端断开 / 翻页跳走，这个请求独占、还没开始的批直接撤掉（已经在打的打完进缓存）；整批答非所问（数量不对）对半拆、最后单句纯文本；网络 / 5xx 重试，仍失败记 30 秒负缓存（不把坏掉的后端打满）；队列上限 4000（超了丢最老的预加载）；每次请求 `waitMs` 长轮询（≤ 30 秒，没好回 pending，客户端再要，在途去重不会重复打）。
  - 前端（`gal-translate.js`）：玩家看到第 N 句 → 当前句马上发 `now` 请求；往后 `lookahead` 句按每组 15 句发 `ahead`，**客户端在途的预加载请求最多 1 个**；往后翻只补新进窗口的句子；跳走（新窗口和在途请求没有交集）= 撤销在途请求；已有译文 / 在途的不重复要；失败的句子 30 秒内不再要；后端不通退避（1s、2s、4s…≤ 30s），连续 3 次不通 / 服务端没启用（503）= 「翻译不可用」，等译文的阻塞立刻放行；快进中 / 页面隐藏时暂停预加载（当前句照常要）。
  - **自动翻译 + 阻塞最大 N 秒**：开着时，自动播放要翻页了，如果这一句译文还没翻好就等（最多 N 秒，**0 = 一直等到好**；译文失败 / 翻译不可用不死等；用户翻页 / 暂停 / 关自动都会作废这次等待）；关着 = 不等。快进不受影响。
  - 不翻译：选项文字、说话人名（按设计不做）。
  - **译文颜色**：服务端设置页「Gal 翻译 → 译文颜色」（`galTranslateColor`，`#rrggbb`，留空 = 内置浅绿 `#9fe0c8`）是默认；播放器「设置 → 显示 → 译文颜色」可以按设备改（存浏览器 localStorage `copymanga.gal.transColor`，优先于服务端），「恢复默认」清掉本机设置。「翻译中…」的灰色斜体不跟着变。
- **朗读（TTS）**（工具栏「朗读」按钮；设置 → 播放里的「朗读内容」（原文 / 译文）、「朗读也读有语音的句子」、音频里的「朗读」音量；服务端设置页「Gal 朗读」配启用 / 说话人音色规则 / 预读句数）：复用 EPUB 朗读的 GSV-TTS-Lite（`epubTtsApiBase` / 默认参考音频 / 最大并发 / 每批句数 / 每批字数）。
  - 和翻译同一套预加载 + 并发设计（`gal-preload.js` 通用客户端 + `gal-tts.mjs` 服务端）：**原文永远先显示**，声音合成好了再播；当前句 `now` 优先、往后 `galTtsLookahead`（默认 6）句 `ahead`；缓存 wav + 字幕落盘（hash = 朗读文本 + 音色参数，重启也命中）；同一句只合成一次；并发不超过 `epubTtsMaxConcurrency`；批里只装同音色的句子；批里有内容类错误（GSV 400/422/500）逐句重试；跳走 / 断开连接撤掉没开始的；失败 30 秒负缓存；没有可读内容（只有符号 / 数字）直接跳过。
  - 音色：`galTtsRules`（JSON 数组，第一条命中生效）`[{ "match": "^小夜$", "speaker_audio": "…", "prompt_audio": "…", "prompt_text": "…" }]`，默认按说话人匹配，`"on": "text"` 按台词匹配；没命中用 `epubTts*` 默认音色。读译文时文本语言 = 翻译目标语言。
  - 自动播放：声音播完（再等「语音后延迟」）才翻页；声音还没合成好时和翻译共用「阻塞最大 N 秒」（0 = 一直等）；合成失败 / 服务不可用不死等。
  - 测试：`gal-tts-selftest.mjs` / `gal-tts-client-selftest.mjs`（纯 node）、`fe-gal-tts-selftest.mjs`（浏览器，端口 8163，假 GSV + 假翻译模型，`PLAYWRIGHT_PATH=…`）。
- **音频**（每组一个滑块，浏览器存，旧的「语音/音效」值当新滑块的初始值）：BGM / 语音（`voice`）/ 音效（`se`）/ 背景音效（`bgse`）/ 背景人声（`bgvoice`，再乘脚本里写的音量）/ 视频；这个脚本里没出现的组，滑块自动隐藏。哪个声音归哪一组由适配器（和 `classify` 配置）决定。
- **画面 → 动画速度**（浏览器存，默认 1 = 不调整；0.1～10）：换背景的渐变、黑场、`wait`、立绘淡入、平移 / 缩放等动画的时长（`seconds` / `fade` / `delay`）除以它——2 = 快一倍，0.5 = 慢一半；语音 / 音乐 / 视频不受影响。
- **播放**：自动播放的「语音结束后等待秒数」（0–30，默认 1；可以小数如 0.01；没有语音的句子按字数估算阅读时间再乘「该值 ÷ 默认 1」：0 = 不等，1 = 估算值，2 = 两倍）、自动选择（-1 关 / 0 随机 / 1 2 3…）；；**快进：选完选项后继续**（默认关：快进遇到选项就停；勾上 = 只暂停，选完接着快进）；**看完后自动进入下一章**（默认关：看完回列表 / 停在「继续下一章」；勾上 = 自动 / 快进 / 点到最后一句看完都直接进下一章，自动播放和快进的状态带过去）
- **画面**：动画 4 降速、帧动画速度、画面放大 / 选择中心、角色摆放、混合模式、表情…、显示马赛克层（后几项有对应内容时才出现）。
弹层内容多时自己滚动。弹层开着时点舞台 = 只收弹层（不翻页），Esc 也是先收弹层。设置存在浏览器 localStorage。以下文档里写的「更多 → X」现在都是「设置 → 画面 / 显示 → X」。
**文本框**：文本框矩形在任何一步都不变——名牌（`.gal-name`）固定占一行（旁白时加 `.gal-name-empty` 只是看不见，仍占位），台词区（`.gal-text`）固定 2 行高（按字体大小设置算，`--gal-fs * 3.4`）。台词放不下时只缩台词字号（`--gal-fit`，相对设置里的字号，二分查找，最小 0.6，带 `<size>` / ruby / 描边的也算在内）；缩到最小还放不下就保持最小并允许在台词区里滚动（隐藏滚动条；完整台词在「记录」里）。只在换句子 / 舞台尺寸变化（ResizeObserver，含沉浸 / 全屏）/ 改字体大小时量一次。「放得下」按台词区高度判断（缩字时行高跟着缩，所以最小字号时能放下约 3 行多）。
**快进**：工具栏「快进」是锁存开关（点一下一直快进，再点或按 X 停；按钮高亮），走的是和按住 Ctrl 同一套快进（动画 / 语音跳过）。按钮开的快进在**遇到选项时停下并自己关掉**，到脚本结尾或离开播放器也关；按住 Ctrl 的快进仍然是遇到选项暂停、选完接着走。
**音量曲线**：滑块位置 p（0..1，步长 0.02）→ 实际增益 `volumeGain(p) = p²`（`gal-engine.js` 导出的纯函数），BGM、语音 / 音效、视频、背景人声、BGM 淡出都用它。localStorage（`copymanga.gal.bgmVolume` / `seVolume`）存的是**滑块位置**。迁移：旧版把存的值直接当线性音量用，现在按滑块位置解释，同一个旧值会变轻（例如 0.5 从 50% 变成 25% 的增益）；没存过的 BGM 默认位置改成 0.7（≈ 原来线性 0.5 的响度）。
沉浸是整个页面的状态：浏览层和播放页共用（默认进入；`I` 切换；`Esc` 退出并记住；沉浸里浏览层的顶栏有「退出沉浸 / 返回」）。
动画中按下一句 = 跳过动画（不是前进）。

自测：`scripts/dev/gal-selftest.mjs`（适配器/引擎/handler）、`scripts/dev/fe-gal-selftest.mjs`（浏览器）、`scripts/dev/fe-gal-player-ui-selftest.mjs`（播放器界面：固定文本框 / 快进按钮 / 合并弹层 / 音量曲线，端口 8161）；
测试数据：`scripts/dev/make-gal-fixture.mjs <目录>`。

## 列表视图、回退轨迹、渲染诊断

- **列表视图**：筛选 / 排序 / 每页条数写在节点 id 里：`<基础 id>|q=…&s=name|name_desc&n=25|50|100|200|500[#页码]`（只写和默认不同的；脚本节点 id 不带视图参数，进度按 `s:` id 记）。节点返回 `viewBase`（不带视图和页码的基础 id）和 `view{q,sort,size,defaultSize,sizes,sorts,unfiltered}`，前端只拼 id。筛选 / 排序在整张名单上做（只有名字，便宜），读脚本摘要 / 缩略图 / 数量只对当前页做。浏览器端搜索框 400ms 防抖，每页条数、跳页输入框、首页/末页都在工具栏和翻页条里。
- **读目录的缓存**：浏览 provider 在进程内缓存 sniff / 目录列表 / 脚本摘要 / 数量（目录 mtime 变了就失效，脚本摘要 5 分钟 TTL），sniff 并发 16。1000 个脚本的目录热请求约 13ms。
- **回退轨迹**（`app.js` 的 `galNavigate`）：从列表点进下一层时记下当前列表的完整节点 id（含页码、筛选、排序、每页条数），往上走（上一级 / 面包屑 / 播放页的「列表」）回到记下的那个 id，而不是服务端算的默认第 1 页。存在 sessionStorage，每个单元一份。
- **config.rawIgnore**：正则字符串列表（不分大小写，最多 50 条，非法的丢掉）。播放器里「N 条指令暂未渲染」不计入匹配的指令（匹配指令名和 `指令名,参数…`）；节点 `rawIgnore` 带给前端。`gal-layout` 脚本有同名选项（全局值），某个媒体要单独的用 `overrides[].config.rawIgnore`。点右下角的提示可展开诊断面板（按指令名汇总 + 样例 + 缺资源 + Spine 状态），可一键复制。
- **「更多」菜单（浏览层）/「设置」弹层（播放器）**：沉浸 / 全屏收在里面（快捷键 I / F 不变）；沉浸按钮不再高亮。播放到最后一步且有下一章时，工具栏出现「继续下一章 ▶」。

## legeclo（Ren'Py，label H_<角色>_<编号>）

- **独立的 adapter `renpy-legeclo`**（`adapters/renpy-legeclo.mjs`），上下文（视频别名表 + 图片目录自动命名）复用 monmusu 的，解析自己写：
  - sniff：`label H_xxx:`（大写 H + 下划线）+ `$ enable_skip()` 或 `play voice "…"`；monmusu 的 label 是 `h<数字>`，不会被它认走；两个都允许时 legeclo 的脚本归 legeclo。
  - `scene <图片名> [with 转场]`：先查视频别名 → 图片目录（`images/` 下的文件按无扩展名的文件名自动命名）；名字里带 `black` 的当黑底（那张黑图不当背景图、也不会被拿去当缩略图）。
  - `show <立绘图名> [at left|right|center]`：立绘 = `images/sprite/` 下的**一整张图**（表情各是一个文件）→ `stand` 指令（单个部件、无裁剪）；不同的图名是不同的 tag，同时显示（和 Ren'Py 一样）；`hide <图名>` 去掉；`scene` 清掉所有立绘。`at left / right / center` → 部件的 `align`，立绘层给每个有 align 的部件各自独立摆放（底边对齐、水平贴左 / 居中 / 贴右）。
  - `play music / voice / sound`、`stop music fadeout (n)`、`"名字" "台词"` / `"" "旁白"`、`pause`、`with Dissolve(n)` 同 monmusu；`$ …`（python）、`hide screen …`、`stop voice` 忽略。
  - **裸 `voice "路径"` 语句**（Ren'Py 的 voice 语句，没有 `play`；真实脚本 39238 行，另有 17014 行 `stop voice`；路径相对 `game/`，抽样 39/39 存在）→ `voice` 指令，和后面那句台词在同一步（顺序 voice → speaker → text）；`voice "路径" sustain` / 带别的参数只取第一个引号串；`voice [变量]` / 无引号 / 裸变量名仍记 `raw`（`voiceNoQuote.variables` 里有的按表替换，同 `play voice`）。选项 `bareVoice`（`['voice']`，语句名数组，`[]` = 关掉）；monmusu 本来就认 `voice "路径"`（写死），minashigo 没有证据（不启用）。
  - 不处理：翻译叠加（`tl/jptoen`、`tl/jptocn` 里的 `translate` 块）；只有 `.rpyc` 没有 `.rpy` 的脚本（编译产物，读不了）。
- **目录**：`game/script/hscene/<角色>_<编号>.rpy`（角色 id 可以带下划线，如 `agnes_boulanger_02`）、`game/script/movie.rpy`（视频别名）、`game/images/{bg,sprite,thumbnail/char,mo}`、`game/audio/{bgm,voice}`。`script/nav/` 里是导航界面，不是剧情。
- **`gal-layout` 探测**：目录结构和 monmusu 很像（都有 `script/hscene`、`script/movie.rpy`），所以靠名字区分：`options.rpy` 里有 `legeclo`，或游戏根旁边有 `legeclo_py.*`（启动器）；声明了 `game.id: legeclo` 的不要求这个标记。探测顺序 legeclo → monmusu → …。
  - 脚本根直接是 `game/script/hscene`，资源根 `game/`；按 `^(.+)_\d{2}$` 分组（去掉末尾两位编号 = 角色）；缩略图走 `thumbSources`（脚本 `images/thumbnail/st/hs_<角色>_st_<话><变体>[_idle|_hover].png`、退回 `images/st/`；角色 `images/thumbnail/char/st_<角色>[_idle|_hover].png`，变体全进数组，见「卡片缩略图」）；这些都没有时，脚本封面 = 脚本里第一张真正的背景图。
  - 导入：`adapters: ['renpy-legeclo']` + `config.game.id: 'legeclo'`。

## Girls Creation R Viewer（标签式脚本）

- **独立的 adapter `girlscreation-tag`**（`adapters/girlscreation-tag.mjs`），解析每个场景目录里的 `script.txt`（标签式：`<TAG>参数`，一行里可以连着几个标签）。同目录里逗号式的 `script_original.txt` / `original_script.txt`（只有部分场景有）不解析，只拿来取标题（`title,<标题>,`）。
- **目录**（`<root>` = `package.nw`，记在 `config.adapterOptions['girlscreation-tag'].root`）：`<root>/scenes/<场景 id>/{script.txt, thumbnail.png, images/, videos/, voices/, spines/}`，全局 BGM / 音效在 `<root>/data/audio/{bgm,se}/`。场景自己的资源按脚本所在目录拼，所以路径不依赖资源根下的公共目录。
- **指令**：`<NAME_PLATE>[说话人]` + 下一行起的正文 + `<PAUSE>` = 一句台词（一步），`[br]` 换行，NAME_PLATE 空 = 旁白，光秃秃的 `<PAUSE>` = 一个空步；`<BG>`（`images/<名>.*`）/`<BG_OUT>`、`<FADE_OUT2|FADE_IN2>black|white`、`<WAIT2>`、`<BGM_PLAY|STOP>`、`<SE_PLAY|STOP>`（循环的走背景音效声道）、`<VOICE_PLAY|VOICE_SINGLE_PLAY>`、`<VIDEO_PLAY|VIDEO_STOP>`、`<SCENARIO_END>`。最后一个 `<PAUSE>` 之后的收尾指令并进最后一步。
- **Spine 角色**（3.8 二进制，`.skel` / `.atlas` / `.png` 同名放在场景自己的 `spines/`）：`<SPINE_ACTOR>槽,骨架名,,,,0,淡入ms,x=..|y=..,缩放,skel` → `spine` 指令（`kind: 'actor'`、`slot: Actor<槽>`，最多 4 个槽，同一套骨架可以放在两个槽里）；`<SPINE_ACTOR_PLAY>槽,动画,轨道,循环` → `tracks`（轨道 0 = 身体，轨道 1 = 表情 `ex_<名>`，同时播）；`<SPINE_ACTOR_MOVE>` → `move`（秒，平滑移动）；`<SPINE_ACTOR_OUT>` → `spineOff`。脚本要的动画名骨架里没有的，记在 `missingAnimations`，渲染诊断里能看到。**角色的摆放（x / y / 缩放的单位和锚点）是照脚本参数猜的**：骨架包围盒先整个放进舞台，再乘缩放（绕舞台中心），x / y 按 1920×1080 设计稿的像素偏移（x 向右、y 向下）；没有原查看器的对照图。
- **暂未渲染**（记在 `stats.raw`，渲染诊断里能看到）：`SCREEN_SHAKE`、`EFFECT_BG_BLUR`、`BG_SCALE`、`SE_VOLUME`、`SPINE_MASK_OPACITY`、`FADE_*_COLOR`、`UI_DISP`、`BG` 的缩放 / 位移参数。
- **列表**（`adapter.catalog`，每次从文件现读）：分类（场景 id 前缀 `chmr` / `chsr` …，可以用 `adapterOptions['girlscreation-tag'].categoryLabels` 起名字）→ 主要说话人（场景里出现最多的、不是 `館長` 的名字；`adapterOptions.player` 可改）→ 场景（标题取自原始脚本的 title 行，没有就用 id；封面 = `thumbnail.png`）。读取场景开头 24KB 来取标题和说话人（`contextTextFilter`，最多 3000 个文件）。
- **`gal-layout` 探测**：`scenes/<场景>/script.txt` + `data/audio`（或 `sceneData.js`）；声明了 `game.id: girlscreation` 的不要求后者。探测顺序 legeclo → monmusu → girlscreation → tenkeiprdx → …（tenkeiprdx 也有 `scenes/`，但里面是 json 且旁边有 Backgrounds / Spines）。导入：`adapters: ['girlscreation-tag']` + `config.game.id: 'girlscreation'`。
- **不处理**：中文翻译（`sceneData.js` 里是同一批场景的另一种语言的文本）；行内标记只有 `[br]`。

## minashigo（Ren'Py，MinashigoViewer）

- **独立的 adapter `renpy-minashigo`**（`adapters/renpy-minashigo.mjs`），和 `renpy-monmusu` 互不影响：sniff 要求这个格式独有的写法（`$ name= "…"` 或 `xyz "…"`），monmusu 的脚本不会被它认走；两个都允许时 minashigo 的脚本归 minashigo、monmusu 的脚本归 monmusu。导入时填 `adapters: ['renpy-minashigo']` + `config.game.id: 'minashigo'`，`gal-layout` 脚本按 `game.id` 或目录结构（`game/scripts/` + `game/script.rpy` 里的 `DynamicCharacter("name")`）认出它。
- **写法**：说话人来自 `$ name= "…"`（空 = 旁白），台词是 `xyz "…"`（一句一步）；`play music / voice2 / queue sound '…'` → bgm / voice / se；`scene <图片名>`（先查 `movie.rpy` 里的 Movie 别名，再查图片目录；`black1` 这类没有图就是黑底）；`show black` / `hide black` 黑场；`with flash…` 闪屏；`stop music`。
- **立绘**：`script.rpy` 里的 `layeredimage standimage`，每个 `attribute` = 立绘图集上裁出的一块（`im.Crop("images/stand/…png",(x,y,w,h))` + `zoom` / `xpos` / `ypos`）。脚本里 `show standimage <属性…>` 逐个攒，到下一句台词前合成一条 `stand`（parts 按定义顺序）；`hide standimage` / `scene` → `standOff`。播放器用 canvas（`gal-stand.js`，1920×1080 设计坐标）按 Ren'Py 默认摆法（底边对齐、水平居中）画出来。
- **适配器参数**（`config.adapterOptions['renpy-minashigo']`，路径相对媒体目录）：`{ aliasFiles: ['game/movie.rpy'], standFiles: ['game/script.rpy'], imageDirs: ['game/images'] }`。路径和实际不一样时用 `gal-layout` 的 `overrides` 改（资源根 `resourceRoots` 默认 `game/`，音频 / 图片路径相对它）。
- **分组**：`scene_<1 位类别><6 位角色编号><2 位序号>` 按角色编号归成一张卡片；主线 / 活动 / 番外 / 试镜（ミナシゴノシゴトR）按编号形状各有一条分组规则，见下面「ミナシゴノシゴトR」一节；改规则用 `groups`。
- **暂未渲染**：别的特效图（`show slash_1` 之类）只记在 `stats.raw`，播放器提示里能看到，可用 `rawIgnore` 允许。

## 适配器选项（Ren'Py 三个 + uviewer-csv）：读配置、按配置匹配

四个适配器里没有写死的猜测：路径 / 正则 / 命名规则 / 映射表都是 `config.adapterOptions['<适配器 id>']` 里的数据（`gal-layout` 脚本的 `LAYOUTS` 表写）。没写的键走各自文件里导出的 `DEFAULT_OPTIONS`（= 引擎接管前的行为）；非法值（坏正则、嵌套量词、未知枚举）丢掉并回到默认，不抛。嵌套对象按子键合并（`flow: {menu: 'linear'}` 不影响 `conditionals`）。完整 schema + 默认值见各适配器文件头注释；自测 `scripts/dev/gal-adapter-options-c-selftest.mjs`（每个选项：默认不变 + 覆盖后按文档变 + 每个适配器一条经 `loadAdapterContext` 的端到端）。

- `sniff(text, options)`：嗅探规则可配的适配器多收一个参数；`sniffGalAdapter(text, allowed, adapterOptions)` 的第 3 个参数把 `config.adapterOptions` 交下去（浏览层已传，缓存键带指纹）。
- `prepare({ …, resourceResolve })`：多了 `config.resourceResolve`（`loadAdapterContext` 传入，缓存键也带上），适配器用 `createIndexResolver` 核对别名路径（大小写 / `extensionFallbacks` / `rewrites`）。

### renpy-monmusu / renpy-legeclo / renpy-minashigo

三个共用 `adapters/renpy-common.mjs`（选项编译、台词 / play / 流程 / 转场解析、别名表 + 图片名索引）。公共选项：

| 选项 | 形状（默认） | 说明 |
|---|---|---|
| `aliasFiles` / `imageDirs`（minashigo 另有 `standFiles`） | 路径数组 | 给 `context.mjs` 读的文件 / 目录（monmusu、legeclo：`['script/movie.rpy']` / `['images']`；minashigo：`['game/movie.rpy']` / `['game/images']`，`['game/script.rpy']`） |
| `aliasPatterns` | `[{kind:'movie'\|'image', re, scope?:'line'\|'text'}]`（默认 = `image X = Movie(play="…")` / `image X = "…"`，单双引号各一条） | 命名组 `name` / `path`；`scope: 'text'` 对整个文件匹配（跨行 / Composite 形式）；正则走安全检查（不许反向引用 / 嵌套量词） |
| `composite`（monmusu / legeclo） | `{ enabled: true }` | 多行 `image <名字（可含空格）> = Composite(` … `(0,0), "a.png",` … `)` 定义按图片别名读：图层 = 带图片扩展名的字符串（尺寸元组、没有扩展名的字符串不算）；`scene` 用到它时 `bg.src` = 第一层，有两层以上时最后一层 = `bg.over`（叠在上面）。已有 `image X = "…"` 明确定义的同名别名不被覆盖；`enabled: false` = 不读（这些名字查不到图，记 unresolved）。别名文件（`aliasFiles`）里的定义才会被读到；`gal-layout` 的 `ADAPTER_RULES` 里 `renpy-monmusu` / `renpy-legeclo` 都写了它（漂移守卫盯着）。minashigo 没有这个选项 |
| `movieNoLoopRe` | `'\\bloop\\s*=\\s*False\\b'` | 命中 movie 定义文本 = 不循环 |
| `imageIndex` | `{preferDirs:[], ext:[png,jpg,jpeg,webp,avif,gif], extPriority:false}` | 图片名 → 文件：同名按 `preferDirs`（资源路径前缀）→ `extPriority` 时按 `ext` 顺序 → 路径顺序；`ext` 也限制别名定义里的图片扩展名 |
| `audioCommands` | `{music:['music'], voice:['voice'], se:['sound','audio'], other:'raw'}`（minashigo：`voice:['voice*']`、`se:[]`、`other:'se'`） | 声道归类（末尾 `*` 通配）；`other` = 没列的声道：`raw` / `se` / `ignore`；`stop <声道>` 跟 `music`。按路径再归类是引擎 `config.classify` 的事 |
| `voiceNoQuote` | `{variables:{}}` | `play voice [变量]` / 裸变量名 / 带 `[变量]` 的路径按表替换成路径；表里没有 = 记 raw（`voice` 语句同） |
| `speakers` / `speakerVars` | `{}` / `[]`（minashigo：`['^[A-Za-z_]\\w*$']`） | 变量写法 `e "台词"`：变量在 `speakers`（值 = 显示名，`''` = 旁白）或匹配 `speakerVars` 才算台词；没在表里时 monmusu / legeclo 用变量名，minashigo 沿用 `$ name` 的说话人 |
| `flow` | `{menu:'raw', conditionals:'linear'}` | `menu`：`raw` = menu / 选项行记 raw，`linear` = 静默跳过；`conditionals`：`linear` = if / elif / else 各分支按顺序读，`ignore` = 整块跳过（头行记 raw）。正文永远线性读，不做分支 |
| `transitions` | `{named:'^(?:dissolve\|fade\|pixellate\|move)', seconds:0.5}` | 命名转场的渐变秒数（`Dissolve(n)` 取 n） |
| `blackRes` | monmusu `['^black$']`；legeclo `['^black$','(?:^\|_)black\\d*$']`；minashigo `['^black\\d*$']` | `scene` 名字命中 = 黑底 |
| `sniff` | `{labelRe, markerRes:[…]}` | 头 8KB 里 `labelRe` 命中且 `markerRes` 任一命中（monmusu：任意 label + `voice "` / `scene` / `play music\|sound "`；legeclo：`label H_…` + `$ enable_skip(` / `play voice "`；minashigo：任意 label + `$ name=` / `xyz "`） |

独有选项：legeclo `align`（`{left:'left', right:'right', center:'center', truecenter:'center'}`：`show … at <变换名>` → 部件 `align`，表里没有的变换名不写 align，可加 `pos_left: 'left'`）；legeclo `bareVoice`（`['voice']`：裸 `<语句名> "路径"` 当语音，`[]` = 关；公共选项，只有默认值里写了它的适配器才读）；minashigo `standTags`（`['standimage']`）、`cropForms`（`im.Crop("路径",(x,y,w,h))` 的正则数组，命名组 `path/x/y/w/h`）、`nameVar`（`'name'`，`''` = 不用 `$ name=`）、`fadeTags`（`['black']`）、`flash`（`{counts:{flash:1,flash2:2,flash3:3,flash4:4}, seconds:0.3, color:'white'}`）。

### uviewer-csv

| 选项 | 默认 | 说明 |
|---|---|---|
| `commands` | `{aliases:{}, known:[…KNOWN], rawHints:[…RAW_HINTS]}` | `aliases`：别名 → 规范指令名（解析和嗅探都认）；`known` / `rawHints`：嗅探时「认得的指令名」，整体替换 |
| `msg` | `{textArgIndex:1, singleArgText:false}` | 台词 = 第 `textArgIndex` 个逗号之后的整段；逗号不够时 `singleArgText` 为真取 `msg,` 之后的整段，否则空 |
| `playvoice` | `{pathArgIndex:1}` | 语音路径所在参数，参数不够取第一个 |
| `bg` | `{colorPrefix:'color_'}` | 以它开头 = 纯色 `color_R_G_B`；`''` = 没有纯色写法 |
| `select` | `{var:'select', prefixRe:'^(?:選項\|选项\|選擇\|选择\|Option)\\s*\\d+[…]*'}` | 选的序号记进 `var`；选项文字开头匹配 `prefixRe` 的部分去掉（`''` = 不去） |
| `conditions` | `{vars:{}}` | `{变量: 初始值}`：除 `select` 外一直不变的变量，`if` 条件解析时直接判定（成立 = 去掉 `when`，不成立 = 块里的指令不输出）。没配的变量保持原样（没设过 → 条件不成立 → 块不可见） |
| `sniff` | `{minKnownRatio:0.6, minLines:3, maxLines:40}` | 看前 `maxLines` 条指令，至少 `minLines` 条且认得比例 ≥ `minKnownRatio` |
| `sprites` | 见下一节 | 立绘（plist 图集）/ 叠加层 / 抖动的翻译；`enabled: false`（默认）= 这些指令保持 `raw`，和以前一样 |

## ミナシゴノシゴトR（uviewer-csv + `sprites`）：图集立绘、叠加层、按角色分组

`game.id = minashigo_r`，脚本在 `data/adv/textfiles/story/<9 位编号>.txt`（UViewer 的 CSV 格式），5321 个脚本。立绘 / CG / 特效指令（`spriteatlas` 22464、`spriteoff` 19881、`sprite` 10744、`imgconf` 10225、`mask` 9635、`anm` 1937、`flash` 776、`shake` 244、`endwmsg` 1033）过去全是 `raw`、列表也是平铺的。现在：

### 新的场景指令（通用，`web/library/gal/scene.mjs` 文件头里也有）

- **`stand`（带 `slot`）= 按槽位的立绘**（不带 `slot` 的是旧的整体立绘，行为不变）：
  `{ op: 'stand', slot, stage?: [1280, 720], fade?, parts: [{ atlas | src, x?, y?, scale?, dim? }] }`。同 `slot` 再来一条 = 替换（位置不变），多个槽位同时在场、按出现顺序叠。`x` / `y` = 原图画布（图集里 = `spriteSourceSize` 那块，整张图就是图本身）的中心相对舞台中心的偏移，**舞台像素、y 向下为正**（适配器负责把「y 向上」的游戏换算）；`scale` 默认 1，`<= 0` = 隐藏（不加载）；`fade` = 槽位第一次出现时淡入的秒数（只在实时播放，消失是立即的）。
  `atlas = { plist, frame | frames, texture?, base? }`：Cocos2d / TexturePacker plist 图集的一帧。`plist` / `texture` 是资源路径（`texture` 缺省 = `plist` 换成 `.png`）；`frames` = 候选帧名数组（取 plist 里第一个存在的），`frame` = 单个帧名；`base` = 底图帧名数组（存在才画、先画；同一图集的帧共用 `spriteSourceSize` 画布，各按 `spriteOffset` 摆放——身体 + 表情就是这样叠的）。播放器（`web/static/gal-atlas.js` + `gal-stand.js`）拉取并解析 plist（自带小 XML 解析：不依赖库、不碰 DOCTYPE / 外部实体、4 MB / 深度 16 / 节点数有上限），按 URL 缓存 plist + 贴图；支持格式 3（`spriteOffset` / `spriteSize` / `spriteSourceSize` / `textureRect` / `textureRotated`）和格式 2（`frame` / `offset` / `sourceSize` / `rotated`）；旋转帧（`textureRotated`）逆时针转回。plist 取不到 / 解析失败 / 找不到帧 / 贴图取不到 = 「缺少资源」提示里列出路径（`plist#帧名` 表示帧找不到），别的照画，不崩。
- **`standOff { slot?, fade? }`**：去掉一个槽位；不带 `slot` = 整体立绘 + 全部槽位。
- **`overlay { slot, src?, rect?, color?, alpha?, x?, y?, scaleX?, scaleY?, fit?, fade?, z?, stage? }`**：静态图 / 矩形叠加层（画在立绘之上，单独一个 canvas；TSK 的 `Sprite`、Girls Creation 的 `subimage` 以后复用）。同 `slot` 再来一条 = 合并（写了的字段覆盖，没写的保留——所以只带布局字段的指令就是「改布局」；带 `src` = 换了一张图，整条替换），位置不变。`src` = 图的资源路径，以「舞台中心 + (x, y)」为中心画（y 向下为正），大小 = 原图 × `fit` 系数 × `(scaleX, scaleY)`（默认 1）；`fit` = `none`（默认）/ `contain` / `cover`（先缩放到舞台大小再乘 scale）。`rect = [x, y, w, h]`（舞台像素，左上角、y 向下；再加 `x` / `y` 偏移、宽高乘 `scaleX` / `scaleY`）：没有 `src` 时用 `color`（默认黑）填这块（`rect` 缺省 = 整个舞台）；有 `src` 时 `rect` 是裁剪窗口。`alpha` 0~1（默认 1）；`alpha` / `scaleX` / `scaleY` `<= 0` = 隐藏（不加载）；`z` 越大越靠上（同 `z` 按出现顺序）；`fade` = 第一次出现淡入的秒数。
- **`overlayOff { slot? }`**：去掉一个叠加层；不带 `slot` = 全部。
- 引擎状态：`state.stands`（`[{ slot, parts, … }]`）、`state.overlays`（`[{ slot, … }]`）都是数组；`stateAt` 一步到位，回看 / 续播 / 跳转都能重建。

### uviewer-csv 的 `sprites` 选项（`adapterOptions['uviewer-csv'].sprites`；默认值 = 下面的 JSON，`enabled: false` 时整块不生效 = 以前的行为）

```json
{
  "enabled": false,
  "stage": { "width": 1280, "height": 720 },
  "yUp": true,
  "numbers": { "x": 0, "y": 1, "scale": 2, "fade": 3 },
  "atlas": { "plistExt": ".plist", "textureExt": ".png", "frameKeys": ["{n}.png", "{name}:{n}.png", "{n}"], "baseKeys": [] },
  "fit": "none",
  "maskColor": "#000000",
  "offAll": ["stand"],
  "commands": { "spriteatlas": "stand", "spriteoff": "off", "sprite": "overlay", "mask": "rect", "imgconf": "layout", "anm": "raw", "shake": "shake", "flash": "flash", "endwmsg": "ignore" },
  "slotRules": []
}
```

- `stage`：脚本里 x / y / 矩形所指的舞台大小（写进指令的 `stage`）；`yUp`：脚本 y 向上为正（Cocos2d），输出取反成「y 向下」，矩形的 y 从底边往上数、也相应换算；`numbers`：槽位参数**之后**第几个参数是 x / y / 缩放 / 淡入秒（`spriteatlas` 和 `sprite` 共用；`spriteatlas` 的槽位是第 3 个参数，`sprite` 是第 2 个）。
- `atlas`：图集路径（脚本里不带扩展名）+ `plistExt` / `textureExt` = plist / 贴图；帧参数 `body:003` 的 `{name}` = `body`、`{n}` = `003`，`frameKeys` 生成候选帧名数组（没有冒号时 `{n}` = 整段、带 `{name}` 的候选跳过）；`baseKeys`（例 `["{name}.png"]`）= 要先画的底图帧。
- `commands`：每条指令怎么处理。可选值：各指令的默认处理（`spriteatlas`: `stand`、`spriteoff`: `off`、`sprite`: `overlay`、`mask`: `rect`、`imgconf`: `layout`、`shake`: `shake`、`flash`: `flash`）/ `raw`（保留成 `raw` 指令，播放器的「暂未渲染」提示里能看到）/ `ignore`（丢掉）；`anm` 只能 `raw` / `ignore`，`endwmsg` 默认 `ignore`。
- `slotRules`：`[{ cmds?: [指令名], match: 正则, as: 'raw' | 'ignore' | 该指令的处理名 }]`，`match` 对槽位名（`spriteatlas` / `sprite` / `anm` / `spriteoff` 的槽位、`mask` 的名字、`imgconf` 的目标，不分大小写）；第一条命中的覆盖 `commands` 表。
- 翻译：`spriteatlas` → `stand`（见上；一个槽位一组）；`sprite` → `overlay`（`src`、`x` / `y`、`scaleX = scaleY` = 缩放参数、`fade`、`fit` 取 `sprites.fit`）；`mask,名,x,y,w,h,alpha` → `overlay` 矩形（`color = maskColor`）；`imgconf,目标,mask 名,x,y,,,旋转,sx,sy,淡入` → `overlay` 布局更新（只对脚本里建过的叠加层，否则保留 `raw`；旋转 / mask 名暂不用）；`spriteoff,槽位` → 按这份脚本里它是怎么建的选 `standOff` / `overlayOff`（没建过 = 不输出）、`spriteoff,all` → `offAll` 列的类（默认只清立绘，CG `still*` 要单独 `spriteoff`）；`flash` → `flash`；`shake,秒,次数,x,y[,槽位]` → `shake`（振幅取 x / y 的大者，`strength` = 振幅 / 40，只有 x = horizontal、只有 y = vertical、都有 = overall；**带槽位的也整屏抖**，次数不用）；`anm,tint,…` 保留 `raw`（染色动画，没有对应渲染）；`endwmsg` 忽略。
- 帧参数里的 `body:003` → 候选 `003.png` / `body:003.png` / `003`（真实 plist 的帧名是 `000.png`…`010.png` + `body.png`）。

### minashigo_r 的 LAYOUTS 配置（`scripts/tag-scripts/gal-layout/main.js`）

- `config.groups`（七条规则，按脚本编号的形状分，gal-samples12 的 7290 个脚本全部分到）：`^1(\d{6})\d{2}[A-Z]?$` 角色剧情（键 = 6 位角色编号，`120090312` → `200903`）、`^(6\d{5})\d{3}[A-Z]?$` 6 开头的角色、`^(\d{7})[A-Z]?$` 主线章节（`2100002E/N/S` 难度后缀合成一张）、`^(\d{4})\d{2}[A-Z]?$` 6 位编号、`^(ev\d+)_\d+_\d+[A-Z]?$` 活动、`^(ex\d+)_\d+$` 番外、`^(audition)\d*(?:_.*)?$` 试镜。卡片标题 = 分组键（名称表 `data/resource.json` 是 AES 加密的，读不了；以后有了名字表在 `labels` 里加 `{ 分组键: 名字 }`）。缩略图规则以后单独加。
- `ruleOverrides['uviewer-csv'].sprites = { enabled: true, fit: 'contain', atlas: { baseKeys: ['{name}.png'] }, commands: { mask: 'raw', imgconf: 'raw' }, slotRules: [{ cmds: ['sprite'], match: '^(?:black|bg)\\d*$', as: 'raw' }] }`：立绘、CG、闪屏、抖动渲染；`mask` / `imgconf` / 黑底图 `sprite black.jpg` / `anm` 保持 `raw`。
- **没有真实画面核对的猜测**：舞台 1280×720；坐标 y 向上、原图画布中心 = 舞台中心 + (x, y)（旁证：`imgconf,dan2,dan1,0,-1360,…,2,2` 在这个约定下恰好把放大 2 倍的脸放进 `mask,dan1,0,0,1280,200` 的窗口）、画布缩放 = 脚本里的 scale；plist 帧里 `spriteOffset` = 帧中心相对画布中心的偏移（y 向上）；`textureRotated` = 顺时针存放、逆时针还原，`textureRect` 的 w / h 是还原后的大小（旋转帧在贴图里占 h×w）；`body.png` 是所有 `NNN.png`（同大小、同偏移的表情）的底图（`baseKeys`）；`sprite` 第 5、6 个参数 = 缩放 / 淡入秒；`mask` 的 alpha 可能是裁剪阈值而不是不透明度，`mask` / `imgconf` 在游戏里很可能是「裁剪窗口 + 在窗口里放大的脸」，黑底图很可能是对话框背景一类的界面件——所以这几样保持 `raw`，想试渲染：在条目的 `layouts` 覆盖里去掉对应的 `commands` / `slotRules` 项重跑。
- 测试：`node scripts/dev/gal-sprites-selftest.mjs`（plist 解析 / 指令翻译 / 引擎状态 / 端到端，纯 node）、`node scripts/dev/fe-gal-minashigo-r-selftest.mjs`（浏览器，端口 8194，截图 `/tmp/minashigo-r-shots`：立绘像素、旋转帧、叠加层矩形 / 图 / imgconf / spriteoff、缺图集提示）。

## Gal 的导航统一放底部

- **页面级头部**（标题 + 沉浸 / 上一章 / 目录 / 主题 / 下一章 / 返回）在 Gal 里挪到了最下面（CSS 重排，只对 `media-mode-gal` 生效，别的媒体类型不变）；Gal 里用不到的「宽度」「上一页 / 下一页」隐藏。窄屏整页滚动时它粘在视口底部，列表固定条再往上让出它的高度（`--gal-foot`，`app.js` 用 ResizeObserver 量）。沉浸时头部收起。
- **列表页**：只有一条底部固定条（`.gal-browse-bar`，不管往上还是往下滚都在同一个位置）：第 1 行位置（面包屑，每级可点）+ 共 N 项；第 2 行 `[↑ 上一级] [« ◀ 上一页] [页码 / 总页] [跳转] [下一页 ▶ »] …… [更多 ▾] [返回]`。和播放页底栏同一个顺序（↑ 列表 → ◀ ▶ → 计数 → 更多 → 返回）。
- **「更多」向上展开**，放不常用的：搜索 / 排序 / 每页条数 / 文本版本 / 沉浸 / 全屏。在里面改搜索、排序、每页后菜单保持打开（接着改别的）。
- **位置固定**：按钮不会因为状态消失，只会禁用——首页的 `↑ 上一级`、只有一页时的整条翻页条、播放页没有上一级时的 `↑ 列表`。
- **列表和播放器的底栏位置统一**：播放器的工具栏从舞台里（原来叠在文本框底部）挪到了舞台下面、播放器最底部，和列表页底栏用同一套样式、同一个宽度公式（`min(100%, max(520px, (100vh − 250px) × 16/9))`）、同样的内边距，阅读区都撑满高度——所以数据再少，列表的底栏也贴最下沿，「↑ 上一级」和「↑ 列表」在几乎同一个位置（`fe-gal` 里量了：差不到 16px）。沉浸 / 全屏时两个底栏都用深色。

## tenkeiprdx 位置数组形：角色项的字段顺序

`adventureCharacters` 的每个角色项（数组形）按对象形里这些键的声明顺序读：`[0] 角色 id、[1] 外观、[2] 站位、[3] 动作、[4] 表情图标、[5] 表情`。样本里 `[3]` 在有语音的那句从 0 变 4（像是说话动作）、`[5]` 恒为 2，和这个顺序吻合，但没有对照样本，所以 `stats.arrayGuess` 里一直标着「推的」。播放器右下角的提示点开（诊断面板）能看到每个骨架实际用了哪个动画、骨架里有哪些动画 / 皮肤，可以复制出来核对。

## 播放器快捷键补充

- **Ctrl**（按住约 0.25 秒）：快进——连续翻页，动画 / 语音 / 音效都跳过；遇到选项暂停（选完接着快进），到最后一步或松开就停。Ctrl+其他键（查找 / 复制）不触发。
- **X**：快进开关（同工具栏「快进」按钮）。
- **Alt**（单按一下）：切换自动播放；Alt+其他键不触发。


## 文件索引 / 列表阶段的问题 / 节点图（config.nodes）

### 文件索引与刷新
有 `prepare` 的适配器（tenkeiprdx / misttrain / girlscreation / monmusu …）要先遍历资源目录建一份文件索引（`gal/context.mjs`）。索引放在内存里：默认最多 40 万个文件（约 76MB），适配器可用 `contextWalkLimit` 调（封顶 200 万），超了会被截断并在界面上提示。
缓存失效：文本文件按 mtime+size，目录自己和下一层子目录按 mtime，更深的最多缓存 5 分钟。列表页「更多」里有一行「文件索引：N 个文件 · 建立于 … 〔刷新〕」，点刷新 = `POST /api/library/items/gal/<id>/index-refresh`：丢掉这个条目的全部浏览缓存（上下文、嗅探结果、目录列表、脚本摘要、数量），按磁盘现状重建，然后重取当前节点。

### 列表阶段的问题（node.problems）
列表节点（和播放页节点）上带 `problems: [{ level, code, message, details? }]`，进「渲染诊断」（error 级的还直接显示在列表上方；`details` = 缩进展开的附加行）。**播放页节点也带**（config 里被丢掉 / 夹住的 `config-dropped`、索引截断），右下角提示里写「配置 / 索引提示 N 条」，展开的渲染诊断末尾有「配置 / 索引提示」一节。都是便宜的检查，不解析脚本：
索引被截断 `index-truncated` · 脚本根不存在 `script-root-missing` · 目录里扩展名对但没有适配器认得的文件 `unrecognized-scripts`（以前悄悄丢掉，规则对不上就永远发现不了）· 适配器没读到可用数据已退回目录浏览 `catalog-empty` ·
适配器自己的体检 `health(ctx)`（girlscreation：没有脚本的场景目录 / 没有标题 / 没有封面 / 没有 data/audio；misttrain：没读到名称表 / 没有标题 / 没有 Spines 目录；tenkeiprdx：没读到名称表 / 没有剧情）· 节点图的 `graph-*`（见下）。
缺什么资源、哪些指令没渲染仍然是打开脚本时才完整检查（播放页的渲染诊断）。

**`unrecognized-scripts` 会说明为什么**：`message` 是个数 + 文件名；`details` 最多 3 个样例，每个 = `样例 <文件名>（<字节数> 字节），开头：<脱敏的头部片段>` + 每个参与嗅探的适配器一行 `<适配器 id>: <为什么没认>`。头部片段（`gal/diagnostics.mjs` 的 `maskHeadSnippet`）最多 160 个字符，控制字符 / BOM 去掉、空白折叠，**连续 3 个以上的 CJK 字符换成 `<N字>`**（台词 / 人名不外露，JSON 结构和 ASCII 关键字留着）；空文件 / 超过 `limits.scriptBytes` 的文件直接说是文件本身的问题。
**适配器钩子 `explainSniff(text, options) → string`（可选）**：适配器的 `sniff` 没认这段文本时，用一句话（≤ 140 字符，只说结构 / 键名、不要带内容）说明为什么，比如 bokusen-json：`头 8KB 内 "data" 后面紧跟的不是 "code"（看到的键：error, data, user…）`。没实现 = 通用的「没有匹配 sniff」；实现抛错 / 返回非字符串也退回通用说明（`adapters/index.mjs` 的 `explainSniffGalAdapters(text, allowed, adapterOptions)` → `[{ id, reason }]`，只含 sniff 确实没认的适配器）。

### 节点图 config.nodes
`config.nodes` 是从 `home` 开始的一张图；有它时首页和所有列表都由它给（优先于适配器 catalog 和真实目录），翻页 / 筛选 / 面包屑 / 上一话下一话沿用 catalog 那一套。节点之间有两种边：
`children`（包含，浏览用的树，返回上一级沿着它）和 `related`（关联，只做「相关」跳转链接，不当父子；从相关节点点「上一级」回到来路）。

```
nodes: {
  home:   { children: ['chars', 'events'] },
  chars:  { title: '角色', text: '描述文字', expand: { dirs: ['chars/*'], as: 'char' }, related: ['events'] },
  char:   { title: '{label}', subtitle: '{name}', dirs: ['{path}'] },        // 模板节点：{name} 目录名 · {path} 脚本根下的相对路径 · {label} 名称表里的显示名
  events: { title: '活动', dirs: ['events', 'events2'], match: '^ev' },      // 多个目录合在一起；match 过滤脚本名
}
```
字段：`title / subtitle / text / badge / thumb(模板) / children / related / dirs(目录通配，相对脚本根，* 只匹配一段) / match(脚本名正则) / expand { dirs, as, match }`。
`dirs` = 把这些目录里认得出的脚本收进来；`expand` = 每个匹配的目录生成一个子节点（用 `as` 指的节点当模板）——新增角色目录不用改配置。
规则对不上的地方记进 problems：`graph-dir-missing`（dirs 没匹配到目录）· `graph-glob-empty`（expand 没匹配到）· `graph-unrecognized`（目录里有文件没人认）· `graph-empty`（节点没内容）· `graph-cycle`（「包含」成环）· `graph-unknown-node` · `graph-related-missing` · `graph-too-deep`。
没有 `home` 节点就当没配。要加新的节点类型 / 解析器时才需要改代码，平常改配置就是多写几个目录。

### Girls Creation 行式脚本
`scenes/<id>/hmr_<id>.txt` / `hsr_<id>.txt`（逗号分隔、一行一条命令）和标签式 `script.txt` 是同一个游戏的两种写法，适配器按内容分发（`adapters/girlscreation-line.mjs`）；一个场景目录里优先级 `script.txt` > `output_script.txt` > 行式脚本。

#### 行式脚本的命令映射（`commands` / `line.*`，`adapterOptions['girlscreation-tag']`，标签式和行式共用，完整 schema 见 `adapters/girlscreation-line.mjs` 头部）
| 命令 | 默认（`commands.<名>`） | `'raw'` |
|---|---|---|
| `cgmode,on｜off` | `ui` 隐藏 / 显示文本框（`commands.cgmode = 'ui'`） | 记 raw（以前的行为） |
| `asyncjump,character,chara_N,dy,秒,次数` | `hop`：该角色的 `spine` 指令带 `action = line.jumpAction`（默认 1 = 跳两下，固定 0.4 秒；dy / 秒 / 次数忽略） | 记 raw |
| `asyncmoveobject,character,chara_N,秒,dx,dy,n,缓动` | `move`（旧名 `x` 也认）：`spine` 指令的 `x` / `y` + `move` 秒（播放器线性渐移，缓动 / n 忽略）；`line.moveBase = 'offset'`（默认，相对 `chara` 摆放位置）或 `'relative'`（在当前位置上累加） | 记 raw |
| `CrossFade` / `TransitionCrossFade`（+ 各自的 `…Ready`） | `bg`：换背景 + 渐变秒（过渡名 `traNa` 忽略）；缩放 ≠ 1 跟一条 `bgScale`（`line.crossfadeScale = 'bgScale' \| 'ignore'`），x / y 位移记 raw | CrossFade 照旧（缩放 / 位移记 raw），TransitionCrossFade 记 raw |
没有真机对照的：`cgmode` 是不是「隐藏文本框」（也可能只是换 CG 版式；`cgmode,on` 之后没有 `off` 的脚本里台词会一直看不见，`window,on` 能再显示）、`asyncmoveobject` 的 dx / dy 单位（按和 `chara` 的 x / y 一样）与「相对摆放位置」的解读（依据：数据里 `0,-40`（linear）之后常跟 `0,0`（easeoutcubic）回位）、`asyncjump` 的 dy 符号、CrossFade 的缩放 1.3 是不是真的放大。`subimage` / `subimagedelete`（叠加图片）这一轮不做，仍记 raw。测试：`node scripts/dev/gal-utage-gc-selftest.mjs`。

### gal-layout 自动生成默认节点图
tenkeiprdx / misttrain / girlscreation 的列表原来是适配器里写死的（`catalog`）。`gal-layout` 现在会顺手生成一份默认的 `config.nodes`：首页下每个适配器目录的顶层项各是一个 `auto` 节点，用 `catalog` 引用适配器原来给的那份内容——
效果和不用节点图时一模一样（自测逐层对比过卡片的标题 / 副标题 / 缩略图 / 角标 / 脚本路径，节点 id 也沿用适配器原来的，已有的链接和进度不受影响），但每一项都变成了配置：可以改标题、挪顺序、隐藏、加相关（`related`）、旁边再接自己的 `dirs` / `expand` 节点。
- 引用：`{ catalog: 'chars' }`（适配器目录里的节点 id，如 tenkeiprdx 的 event / extra / special / chars / all，misttrain 的 chars / other / all，girlscreation 的 `c/<分类>`；`'*'` = 全部顶层）。空的 title / subtitle / thumb / badge 沿用适配器节点的。
- `auto: true` 是 gal-layout 生成的标记：重跑会重新生成（新增分类 / 新增列表就是重跑一次）。**手写的 nodes（home 不带 auto）重跑时原样保留**；`replace` 整体替换时也会带上；适配器没有某个目录时（比如没有 Stills）auto 节点静默跳过，手写节点引用不存在的目录会报 `graph-catalog-missing`。
- 想改某一项：把那个节点的 `auto` 去掉（或者干脆把 home 的 `auto` 去掉）就变成手写的，重跑不会覆盖。
- UViewer / monmusu / minashigo / legeclo 本来就是按真实目录 + views / groups / merge 配置的，不生成节点图。


### Girls Creation 系列的角色摆放（「更多 → 角色摆放」）与画面放大 / 中心
- **默认 = 自动**（和以前一样）：把骨架包围盒整个放进舞台居中，脚本里的 `x` / `y` / 缩放按这个比例算，缩放绕骨骼原点（脚）。不依赖任何游戏的相机常数，所以各个游戏都不会跑出画面。
- **固定相机**（「更多」里手动选，按媒体存）：Girls Creation R Viewer（读过它的 `preloader.js` / `spine-player.js`）给每个角色一个和舞台一样大的 Spine Player，视口写死 `{ x: 0, y: 900, width: 960, height: 540, padLeft: 100%, padTop: -100% }`，展开后世界窗口 = 宽 **1920** 个骨骼单位、中心在 **(0, 900)**；
  脚本里的 `x` / `y` 是 `skeleton.x = x`、`skeleton.y = -y`，缩放是 `skeleton.scale`（× 全局 ZOOM）。所以每个骨骼单位 = 舞台宽 / 窗口宽 个像素，原点落在舞台中心 + (x − 中心X, −(y + 中心Y)) 个单位处。「更多」里三个数字：**窗口宽 / 中心 X / 中心 Y**（Girls Creation R Viewer = 1920 / 0 / 900）。
  只有 Girls Creation R Viewer 的常数是读过源码的；Angelica Aster / jaxin / maid 的查看器脚本是加密的（`.js.enc`），常数没读过——原点在画面正中的 CG 类骨架大概要 中心 Y = 0——所以交给使用者按媒体自己调，别的游戏默认不用固定相机。
- 预乘 alpha：原查看器写死 `premultipliedAlpha: true`，我们按图集标记 + 像素统计猜，渲染诊断里会列出两个来源和实际用的、非 normal 混合的槽。
- 「更多 → 画面放大 / 选择中心」**按媒体（条目）存**（`localStorage` 的 `copymanga.gal.view.<条目 id>` = `{ still: { zoom, cx, cy }, actor: { … }, camera: { mode, width, cx, cy }, showMosaic }`）：静态画面和角色各一组，当前画面里有静态画面就调静态画面，否则调角色。旧版的全局设置只在这个媒体没存过时当默认值读。

### misttrain 的马赛克层 / 空包围盒的层 / 渲染时特意不画的东西
- `still_configuration.json` 的 `Parts` 决定叠哪几层：`IsMosaic: true` 的层默认不叠，不在 `Parts` 里的文件也不叠。两种都会在渲染诊断里写明（`提示：…`）。播放器「更多 → 显示马赛克层」（这个场景有马赛克层时才出现）打开后重取脚本、叠上它们；按媒体存在浏览器里
  （`copymanga.gal.view.<条目 id>.showMosaic`，经 `reader?mosaic=1|0` 传给适配器，优先于 `adapterOptions['misttrain-json'].showMosaic`）。
- 初始姿势下没有任何可见附件的层（附件由动画打开，比如 Aku 的 3.6.53 JSON：1 骨骼 + 11 槽，动画 `Em00…Em09` 只有 `slots` 时间线切附件）：包围盒**按动画首帧算**——在一副临时骨架上套上要播的动画（不循环，取 0 / 0.05 / 0.25 / 0.75 / 1.75 秒和动画末尾几个时间点，第一个非空的），还是空就用骨骼文件头的 `width` / `height`（`x` 没写 = `-w/2`，`y` 没写 = 0），都没有才是「包围盒为空」。来源（`info().boundsSource`）：`setup` | `animation` | `header` | `none`；换动画时重新量。以前它的包围盒是 `Infinity`，只能跳过它（还会让整个画面消失 / 角色不画）。
- 渲染时特意不画 / 改着画的：multiply 和 screen 混合的槽按 normal 画（原查看器 `spine.js` 的注释：这两种在它那里渲染不对）；不支持的 Spine 版本（3.7 / 4.3）不画并报版本不支持；默认皮肤是空的就改用第一个有内容的命名皮肤；
  maid 的分层脸骨架在表情预设名对不上时用默认脸顶上（诊断里写明）。除此之外没有忽略别的，包括 additive 和 clipping。


### maid 的表情预设（分层脸骨架）
- maid 的角色骨架是分层脸：动画名是 `eye/eye_001`、`eyebrow/…`、`mouse/…`、`eyemain/…`、`eyepos/…`、`cheek/…`、`highlight/…`、`sweat/…`、`tear/…`，脸是靠这些动画把附件一层层打开的（初始姿势里没有眼睛和嘴巴）；脚本里写的是预设名（通常 / 照れ / 喜 / 哀 / 楽 / 驚き / 慌て / 大慌て / 苦笑い / 怒 / 困り …）。
  各角色的零件数量不一样（momiji：eye 10 / eyebrow 11 / mouse 11；scarlet：7 / 9 / 9；nashwa：9 / 10 / …），原游戏用加密的 `castData.js.enc` 展开，所以没法从资源里推——做成可配置的表。
- 表：`{ <范围>: { <预设名>: { <部件>: <后缀> } } }`。范围 = `default`（所有角色）/ 角色目录名（`cast009001`）/ 骨架文件名（`nashwa_001`），越具体越优先；部件 = `eye / eyebrow / mouse / eyemain / eyepos / cheek / highlight / sweat / tear`；
  后缀是数字（`3` → `003`）或字符串（`normal` / `none` / `on` / `off` / `half`），对应动画 `<部件>/<部件>_<后缀>`；骨架里没有的部件 / 号码跳过（该部件用默认动画）；同一范围里别的预设没写的部件沿用「通常」的。表里没有的预设 = 默认脸（各部件 001 / normal / none / on）。
- 三层合并（后面的盖前面的）：**内置初始值**（`gal-spine.js` 的 `DEFAULT_EXPRESSIONS`：通常 = 各部件 001；照れ = 通常 + 腮红 001；慌て / 大慌て / 苦笑い = 通常 + 汗 001——只放有把握的）← **服务端配置**（`config.adapterOptions['girlscreation-tag'].expressions`）← **这个媒体自己调的**（播放器「更多 → 表情…」，按媒体存在浏览器里）。
- 「更多 → 角色表情 → 表情…」：选角色 + 预设名（默认是正在用的），每个部件一个下拉，改了马上预览，「应用并保存」存到「这个角色」或「所有角色」，「清除这个预设」回到配置 / 内置值，「复制配置」把自己调的表复制成 JSON（可以放进服务端配置）。
- 脚本里 `SPINE_ACTOR` 的第 4 项（初始动画，如 `通常`）和 `SPINE_ACTOR_PLAY` 的动画名都走这张表；渲染诊断里写明用的是哪个预设、哪个范围、哪几个动画。


### tenkeiprdx 的静态画面：`Backgrounds/still/<骨架目录>_still_0N.png` = 骨架的 animationN
`Stills/<名字>/` 是静态画面的 Spine 骨架（层按数字前缀叠），`Backgrounds/still/<名字>_still_01..05.png` 是同名的五张静态图，对应骨架的 animation1..5。剧情里只有第一帧写了 `still`，后面几帧常常只写 `backgroundImage: "<名字>_still_0N"`——
适配器把它当成静态画面继续播骨架的 `animationN`（`_still_02` → animation2，`_still_04` → animation4 降速 + 闪白，`_still_05` → animation5 白屏淡出），不再退成不动的背景图。`Stills/` 下没有对应目录时仍然是普通背景图。
关掉：`config.adapterOptions['tenkeiprdx-json'].stillPng = 'image'`（`_still_0N` 当普通背景图，带原来的音效 / 闪白）。统计里 `stats.stillFromBackground` 记了这样的帧数。


### 预乘 alpha / Screen、Multiply 混合（chara_0125 的白块 / 紫色罩子 / 脸上一块白）
直通 alpha 的图集（透明处还带着颜色；Spine 4.0 的 atlas 没有 pma 行，所以认不出来）以前按普通方式画，Screen / Multiply 这类混合直接用 RGB、不看 alpha，透明处的颜色被加上去：
`Eff`（整幅紫色渐变，Screen）→ 整体紫色 + 两大块白，`Sunlight` / `Particle`（Screen）→ 白色光斑，`Cheek`（Multiply）→ 脸中间一块白。现在：图集标记或像素统计认出已经预乘的原样上传；其余的（直通贴图）**上传时让浏览器预乘一次**，之后**一律按预乘方式画**，
透明处是 0，不再有这个问题；Normal 混合的结果不变。渲染诊断里写「直通贴图，上传时预乘 / 已经是预乘，原样上传」和非 normal 混合的槽数。


### 首页「表情」入口（逐个确认表情预设）与 WebGL 诊断
- 适配器实现了 `scanExpressions(text)`（girlscreation）时，首页第一页多一张「表情」卡片（有全局分层脸骨架——`data/spine/…`——才出现），点进去是节点 `x:expr`（`kind: 'expr'`）：
  后端扫整个脚本目录一次（每个脚本读全文，模拟槽 → 骨架，收集轨道 0 的预设名：`SPINE_ACTOR` 第 4 项、`SPINE_ACTOR_PLAY`、`SPINE_ACTOR_TRACK`），按骨架 + 预设名 + 次数返回，只列全局骨架（场景自己的骨架不算）；结果缓存，「刷新索引」会清掉。
- 前端（`gal-expr.js`）：左边角色列表（带「已确认 n / m」），右边是预览（和播放同一个 Spine 层）、该角色的预设按钮（按次数排，确认过的带 ✓）、各部件下拉（改了立即预览）、「保存到 这个角色 / 所有角色」、「保存」、「确认这个预设」、「下一个未确认 ▶」，顶部总进度「已确认 x / y」和「复制配置」。
  存法和播放器「更多 → 表情…」是同一份：`localStorage` 的 `copymanga.gal.view.<条目 id>` 里的 `expressions`（预设表）和 `confirmed`（`{ 范围: { 预设名: true } }`），播放器改别的设置不会弄丢它们。预设表的合并顺序和播放时一样：内置初始值 ← 服务端配置 ← 你调的。
- 渲染诊断多一行 WebGL：`显卡 … · 上下文正常 / 已丢失 · 画布 宽x高（css …，dpr …）· 最大贴图 … · 最近 GL 错误 …`，白屏 / 黑屏时贴出来能看出是驱动、上下文丢失还是 GL 报错。


### 混合模式开关（「更多 → 混合模式」）与 Gal 演示工作流
- 骨骼里有 additive / multiply / screen 的槽时，「更多」里出现「混合模式」：**原样**（默认）/ **加色(additive)改按普通** / **全部按普通**，按媒体存（`copymanga.gal.view.<条目 id>.blend`），改了马上重画，渲染诊断写明「混合模式覆盖」。
  有的显卡驱动上这几种混合会画成整屏白（软件渲染里复现不了），用它快速验证 / 绕过。
- `.github/workflows/gal-demo.yml`：手动触发（`Gal Interactive Demo`），起 web 容器（HTTP）→ 生成合成的演示数据（`make-gal-fixture` / `make-gal-games-fixture` / `make-gal-maid-fixture`，没有任何原作内容）→ 把各游戏演示导入媒体库（含 `gal-layout`）→ 冒烟（maid 演示首页必须有「表情」卡片）→ Cloudflare 快速隧道，URL 写在 job 摘要和 commit 评论里。
  可选仓库 secret `DEMO_PASSWORD`（配了就要密码）。看点：maid演示 →「表情」；maid演示 → fx_blend →「更多 → 混合模式」。


### 已支持的游戏（结构对照）
| 游戏 | 家族 / 适配器 | 说明 |
|---|---|---|
| Girls Creation R Viewer、Angelica Aster、jaxin、maid、**Aku No Onna Kanbu**、**Fruits Fulcute!** | NW.js（`girlscreation-tag`，game.id 各自唯一：`girlscreation` / `aster` / `jaxin` / `maid` / `aku` / `fruits`） | `<根>/scenes/<场景>/script.txt`（或 `output_script.txt` / `hmr_·hsr_<id>.txt`）+ `data/audio/{bgm,se}`；根可以是 `package.nw`，也可以没有这层（Fruits：`scenes` 直接在根下，场景里多一个 `img.txt` 不影响） |
| monmusu | Ren'Py（`renpy-monmusu`） | `game/script/hscene` + `hscene_still` + `script/movie.rpy` |
| **angelic_py** | Ren'Py（`renpy-monmusu`，game.id `angelic`） | `game/script/hscene/*.rpy`；别名表是 `script/movies.rpy` + `script/stills.rpy`（复数），图片在 `images` + `resources`；菜单脚本 `sub_nav` / `sub_nav_byname` 隐藏；脚本文件名是随机串，没有角色编号，所以不分组、卡片显示脚本名；只有 `.rpyc` 的脚本解析不了（列表页问题里会列出） |
| **ぼくらの放課後戦争** | 编译脚本 JSON（`bokusen-json`，game.id `bokusen`） | `<根>/json/<脚本名>.json` + `<根>/resource/<脚本名>/{images,sounds}`（只有一部分脚本有资源目录），见「ぼくらの放課後戦争」一节 |
| **Kamihime Player** | TyranoScript（`tyrano-ks`，game.id `kamihime`） | `game/dmm/raw_scenario/<类别>/<目录>/<id>_script.ks` + 同目录 `<id>.json`；资源 `game/dmm/assets`（带 hash 的平铺 + `<resource_directory>/` 里的语音）；见「Kamihime Player」一节 |
| **Grenze**（GrenzeViewer） | Unity 导出（`grenze-xml`，game.id `grenze`） | `TextAsset/easy_dialog-N.xml`（一个文件几百个场景）+ `assets/resources/patchres/{bg/battlebg,bgm,sound,voice,merc/pic}`；见「Grenze」一节 |
| legeclo、minashigo（Ren'Py）、tenkeiprdx、misttrain、UViewer | 见各自一节 | |
| **WillPlus AdvHD 家族**（第一个：Lovey-dovey Part-time Sex Life） | 引擎家族 `advhd`（`advhd::ws2`，game.id `advhd::<游戏>`） | 服务端读 `.arc`（`config.containers`）→ ws2 指令流；见「WillPlus AdvHD / 容器」 |
| **Otogi Frontier R**（离线网页版） | 无扩展名的剧情 JSON（`otogi-json`，game.id `otogi`） | `list.json` + `typeadv/MScenes/<id>`（普通剧情）+ `json/<id>`（成人剧情，Spine 静态画面）+ `Episode/Main` / `VieableEpisodeList` / `MasterData`（列表）；见「Otogi Frontier R」一节 |
| **Twinkle Star Knights X** | Unity + Utage（`utage-book`，game.id `tsk`） | `<数据根>/Adventure/<剧情文件夹>/*.book.json` + `Adventure/Master.chapter.json`；数据根 = `…_Data/StreamingAssets/<游戏名>`，见「Twinkle Star Knights X」一节 |


### 各游戏的缩略图规则（gal-layout `LAYOUTS.<id>.config.thumbSources` / `thumbFallback`）

规则都是数据，测试在 `scripts/dev/gal-thumb-games-selftest.mjs`（用真实目录树里出现过的文件名造索引）。**已验证**的写 ✔，**猜的**写 ?：

- Girls Creation 家族（aster / aku / fruits / maid / jaxin 共用）✔：`scenes/<场景 id>/thumbnail.png|jpg`，脚本卡片键 = 父目录名，目录卡片键 = 场景名；`thumbFallback.topUp`：不够 6 张时再从脚本里补事件图 / 立绘 / 背景。
- minashigo（Ren'Py）：✔ `images/thumb/<场景 id><3 位>_360.jpg` ↔ `scene_<场景 id>`（forStrip 去掉 `scene_`；1423 个里 1323 个能对上）；✔ `images/cg/<场景 id>/*` 最多 5 张；? 角色卡片 = `images/icon/Character/<6 位>.png` + `images/stand/<6 位>stand_*.png`（文件名格式已验证，和分组键的对应是猜的）。
- ミナシゴノシゴトR：✔ `image/episode/story/<9 位>.png`（5321 个脚本里 1815 个有图）；✔ 脚本名 `[1:7]` = 6 位角色编号；? 角色头像（icon / deck / profile / stand）和这个编号的对应只验证了「同样是 6 位编号」。
- TSK：? 角色分组卡片 `@<4 位>` ← `Sprites/Chara/Thumb_005|006/chara_<4 位>*.png`（真实路径不带 `Textures/`）。
- 魔法学园：✔ `episode_thumb/<KEY>/<KEY>_episode<N>[h]_thumb.jpg` ↔ `<KEY>_ep<N>_00` / `_h`；✔ 目录 / 分组卡片 ← `images/icons/<KEY>/icon_m.jpg|icon_s.png`；hscripts 的 H 场景没有直接的图，走兜底 + topUp。
- Kamihime：兜底封面跳过 `black|white|blank` 占位图和 `sepia_filter` 滤镜层。
- Otogi：不写规则——角色卡片由 catalog 自己给 `thumb`（`icon/chara/icon/png/<id>.png`）；卡片现在按 `VieableEpisodeList` 文件分组，组 id 不一定是 `homestand/` 下的目录名。

### `VIDEO_PLAY` 的两种写法 / `movie.rate`（gal-samples13：Fruits、Girls Creation 原版查看器 scene.js）

- Girls Creation / Aku：`<VIDEO_PLAY>名字,loop|once|wait,速度`；Fruits：`<VIDEO_PLAY>名字,速度,循环 1|0`。第 2 项是数字就按 Fruits 的写法（以前把 Fruits 的速度 1 当成「不循环」，视频播一遍就停在最后一帧）。`movie` 指令多了可选的 `rate`（播放速度，≠ 1 才带），播放器设 `playbackRate`。
- Aku 的角色摆放：`player.cameraMode: 'widget'`（gal-layout 的 `aku` 条目写了）= 原版 spine-widget 的 `fitToCanvas`：窗口 = 2.2 倍画布（1280×720），水平按骨架包围盒中心，窗口底边在 `y = −2.2×720 + 120` 个骨骼单位；一个骨骼单位 = 画布宽 / (2.2×1280) 个像素。「更多 → 角色摆放」里是「原版（Aku）」。
- Spine 贴图的预乘：直通 alpha 的贴图 + 骨架里没有 additive / multiply / screen 的槽 = 上传时不预乘、仍按预乘方式画（Aku 原版 `premultipliedAlpha: true` 且直接上传；我们以前一律上传预乘，Aku 角色的脸颊 / 腮红会发灰）。要先扫骨架才知道有没有这类槽，所以只对 JSON（含 3.6 二进制转出来的 JSON）生效，其它二进制保持预乘；`info()` 的 `pmaInfo.straight` 能看到。


### Aku / Fruits 的写法差异（Girls Creation 家族的两种方言）
目录结构一样（`scenes/<场景>/script.txt` + `data/audio`），脚本的标签语义有差别，适配器按内容识别：
- **Aku No Onna Kanbu**（脚本里有 `<GROUP>` / `<EV_DISPLAY>` / `<SPINE_ACTOR_DISPLAY>`）：`<GROUP><FADE_IN>black,0 <EV>… <FADE_OUT>black,500</GROUP>` = 先黑场、换图、再淡出显示，所以 `FADE_IN` = 变黑、`FADE_OUT` = 去掉黑场（和 `FADE_OUT2` / `FADE_IN2` 相反，不处理会一直黑屏）；
  `<SPINE_ACTOR>槽,骨架,动画,纵向,横向,NONE,linear,0` 的动画是第 3 项，要等 `<SPINE_ACTOR_DISPLAY>槽,SHOW` 才显示（`HIDE` 收起）；`<EV_DISPLAY>0,FALSE` 收起 EV 图；`GROUP` / `NAME_DISP` 忽略。
  还没做：`SELECT` / `LABEL` / `JUMP`（分支，现在按顺序一路播下去）、`EV_FADE`、`ANIM_*`、`SPINE_ACTOR_FADE` / `MOVE`、非 CENTER 的位置（LEFT / RIGHT 的偏移是估的）。
- **Fruits Fulcute!**：`<SE_PLAY>E004`（只有名字）；立绘不是 Spine，是 `<ACTOR>槽,身体图,纵向,横向,NONE,linear,0,缩放,脸名,脸图,脸x,脸y,宽,高,0,0`：身体（`_00`）+ 脸（`_01…`）两张同尺寸的透明图叠成一个 `stand`（横向 LEFT / RIGHT 各自贴边，CENTER 居中）；`<ACTOR_COLOR_FILTER>槽,dark` 压暗（亮度 0.6，stand 部件的 `dim`）、`<ACTOR_OUT>` 收掉。脸图的偏移按第 11、12 项（样本里全是 0）；宽高（1624,1430）没用。
- Aku 的 `<ANIM_PLAY>槽,前缀,位数,起始,结束(不含),…,速度`：`<前缀><补零帧号>.webp` 逐帧循环当背景（和 FRAME_ANIM 一样，速度在「更多」里设）；LOAD / SPEED / STOP 不处理。

### 魔法学园（ArtWhirl，`artwhirl-json`）
- 剧情是 JSON 的**并行数组**：第 i 行 = `texts[i]`（null = 只放指令，并进下一句）、`bgs` / `bgms` / `charas` / `names` / `colors`（整数 = `dic` 的下标）、`voices`、`others`（指令）、`effects`、`waits`。语义照游戏自带的 `json_story_player.rpy`。
- 资源路径：`bg/x` → `images/bg/x`；`chara/<角色>/<文件>`（3 段）→ `images/bg/<角色>_<文件>`；`chara/<角色>/<资源>/<帧>`（4 段）→ `images/hcg/…`，有同名 `.webm` 就当视频播（帧名 1 / 4 不循环）；bgm `.mp3` 优先找同名 `.ogg`；语音按**文件名**在整个索引里找（有的剧情复用别的剧情组的语音）。立绘 `images/stands/<key>/<body>/<key>_<body>_<brow>_<eye>_<lip>[_h].png`，找不到按 brow→b、eye→e、h→不带 h 的顺序退。
- gal-layout：`game/episode_scripts` + `game/hscripts` 当脚本根（扩展名 json），资源根 = `game`；没写 game.id 时要求同时有 `images/stands` 和 `audio`。导入页预设「魔法学园的少女们」。
- **换场景清立绘**（`stand.clearOnBgChange`，默认 `true`；原版 `json_story_player.rpy` 的写法）：背景变了（`others` 里有 `bg_change`，或背景值和上一行不同）就 `renpy.scene()`，把所有层包括立绘清掉，之后只有这一行带 `charas` 才重新摆。所以一行带 `bg_change` / 背景换了而没有 `charas`（= 沿用上一组）时发一条 `standOff`；第 0 行 `bg_change` 时还没有立绘 = 无害；这一行自带 `charas` 就整组替换、不先收。证据 `AMRITA_ep6_h`（221 行）：第 37 行 `others=['bg_change']`、`bgs` 换成 39、`charas=None` 一直到第 45 行。`stand: { clearOnBgChange: false }` = 不收。Otogi 和 Girls Creation（tag）的原版查看器换背景不收立绘，所以那两个**没有**这个选项。
- **`others` 表**（`others: { action: { <type>: 映射…, default: 'raw' }, emotion: { … } }`，逐 cmd、逐 type 覆盖 / 追加；映射 = `'raw'`（只记 `stats.raw['others:<cmd>:<type>']`）/ `'drop'`（忽略）/ 场景指令对象 / 指令数组）。600 个脚本里的全部类型：action = `bow` 1365 / `jump` 906 / `swing` 833 / `slideinR` 261 / `vibe` 233 / `slideinL` 87 / `attackR` 56 / `attackD` 24 / `attackL` 23 / `slideinD` 22 / `avoid` 12；emotion = `shock` 740 / `sweat` 279 / `question` 179 / `donyori` 125 / `exclamation` 115 / `anger` 53 / `paa` 45 / `kirakira` 25（`val.target` 几乎总是一个 `{ body_file, chara_id }`）。
  静图立绘的 `stand` 指令**没有「单个部件的动作」**（动作只有 `spine` 指令有），所以默认把 `bow` / `jump` / `swing` / `vibe` / `avoid` 近似成**整屏**一次很轻的 `shake`（连背景一起动；方向 / 强度 / 时长都是推测值，在表里改；不想要就改成 `'raw'`）；`slidein*` / `attack*`（位移）没有对应指令，记 raw；全部 `emotion`（气泡图标）默认 `'drop'`——官方 `json_story_player.rpy` 只认 `others` 里的 `bg_change`，`action` / `emotion` 它都不处理（gal-samples12 核对过），所以不是缺口，不记 raw。没有 `type` 的指令记 `others:<cmd>`，没有表的 cmd 记 `others:<cmd>:<type>`；映射成功的计入 `stats.mapped`。
- **`bg_change` 的 val**（`bgChange: { f: { fade: 0.5 }, c: { fade: 0 }, s: { fade: 0.5 }, default: { fade: 0 } }`）：600 个脚本里 `f` 4265 / `c` 1634 / `s` 250。含义是**猜的**（fade / cut / slide；`s` 当 fade），换背景的 `bg` 指令带这个渐变秒数；没有 val、没见过的 val = `default`（0 = 以前的行为）。
- **语音**：类型决定怎么读——字符串 = 文件名、整数 = `dic` 下标（`dic[n]` 是字符串 = 文件名，是字典 = 取 `voice.nameFields` 里第一个字符串）、`null` / 空 = 没有；`'voices'` 在 `dic.indexFields` 默认值里，所以两种写法都认（以前整数会被当成文件名 `"12"`）。换算成 `.ogg` 的名字在索引里没有时再试脚本里写的原名（`.mp3`）；`voice.extFallback`（默认 `[]`）可以再加别的扩展名。`stats.voices = { referenced, resolved, unresolved, guessed（没有索引时按 fallback 拼的） }`，找不到的名字记 `stats.unresolved['voice:<名>']`（下标越界记 `voice:#<n>`）。
  **「没有声音」的排查**（`AMRITA_ep6_h`）：这个脚本 `voices` 长度 221、**全是 null**——它本来就没有语音；BGM 的 212 个引用（`resources` 里的 `bgm/battle05.mp3` 这类字符串，`bgms` 是 `dic` 下标）都能按文件名在 `game/audio/bgm` 找到。阶段 2 重构后的 BGM 路径用合成数据逐项验证过（只有 `.mp3` / 同名 `.ogg` 优先 / 大小写不同 / 多资源根），没有发现回归；和重构前的实现对比，唯一区别是以前找不到的情况（语音 `.ogg` 换算后不存在而 `.mp3` 存在）现在找得到。`audioExtFallback`（默认 `['.ogg', '.mp3', '.wav', '.m4a', '.opus', '.flac']`）是防御性的：BGM 名的扩展名在磁盘上找不到时按序换扩展名（没有证据磁盘上是别的格式）。`stats.bgm = { referenced, resolved, unresolved }`，诊断里能直接看到是不是缺文件。
- 未渲染：上面表里记 raw 的 `others`（`slidein*` / `attack*`）、`effects`、`waits`；统计里（`stats.raw`）会列出次数。

### ぼくらの放課後戦争（bokusen，`bokusen-json`）
- 脚本是 KAG / Tyrano 风格脚本编译出来的 JSON 表：真实文件（1898 个）是 `{"error":{"error_code":"00000",…},"data":{"user":{…很长的播放器设置…},"code":{images, sounds, articles, characters, tags, parameters, commands}},"server_time":…}`（`code` 前面有一大段 `user`）；老的紧凑写法 `{data:{code:{…}}}` 也认；可能有 BOM。`commands` 每项 `[标签下标, 参数组下标, 顺序]`（顺序 = 源码行号，单调不减）；`parameters` 每组是按槽位排的数组，`'nil'` = 没设。**标签表是每个文件自带的**：永远用 `tags[标签下标]` 取名字，不假定固定下标（21 种标签：bgmopt / playbgm / image / trans / wt / r / articles / p / cm / move / wm / animstart / playse / stopse / animstop / wait / seopt / fadese / wf / fadeoutbgm / wb）。
- 目录：`<根>/json/<脚本名>.json`（1888 个，其中 10 个解析不了）+ `<根>/resource/<脚本名>/images/<序号>.<扩展名>`、`sounds/<序号>.wav`。**只有 826 个脚本有资源目录**——没有的脚本只出台词，图片 / 声音记进 `stats.unresolved`（列表页「渲染诊断」报缺资源），不是错误。资源对应：`images[i]` ↔ `images/<i><images[i] 的扩展名>`；`sounds[i]` ↔ `sounds/<i>.wav`（列表里写 `.m4a`，磁盘上是 `.wav`：先找 `.wav`，再找列表里的扩展名；扩展名对不上时按序号找）。
- **嗅探**（`sniff`，列表只读开头 8KB）：8KB 内出现 `"data":{` …任意内容（任意键序）… `"code":{` 且后面紧跟一个已知的 code 子键（`images` / `sounds` / `articles` / `characters` / `tags` / `parameters` / `commands`）；BOM / 前导空白容忍。真实目录 1898 个里 1888 个认得；旧的写法（要求 `{"data":{"code":{` 在文件最开头）一个都认不出。截断在 `code` 之后的文件也会列在列表里，打开时 `parse` 抛一个明确的 `Error`（不会崩）。
- **解析失败的文件**：另外 10 个是空文件（`Expecting value: line 1 column 1`）。`sniff` 不认它们（不列出来，进列表页「渲染诊断」的「没有适配器认得」一行）；导出的 `explainSniff(text, options)` 给一句中文原因（空文件 → `文件是空的（0 字节或只有空白）`；`不是 JSON 对象（开头是 "<"）`；服务器的错误响应 → `是服务器的错误响应（error_code …）`；`头 8KB 内没有 "data":{…"code":{…`；`"code":{ 后面不是已知的子键`），认得的文件返回 `''`（引擎展示它的钩子在别的分支里）。`parse` 按键取 `data.code`（键序不限；没有时退到顶层 `code` / `data` 下带 `tags` + `commands` 的对象），空文件 / 非 JSON / 错误响应都抛带原因的 `Error`。
- 资源怎么定位：脚本里没有路径，靠 `meta.stem`（脚本文件名）拼 `<stem>/images/<i>.<ext>`；`config.resourceRoots = [<根>/resource]`，适配器参数 `adapterOptions['bokusen-json'] = { root: <游戏根，相对媒体目录>, resourceDir: 'resource' }`；文件索引（`contextDirs` = resource 目录）用来核对文件是否存在和找真实扩展名，没有索引时按约定拼路径。
- 槽位表（样本 1888 个文件里没有反例的；**未证实**的单列）：

| 标签 | 槽位 | 含义 |
|---|---|---|
| `articles` | 0 | `articles[]` 下标；文本是 `【说话人】` 标题行和 `「台词」` 行，和 `r`（换行）/ `p`（等点击）/ `cm`（清文本框）交错 |
| `image` | 15 / 23 / 28 | 层（`base` = 背景，数字 = 立绘 / 叠加层）/ 页（`fore` 立刻显示，`back` 放后台等 `trans`）/ `images[]` 下标 |
| `image` | 16 / 29 | x / y 偏移（常见 0、±240、±250、±100；y 0 / -10） |
| `image` | 22 | **未证实**：0 / 100 / 150 / 200 / 255，像不透明度，忽略 |
| `trans` | 2 / 3 / 6 | 层 / 方式（只见过 `cross`）/ 毫秒：把该层 back 页的图换成前台；背景 = 交叉淡入 |
| `move` | 2 / 4 / 6 | 层 / 目标 `(x y 不透明度)` / 毫秒；只取终点不做补间，不透明度 0 = 去掉该层 |
| `animstart` | 0 / 2 / 3 / 5 / 8 / 9 | 动画 id / 层 / x / 循环 / 页 / 帧下标列表（空格分隔，`images[]` 下标） |
| `animstart` | 1 / 4 / 6 / 7 / 10 / 11 | **未证实**：1 恒为 15（像帧率），4 / 6 / 7 / 10 / 11 的含义不明，都不用 |
| `animstop` | 0 | 动画 id |
| `playse` / `stopse` / `fadese` / `seopt` | 见下 | playse：0 声道 · 1 循环 · 2 `sounds[]` 下标；stopse：0 声道；fadese：0 声道 · 1 毫秒 · 2 目标音量；seopt：0 声道 · 3 音量（忽略） |
| `playbgm` / `bgmopt` / `fadeoutbgm` | 见下 | playbgm：0 循环 · 1 恒为 0（**未证实**）——**没有曲子下标**，取 `sounds[]` 里路径带 `/bgm/` 的第一个，没有就取第 0 个（**未证实**）；bgmopt：1 音量（忽略）；fadeoutbgm：0 毫秒 |
| `wait` | 2 | 毫秒；`wt` / `wm` / `wf` / `wb` 是等待，忽略 |

- 表达（用现有指令）：`base` 层图 → `bg`；`trans cross` → 带 `fade` 的 `bg`（先 `back` 页放图，`trans` 时才提交）；数字层 → `stand`（每层一个 part，按层号叠放，part 带 `x` / `y`）；`base` 层多帧 `animstart` → `bg` + `frames`（和 Aku 的帧动画一样，速度在播放器「更多」里设）；循环的 `playse` → `bgse`（只有一路，后来的覆盖前面的）/ `stopse` 或淡到 0 的 `fadese` → `bgseStop`，不循环的 → `se`（路径带 `/voice/` 的 → `voice`）；`playbgm` → `bgm`，`fadeoutbgm` → `bgmStop`；`wait` → `wait`；`【名字】` → `speaker`（`cm` 清掉；一页里中途换说话人时，前面的文字先单独出一步），`「…」` 和地の文 → `text`（同一页的多行用 `\n` 连起来）。
- 表达不了的（`raw` 指令 + `stats.raw`）：数字层的多帧动画（只显示第一帧）、淡到非 0 音量的 `fadese`、非 `cross` 的 `trans`、`move` 到没有显示的层、`images[]` 下标越界的 `image`、没见过的标签（只计入 `stats.raw`）。`move` 的补间、`bgmopt` / `seopt` 的音量、`animstop` 对 `base` 层帧动画（不停，换背景才停）没做。
- `gal-layout`：`<根>/json` 当脚本根、`<根>/resource` 当资源根（扩展名 json）；没写 game.id 时要求 `json/` 里前 20 个脚本里有一个头 8KB 内出现 `"data":{…"code":{"images|…"`（同 `sniff`，认到一个就够，空文件不碍事）并且同级有 `resource/`。导入页预设「ぼくらの放課後戦争（bokusen）」。
- **适配器参数**（`adapterOptions['bokusen-json']`，全部可选，默认值 = 样本里的行为；完整结构和说明见 `adapters/bokusen-json.mjs` 头部）：
  - `root` `''` / `resourceDir` `'resource'`：游戏根、资源目录名。
  - `paths`：`{ images: ['{stem}/images/{i}{ext}'], sounds: ['{stem}/sounds/{i}{ext}'], anyExt: true }`——资源路径模板数组（`{stem}` 脚本名、`{i}` 下标、`{ext}` 候选扩展名、`{name}` 列表里的文件名），按顺序试，找到的第一个生效；`anyExt`：都没命中时忽略扩展名按序号再找。
  - `image` `{ ext: ['{entry}'], defaultExt: '.jpg' }` / `sound` `{ ext: ['.wav', '{entry}'], defaultExt: '' }`：候选扩展名（`'{entry}'` = 列表里写的扩展名）。
  - `slotMap`：`{ <标签>: { <字段>: 槽位号 | null } }`，改槽位号 / 置 null 禁用字段（默认见头部：image `layer 15 / page 23 / index 28 / x 16 / y 29`，trans `layer 2 / mode 3 / ms 6`，move `layer 2 / target 4`，animstart `id 0 / layer 2 / x 3 / page 8 / frames 9`，playse `buffer 0 / loop 1 / index 2`，fadese `buffer 0 / volume 2`，playbgm `index null`，fadeoutbgm `ms 0`，wait `ms 2` …）。
  - `bgm` `{ patterns: ['/bgm/'], index: 0 }`：`playbgm` 取第一个路径匹配任一正则的 sounds[]，都不匹配取 `index`（`'first'` = 0）。
  - `voice` `{ patterns: ['/voice/'], loopAsBgse: true }`：不循环的 `playse` 路径匹配 → `voice`，否则 `se`；`loopAsBgse` false = 循环的也当 `se`。
  - `stand` `{ layers: [], overlayLayers: [], bgLayers: ['base'], xScale: 1, yScale: 1, origin: {x: 0, y: 0}, moveMode: 'jump' }`：`layers` = 哪些数字层是立绘（空 = 除叠加层外全部），叠加层 / 非立绘层记 `raw`；`x / y` = 脚本值 × 缩放 + origin；`moveMode: 'tween'` 目前**不支持**（场景格式没有立绘补间指令，按 jump）。
  - `animation` `{ singleFrameAsStatic: true, multiFrameLayers: ['base'] }`：哪些层的多帧动画合成 `bg + frames`；单帧是否当静态图。帧率是播放器设置，场景没有 fps 字段。
  - 文件索引里的查找走 `createIndexResolver`，`config.resourceResolve`（`extensionFallbacks` / `rewrites` / `normalizeUnicode` / `caseInsensitive` / `preferDirs`）直接生效；不合格的正则 / 类型被丢掉、用默认值，不抛错。
- 自测：`node scripts/dev/fe-gal-bokusen-selftest.mjs`（不需要浏览器；造数据 `scripts/dev/make-bokusen-fixture.mjs <输出根目录>`，合成脚本含开场交叉淡入、立绘层 + move、多帧动画、playse → wav、缺资源、被截断的 JSON；1001 / 1003 是真实外壳 `error + data.user + data.code + server_time`，1002 是老的紧凑外壳；测试里另造空文件 / 空白 / 错误响应混在 `json/` 里）。

### Kamihime Player（TyranoScript .ks，`tyrano-ks`）
- **独立的 adapter `tyrano-ks`**（`adapters/tyrano-ks.mjs`），sniff：`*start` 开头 + Tyrano 标签（`[chara_new` / `[call target=*start storage="tyrano.ks"]` / `[position` …）。**目录**（`<根>` = `game/dmm`，记在 `config.adapterOptions['tyrano-ks'].root`）：`<根>/raw_scenario/<类别>/<目录>/<id>_script.ks` + 同目录 `<id>.json`（`{ is_r18, resource_directory, scenario_path, summary, title }`），资源 `<根>/assets/`。
- **写法**：`#<角色 key>` = 说话人（key → `[chara_new … jname=]` 的显示名，没声明的 key 原样当名字，单独的 `#` = 旁白）；非标签、非 `#` 的行是台词，行内 `[r]` 换行、`[l]` 等点击（结束一步）、`[cm]` 清文本框；`[l]` 之后文本框里累加到下一个 `[cm]` 之前的全部文字，没有 `[l]` 的残余文字在 `[cm]` / 结尾处也算一步。
- **立绘** = 每个表情一整张图：`[chara_new]` 的 `storage` 是基础图，`[chara_face name face storage]` 登记表情，`[chara_mod face=]` 换表情，`[chara_show]` / `[chara_hide]` 出场 / 退场 → `stand` 指令（部件带 `align`，和 legeclo 一样）。摆放是**猜的**：在场 1 个居中，2 个左 / 右，3 个以上 左 / 中 / 右（按出场顺序），脚本里的 `left=` / `top=` 不用（没有对照图，也不知道原舞台尺寸）。
- **资源查找**（相对资源根 `game/dmm/assets`）：带 hash 的（`<stem>-<sha1>.<ext>`）整名在平铺层找，找不到再按 stem 找；不带 hash 的图按 `stem + 扩展名` 找平铺层的 `<stem>-<sha1>.<ext>`；不带 hash 的语音 / 音效先查本剧情的 `assets/<resource_directory>/<文件名>`（resource_directory 来自同目录 json，**不带 `_script`**），再按文件名在所有 resource_directory 里找第一个。
  文件索引走 `contextDirs`（`assets` + `raw_scenario`）：真实规模是 1.1 万个平铺文件 + 5000 多个 resource_directory 子目录（约 10 万个文件），适配器的 `contextWalkLimit` 设为 80 万；3000 多个 json 靠 `contextSampleLimit`（新增的适配器属性，默认 3000、封顶 2 万，`context.mjs`）全部读到。合成数据上建一次索引约 1 秒、命中缓存约 0.13 秒。
- **缺文件不致命**：真实数据里不少文件磁盘上就没有（表情图 / 带 hash 的 png 都有缺）。表情缺 → 退回这个角色的基础立绘（`stats.fallbacks`）；背景 / BGM / 基础立绘缺 → `stats.unresolved`（渲染诊断里能看到）；表情 / 语音 / 音效 / 滤镜缺 → 只记 `stats.missing`，不提示、不出指令。
- **指令对应**：`[bg]` → `bg`（`black-<hash>.png` / `white-<hash>.png` 直接当纯色，`time` → 渐变秒数）；`[playbgm]` / `[stopbgm]` / `[fadeoutbgm]` → `bgm` / `bgmStop`；`[playse]`：`loop=true` → `bgse`（`[stopse]` 停它），否则在 resource_directory 里的 → `voice`、别的 → `se`；`[wait time=]` → `wait`；`[quake hmax|vmax]` → `shake`（幅度 1 像素 = 1/40）；
  连着的 `[anim name= top|left=]`（角色跳 / 抖）合成一个 `shake`（**整个画面抖**，没有单个立绘的动作指令）；`[image storage="sepia_filter-…" layer=4]` → 当前背景的 `over`（再发一条 `bg`，换背景时带着走），`[freeimage layer=4]` / `[layopt layer=4 visible=]` 去掉 / 隐藏它。
- **layer 3 与 Memorial**（真实脚本，400 个里 layer=3 出现在 `layopt` 653 / `anim` 652 / `chara_show` 327 / `freeimage` 327 / `chara_hide` 1 次）：layer 3 放角色——`[chara_show name= layer=3]` → `[chara_mod]` → `[anim layer=3 left="+=640" time=0]`（跳到右边屏外）→ `[layopt layer=3 visible=true]` → `[anim layer=3 left="-=640" time=600]`（0.6 秒滑入）→ … → `[freeimage layer=3]` + `[layopt layer=3 visible=false]`（移除）。默认：`chara_show layer=3` 照常是立绘；effect 层（`layers.effect`，默认 3）上的 `[anim layer=3]` / `[layopt layer=3]` 静默吃掉（`effects.animSlide: 'ignore'`，场景没有滑入指令，角色直接出现在落点）；`[freeimage layer=3]` 去掉 shown 在 layer 3 的角色（`layers.stand`）。**没有 layer 3 的对照图**，滑入方向 / 时长没有表达。Memorial 剧情（`1022_harem-memorial_script.ks`，400 个里 `mem_img` 40 / `mem_voice` 15 / `memorial` 10）见上面的 `memorial` 选项。
- **暂未渲染**（`raw` 指令 + `stats.raw`）：`[kanim]` / `[keyframe]` / `[frame]`、`[iscript]` 块、没见过的标签（`animSlide: 'raw'` 时还有 effect 层的 `[anim layer=]` / `layopt` / `freeimage`；`memorial.enabled: false` 时还有 `[mem_img]` / `[mem_voice]` / `[memorial]`）；流程标签（`[if]` / `[jump]` / `[glink]` …）也只记 raw、脚本按顺序一路播下去（样本里没有分支）。点右下角的提示看明细，要允许就用 `rawIgnore`。
- **列表**（`adapter.catalog`，每次从索引现读、按 ctx 缓存）：类别 → 目录 → 剧情，剧情标题取 json 的 `title`（没有 json 就用脚本名），`is_r18` 的卡片带 `R18` 角标；体检 `health`：没读到 assets / 没读到 json。
- **`gal-layout` 探测**：`dmm/raw_scenario`（多套几层目录自动带前缀）；没声明 `game.id` 时还要求有 `dmm/assets` 和至少一个 `.ks`。写：脚本根 `<…>/dmm/raw_scenario`、资源根 `<…>/dmm/assets`、扩展名 `ks`、`adapterOptions['tyrano-ks'].root`、脚本数。探测顺序在 artwhirl 之后、uviewer 之前。导入：`adapters: ['tyrano-ks']` + `config.game.id: 'kamihime'`，导入页预设「Kamihime Player」。
- **适配器参数**（`adapterOptions['tyrano-ks']`，全部可选，默认值 = 上面描述的行为；完整结构和说明见 `adapters/tyrano-ks.mjs` 头部）：
  - `root` `'game/dmm'`；`resourceDirKey` `{ from: 'json', field: 'resource_directory', segments: 3 }`：每个剧情的语音目录取自同目录 json 的哪个字段，剧情和 json 用路径最后几段对上。
  - `voice` `{ dirs: ['{rd}'], patterns: [], loopAsBgse: true }`：`dirs` 里的目录（`{rd}` = 本剧情的 resource_directory）中的 `playse` → `voice`，也是按文件名找语音时的优先目录；`patterns` 路径正则也算 voice；`loopAsBgse` false = 循环的不当 `bgse`。
  - `stand` `{ slots: { '1': [0.5], '2': [0.25, 0.75], '3+': [0.2, 0.5, 0.8] }, useScriptCoords: false }`：在场 n 个角色的水平位置（`'N'` 按位置取，`'N+'` = [第一个, 中间, 最后一个]；< 1/3 → left，> 2/3 → right，其余 center）；`useScriptCoords` 用 `[chara_show left= top=]` 的 x / y（没有对照图，默认关）。
  - `layers` `{ overlay: ['4'], effect: ['3'], stand: ['3'] }`（`stand`：放角色的层——`[chara_show layer=N]` 记下角色在哪层，缺省 0 层；`[freeimage layer=N]` 对 `stand` 里的层 = 去掉 shown 在这层的角色（`[]` = 不处理），别的层的立绘不动；`chara_show` 在任何层上都是立绘）、`effects` `{ quakeMap: { hmax: 'horizontal', vmax: 'vertical' }, shakeDivisor: 40, animHop: { top: 'vertical', left: 'horizontal' }, sepia: { matchImage: 'sepia' }, animSlide: 'ignore' }`：整屏滤镜层 / 效果层；`[quake]` 属性 → 抖动轴与幅度；`[anim name=]` 抖动；滤镜图匹配；`animSlide`：`'ignore'`（默认）= 静默吃掉效果层的 `[anim layer=]` / `layopt` / `freeimage`（场景里没有表达 0.6 秒滑入的指令），`'raw'` = 记 `raw`。没有新增场景指令。
  - `memorial` `{ enabled: true, imageFade: 0.5, imageStep: true, protagonist: '', placeholder: '{{主人公}}' }`：Memorial 剧情。`[mem_img for= storage= play_count=]` → `bg`（渐变 `imageFade` 秒；`storage` 走和 `[bg]` 一样的查找），连着的几张每张一步（`imageStep`；4 张 = 幻灯片，`false` = 都放进同一步）；`[mem_voice for= storage= text=]` → 一步：`voice`（和 `[playse]` 一样在本剧情的 resource_directory 里找）+ 台词（说话人空；`text` 里字面的 `\n`（反斜杠 n）→ 换行；`{{主人公}}` 默认原样，`protagonist` 非空时把 `placeholder`（字面串）换成它）；语音缺 → 只记 `stats.missing`，台词照出；`[memorial name=intro|main auto_next= random_voice=]` → 段落标记：没写完的文本框先成一步、说话人清空，不记 raw（`auto_next` / `random_voice` 播放器没有对应，忽略）；用到的剧情 `stats.memorial = { sections, images, voices }`。`enabled: false` = 三个标签都记 `raw`（以前的行为）。
  - `fallback` `{ faceToBase: true }`：表情缺失退回基础立绘（false = 这次不出图）。
  - `index` `{ hashPattern: '^(.+)-[0-9a-f]{40}(\\.[^.]+)?$', stemFallback: true }`：平铺层 `<stem>-<sha1>.<ext>` 的拆法 / 是否按去 hash 的 stem 再找；查找走 `createIndexResolver`，`config.resourceResolve`（含 `preferDirs`）生效，同名语音按 `preferDirs` 挑，没配时取路径排序第一个。
  - `text` `{ lineBreakTags: ['r'], clickWaitTags: ['l'], pageTags: ['p'], clearTags: ['cm'] }`：换行 / 等点击 / 翻页 / 清文本框的标签名。
  - 没认出的标签仍是 `raw`。
- **自测**：`scripts/dev/gal-adapter-options-d-selftest.mjs`（layer 3 / Memorial / legeclo 裸 voice，纯 node，Memorial 与 layer 3 剧情的合成数据见 `make-kamihime-fixture.mjs` 的 `buildKamihimeExtraFixture`）；`scripts/dev/fe-gal-kamihime-selftest.mjs`（适配器 / 索引 / gal-layout 不需要浏览器；有 `PLAYWRIGHT_PATH` 且 `web/node_modules` 装好时再起服务做导入、列表、资源接口、立绘像素）；合成数据 `scripts/dev/make-kamihime-fixture.mjs <目录>`，`gal-demo` 工作流里会生成并导入。
- **没验证的**：立绘摆放（上面）；`[quake time=]` 当总时长；layer 3 的真实画面（滑入被吃掉）；Memorial 的 `imageFade` / 一图一步的节奏（`auto_next` 的自动翻页播放器没有对应）；`[l]` 之后文字累加的规则是按 Tyrano 的 `[l]` / `[cm]` 语义推的，没有逐字对照原播放器。
### Grenze（GrenzeViewer，`grenze-xml`）
- **格式**：`TextAsset/easy_dialog-N.xml`（N ≥ 27，每个 1~10MB、最多约 5 万行），一行一句：`<easy_dialog-N id next_id name text hero_group_id pic_pos pic_face voice_pack voice sound1..3 bg_sound1..3 bgm background screen_effect pic_action effect effect_pos … />`。
  用正则逐行扫（不建 DOM），属性值里的 `&#xA;`（换行）`&amp;` 等转义还原；`《俺》` 这类心声记号当普通文字保留。`name="-"` 或没有 name = 旁白。sniff 认 `<easy_dialog-N … id="…">` 行。
- **场景 = next_id 链**：一个文件里没有任何行指向的行是起点，沿 `next_id` 走到底（没有 next_id、指向不存在的 id、绕回走过的行都在那里结束）；行在文件里交错、id 不连续都没关系。
  几条链汇合到同一行（几行的 `next_id` 相同）时，每个场景各自走到底，共用的后半段在每个场景里都有（没看到过选项属性，所以没有 `choice`）；没人指向的环也算一个场景（从文件里最靠前的行起）。
- **列表（catalog）**：一个文件装着几百个场景，所以列表由适配器给：首页 = 每个 `easy_dialog-N.xml` 一个目录（按数字排序），里面是它的场景（标题 = 起点行 id，副标题 = `句数 · 前三个说话人 · 首句`）。
  场景的脚本路径是 `TextAsset/easy_dialog-1.xml::<起点行 id>`：`::` 之后的部分由 `browse.mjs` 拆出来作为 `meta.scene` 交给适配器，磁盘上读的还是那个文件（这种路径不受 4MB 的脚本大小上限限制，只读 8KB 头嗅探；适配器要声明 `sceneInPath: true`）。
  文件在 `prepare` 里读一次（引擎给 `prepare` 传了 `mediaDir`），场景列表按「文件 mtime+size」缓存；打开一个场景要重新读 + 扫整个文件（8.5MB、5 万行约 0.3 秒）。
- **资源**（相对资源根 `assets/resources/patchres`）：全部按「文件名（无扩展名，小写）」查文件索引，不写死目录层级——`background` → `bg/**/<名>.webp|png|jpg`（实际 `bg/battlebg/<名>/<名>.webp`，名字带 `#数字` 的重复文件被引擎的索引跳过）、
  `bgm` → `bgm/<名小写>/<名>.m4a`、`sound1..3` / `bg_sound1..3` → `sound/<名>/<名>.m4a`、`voice_pack` + `voice` → `voice/<包小写>/<语音名>.m4a`（包里没有就按语音名在整个 `voice/` 里找，撞名的不乱猜）。
  索引的目录：`TextAsset`、`bg`、`bgm`、`sound`、`voice`、`merc/pic`（`voice` 十万级文件、`merc/pic` 近 3000 个目录），适配器把 `contextWalkLimit` 提到引擎封顶的 200 万，索引不会被默认的 40 万悄悄截断（真被截断了会记进 `stats.indexTruncated`）。找不到的名字记 `stats.unresolved`，不致命。
- **立绘（静态）**：`hero_group_id` → `merc/pic/<id>/body.webp`（没有再 `body.png`）= 一整张图，`pic_pos` 1/2/3 = 左 / 中 / 右（别的值按中间）→ `stand` 指令（单个部件，带 `align`；底边对齐、水平贴左 / 居中 / 贴右）。
  同目录里的 `N.webp` / `N.png`（72/96px）是头像图标，`<id>.webp`（2048²）是图集，**都不是表情叠层**，所以 `pic_face` 不用来合成；没有 body 的 hero（有一些）记 unresolved、清掉立绘。
  `stand` 部件多了 `fit: 1`（`gal-stand.js`）：整张图比画面（1080）还高时缩到画面高度（有 1426×1580 的），矮的不放大。
  **沿用规则（没有对照样本，按推测）**：没有 `hero_group_id` 的行（旁白 / 只放指令）沿用上一个立绘，直到换了 `hero_group_id` / `pic_pos`、或换背景（`background`）才清掉；一次只显示一个立绘（左右两个人轮流说话时只显示当前说话的）。Spine（`merc/ani`、`merc/full_ani`）不在这里，不发 `spine` 指令。
- **声音**：`bgm="non"` → `bgmStop`（正在放才发）；`sound` / `bg_sound` 的 `non` = 没有（不发）。`bg_sound1..3` 是不是循环的背景音没有对照样本，按一次性 `se` 放。
- **背景**：`bg_b` 没有对应的图时当黑底（推测，没有对照样本）。
- **特效属性（按名字映射成现有场景指令，其余仍是 `raw {cmd, args}`，计入 `stats.raw`，播放页提示「暂未渲染」）**：真实数据（44 个 xml）里这些属性的值**大多是日文名字**（有的文件用数字 id，属性相同）。映射表是选项（见下），默认值如下，所有秒数 / 强度都是**猜的**：
  - `screenEffects`：`速い画面揺れ`（9975）→ overall `shake`（0.15 / 0.4s）、`画面シェイク`（729）→ overall `shake`（0.25 / 0.6s）、`溶明_黒幕`（3061）→ `fade clear` 1s、`溶暗_黒幕`（2608）→ `fade black` 1s（放在这一行最前面：先黑再换背景）、`フラッシュ`（1068）→ `flash` ×1、`フラッシュ2回`（2183）→ `flash` ×2、`光エフェクト`（358）→ `wash`；数字 id `1`–`11`、`13`（出现最多 `8` 4715 / `4` 1699 / `3` 1499 / `5` 767 / `7` 649）含义未知 → `null` = raw。
  - `picActions`：`立ち絵全消え`（13452）→ `standOff`（在背景之后、立绘之前：同一行有新立绘就先清再出；没有立绘不发）、`溶明溶暗`（800）→ 淡到黑再淡回（两条 `fade`，各 0.4s）；`マスク`（327）/ `下から_全身`（75）/ `右側現れ消え`（29）/ `左側現れ消え`（27）/ 数字 id（`5` 9231 最多，`4` / `9` / `8` / `3` / `2` / `10` / `1`）→ raw（`stand` 指令没有进出场动画；立绘位置只能靠 `pic_pos`）。
  - `effects`（战斗技能特效：`ダメージエフェクト` 608 / `斬撃1·2·3` / `ハンマー` / `波動` / `エナジードレイン`，资源在 `patchres/skill/<id>atk|hit`，带 `_flash` 贴图；数字 id `17`（710）/ `20` / `22` / `18` / `21` …）：没有渲染器，全部 raw；表是以后填的地方。`effectPos`：`中` / `左` / `右` / `1` / `2` / `3` → `center` / `left` / `right`（数字按 `pic_pos` 的 1 左 2 中 3 右猜），映射出的指令里的 `{pos}` 换成它（raw 指令不变）。`picSize`（`拡大` 72 / `通常` / `2` / `立ち絵全消え`）：raw；写成 `{ zoom, fit }` 就覆盖立绘部件（一直生效到下一个 `pic_size`，换了会重发当前立绘；`fit` 默认 1 会把比画面高的立绘缩回画面高度，放大要同时 `fit: 0`）。
  - 映射 = `null` / `'raw'` / `'drop'` / 场景指令对象 / 指令数组；指令对象可带 `at`（`'start'` 这一行最前面 / `'stand'` 背景之后立绘之前 / `'end'` 默认：立绘之后，不进场景）；`standOff` 和立绘状态同步。`stats.raw` 按「属性:值」分开记（`screen_effect:8`、`pic_action:マスク`、`effect:斬撃1`），诊断里能看到有哪些不同的值；映射成功的计入 `stats.mapped`。`pic_action_val` 等没有表的属性仍是 raw（`pic_action_val:5`）。
- **背景人声**（`back_voice`）：值 = `<名>#<音量>`（例 `ade9_0005#0.5`，`back_voice_pack="101072_BK"` 是包），→ `bgvoice { slot: 'back', src, volume }`（循环；资源 `voice/<包小写>/<名>.m4a`，`paths.backVoice`），名字变了才重发；`non`（161 次）→ `bgvoiceOff`（正在放才发）。没有这个属性的行**沿用**（和 bgm 一样；`non` 是显式写的说明停不靠缺省，`backVoice.onMissing: 'stop'` 可改成缺了就停）。是循环还是一次性没有对照样本，按循环；包没写时用 `voice_pack` 兜底。`back_voice` 不再记 raw。
- **gal-layout**：脚本根 `<游戏根>/TextAsset`、资源根 `<游戏根>/assets/resources/patchres`、扩展名 `xml`、适配器参数 `root`（游戏根多一层目录也找得到）；没写 game.id 时要求 `TextAsset` 里有 `easy_dialog-N.xml` 且同级有 `assets/` 和 patchres。探测顺序在 artwhirl 之后、UViewer 之前。导入页预设「Grenze（GrenzeViewer）」。
- **自测**：`node scripts/dev/make-grenze-fixture.mjs <目录> [大文件行数]` 造合成数据；`PLAYWRIGHT_PATH=<@playwright/test> node scripts/dev/fe-gal-grenze-selftest.mjs`（适配器单测 + 导入 / 列表 / 播放 / 立绘像素，含 5 万行的大文件）。

- **适配器选项（`adapterOptions['grenze-xml']`，完整 schema 和默认值见 `adapters/grenze-xml.mjs` 的 `DEFAULT_OPTIONS`；对象逐层合并、数组 / 标量整个替换；不写 = 内置默认 = 以前的行为）**：
  `root` / `textDir` / `resourceDir` / `resourceDirs`（进索引的子目录）/ `index.ext`；`exts`（`{ext}` 的扩展名优先级）；`paths.{bg,bgm,sound,voice,backVoice,stand}`（候选路径模板数组，占位符 `{name}` `{lower}` `{pack}` `{voice}` `{hero}` `{ext}` `{file}`，`**/` = 任意层目录按文件名找；默认第一条是原来的约定路径、第二条是「按文件名在目录里找」的后备）；
  `duplicates`（`**/` 模板里同名文件怎么办：`skip` / `first` / `preferDirs`，默认语音 `skip`、其余 `first`）；`standFiles` / `standPos` / `standFit` / `standKeep`（`untilNewHero` | `perRow`）；`none`（表示「没有 / 停」的值，默认 `['non']`）/ `bgBlack`（默认 `['bg_b']`）/ `bgSound`（`{ mode: 'se' | 'bgse', attrs }`）/ `soundAttrs`；
  `rawAttrs`（要处理的特效类属性，`a+b` = 同一条带两个值；默认不含 `back_voice`）/ `attrTables`（属性 → 映射表名）/ `screenEffects` / `picActions` / `effects` / `effectPos` / `picSize`（映射表，见上；整张表逐项覆盖 / 追加）/ `backVoice`（`{ attr, packAttr, sep, slot, volume, onMissing }`）；`scene { split: 'chains', forkPolicy: 'merge' | 'first' }`。查文件走 `createIndexResolver`（扩展名后备 / 改写 / unicode / `preferDirs` / 大小写来自 `config.resourceResolve`）。测试：`node scripts/dev/gal-adapter-options-b-selftest.mjs`（每个选项：默认不变 + 覆盖后改变 + 端到端）；特效映射 / back_voice / 魔法学园的换场景清立绘、others 表、语音、BGM 端到端：`node scripts/dev/gal-adapter-fx-selftest.mjs`（纯 node）。

### Twinkle Star Knights X（Utage 工作簿，`utage-book`）
- **独立的 adapter `utage-book`**（`adapters/utage-book.mjs`）：认 Unity 导出的 Utage 工作簿 `*.book.json`（顶层 `importGridList`，每个 grid = 一张剧情表 `{ name, headerRow, rows: [{ rowIndex, strings[], isEmpty, isCommentOut }] }`）。sniff 要求头 8KB 里有 `importGridList` 和表头行的 `Command` / `Arg1`，所以同目录的 `Master.chapter.json`（`settingList`）、`NAME.txt` 都不会被认走。
  列按表头行的列名找（没有就按 `Command Arg1…Arg6 Skin SpineAnim SpineSubAnim AnimCompType AnimSpd WaitType Text PageCtrl Voice WindowType` 的顺序），所以表头重复出现、列错位都不影响；注释行 / 空行 / `//` 开头的行跳过；`WaitType` 的手滑（`NoWiat` / `NoWite` / `NoWati`）和 `WindowType` 里的表格公式（`IF(COUNTA(…))`）一律不看。
- **一个文件 = 一个场景**：脚本节点是文件路径（`s:<路径>`），播放页里没法再指到某个 grid，所以一个 book.json 的所有 grid 按顺序接成一个场景；每个 grid 开头清掉立绘 / 静态画面 / 背景人声 / 背景音效（Utage 里它们是各自独立启动的剧情），标签（`*xxx`）只在本 grid 里查。
  列表（`catalog`）因此是「剧情文件夹（`Adventure/` 下的 MainScenario / CharaScenario / StoryEventScenario …，中文名是猜的，副标题里同时写着文件夹名）→ 剧情文件」+「全部剧情」；剧情没有标题表，卡片标题就是文件名（不带 `.book`）。
- **Master.chapter.json**（`contextFiles`）：`settingList[]` 里名字以 `:Character` / `:Texture` / `:Sound` 结尾的表（`:Layer` / `:Param` / `:Particle` 不用）。有的表第 0 列是空的（Character / Texture / Sound），有的不是（Layer / Param），所以列名一律按各表自己的表头行找。
  Character：`CharacterName` → `NameText`（显示名）+ `FileName`（`Characters/ch_1001001/ch_1001001_m0_SkeletonData.asset` 去掉 `_SkeletonData.asset` = 真实文件的基名，`.skel.bytes` / `.atlas.txt` / `.png`）；Texture：Bg 标签 → `Adventure/BackGrounds/<名>.png`；Sound：`Bgm`（`IntroFileName` + `FileName`）/ `Se` 标签 → `Sound/…ogg`。文件索引（`contextDirs`）= `Adventure` / `Characters` / `Stills` / `Sound`，文件上限调到 80 万（语音很多）。
- **行 → 指令**：
  - 台词（Command 空 + Text）：Arg1 = 角色名；说话人显示名取 Master 的 `NameText`，没有就取角色名里**最后一个 `-` 之前**的部分（`名字-制服` → `名字`）；没有 Arg1 = 旁白（说话人清空）。台词原样保留（`“…”` 是说话、`‘…’` 是心里话），`<ruby=读音>字</ruby>` / `<color=…>` / `<b>` / `<i>` / `<br>` 变成注音 / 样式片段，其余标记去掉。`Voice` 按文件名在 `Sound/Voice/**`、`Sound/BgVoice/*` 的索引里找（不去推角色目录）。
  - 立绘行（Command 空 + 没有 Text + Arg3）：`spine` 指令，`slot` = Arg3（`Chara1|2|3`），`kind: 'chara'`，`x = 0.5 + Arg4 / 屏宽`（Arg4 是像素偏移，右为正；屏宽默认 1280，`adapterOptions['utage-book'].screenWidth` 可改），`fade` = Arg6，`anim` = SpineAnim，`skin` = Skin（`face1…`）、`sub` = SpineSubAnim。同一个角色换槽位先 `spineOff` 旧槽；说话的角色已经在场（没写 Arg3）只在表情 / 动画变了时更新。
  - `Bg` / `BgOff` / `BgEvent`（Stills 的 Spine，`kind: 'still'`，动画名 `cut_N`，`_loop` 结尾循环）/ `BgEventOff` / `Bgm`（见下）/ `StopBgm` / `Se` / `BgSe`（循环）/ `StopBgSe` / `BgVoice`（循环）/ `StopBgVoice` / `Wait` / `FadeOut`（变黑）/ `FadeIn` / `CharacterOff` / `HideMessageWindow` / `ShowMessageWindow` 都有对应的规范指令。
  - `Tween`（Utage 的 iTween）：`PunchPosition` / `ShakePosition` / 带 `pingPong` 的 `MoveBy` 是来回的动作 → 立绘动作（y < 0 = 下沉 3，y > 0 = 跳 1，x = 左右抖 2；时长、次数用播放器固定的）；`MoveTo x=…` / 不带 pingPong 的 `MoveBy x=…` 改槽位的横向位置；`ColorTo` / `ScaleTo` / `RotateTo` / y 方向的搬家没有对应的字段，记 raw。`Shake`：目标 `Graphics` = 整屏 `shake`（x、y 都有 = overall，强度 = 像素 / 40），角色 = 立绘动作。`ZoomCamera`：模式 1 = 回原位，其它模式 + Arg4 = 缩放百分比 → `camera`（z = (倍数 − 1) / 1.3 × 1000），Arg6 = 秒。
  - 记 raw（`stats.raw`，渲染诊断里能看到，可用 `rawIgnore` 允许）：`Sprite` / `SpriteOff`（特效图、表情气泡）、`Param`、`ChangeSoundVolume`、`ImageEffectOff`、`StopSe`、不认识的命令；`WaitCustom` / `WaitInput` 不处理（记在 `stats.ignored`）。不会崩。
- **分支**（Selection / 标签 / Jump / EndScenario）：`Selection` 的 Arg1 是跳转标签（`*S-<剧情>-<序号>`），Text 是选项文字。标签前缀相同（去掉末尾 `-数字`）的 Selection 算一组（没有这种后缀的，连续的 Selection 算一组）→ 在这一组**第一个** Selection 的位置弹一次 `choice`（序号 = 组里出现的顺序，记进 `sel<n>`）。
  每个选项的分支 = 从它的标签行到下一个 Selection / 同组标签 / 别的标签 / `Jump` / `EndScenario`，分支里每条指令带 `when`，结束后汇合；每个分支从弹选项那一刻的立绘状态重新开始。两种写法都认：交错（`Selection` → 标签 → 分支内容，样本里就是这样）和相邻（一串 `Selection` 之后才是各个标签）。
  `Jump`（没有 Arg2）向后跳 = 中间的行不会走到、到目标标签恢复；跳回前面的标签（循环）没法表示，当作这一段结束；带 Arg2（flag）的 `Jump` 没有运行时变量，记 raw 并当作没跳。`EndScenario` = 到下一个标签前的行不会走到。最后一个分支一直到 grid 末尾都没有结束标记时**不加条件**（宁可多放一段，也别把后面的剧情藏掉），在 `stats.notes` 里说明。
- **没有真机对照 / 没验证的**（样本里只有列含义和命令直方图，没有完整的行序列）：
  1. `<Off>`（Arg2）：按「只显示名字和台词、不（重新）摆立绘、不动已有的立绘」处理；Utage 里它可能还有「把这个角色的立绘收掉」的意思。
  2. 说话人显示名：`NameText`，没有就取最后一个 `-` 之前；`<Character=名字>` 当作「说话人显示成这个名字」（立绘仍按 Arg1）。
  3. BGM 的 intro / loop：播放器的 `bgm` 指令不能接续，只放 loop 文件（只有 intro 时放 intro），intro 记在指令的 `intro` 字段里（播放器不认）。
  4. 立绘位置：Arg4 的参照屏宽（默认 1280）、y 方向（Master 的 `Y` / `Scale` 列没用）都是猜的；`Skin`（表情 face1…）和 `SpineSubAnim` 带在 `spine` 指令的 `skin` / `sub` 字段里，**播放器暂时不认**（还没有「按名字换 Spine 皮肤」的渲染，不知道 face 是皮肤还是附件）。
  5. 分支的整套结构（交错写法下选项之间怎么汇合、最后一个分支怎么结束）是照标签命名和样本里的顺序推的；`Tween` → 立绘动作的对应（尤其 y 方向）、`ZoomCamera` 的参数含义（模式 1 / 2 + Arg4 百分比）、`BgEvent` 的 `AnimSpd`（0 / 1，当 1 倍速处理）、`Sprite` 的 `EffectF` / `BE_*`（转场遮罩？）都没有对照。
  6. 骨架是 Spine 4.0.37 的二进制（`.skel.bytes`），播放器用 4.0 运行时；合成素材只能造 JSON 骨架，二进制没有真实样本测过。`*.book.json` 超过 4MB 会被浏览层的 `MAX_SCRIPT_BYTES` 拒绝（真实最大的文件多大没统计）。
- **`gal-layout` 探测**（`game.id: tsk`）：往下找（深度 ≤ 6）「有 `Adventure/Master.chapter.json`，同级有 `Characters` / `Stills` / `Sound`」的目录（= 数据根 `…_Data/StreamingAssets/<游戏名>`；媒体目录可以是游戏根、`_Data`、`StreamingAssets` 或数据根本身），写：脚本根 `<数据根>/Adventure`、资源根 `<数据根>`、扩展名 `json`（只认 `*.book.json` 靠适配器的嗅探，不靠扩展名）、隐藏目录 `BackGrounds` / `Effects` / `Spine` / `Textures`、适配器参数 `root`、封面 = `Adventure/BackGrounds` 里第一张图、脚本数、默认节点图（每个剧情文件夹一个 `c/<文件夹>` 节点 + `all`）。探测顺序在 artwhirl 之后、uviewer 之前。
  导入页预设「Twinkle Star Knights X（Utage）」，或自己写：`adapters: ['utage-book']` + `config.game.id: 'tsk'` + 勾元数据脚本 `gal-layout`。
- 自测：`scripts/dev/gal-selftest.mjs` 里的 TSK 一节（适配器 / 分支 / gal-layout / 浏览节点）；浏览器 `PLAYWRIGHT_PATH=<@playwright/test> node scripts/dev/fe-gal-tsk-selftest.mjs`（真实 WebGL + Spine 4.0 运行时，需要先 `sh scripts/fetch-spine-runtime.sh`）；合成数据 `node scripts/dev/make-tsk-fixture.mjs <目录>`（`gal-demo` 工作流也会导入它）。

- **角色剧情按角色分组（`catalog.groups`）**：`Adventure/CharaScenario/` 下的剧情文件（`CharaScenario<7 位>.book.json`，前 4 位 = 角色 id）原来平铺在一个桶里，现在目录里这个文件夹的子节点是「角色」：组名 = Master `Character` 表里 `FileName` 匹配 `ch_<4 位 id>…` 的第一行的 `NameText`（NameText 空 = 用 id；样本里被遮罩的 `<N字>` 原样当组名），组按 id 排、组内按剧情号排。Master 里没有这个角色的（真实数据：`9010` / `9019` / `9020` / `9029` / `9030` / `9040` 的 137 个 9 开头剧情）和文件名不是 `CharaScenario` + 7 位的（目录树里还有 6 位的 `CharaScenario907011` 之类）统一进一个「特别 / 其他」组。节点 id 稳定：剧情 `c/CharaScenario/<剧情名>` 不变，组 = `c/CharaScenario/@<角色 id>`（其他 = `c/CharaScenario/@other`），文件夹节点 `c/CharaScenario` 不变（默认节点图引用的就是它）。规则是数组、可配（`folder` 匹配文件夹名、`idRe` 第 1 组 = 角色 id、`nameFrom: 'masterCharacter' | 'id'`、`charFile` = 匹配 Master FileName 的正则模板（`{id}`）、`fallback` = 兜底组名，写 `''` = 不设兜底组，直接平铺）；`groups: []` = 回到平铺。9xxx 是否属于「活动剧情」：样本里只有文件名（没有名字 / 内容），没有依据，所以只做成可配置的兜底组，没有猜。
- **只有角色名的行 / Tween 的槽名目标（真实数据，round 9）**：Tween / Shake 的 Arg1 可以是站位槽名（`Chara1`），指现在站在这个槽里的角色（`tween.targetSlots`，默认开）；`CharacterOff` 之后、Selection 标签之后常有一行只有 Arg1 = 角色名（没有 Arg3、不是 `<Off>`），后面的 Tween 就指着这个名字——默认（`nameOnlyRow: 'show'`）把不在场的角色摆回来（槽 = 上次用的槽，没有就取第一个空槽；横向位置 = 上次的，没有就居中）；`'faceOnly'` = 以前的行为。`<Off>` 的处理没变。整个剧情的语音都找不到（9xxxxxx 的角色剧情在磁盘上没有语音目录）时，`stats.unresolved` 只记一条「该剧情没有语音目录」，不再逐条列。
- **适配器选项（`adapterOptions['utage-book']`，完整 schema 和默认值见 `adapters/utage-book.mjs` 头部注释和 `DEFAULT_OPTIONS`；对象逐层合并、数组 / 标量整个替换；不写 = 内置默认 = 以前的行为）**：
  `root` / `screenWidth` / `standX { slotBase, argIndex }` / `slots`（Utage 站位槽 → spine slot）/ `slotPrefix`；`off { mode: 'speakerOnly' | 'hide', arg }`；`speaker { source: ['NameText','key'|'raw'], splitOn, pick: 'beforeLast' | 'first' | 'last', characterArg }`；`bgm { play: 'loop' | 'intro' | 'intro+loop' }`；
  `tween { kinds: { 种类: 'action' | 'moveBy' | 'moveTo' | 'raw' | { returns, else } }, actions: { x, up, down }, returnWhen, targetSlots }`；`nameOnlyRow: 'show' | 'faceOnly'`；`selection { groupSuffix, adjacentGroups }`；`catalog { groups: [{ folder, idRe, nameFrom, charFile, fallback }] }`；`folderLabels [[正则, 名]]`；`index { dirs, master, ext, books }`；
  `paths { characters, stills, bg, voice, bgvoice, se, bgse, bgm, bgmIntro, bgmFallback, skeletonSuffixStrip, charIdStrip }`（候选路径模板数组，占位符 `{name}` `{file:png}` `{intro:ogg}` `{dir}` `{base}` `{charId}` `{id}`，`**/` = 任意层目录按文件名找，stills 的 `*` = 骨架基名通配）。
  查文件走 `createIndexResolver`（经 `adapters/path-templates.mjs`：扩展名后备 / 改写 / unicode / `preferDirs` / 大小写来自 `config.resourceResolve`，在 `parse` 时按 `meta.config` 查，所以改配置不用重建上下文）。测试：`node scripts/dev/gal-adapter-options-selftest.mjs`。

### Kamihime 的胶片剧情（`<id>_harem-character_script.json`）

开场 `.ks`（`2607`）的下一个编号（`2608`）是真正的 H 场景，格式是 JSON 数组：`[{ fps, auto, film, talk: [{ chara, words, voice? }], bgm?, repeat?, stay?, transition? }]`（gal-samples13 / 14：321 段，`fps` 1 / 8 / 16 / 24，`film` 在 `resource_directory` 目录里）。`film` 是一张**竖排胶片**（一帧宽 : 高 = 1 : 1.40625，样本里 640×900；640×14400 = 16 帧），`fps` ≤ 1 = 静图。

- `tyrano-ks` 的 `sniff` / `prepare` / `catalog` 认 `_script.json`（目录里和 `.ks` 并列；标题取同名元数据 json 的 `title`，没有就用脚本名），gal-layout 的 kamihime 条目 `scriptExtensions` 要带 `json`。
- 每句台词 = 一步；一段的第一步带 `bgm` / `bg { src, film: { ratio, fps, loop } }` / 过渡。`auto: true` 且没有台词的段不单独成步：指令并进下一步的开头，`wait` = 不循环时 `autoFrames / fps` + `stay`（帧数要看图高，适配器读不到图，`autoFrames` 默认 16，样本里都是 16 帧）。
- 选项 `film { enabled, frameRatio, autoFrames, transitions }`：`transitions` 把段里的 `transition` 名字换成一条指令（`wash` / `fade` / `flash`），默认 `whiteout2s` = 白屏 2 秒渐退（**含义是猜的**，没有原版播放器核对），没列出的名字记 raw。
- **方向**（作者的 `game/dmm/2_build_rpy.py` 核对过）：胶片是**逆时针转了 90° 存的**——`Rotozoom(文件, 90)` 之后一帧是 900×640 的横版、`Filmstrip((900,640),(16,1),1/fps)` 从左往右 16 帧。所以 `film.rotate = 90`（默认），播放器把竖条转回来、帧 0 在最左；`rotate: 0` = 不转（竖版帧）。同一个脚本里 `auto` / `stay` / `repeat` / `transition` 原作者的转换器根本不处理（空台词变成「点击继续」一行），这些是我们自己的近似。
- 播放器：`bg.film` 在舞台里放一个按舞台高度铺的 `.gal-film`（里面一条 `.gal-film-strip`），图加载完按 图高 / (图宽 × ratio) 算帧数，按 `fps` 翻帧；`loop: false` 播到最后一帧停住。


### Otogi Frontier R（离线网页版，`otogi-json`）
用户本地的离线网页播放器（`启动离线版.html` + `000.js`），剧情数据是**没有扩展名**的 JSON。播放语义照游戏自带的 `000.js` / `spine-player.html` 读出来，位置 / 摆放里没对照的部分标「猜」。
- **没有扩展名**：`config.scriptExtensions` 写 `['']`（空串 = 没有扩展名，引擎层通用支持：`config.mjs` 放行空串，`browse.mjs` 的 `extOf` 本来就返回 `''`；`.rpyc` 那种「只有编译产物」的检查只对有扩展名的文件生效）。真正的格式判断靠适配器的嗅探，不靠扩展名。
  `['']` 时目录浏览会列出该目录里所有无扩展名的文件，被嗅探挡掉的进「未认出的脚本」诊断（`typeadv/MScenes/notes` 这种）。
- **sniff / `explainSniff(text, options)`**：开头 8KB 里 `{"Id":N,"Title":…,"MSceneDetails":[`（普通）/ `{"Id":N,"Description":…,"MAdultDetails":[`（成人），容忍 BOM / 缩进 / 换行；顶层不是剧情对象的 JSON（数字、字符串、没有行数组头的对象、`[1,2]`）不认。
  `MScenes_TW` 里有的文件顶层是数组（`[ {场景}, {场景} ]`）：开头是 `[` + 剧情对象的也认；`parse` 默认只播第一个场景（原页面非「主线」模式的做法），`arrayScenes: 'all'` 依次全播。`explainSniff` 返回 `{ ok, kind: 'normal' | 'adult' | '', array, reason }`。
- **普通剧情**（`{Id, Title, MSceneDetails: [20 个键的行]}`，一行 = 一步）：`BackgroundImage` → `bg`（`typeadv/bg/adventure/<名>.png`，磁盘上也可能平铺在 `typeadv/bg/`，两个候选都试）；`BGM` → `bgm`（`bgm/<名>.m4a`，保持到换）；`SE` / `VoiceFileName` → `se` / `voice`
  （`typeadv/voice/adventure/voice_adventure_<MSceneId>/<名>.m4a`）；`Effect` Flash / Damage → `wash` 白 / 红（1.04 秒，= 原页面 26 步 × 40ms 从实色淡出）；`Phrase`（`%user_name` → `protagonist`，默认 `人間`；`<br>` → 换行）→ `speaker` + `text`：Position 1 = 旁白（说话人空）、2 / 3 = `Name` 说话。
  `Phrase` 为空的行（只换背景 / 立绘 / 声音）并进下一句。`SpeechBalloon` / `FrameImage` / `HintImageName` / `PhraseFontSize` / `IsPhraseCenter` 是界面皮肤，不渲染（`text.sizeMap` 可把 `PhraseFontSize` 映射成 `style.size`）。`MRichSceneDetails`（原页面的另一种剧情，没有样本）→ `raw`。
- **立绘**：`MMonsterId` 非空且 Position 2 / 3 → `stand` 指令：`typeadv/CharaStand/Adventure/<MMonsterId>/body.png`（底）+ 表情叠层（`EmotionId`：1 idle、2 sad、3 surprise、4 angry、5 shy、6 joy、7 idle、8 violent），**先 `<表情>_c.png` 再 `<表情>.png`**（原页面的 CSS 写的是 `url(emo.png), url(emo_c.png)`，前一层在上）；
  Position 2 = 左（`align: left`）、3 = 右；两边都在时说话的一边最后画；同一个角色已经在另一边 → 另一边收掉；`IsBackgroundOnly` → 两边都收掉；EmotionId 为空 / 不认识 = 沿用这个位置同一角色的上一个表情。图缺了不发该部件（不会请求 404），记 `stats.missing`。
  **猜**：Position 2 / 3 → 左 / 右（`000.css` 不在手上）；表情叠层和 `body` 同尺寸（部件都带 `align`，按整张图左下角对齐）。
- **成人剧情**（`{Id, Description, MAdultDetails: [{Order, Name, Serif, Motion, Voice, StillPath, BGM, CharaAnimation, SE, Effect}]}`，`json/<Id>` 日文、`jsoncn/<Id>` 中文，一行 = 一步）：画面 = Spine 静态画面 `chara/still/<Id>/<Id>.json` + `.atlas.txt`（Spine 3.6 JSON）→ `spine`（kind `still`，slot `still1`，`order 1`）；
  `CharaAnimation` 1 / 2 / 3 / 4 → `animation1`（循环）/ `animation2`（循环）/ `animation3`（播一次，速度 0.5，同时白闪 `flash` 3 秒，近似原页面的 `eftesst(3,'f')`）/ `animation4`（循环），null = 不变；`Motion` → `speed`（> 1 乘 0.75，和原页面的 `SpinePlay_2` 一样；0 → `motion.zero` 0.01，因为 `spine` 指令不认 0；`Motion` 和上一个值一样就不动，`CharaAnimation` 3 的行不看 `Motion`）；
  `Effect "2"` → `wash` 黑 0.52 秒（原页面 `eftesst(0.5,'black','in')`）；`Effect "1"` 原页面没处理（认得，没有指令）；`BGM` → `bgm`；`Voice` → `voice`（`othersounds/still/<Id>/<Voice>.m4a`）；`Name` / `Serif` → `speaker` / `text`（`Serif` null = 不动文字，`""` = 清空）；`SE` 非空原页面不处理 → `raw`；`StillPath` 原页面不用，忽略（`stats.ignored`）。
  `list.json` 的 `data[<Id>]["1"] = {X, Y, Z}`（原页面传给 `SpinePlay_0(Id, x, y, z)`）→ `spine` 指令的 `x` / `y` / `scale`；**静态画面层（`gal-spine.js` 的 kind `still`）目前不应用 x / y / scale**（只有 `actor` 用），所以这三个值现在只是随指令带着，没有画面效果。
  `animation3` 播完接 `animation4` 循环在 `spine` 指令里没有对应（没有「接续」）：现在 `animation3` 播完停在最后一帧。少数骨架的 `skeleton.spine` 是 `"0.0.0"`（原页面当成 3.8 的 `skeleton_list` 多骨架，用另一个播放器）：`gal-spine.js` 没有 3.6 回退，这种骨架会在渲染诊断里报「Spine 版本不支持」，台词照常。
- **语音大多不在本地**（脚本里引用 33340 个语音名，用户那份只有 85 个）：找不到的语音 / SE 不发指令（不会请求 404、不触发「缺少资源」），计入 `stats.missing.voice` / `stats.missing.se` 和 `stats.voices { total, found, missing }`；背景 / BGM / 骨架找不到记 `stats.unresolved`（渲染诊断里报）。
- **语言**：`lang`（`jp` 默认 / `cn` / `tw`）按 `langs` 表选目录：`cn` / `tw` → 普通剧情 `typeadv/MScenes_TW`、成人剧情 `jsoncn`，表里没有的文件退回日文。选择发生在列表（catalog）里：每个节点的脚本路径就是选好的那个文件（打开脚本只认路径；直接打开日文路径永远是日文）。`cn` / `tw` 的划分是猜的（`jsoncn` 是简体还是繁体没有样本）。
- **列表（catalog，节点 id 稳定）**：`main` 主线（`main/<章 id>` 每章一个目录，章名 = `list.json` worldmap 里同 `Id` 的名字，没有就用章 id；场景 = `Episode/Main/<章 id>` 里 `MStoryId` 对应的文件，标题 = 数组里的 `Title`，副标题 = `RequireCondition`）、
  `chars` 角色（`c/<文件名 或 RootMonsterId>`：`VieableEpisodeList/*` **一个文件 = 一个角色的全部形态**（里面的 `MMonsterId` 是连续的变体，如 13001 里是 13002~13005；以前按 `MMonsterId` 分组，一个角色被拆成 3~4 张卡）；对象写法 `{ RootMonsterId, RootSpiritId, Episodes }` 的文件，根 id 相同的合成一组（`21291` / `21301` → `21271`）；gal-samples12 的 1418 个文件 → 1404 张卡。名字 = 组 id 或组里 `MMonsterId` 在 `MasterData/MMonsters.json` 的 `n`、没有就取 `list.json` `chara[id 或 floor(id/10)].name[0]`；有 `icon/chara/icon/png/<id>.png` 就当缩略图；子项 = 普通剧情 `MSceneId` + 成人剧情 `MAdultId`（角标 R18），标题 = 条目的 `Title`）、
  `all` 全部普通剧情（`typeadv/MScenes` 里每个 id 文件，标题 = 文件开头的 `Title`）、`adult` 全部成人剧情（`json/` 里每个，标题 = VieableEpisodeList 的 `Title`，没有就是 id，角标 R18）。指到不存在文件的条目不列；文件名要匹配 `idPattern`（默认 `^\d+$`）才算剧情。
  标题靠读剧情文件开头（`contextSampleLimit` 20000：3395 个普通剧情 + 1418 个 `VieableEpisodeList`；`VieableEpisodeList` 超过 24KB 被截断时容忍，取前面完整的条目）。`MasterData/MMonsters.json`（6887 项）和 `list.json` 由 `contextFiles` 读一次。
- **文件索引**：`typeadv`（含 10 万个语音、立绘、背景、两套 MScenes）、`chara/still`、`othersounds`、`bgm`、`json`、`jsoncn`、`VieableEpisodeList`、`Episode/Main`、`icon/chara/icon/png`（9 个目录，引擎上限 10 个）；`contextWalkLimit` 80 万，gal-layout 写 `limits { walkFiles: 800000, sampleFiles: 20000 }`。
- **gal-layout**：脚本根 = 游戏目录本身（`dir: '.'`，catalog 的脚本路径相对它；脚本根不同的话 catalog 只认第一个脚本根，所以普通 / 成人剧情共用一个根）、资源根同、`scriptExtensions ['']`、适配器参数 `root`（多一层目录也找得到）、封面 `typeadv/bg/adventure` 或平铺 `typeadv/bg` 的第一张 `bg_adventure_*.png`（再退 `title/*.png`）；
  没写 game.id 时要求 `list.json` + `typeadv/MScenes` + `json`，同级有 `typeadv/CharaStand` 和 `VieableEpisodeList`，且 `MScenes` 里有 `MSceneDetails` 开头的文件；探测顺序在 tsk 之后、UViewer 之前。默认节点图 `main` / `chars` / `all` / `adult`。导入页预设「Otogi Frontier R」。
- **适配器选项（`adapterOptions['otogi-json']`，完整 schema 和默认值见 `adapters/otogi-json.mjs` 的 `DEFAULT_OPTIONS`，gal-layout 的 `ADAPTER_RULES['otogi-json']` 抄一份；对象逐层合并，数组 / 标量整个替换；`langs` / `positions` / `emotions` / `anim` / `effects` 逐项覆盖 / 追加）**：
  `root`、`lang` / `langs`、`protagonist`、`idPattern`、`data { list, monsters, episodes, main }`、`index { dirs, ext }`、`paths { bg, bgm, voice, se, adultVoice, stand, skel, atlas, icon }`（占位符 `{name}` `{scene}` `{monster}` `{ext}`）、`exts { image, audio }`、
  `positions`（`1: narration` / `2: left` / `3: right`）、`emotions`（1~8）、`stand { body, layers, fit, duplicate, dim }`、`anim`（CharaAnimation → `{ anim, loop, speed, effect }`）、`motion { fastAbove, fastFactor, zero }`、`effects`（Effect 的值 → 要发的指令数组，op 只能是 `wash` / `flash` / `fade` / `shake`；`[]` = 认得没有画面）、`text { sizeMap, breakPattern }`、`arrayScenes`、`sniff { bytes, normal, adult }`。
- **自测**：`node scripts/dev/make-otogi-fixture.mjs <目录>` 造合成数据（无扩展名剧情、TW 数组、Spine 3.6 JSON 静态画面…）；`node scripts/dev/gal-otogi-selftest.mjs`（纯 node：sniff / 参数 / 普通 + 成人剧情的指令 / 列表 / 语言回退 / 引擎无扩展名 / gal-layout）；`PLAYWRIGHT_PATH=<@playwright/test> node scripts/dev/fe-gal-otogi-selftest.mjs`（端口 8195：导入 / 列表 / 播放 / 立绘像素 / Spine 动画名）。

## 随机语音（列表上的 🎲，不打开脚本）

卡片（脚本 / 目录）右下角和底栏的「随机语音」按钮：随机放一条属于这个脚本 / 目录 / 当前这一层列表的语音。**完全按需**：列表接口不算任何语音，点了才算。

**接口**：`GET /api/library/items/gal/<条目 id>/random-voice?node=<节点 id>&include=<正则>&exclude=<正则>&target=path|speaker|text&bgvoice=1&tries=8`（和 `reader` / `resource` 同一层，同样的鉴权）

- `node`：卡片上的 `node`（`s:` 脚本 / `d:` 目录 / `g:` 分组 / `v:` 适配器目录 / `@<根>|…` / 空 = 首页；带视图参数 `|q=…` 时只在筛出来的项里取，页码忽略）。也可以直接写脚本路径。
- `include` / `exclude`：**JS 正则源码**（不分大小写），白名单 / 黑名单，先白后黑；默认匹配语音的**资源路径**（`voice` 指令的 `src`）。`target` 可换成 `speaker`（说话人）/ `text`（台词），也可逗号连写（`path,speaker`，任一个匹配即算）。不传时用 `config.voiceInclude` / `config.voiceExclude`（见下），传了就覆盖。
- `bgvoice=1`：把循环的背景人声（`bgvoice` 指令）也算候选，默认只有 `voice`（一次性语音）。`tries`：目录 / 列表节点最多试几个脚本，默认 8，封顶 30。
- 成功 200：`{ src（可直接播的资源地址）, resource（资源路径）, scriptId（脚本节点 id）, scriptTitle, step, speaker?, text?（语音所在步的台词，≤80 字）, kind, index / total（这条在「过滤后的候选」里的序号 / 个数）, adapter, cached（语音表是否来自缓存）, scripts（候选脚本数）, tried（试了几个）, ms }`。
- 没有可放的 404：`{ error: 'no-voice' | 'all-filtered', reason, scripts, tried, ms }`（`no-voice` = 没有语音 / 文件都找不到；`all-filtered` = 有语音但都被过滤掉了）。参数不合格 400：`{ error: 'invalid-regex' | 'invalid-target', reason }`。

**怎么取**：
- 脚本 = 和打开它同一条路（嗅探适配器 → 适配器上下文 → `buildScene`，所以 adapterOptions / resourceRoots / 覆盖都照常生效，大文件里的 `<文件>::<场景>` 也一样），收 `voice` 指令（同一个 `src` 去重），过滤后**均匀随机**取一条，再确认文件真的在（不在的丢掉再取）。
- 目录 / 分组 / 适配器目录 / 当前列表 = 用已缓存的列表（`listDir` / catalog）收脚本：先收这一层的，再随机展开子目录（最多展开 40 个），脚本最多 500 个，打乱后最多试 `tries` 个，第一个过滤后还有语音的脚本里随机取。所以目录很大、语音稀少时可能 `no-voice`（`reason` 里写了试了几个，再点一次会换一批）。
- 每个脚本的语音表缓存在进程内 LRU（200 条，键 = 脚本路径 + mtime + size + 配置指纹 + 适配器上下文建立时间；「刷新索引」会清）。同一脚本再点 = 不再解析，换过滤条件也不用重新解析。`voiceStats.parses / hits`（`web/library/gal/voice.mjs`）是命中 / 解析计数，测试靠它。
- 成本（合成 fixture，本机）：一个脚本冷调用 ≈ 打开它的解析成本；10MB / 60000 行的单个 grenze xml 里点一个场景，冷约 270 ms（读 + 解析整个文件），热（缓存）1–2 ms；目录节点 = 试 1–8 个脚本的解析（大文件的几百个场景同理，最坏 8 × 冷）。

**正则的安全**（用户填的正则，防灾难性回溯）：≤ 200 字符；编译失败直接报原因；拒绝量词套量词（`(a+)+` / `(\w*)*` / `(a{1,9}){1,9}`，`{n}` 固定次数不算）和反向引用（`\1` / `\k<名>`）；被匹配的文本截到 300 字符；只对每脚本 ≤ 5000 条的候选表逐条匹配。这是启发式，不是证明（交替重叠如 `(a|aa)+` 不拦，靠输入长度上限兜底）。前端有同一套校验（`static/gal-voice.js`，测试里和后端对拍），发请求前先提示。

**配置**：`config.voiceInclude` / `config.voiceExclude`：默认白 / 黑名单（正则源码，同样的限制，不合格的读取时置空），例如把 `voiceExclude` 设成 `breath|moan` 就默认不放喘息声。界面里填了的（`localStorage`：`copymanga.gal.voiceInclude` / `voiceExclude` / `voiceTarget`）随请求带上、覆盖配置里的；界面留空 = 用配置默认。

**前端**（`static/gal-voice.js` + `gal-browse.js`）：整页只有一个 `Audio`（放新的先停旧的；再点正在放的按钮 = 停止；放完复位）；音量与文本播放器共用 `static/gal-volume.js`：优先读取浏览器全游戏共用的 `copymanga.gal.voiceVolume`，未设置或无效时回退旧版 `copymanga.gal.seVolume`，再回退 1；感知曲线增益 = p²，0 保持静音。旧 `seVolume` 是兼容回退值，不是总音量乘数。另一个同源标签页修改音量时，正在播放的列表语音会同步调整；提示条显示「脚本标题 · 说话人：台词 · x / total」，错误是红色非阻塞提示；底栏「随机语音」旁的「过滤 ▾」是白 / 黑名单弹层（输入时即时校验，非法的不保存）。卡片上的 🎲 是 `role=button` 的 `span`（卡片本身是 `<button>`，不能嵌套），回车 / 空格可触发，悬停 / 聚焦时显示，触屏常显。

测试：`scripts/dev/gal-volume-selftest.mjs`（共享音量优先级 / 回退 / 零值 / 各分组 / 存储不可用）、`scripts/dev/gal-voice-selftest.mjs`（纯 node：各适配器的语音收集 / 正则拒绝 / LRU / 目录多脚本 / 错误）、`scripts/dev/fe-gal-voice-selftest.mjs`（浏览器，端口 8163；包含真实文本滑块 → 返回列表播放、跨标签页音量同步）。

### 本轮（第 17 轮采集之后）的行为补充

- **GC 行式 `cgmode`**（`girlscreation-line`，`commands.cgmode`，默认 `actors`）：`cgmode,on` 时台上的 spine 角色收起来（`spineOff`），期间 `charashow` 不再画，`cgmode,off` 后按当前状态补回；`ui` = 只隐藏界面，`raw` = 不处理。`VIDEO_PLAY`（非 Aku 方言）同样先收角色。
- **ぼくら资源目录按编号找**（`bokusen-json.resourceId`，`{enabled, minDigits:4, maxDigits:6}`）：脚本名没有同名资源目录时，找名字里数字串（4–6 位）包含脚本编号的唯一目录。分类视图（`LAYOUTS.bokusen.config.views`）：H / 活动 / 人物——活动按「分类名带两位数字（年份）」和节日名猜的，没有原版数据佐证。
- **Grenze 数字 / DEFINE 效果码**（`grenze-xml.screenEffects` / `picActions` / `effects`）：1–13 与同名字符串等价，14 = 没有主角立绘时清场，17–22 = 轻微震动；`立ち絵全消え` / `5` 压住本行的立绘块。表里没有的码仍记 raw。
- **TSK（utage-book）Selection**：相邻的 Selection 行合成一组；Selection 之间隔着 Jump / EndScenario 才拆开。只有一个选项且标签紧跟在后面的当作旁白文字（`selection.singleAsText`）；只有说话人没有立绘的行不查立绘。
- **目录卡片缩略图**（catalog 节点）：适配器提供的目录树也走 `thumbSources` / `dirThumbs`（`browse.enrichCatalogItems`，并发 6）；Kamihime 的角色目录卡片取 `portrait/<角色名>.png`（名字去掉前后 `[称号]` 逐个试）。胶片剧情（film）不参与脚本内兜底取图。
- **ミナシゴノシゴトR 顶层视图**：人物剧情 / 主线 / 活动 / 番外 / 试镜，按编号形状分（`LAYOUTS.minashigo_r.config.views`），各视图里再按原有 7 条规则分组。
- **angelic 立绘**（`renpy-monmusu.stands`，只对 angelic 打开；`composite.byName` 允许图层写没有扩展名的图片名）：`show 371lid 01:` + 缩进的 `xpos / ypos / xalign / yalign / zoom`，按 Ren'Py 的锚点规则在 1920×1080 设计画布上摆；槽位 = 名字第一个词（image tag），`hide` 去掉、`scene` 清空；没写位置 = 底边居中。封面 `images/thumbnail/<脚本名前 4 位>_idle.jpg`（`thumbSources[].lower` = 键忽略大小写）。
- **新的 game.id `girlscreation282`**（Girls Creation R Viewer 282寝，`extends: 'girlscreation'`）：行式脚本 54 个（R 里只有 3 个），单独一个 id 方便以后给它加规则。

### TSK：按原版代码（gal-samples21：Assembly-CSharp.dll 反编译出的 `DIALOGUE.DialogueSystem`）

- **表情皮肤切换**：同一骨架换 Skin 时先 `setSkin`，再恢复插槽 setup pose、应用当前动画轨道并重算边界，保留动画时间。Spine 的 `attachAll` 只替换已有附件，不能激活上一个皮肤留空的槽；例如 Ch10340034 第45→46句的 face1→face6，旧实现把 `face_eye_etc` 留空，直接进入46却正常。`scripts/dev/fe-gal-spine-skin-selftest.mjs` 通过真实WebGL检查稀疏皮肤正反切换，并在有采集数据时复核该场景的 `face_6_eye5`、连续/直接进入一致、动画不重启。此修复在播放器镜像，不依赖重新下载角色文件。
- **摆放**：立绘原点（舞台 1280×720、中心为原点、y 向上）= (Master X + Arg4 偏移, Master Y − 10)，一个骨架单位 = Master Scale 个舞台像素（`spine.place` + `stage`）。依据：`SetCharacterSpineAnimation` 的 `(posX + 偏移, posY − 130)`、`scale × 100`、骨架缩放 0.01，`Characters` 的 RectTransform 轴心 (0.5, 1.7)、Chara1~4 都在轴心上（`level2` 里解析出来的）。每个有说话人的台词行都会重新摆一次（纵向偏移回 0，横向偏移保留）。
- **Tween**：`pingPong=N` → `bounce`（x / y 位移来回 N 段，每段 time 秒，缓动 easeOutQuad / easeInQuad / 线性）；`MoveBy` / `MoveTo`（非 pingPong）时长 = time / 2、MoveTo 是绝对本地坐标；WaitType 不是 NoWait 时脚本等它播完（`wait`）。ColorTo 等原版没处理的记 raw。
- **Shake**：目标 `Graphics` / `BG` = 整屏抖动，角色 = 随机抖（`spine.shake`）。
- **Sprite**：`EM_xxx` = 表情图标（Emotion 子物体，`ttl` 1 秒后销毁，下一步开头补 `spineOff`）；`ch_<id>_b/_f` = 角色的 b / f 层；`Title` = 标题卡（显示成一句没有说话人的字）；`AE_` / `BE_` 在这份 Master 里没有 Spine 定义，原版什么都不做，记 raw。
- **图集声明尺寸**：Unity 提取出来的 atlas 声明尺寸和 PNG 不一致（1513×1896 ↔ 1024×2048）；4.x 运行时算网格 UV 也用 `texture.getImage().width`，所以 4.x 路径也要报声明尺寸（`setPageTextures`，之前只有 3.x 路径做了）。影响所有这种来源的 4.x 骨骼。

### 其它这轮的改动

- **GC 行式脚本**：`bg` / `CrossFade` / `TransitionCrossFade` 的 x,y,缩放 → 一条 `bgZoom`（脚本坐标 1920×1080、y 向上，×`line.coordUnit` 0.6667 折场景像素；回到 0,0,1 补复位；`line.bgTransform = 'legacy'` 回到旧做法）；`subimage` / `subimagedelete` → `overlay` / `overlayOff`；`bgblur` → `bgBlur`（等级 × `line.blurUnit` 3，没有真机对照）；`bgcolor`、`shakeall` / `asyncshakeall`、`asyncshake` / `shake` 角色抖动、`jump` 同 `asyncjump`；`textsize` / `defaultcharacolor` 不记 raw。原版查看器的 package.nw / nw.dll 里没有这些命令的实现（第 19 轮二进制搜索），语义是按命令名和参数样例推的。
- **angelic**：脚本名 `<3 位编号><字母><6 位>` 按前 3 位分组（`hscene` 下 355 组），分组封面 `images/thumbnail/<编号><字母>_idle.jpg`。
- **迷雾列车**：角色缩略图 `Textures/Characters/Bases/<底号>201.png`；目录卡片带 `key`（底号）供取图。
- **Grenze**：封面 = `patchres/banner/banner_title` 里的 `LOGO_*`（`cover[].fromMedia`：路径用 `~/` 相对媒体目录）。
- **确认不是 bug**（第 18–19 轮的数据）：魔法学园 `ROLA_ep5_h` / `YUNI_ep7_h` / `AMRITA_ep6_h` 没有 voices、也没有语音目录；原版 `json_story_player.rpy` 只处理 `bg_change`，`action` / `emotion` 本来就忽略；ぼくら 1898 个脚本里 1065 个没有资源目录（`bokusen_main.exe` 没下载下来），URL 图片本地没有；deepone 的 `adu105705_*` 语音本地没有；GC `chara_0032_r18_1` 的 4.0 骨骼 `Wait` / `Normal` / `Fast` / `After` 的骨骼关键帧全部相同（静止），只有 `Finish` 会淡入叠图；maid `cast006001` 的贴图只有 961×424，粗糙是原图分辨率。

### 列表缩略图：视频帧 + 骨骼渲染图（config.thumbFallback.prefer 的 movie / config.thumbFrame / config.thumbRender）

- **视频场景**：兜底（`thumbFallback.prefer`，默认 `[cg, stand, movie, bg]`）现在会收 `movie` 指令的视频，卡片显示视频的一帧（`prefer` 里不写 `movie` = 旧行为）。`thumbSources` 里 `kind: 'video'` 的规则本来就能用。
- **截哪一帧**（`config.thumbFrame`）：`seconds` > 0 = 固定秒数；否则 时长 × `percent`（默认 0.1，最多 `max` 30 秒）。不同位置各有各的缓存（`cache/gal-thumbs`）。
- **骨骼场景（骨骼 + 背景）**：脚本前 `thumbRender.scanSteps` 步里有 `spine` 指令、而规则（`thumbSources` / `scriptThumbs` / `scriptIndex`）没给图时，列表项带 `render.key`；浏览器在列表页离屏渲染一帧（背景 + 骨骼，和播放页同一套摆放，取第一个有骨骼的步再往后 2 步），`PUT …/render-thumb?key=` 传回服务器缓存（`cache/gal-render-thumbs/<key 前两位>/<key>.jpg`，≤ 600KB 的 JPEG），之后 `GET` 直接命中。key = 脚本路径 + mtime + 大小 + 渲染版本 + 宽度，脚本变了就重新渲染。
- **并发 / 失败**：所有列表页共用一个渲染队列（`thumbRender.concurrency`，默认 1，一次一个 WebGL 上下文，渲染完就销毁）；只在卡片的缓存图加载失败（404）时才入队，也就是卡片滚到可见附近才渲染；翻页 / 换节点时排队的任务丢掉。渲染失败（骨骼取不到、超时、画面空）**不缓存、不留标记**：卡片显示兜底图，列表诊断里记一条，下次重建页面还会再试（同一页里同一张只试一次）。
- 关掉：`thumbRender: { enabled: false }`。

### 每个游戏一个唯一的 game.id（导入页「Gal 游戏」下拉）

导入页选方案 `gal-import`，在「Gal 游戏」下拉里选游戏、点「刷新 json」，会把 `adapters` 和 `config.game`（id + 标题）填进方案 JSON；再改 `rootDir` 即可。`rootDir`、`dryRun`、`defaultMetadataActions` 保留文本框里现有的值。

| 下拉框 | `game.id` | 适配器 |
|---|---|---|
| UViewer 资源包（通用） | `uviewer` | `uviewer-csv` |
| deepone（UViewer 系） | `deepone` | `uviewer-csv` |
| Legeclo | `legeclo` | `renpy-legeclo` |
| Monmusu | `monmusu` | `renpy-monmusu` |
| Angelic（angelic_py） | `angelic` | `renpy-monmusu` |
| Minashigo | `minashigo` | `renpy-minashigo` |
| ミナシゴノシゴトR | `minashigo_r` | `uviewer-csv` |
| Girls Creation R Viewer | `girlscreation` | `girlscreation-tag` |
| Angelica Aster R Viewer | `aster` | `girlscreation-tag` |
| jaxin | `jaxin` | `girlscreation-tag` |
| maid | `maid` | `girlscreation-tag` |
| Aku No Onna Kanbu | `aku` | `girlscreation-tag` |
| Fruits Fulcute! | `fruits` | `girlscreation-tag` |
| Tenkeiprdx X | `tenkeiprdx` | `tenkeiprdx-json` |
| MistTrainGirls X | `misttrain` | `misttrain-json` |
| 魔法学园的少女们 | `artwhirl` | `artwhirl-json` |
| Kamihime Player | `kamihime` | `tyrano-ks` |
| ぼくらの放課後戦争 | `bokusen` | `bokusen-json` |
| Grenze | `grenze` | `grenze-xml` |
| Twinkle Star Knights X | `tsk` | `utage-book` |
| Otogi Frontier R（离线网页版，无扩展名 JSON） | `otogi` | `otogi-json` |
| WillPlus AdvHD：Lovey-dovey Part-time Sex Life | `advhd::lpsl` | `advhd::ws2` |

- 同一套探测的游戏（Girls Creation 家族、UViewer 系）在 gal-layout 里是「别名 id」：声明了 `game.id` 才走，探测和原 id 完全一样，**声明什么 id 就原样写回 `config.game.id` 和状态 tag**（`Gal游戏: aku` 等）。
- 没填 `game.id` 时自动探测不区分别名：Girls Creation 家族的目录认成 `girlscreation`，UViewer 系认成 `uviewer`——想要唯一 id 就在导入方案里选对应的游戏。
- 适配器本身按脚本内容识别写法（Aku / Fruits 的方言差异在适配器里处理），不看 `game.id`，所以换 id 不影响解析。

## 缩略图帧位置 / 渲染取帧（第 29 轮）

- 视频帧默认取时长的 50%（`thumbFrame.percent` 0.5，`max` 3600 秒），并且 `skipDark`（默认 true）：这一帧平均亮度（ffmpeg `signalstats` 的 YAVG）< 24 就依次换 80% / 30% / 65% / 90% / 15% / 40% 处，取第一个够亮的（都不亮取最亮的）；`seconds > 0` 固定秒数不换。探测失败（ffmpeg 不支持 signalstats）当作不黑，照常出图。**signalstats 这条命令没有在真实 ffmpeg 上跑过**（沙箱没有 ffmpeg），用假执行器测了流程。
- 骨骼渲染缩略图（`thumbRender.seek`，默认 0.5）：每个角色动画从 50% 处取一帧（第 0 帧常是收起 / 透明的初始姿势）；渲染版本 `r2`，旧缓存自然失效。
- 兜底封面 `thumbFallback.scanFrom`（0～0.95，默认 0）：从脚本的这个比例之后开始扫图；bokusen 0.4、kamihime 0.3（脚本开头多是黑底 / 标题）。
- Kamihime 人物卡片：目录名 `[称号]名` / `名[称号]` 对 portrait 文件名 `(称号)名.png` / `名(称号).png` 时，方括号换成圆括号再试。

## TSK 多章剧情 / 背景前景部件

- 一个 `*.book.json` 有多个 grid（章）时，列表里展开成目录「第 N 章」（路径 `<文件>::N`，原版也是一章一章读）；不带 `::N` 的路径仍是整个文件接起来播。章数由 prepare 读各文件的 `importGridList` 得到（按路径 + mtime + size 缓存）。
- Sprite 命令的普通图片（`bg_adv_*_front` 这类背景前景部件）现在带 `under: true`：画在立绘 / 骨骼之下（`.gal-overlay-under`，z-index 2）。反编译的场景里没有 BgParts 物体，原版是否绘制、画在哪都没法对照，这是按「front = 背景的前景、在角色后面」的推断；`adapterOptions.utage-book.spriteImagesUnder: false` 回到盖在角色之上。

## 图集 PNG 被裁边（TSK Stills，第 29 轮定位）

- 现象：TSK 的 `Stills/st_*/` 里 atlas 声明 `size:2048,2048`，PNG 实际 2048×2003（约 20 个目录有这种几十像素的差），按声明尺寸归一化 UV 后脸的部件、肢体衔接全错位（越靠上的区域错得越多）。
- 原因：PNG 是被导出工具裁掉了上 / 左的透明行（内容没缩，坐标没改）。验证：把 PNG 贴回 2048×2048 画布的 (0, 45) 处，渲染立刻是干净的 CG；用 atlas 区域矩形当模板，不透明像素落到矩形外的数在偏移 44～45 处是 1～2 个，缩放假设下是 3 万个。
- 做法（`web/static/gal-spine-atlas.js`）：加载图集页时，PNG 比声明小几十像素（≤ 96、≥ 90%）且是单页新格式 atlas（`bounds:`），就用区域矩形找最佳偏移，偏移法残差比缩放法小得多才把 PNG 贴回声明大小的画布（`rotate:90/270` 的矩形是 h×w，180 不交换；并列取满偏移）。整体缩放（声明 1513×1896 / PNG 1024×2048、声明 2048 / PNG 4096）不动。渲染诊断里有「图集对齐」一行。
- 没有真机对照：偏移 44 / 45 差 1 像素以内取满偏移（`声明 − 实际`）。游戏里是怎么对上的没查（Unity 的图集加载代码在 spine-csharp.dll，没收集）。

## TSK 缩略图：章节卡片 / 目录卡片

- 路径带 `::N` 的章节卡片以前整个跳过摘要（没有封面也没有渲染缩略图），拆章之后 TSK 的卡片几乎都没图。现在适配器声明 `sceneThumbs: true`（utage-book）时，章节按 `<文件>::N` 算封面（规则 → 兜底 → 骨骼渲染）；别的 `sceneInPath` 适配器（grenze-xml，一个文件几十个场景）保持跳过。
- 目录卡片（角色分组、章节目录、剧情文件夹）规则没给图时，用它里面前 6 个脚本里第一个有封面的（`render.node` = 那个脚本的节点，目录自己不是场景）。同一个 key 的几张卡片共用一次渲染。
- 角色分组卡片的取图名是 `@<4 位角色号>`（`key`），以前没给 key，`thumbSources`（Sprites/Chara/Thumb_*）永远对不上。

## 目录卡片封面 / 轮播 / 黑白名单（配置化）

全部写在脚本（gal-layout 的 LAYOUTS 或条目 config）里，不用改代码。

- **`dirCover`**（目录卡片没有 thumbSources / dirThumbs 规则给图时，用它里面脚本的封面）：`enabled`（auto = 适配器声明了 `sceneThumbs` 才用，默认；true / false）、`scan`（最多看几个脚本，默认 6）、`depth`（往下几层，默认 3）、`max`（封面最多几张 = 这张卡片轮播的图数，1～24，默认 6）、`merge`（false = 第一档有候选就只用它；true = 各档按顺序合起来）、`prefer`（优先级数组，每项 `'render'`（骨骼 / 立绘场景的渲染图）| `'image'`（脚本的静态图）或 `{ source, match, take }`——match 是正则（对脚本路径 / 图片路径，不分大小写），take 是这一档最多几张）、`skip` / `only`（黑 / 白名单，正则数组，对脚本路径 / 图片路径）。TSK 现在写的是 `{ enabled: true, scan: 8, max: 6, prefer: ['render', 'image'] }`：优先骨骼渲染图，没有再用静态图。章节卡片、角色分组卡片的规则一个没动。
- **`thumbFallback.only`**：兜底封面的白名单（正则数组，对完整图片路径），写了就只要命中的；`skip`（黑名单，对无扩展名的文件名）原来就有。
- **`thumbHover.mode`**：`hover`（默认，悬停才轮播）| `auto`（在屏幕里的卡片自己轮播：IntersectionObserver，滚出屏幕 / 标签页在后台就停，错开启动，渲染图还没好时隔几秒再试）。**「更多」→「轮播方式」**（跟随配置 / 悬停 / 自动）存在浏览器本地，覆盖配置；「轮播」复选框是总开关。`thumbHover.count`（轮播图数上限，含封面）上限从 12 提到 24。
- 目录卡片的渲染图可以有多张（`item.renders`）：封面那张照旧在列表页渲染，其余的在这张卡片开始轮播时才检查缓存、没有再排队渲染（一个目录几张全部进列表就渲染太重）。

### G 媒体封面（媒体卡片的封面图）

由 gal-layout 写到 `config.cover`，只改脚本配置就能改：
1. 每个游戏的 LAYOUTS 条目里的 `cover` 规则（`{ dir, match, flags, pick: first | last }` 或 `{ dir, files }`）——数组，第一个有结果的算（就是优先级：a 没有再 b）；
2. 脚本参数 `overrides: [{ path, cover }]`——按媒体目录路径单独指定封面（`~/` 开头 = 相对媒体目录），优先于规则。
重新跑一遍 gal-layout 生效。没有「按名字优先级挑多张」的随机 / 轮播（媒体封面是单张）。

## 胶片场景缩略图（Kamihime harem）/ 文件系统目录的 dirCover（第 31 轮）

- **胶片场景**（`bg.film`：`<id>_harem-character_script.json`，整张竖排条带转了 90° 存的）以前兜底封面会跳过条带，只剩一张灰底图。现在规则没给图时，脚本里每段**不同的、找得到的**胶片渲染一帧（`thumbRender.filmFrame`，默认 0.5 = 条带中间一帧，转回正的再铺满 16:9），最多 `thumbRender.filmMax` 段（默认 4，1～12），卡片轮播（`item.renders`，每项带 `film` = 胶片路径；渲染 key 含胶片路径和 filmFrame）。有胶片渲染图时不再带兜底的灰底图。`thumbRender.film: false` 关掉。
- **dirCover 也用在文件系统目录 / 分组卡片**（以前只有 catalog）：`dirCover.enabled: true` 时，规则（thumbSources / dirThumbs）没给图的目录 / 分组卡片，用里面前 `scan` 个脚本（`depth` 层以内）的封面，`prefer` / `skip` / `only` / `max` 同上；`auto` 仍然只对声明了 `sceneThumbs` 的 catalog（TSK）生效。写在布局里：`config.dirCover`，或者 `engine.dirCover`（`engine` 现在也认 `dirCover` / `thumbRender`，别名继承时写在 engine 里就不会替换掉整份 config）。
- 现在写了的：Aku `engine.dirCover = { enabled: true, scan: 8, max: 6, prefer: [render, image] }`（角色目录卡片：优先里面场景的骨骼渲染图，没有再用静态图，最多 6 张轮播）；Kamihime `config.dirCover = { enabled: true, scan: 6, max: 4, prefer: [render, image] }`（角色目录有头像用头像，没有头像的用里面场景的渲染图 / 图）。

### 随机排序 + 虚拟目录规则框（浏览器本地覆盖）

- **随机排序**：「更多 → 排序」多了「随机」。节点 id 带 `s=random&r=<种子>`：服务端用种子洗牌（mulberry32），**同一个种子顺序不变**，所以翻页、刷新、返回都稳定；选「随机」时前端生成一个新种子，「重新随机」换一个。目录在前、各自内部随机；先筛选再洗牌再分页。没有配置项（默认排序不变）。
- **虚拟目录规则框**（比如 AdvHD 每个剧情目录下的「特殊场景」）：「更多」里，当前目录下有虚拟目录（`config.views`）时多一个框：**匹配正则**（不分大小写，空 = 全部）+ **匹配对象**（脚本名 / 路径 / 命中跳转点）+「应用」「恢复默认」+「命中 N 个」。
  - **只存在这个浏览器里**（`localStorage['copymanga.gal.view.<条目 id>'].viewRules = { <视图名>: { match, on } }`），不写服务端配置、不影响别人，也不会被重跑 gal-layout 覆盖；所以不需要权限、不用新接口。每次读目录的请求带 `vr=<JSON>`（最多 2000 字符），服务端用请求级上下文（AsyncLocalStorage）临时覆盖布局里的规则，只对这一个请求生效，并发请求互不串。
  - 服务端每次都校验（`normalizeViewOverrides`）：最多 6 条、视图名只认字母数字下划线横线点和中日文、正则要合法（走 `compileSafeRegex`）、超过 200 字符的整条丢掉（不截断）；写坏的忽略 = 用布局的默认规则。
  - 匹配对象：`name` = 脚本名（不含扩展名）；`path` = 相对路径（含目录，如 `Rio1/002_00_H`）；`marker` = 命中 `config.sceneMarkers` 的脚本（regex 可再按跳转点的标签筛；要读每个脚本的摘要，最多看 600 个，有缓存）。内容型（marker）不支持「独占」视图。
  - 节点返回 `viewRules: [{ as, label, match, on, local, defaultMatch, count }]` 给规则框用。
- 局限：换浏览器 / 清了本地数据就没了；别人看到的还是布局里的默认规则；要全员共享得走服务端保存（那才需要接口 + 权限）。
- 测试：`gal-view-rules-selftest.mjs`（13 项：种子稳定 / 翻页 / 三种匹配 / 写坏的忽略 / 并发请求各用各的）+ `fe-gal-viewrules-selftest.mjs`（真浏览器 11 项：随机、重新随机、规则框应用 / 恢复默认、请求带 vr、本地存储）。

### 容器的展开方式（`config.containers.mode`）：hybrid（默认）/ files

- **`hybrid`（默认）**：脚本照常展开到磁盘（`arc/script/<容器>/<脚本>.advhd`，很小）；**图 / 声音 / 视频 / PNA 帧不展开**。PNA 只写 `index.json`（读头、记录表和每帧开头 8 字节，不读像素）。资源被请求时（`resolveAsset`）才从 `.arc` 里按偏移读出**那一个条目**，写成 `arc/res/<容器>/<条目名>` 当缓存（先写临时文件再改名，同一个文件并发请求只取一次）。
  - 内存里常驻的只有**虚拟索引**（`containers.mjs` 的 `virtualIndex`）：每个 `.arc` 的「小写路径 → 偏移 / 大小」，按 `.arc` 的大小 + mtime 判断要不要重建。适配器的文件索引（`context.mjs`）把虚拟路径当成「磁盘上有这些文件」，所以适配器解析资源、立绘帧、画廊的结果和 files 方式逐字节一样（自测里 4 份脚本 × 两种方式比过；LPSL 真实数据 `021_00` 也一样）。
  - LPSL 真实数据（展开全部 `.arc`）：hybrid **0.3 秒 / 磁盘 8 MB**，files **0.9 秒 / 磁盘 131 MB**；虚拟文件 2635 个；取出一个音效 2 毫秒。
- **`files`（以前的行为，出问题就回退到它）**：所有选中的条目全部展开到磁盘。
- **怎么切换**：放在每个条目的 `config.containers.mode`（改它之后下次浏览会自动重新展开：hybrid → files 把资源全展开；files → hybrid 把磁盘上展开的资源清掉）。gal-layout 重跑会按布局表重写这个字段：全局回退用选项 `layouts.advhd = { engine: { containers: { …家族默认, mode: 'files' } } }`（`containers` 整个替换，要把规则也抄上），或者重跑后再手改条目的 `config.containers.mode`。
- **hybrid 的限制 / 没做的**：脚本没有做成「现解码、不落盘」（列表要读目录，改动太大；脚本才几 MB）；`config.resourceResolve` 里的 `extensionFallbacks` / `rewrites` 对还没取出的虚拟条目不生效（适配器按索引里的确切路径取，用不到；靠规则猜名字的功能在 hybrid 下找不到没展开的文件）；`getResource` 一次把整个文件读进内存再发（和 files 方式一样，没有 Range）。

### 场景跳转点（`config.sceneMarkers`）：卡片上的小按钮，点了从那一步开始播

- 脚本卡片（场景选择那一层）可以带几个小按钮，点哪个就从那一步开始播（计数、台词、画面都是那一步的状态，不用上次的进度 / 选项）；点卡片本身仍是从头 / 接着上次。典型用途：直接跳到 H 场景开始的地方。
- 文本播放器在「快进」和「翻译」之间提供「上个标签 / 下个标签」；按当前步号跳到严格更早/更晚的同一组卡片标记，并把首页、末页作为两端的目标；只在首页禁用上、末页禁用下。跳转重建画面、持续声音和分支选择；标题提示目标标签。
- 浏览页「更多 → 中途开始标签」默认开启，按每个G在当前浏览器保存；关闭仅隐藏卡片按钮，不改标记计算或播放器跳转。
- 播放器「记录」右侧的「重播」只重新播放当前句语音，没有语音时禁用；普通阅读模式即使开启「自选」也等待手动选择，只有自动/快进模式才按自选设置执行。
- 规则（`config.sceneMarkers`，最多 8 条）：`{ label, kind, op?, match?, pick?, max? }`。
  - `kind: 'bg'`：按**当前背景**判断（最后一个 `bg` 指令的 src / over 命中 `match`，必填）。`pick: 'run'`（默认）= 每一段连续命中的第一步；`each` = 每次换到命中的背景；`first` / `last`。
  - `kind: 'cmd'`：按指令判断，`op` = 场景里的指令名（`bgse` 背景人声 / `bgmStop` / `bgm` / `movie` / `se` / `voice` / `text` …），`match`（可选）对 src / name / 台词文字。`pick: 'each'`（默认）/ `first` / `last`。
  - `max`：每条规则最多几个（默认 6）；同一条规则命中多个时标签加序号（「H 开始 2」）；总数最多 12；第 0 步和最后两步不要；同一步只留第一条规则的。
- 计算在服务端 `scriptInfo`（和封面 / 摘要同一次解析，跟着它缓存）：`markers.mjs`；结果在卡片的 `item.markers = [{ step, label, ratio }]`。播放器按步号起播（`createGalPlayer` 的 `startStep`；那一步在没选的分支上就取后面最近的一步）。
- gal-layout 2.52.0 新增 BGI（事件图/BGM）、arcfam（CG/BGM）、AdvHD（CG/背景人声/BGM）的卡片标记。需更新镜像和 tag 包，已导入条目重跑布局；命名规则可在布局配置覆盖。
- 其它已有规则：
  - **魔法学园的少女们**：`{ label: 'H 开始', kind: 'bg', match: '/hcg/<角色>/ca<…>/<N>.jpg' }`（适配器把 H 的 CG 背景放在 `images/hcg/` 下）。样本 `AKUKAGUYA_ca1_h2`（340 步）→ 第 88、183 步两段。`COSETTE_ca4_hardh2` 没有样本，命名一致，规则应该直接适用。
  - **ぼくらの放課後戦争**：`bgse`（背景人声，H 的呼吸 / 水声）第一次出现 +「BGM 停止」每次。样本 4130（362 步）：BGM 停止在 50 / 151 / 170 / 199 / 319，背景人声从 203 开始。没有更直接的「H 开始」信号：脚本里没有标志位，只有画面 / 音频的变化；你说的「180 句左右」应该是 170（黑场 + BGM 停）到 199 之间，想精确改规则（比如只留 170 和 203）即可。
- 没验证的：魔法学园的 COSETTE 脚本、其它 ぼくら 脚本（只有 4130 一个样本，别的 H 脚本的信号是否一样没核对）。

### 库封面：指定文件（`cover` 规则的 `abs` + `fromMedia`）

- gal-layout 的布局表里每个游戏的 `cover` 现在可以写成 `{ dir, files: [文件名], fromMedia: true, abs: true }`：`abs` = `dir` 从**媒体目录**（不是游戏根 base）起算，`fromMedia` = 封面路径是 `~/<相对媒体目录的路径>`。每个规则同时写了 `<路径>` 和 `*/<路径>`（外面包了一层目录的）。**布局表里写了 cover 规则就以规则为准**（第一个命中的），没命中才用探测函数自己找的封面（以前探测函数不看 cover 规则的游戏，写了也不生效）。
- 已写的（路径都是你给的）：aku `package.nw/data/ui/loading_bg.png`；angelic `game/gui/window_icon.png`；kamihime `game/backgrounds/陽だまりの中で.jpg`；legeclo `game/images/st/hs_jeanne_and_michael_st_0201.png`；minashigo `game/images/mainmenu/title_127.jpg`；otogi `title/3rd_title.png`；tenkeiprdx `…/Imported/Backgrounds/eventstill/bg_eventstill_2451.png`；tsk `…/Sprites/PictureBook/still_517.png`；bokusen `resource/503301*/images/12.jpg`；minashigo_r `data/image/special/thumbnail/TitleAnimation_123.png`；monmusu `game/images/bg/_title_bg.png`；misttrain `…/Textures/Icons/Atlas/FieldSkills/field_skill-2.png`；artwhirl `game/images/bg/LUNA_still_n1.jpg`；advhd 取游戏目录里 `Manual` 的第一张图。
- 注意：aku 是 girlscreation 的别名，子项的 `cover` 会整个替换父项的，所以 aku 的列表里把 girlscreation 原来的「场景 thumbnail」规则也带上了（放在指定文件后面）。文件名是写死的，游戏版本变了文件改名就会退回原来的封面逻辑。要重跑 gal-layout（2.22.0）才会写进已导入的条目。

### Kamihime 角色头像 404（`resourceRootsAll`，gal-layout 2.26.0）

- 现象：角色目录卡片「加载失败」，缩略图路径 `game/dmm/portrait/(愛及屋烏)エレシュキガル.png`，请求 404（文件其实在）。
- 原因：布局表里 `resourceRoots` 的语义是「候选，只写第一个存在的」，Kamihime 写了 `['dmm/assets', 'dmm/portrait']`，实际只有 `game/dmm/assets` 进了 config；头像在第二个根里，适配器给的路径没法去掉根前缀，资源接口按 `game/dmm/assets/game/dmm/portrait/…` 找，自然 404。这个 bug 从「第二个根」那条注释写下的时候就在（注释说有第二个根，代码只写第一个）。
- 修法：布局条目新字段 `resourceRootsAll: true` = 候选里每个存在的都写（Kamihime 开了）。自测 `gal-kamihime-portrait-selftest.mjs` 用 `[愛及屋烏]エレシュキガル` + `(愛及屋烏)エレシュキガル.png` 复现了 404（关掉 `resourceRootsAll` 就是 3 项全失败），修完全过。要重跑 gal-layout（2.26.0）才会写进已导入的条目。

### 预乘 alpha 的 PNA 帧（`PNAP` / `WPAP`）：展开时还原成直通 alpha

- 实测（exe `FUN_14011bdc0`）：`PNA` 头魔数第 4 个字母 `P` = 帧是**预乘 alpha**（`S` = 直通），第 1 个字母 `P` = PNG、`W` = WebP。引擎里预乘帧走 `ONE / INV_SRC_ALPHA` 的混合状态，直通帧走 `SRC_ALPHA / INV_SRC_ALPHA`。
- 网页是 canvas 直通 alpha：预乘的腮红帧（`mode 3` = 正片叠底）直接画会把颜色再乘一次 alpha，脸上出现灰斑。所以展开 `PNAP` 的帧时服务端把 rgb 除回 alpha（`png-unpremultiply.mjs`，只处理 8 位 RGBA 非隔行 PNG；alpha 0 的像素 rgb 清 0），`index.json` 里 `premultiplied: true` + `unpremultiplied: true`。`PNAS` 的帧原样，`premultiplied: false`。
- `WPAP` / `WPAS`（WebP 帧）：只识别（文件名 `<序号>.webp`，`format: 'webp'`），**没有还原**（Node 里没有 WebP 解码）；`index.json` 里 `premultiplied: true` + `unpremultiplied: false`。目前没有真实样本，不确定网页上会不会出灰斑。
- 推断成分：引擎里预乘标志位后续在哪些地方被用到，没有逐处追完；「还原成直通就对」是根据加载器标志 + 腮红帧的像素数据（rgb ≈ 粉色 × alpha）得出的。
- 行为：hybrid 按需取出和 files 展开的字节一致；`CONTAINER_FORMAT_VERSION = 5`，旧缓存会自动重建。

## BGI / Ethornell（BURIKO 引擎：HOOKSOFT / Tily 等，`bgi::bs`，gal-layout 2.34.0）

- **依据**：公开资料，没有逆向 exe——`morkt/GARbro` 的 `ArcFormats/Ethornell`（BURIKO ARC20、DSC FORMAT 1.00、CompressedBG、BW）和 `Cytlan/openbgi` 的 `docs/scenario.md`（`BurikoCompiledScriptVer1.00` 的容器和 token 机）。样本：三个游戏（トリプルペアリング / FD / 両腕が折れたので…）的 `Archive/data0*.arc`。
- **目录**：`<根>/{BGI.gdb, sysprg.arc / system.arc（系统程序，规则里跳过）, sysgrp.arc, Archive/data0*.arc}`。`data01xxx` = DSC 压缩的剧本、`data02xxx` = CompressedBG 图、`data03xxx~04xxx` = BW（Ogg）声音；条目名没有扩展名，**按内容认**（`containers.format: 'buriko'`）。
- **展开**（`config.containers`，`format: buriko`、`flat: true`、只支持 hybrid）：剧本展开到 `<根>/arc/script/<容器>/<名>.bgi`（事件流 JSON，`bgi-bs/1`）；图 / 声音**不展开**，虚拟路径 = `arc/res/<名>.png|.ogg`（不带容器名，脚本按名字引用），被请求时才从 `.arc` 取出并转格式（CompressedBG → PNG、BW → Ogg），放进缓存目录 `cache/gal-arc-res`（有上限、LRU，CBG → PNG 解码较慢，缓存能复用）；缩略图（`?w=`）直接从 `.arc` 读，原图不落盘。
- **剧本不是引擎字节码**：是游戏自己的 system 程序解释的 32 位 token 流。这里把它「执行」一遍（栈 + 工作变量 / 标志 + 跳转 / 子程序），游戏命令（≥ 0x100）和库函数（callfn）不执行、只记成事件：`msg`（0x140：文本、说话人）、`_PlayVoice / _PlayBGM / _PlaySE / _DrawScene / _DrawBS / _DrawSPR / _Wait / _FadeBGM …`。
- **选择**（`SelectEx` / `_SelectEx`）：每个选项各跑一遍（结果放 `lwork(0)`），去掉各分支一开始相同的分发代码，找各分支都经过的第一个地方当汇合点；汇合点之前的事件挂在 choice 的分支里，之后只有一份。分支里再遇到同一个选择点不再分叉（依次取没取过的选项，都取过就结束这一路），避免「选完所有选项才继续」的菜单循环爆炸。分支里有 `jump_scenario` 且没有共同汇合点 = 各走各的（`stats.run.unmerged`）。
- **跳转**：脚本末尾的 `jump_scenario` = `scene.next`（看完接着播）；分支里的 = 带 `when` 的 `goto`（同 AdvHD 的做法，服务端按名字补 node）。`call_scenario`（调库场景 `_GM` 之类）不跟，只记 `stats.links`。
- **样本核对**（g02 / g03 / g07，共约 330 个剧本）：全部能解压 + 执行，没有出错。
- **有依据的**（读游戏自带的库脚本 `framework._bs`，在 `system.arc` 里，用自己的反编译器看参数怎么用）：`_DrawBS(槽, 本体, …)` 的 `args[7]` = x（相对画面中心的偏移，`0x10000000` = 默认）、`args[8]` = y、`args[9]` = 放大率（百分比），从 `args[24]` 起是表情 / 配件图；左右槽位的位置对称，支持「x 是中心相对」。适配器出的立绘部件 = `{ src, align: 'center', shiftX?, shiftY?, zoom? }`，`gal-stand.js` 对齐之后再平移（`shiftX` / `shiftY`，设计像素）。
- **跳转目标**：库脚本里 `jump_scenario` / `call_scenario` 不带参数，目标是前面 `set_label` 的字符串（`test_label` 也按这个判断）；已在 g02 `com10a` 上核对（三个分支 → `com10A_IF_NA / _EI / _BAD`，`browse.mjs linkScene` 补上 node）。`linkScene` 先在同一目录找，找不到再到别的容器目录里找（跨目录这一支只有代码，没有真实样本走到）。
- **推断 / 没验证**：
  - 立绘（`_DrawBS`）位置：用真实立绘图核对过一部分（g02 / g03 / g07，v1.3 采集）——本体（如 `NO04SA_M` 1680×1580）头顶离图上沿只有 ~57px、最下一行不透明；按「底边对齐画面再平移 y」头顶会被推到画面外（-111px），所以 y 按「图的中心 = 画面中心 + (x, y)」（`vcenter`），放大率绕中心；游戏分辨率 1920×1080（黑底 / CG 都是）。**这是按「头不能被切掉」推的最合理的一种，没有游戏截图对照，不是证实。**
  - 立绘的表情 / 嘴 / 眼部件：图头里没有偏移（22415 张图头 0x18~0x1f 全是 0），`_DrawBS` 参数里也没有。v1.5 采集里 f / k / l / m / n 五个尺寸变体各有成对的本体 + 部件：f / k / l 的部件和本体同尺寸；m（部件 1620×1280 对本体 1920×1680）和 n（1320×1080 对 1920×1480）的部件比本体小，**把部件放在本体的左上角 (0, 0)，眼睛 / 嘴正好落在脸上**（目视核对；居中放则眼睛跑到头发里）。所以 `stand` 部件的 `attach: true` = 左上角对齐本体的左上角（`gal-stand.js`）。上一版写的「水平居中 + 顶边对齐」是错的（那次只对了 pa01 的一对，没有 m / n 的样本，现已更正）。
  - 部件里眨眼 / 说话的几帧竖着拼成一张（`no01_m_e_a01` 1330×2550 = 3 × 850、`ai01_m` 1620×5120 = 4 × 1280；E 类 498 张高图全是 3 的整数倍）：containers 建虚拟索引时读每张 CBG 的宽高，同组（`<角色>_<尺寸>`）里宽度相差 3% 以内的部件，最矮的 = 一帧，更高 1.5 倍以上而且整数倍的取出来时只留第一帧。第一帧是睁眼 / 闭嘴是按一个样本（`pa01_l_e_a01`，目视睁眼）推的。
  - **表情编号表**（已查实，2026-11 修）：`_DrawBS` 的 `args[24]`（`NO01_M007`）是 **animationset 表里的一条**——表在 `data060xx.arc` 的 `animationset000 / 010 / 020 / 040`（DSC 解开后魔数 `BurikoAnimationDefinitionSet`），一条 = 编号 + 这个表情默认的红晕 R / 嘴 O / 眼 E / 眉 Y（/ 其它 X）部件名（g02 / g03 共 1732 条、g07 330 条，表里 6456 / 1924 个部件名在三个游戏的档案里全部存在；g02 全部剧本 8228 次 `_DrawBS` 的编号 8228 次全在表里）。**本体图是没有五官的**（头发盖着的空白脸），眼 / 嘴 / 眉全靠这些部件，所以之前「忽略编号」= 大部分立绘没有表情（只剩脚本显式给的嘴）。现在 containers 把 `animationset*` 当资源展开成虚拟的 `arc/res/animationset000.json`（`bgi-faceset/1`，`transform: bgi-faceset`），适配器读进来：先按编号铺默认部件，再用 `args[26..37]` 里显式给的部件（`NO01_N_O_B04` 这样的名字，26 = R_R、28 = O、30 = E、32 = Y、34 = T、35 = R_B、37 = X）覆盖同类，按 R → O → E → Y → 其它 的顺序叠（顺序是推的）。表里找不到的编号记 `stats.ignored['bs:face-code-unknown']`。
  - 立绘定位的统计（g02 的 785 个不同的 本体 / y / 放大率）：「图的中心 = 画面中心 + (x, y)」时图下沿的离散度最小（标准差 199，上沿 277；顶边对齐的下沿 329；底边对齐会把头顶推到画面外）。`framework._bs` 里 `(1920>>1)`、`(1080>>1)` 的换算也证实游戏坐标是 1920×1080、x 以画面中心为原点。仍然不是证实。
  - 条件跳转读到「没设过」的变量按 0 处理，可能走错分支；标志（`lflag`）只模拟了脚本自己写的。**没有先跑初始化脚本**（它们在库脚本里，菜单循环，被步数 / 事件上限截断）。
  - g07 的 `root_common*` 三个库脚本仍被截断（菜单循环，不含剧情）；有 `maxSteps = 2,000,000`、`maxEvents = 100,000`、空转 60,000 步三道上限。选择点里没有汇合点的，是分支各自 `jump_scenario` 到不同脚本（合理，不是缺陷）。
  - CompressedBG **version 2 已按 GARbro 移植**（`bgi-cbg2.mjs`：DCT 块 + 哈夫曼 + alpha）：v1.3 采集里有 81 张真实 v2 图（24 / 32 位，最大 4140×2460），全部解码不出错，目视检查 3 张（商店背景、CG、立绘）画面正确；195 张样本（v1 114 + v2 81）全部能解。自带编码器做系数级往返；浮点按 double 算，和 GARbro 的 float 可能有 ±1 的差。DSC 的 `BurikoAnimation` 动画表等不是剧本的条目跳过。
  - `_DrawSPR`（事件图）：图 = 叠加层 overlay（原大小、中心 + args[6] / args[7]、放大率 args[8]、淡入 args[20] 毫秒、z = `eventImageZ` + 槽，盖在立绘之上），`_FadeSPR(槽, 0)` 去掉；纯色（WHITE / BLACK）仍然是 bg.color（整屏闪白 / 闪黑）。以前图也当成 bg 换掉背景：小于画面的特写（`212_movea01_02` 里的 `OSEV_M_08*` 手的特写）被拉成全屏、盖在立绘后面。`OSEV_M_08A~D` 已核对：都是 700×700、全不透明（粉色渐变底 + 手），所以是「窗口」而不是全屏图；位置按脚本里 x / y = 0 放在画面中心，没有游戏截图对照；`_DrawScene` 换背景会清掉立绘；`_FadeBS` 第 2 个参数 0 = 去掉这个槽——按用法猜的（`_DrawBS` 的参数已有依据，这几个还没逐个读库脚本）。
- **自测**：`scripts/dev/gal-bgi-selftest.mjs`（合成数据：DSC / CompressedBG / ARC20 / BW 的编码器在 `make-bgi-fixture.mjs`，剧本汇编器 `BgiScript`）；`BGI_SAMPLE_DIR=<有 data*.arc 的目录>` 再多跑一段真实样本检查（样本不进仓库）。

## Artemis（`artemis::ast`，pf8 档案 + `.ast` Lua 表脚本，gal-layout 2.34.0）

- **依据**：自己在采集的真实游戏上核对（g13《妹(姉)は兄(弟)の性癖を歪ませたい！》，`yugamase.pfs` + `yugamase.pfs.000`，83 个剧本）。没有逆向 exe。
- **pf8 档案**（`web/library/gal/pf8.mjs`）：头 `pf8` + u32 索引大小 + u32 条目数；索引块 = 文件 [7, 7 + 索引大小)；条目 = u32 名字长 + 名字（utf-8，`\` 分隔）+ u32 0 + u32 偏移 + u32 大小；加密 = 条目内容逐字节 XOR `key[i % 20]`，`key = SHA1(索引块)`。两个档案（23747 + 623 条）的索引解析后偏移 / 大小都落在文件内，脚本解密后是可读文本。
- **展开**（`config.containers`，`format: pf8`、`flat: true`、只支持 hybrid、`scan: ['.']`、规则 `\.pfs(\.\d+)?$`）：`.ast` 解密后展开到 `<根>/arc/script/<pfs 名>/<脚本>.ast`（`yugamase.pfs` → `yugamase/`，`.pfs.000` → `yugamase_000/`，互不覆盖）；图 / 声音 / `.ogv` 不展开，虚拟路径 = `arc/res/<档案里的路径>`（如 `arc/res/image/bg/bg01a.png`），被请求时才解密取出，**放进缓存目录 `cache/gal-arc-res`（有上限的 LRU），不写进媒体目录**；lua / csv / psb 等不处理。
- **脚本结构**：`ast = { block_00000 = { {命令…}, text = { vo = {…}, ja = { { name = {…}, "一行", {"rt2"} } } }, select = { ja = {…} }, linknext, linkback }, …, label = { top = { block } } }`；沿 `linknext` 从 `label.top.block` 走。
- **映射**：`text.ja` → speaker（`name` 最后一项）+ text（`rt2` 之间换行）；`text.vo` → voice（`sound/vo/<ch>/` 或 `sound/vobin/<ch>/`）；`bg`（`file` + `path`：`:bg/` → `image/bg/`，`:ev/<组>/` → `image/ev/<组>/`）→ bg，找不到图按同名 `.ogv` 找 → movie（循环），`black` / `white` 没有图 = 纯色；`fg`（`mode = 2`）→ stand，`mode = -2` → standOff；`bgm` / `se` / `ex func=wait`；`select`（每个 `{"select", file}` = 一个选项跳去的脚本，文字在 `select.ja`）→ choice + 带 `when` 的 goto（服务端按名字补 node）；最后一个 block 的 `excall` → `scene.next`。
- **样本核对**（83 个剧本全部解析 + 走完，所有 block 都走到）：16879 句台词、语音 6857 / 6858 找到、图 5271 / 5271 找到（441 个是 `.ogv` 事件视频）、2 个选择点，选项 goto 的目标脚本都在；用真实脚本重新打成 pf8 后整条链（导入 → gal-layout → 列表 83 项 → 场景 → 资源）通。
- **推断 / 没验证**：
  - 立绘：游戏本身用 E-mote（`image/fg/*.psb`，30~67MB 一个），浏览器放不了，这里改用 `image/fg/_blog/<file>/<face>.png`（脚本里 3209 次 `fg` 全部有同名 png）。**v1.6 采集拿到了真实的 `_blog` 图**：576×324、透明背景的 16:9 半身像，表情已经画好（目视核对，角色大约在画框中间偏左）——所以不是小图，而是整张「画框」：按铺满 1920 宽的设计画面放大（`stand.zoom = 1920 / 576`）、底边对齐；`x`（±280 / ±150，1280 舞台像素）× 1.5 换成设计坐标当平移。**位置 / 大小仍没有游戏截图对照**（两个角色同时在场时各自一张画框叠在一起，靠 `x` 错开）；`mx / size / lv / id / always` 不用，`mode = 1 / -1` 含义不明、忽略。
  - `cgdel`（171）、`extrans`（过渡）、`quake`、`flash`、`fgf / fgact`（立绘动作）、`scene / evset`（回想）、`msgoff` 等记进 `stats.ignored`，不渲染。
  - `excall` 带 `label` / `cond` 的（调用别的脚本里的标签）只记 `stats.links`；不在最后一个 block 的 `excall` 不当 `scene.next`。
  - 只支持 `pf8`（`pf6` 等老版本魔数不对，gal-layout 不认领）。新导入时 `scriptCount` 是 0（展开在第一次浏览才做），浏览过一次再「刷新 json」才有数。
- **自测**：`node scripts/dev/gal-artemis-selftest.mjs`（合成数据，`make-artemis-fixture.mjs` 的 `buildPf8` / `astOf`）。

## 自有 arc（eomaia 引擎，`arcfam::scre`，gal-layout 2.34.0）

- **依据**：自己在采集的真实游戏上核对（g06《あざとカワイイ綾瀬ちゃん！》、g10《ギャル×オタ》的 `script.arc` 是明文 SCRE；g11《シルキーズプラス fuyukuru》的 `script.arc` 条目表同格式但内容压缩）。没有逆向 exe。
- **档案**（`web/library/gal/arcfam.mjs`）：`u32 LE 头大小` + 条目表（`u8 名字长 + 名字 + u32 BE 大小 + u32 BE 原大小 + u32 BE 偏移`，偏移从文件头起）+ 数据；17 个真实档案（含 12852 条的 voice.arc）的条目表长度和头里的大小逐字节吻合。**名字混淆：`c' = toupper(c) − 名字长度 + 下标`**（不是每个游戏一个 K；用 `startup.script`、`adv_kohai01.script`、`kirara####.ogg` 核对，g11 的 `00.BIN` 也对）；名字大小写丢失（只剩大写，资源按名字找时忽略大小写）。大小 ≠ 原大小 = 压缩（g11 的 script / data，算法没识别）：跳过并记进展开结果的 `unsupported`。
- **展开**（`config.containers`，`format: arcfam`、`flat: true`、只支持 hybrid、`scan: ['.']`、规则 `\.arc$`）：`.SCRIPT` → 事件流 JSON，展开到 `<根>/arc/script/<arc 名>/<脚本>.arcfam`；png / jpg / ogg / wav / mp3 不展开，虚拟路径 = `arc/res/<名字（大写）>`，被请求时才取（放进缓存目录 `cache/gal-arc-res`）；json / lib / bin / mes 不处理。
- **剧本**（`arcfam-decode.mjs`）：SCRE = `'SCRE' u32 0 + u32 行数 + u32 20 + (行数+1) 个 u32 偏移 + 栈机字节码`（整数大端；`0x32` 压整数、`0x33` 压字符串、`0x17` 调用、`0x14` + 字符串 = 文本、`0x18` + 8 字节 = 行号）。**没有逆全操作码**，改认字节模式：资源调用 `33 文件名\0 32 方法号 33 对象名\0`（`eomaia_audio`：129 语音 / 102 BGM / 117 音效；`eomaia_image`：102 底图、105 / 106 叠加层）、说话人 `33 【名字】\0`、文本 `0x14 utf-8 \0`。
- **映射**（适配器 `arcfam::scre`）：文本（+ 前面最近一个说话人，用一次）→ speaker + text；语音 / BGM / 音效；102 底图 → bg（并收掉旧叠加层），105 / 106 → overlay（按文件名里的「_种类」分槽，如 `EV02S_face11.png` → `face`，同槽再来一张 = 换，`fit: cover` 铺满；真实样本里 EV 底图和叠加层都是 1280×720）。
- **样本核对**（g06 + g10 共 86 个剧本）：抽出文本 8967 句、语音 3991、BGM 179、音效 208、说话人 4695、图 8789；用 g06 真实 `script.arc` + 其它 arc 的头做整条链（导入 → gal-layout → 列表 31 个剧本 → 场景 74 句 → 语音取回 `OggS`）通（图 / BGM 在 8MB 的头之外所以没解析到，是样本的限制）。
- **没做 / 推断**：
  - **脚本去向**（`33 xxx.script\0` 脚本引用，认字节模式）：最后一句文本之后出现的引用 = 这个脚本的去向——只有 1 个 → `scene.next`；≥ 2 个并排 → choice（选项文字只能是目标脚本名）+ 带 `when` 的 goto。真实样本核对：g10 的 `TX_1_1_W → TX_1_2H_N → TX_1_3_W → TX_2_1_W → …` 是一条完整的线性链（21 个脚本）；g06 的 `ADV_KOHAI02 → 03 → 04 → 05 → 06`，06 末尾并排 `adv_kohai_h04 / adv_kohai07`，07 末尾并排 `08a / 08b`，`08A` 末尾并排 `h07 / h08 / 09a`。中间出现的引用（如 `ADV_KOHAI04` 里的 `adv_kohai_h01`，H 场景）只记 `stats.links`，不当去向，所以这些 H 场景只能从列表单独进。**「≥ 2 个并排 = 选择」是按位置猜的**（脚本里没有选项文字，操作码没逆全，没能确认它们是不是玩家的选择、选项真名是什么、条件是什么）。
  - 脚本内的条件判断 / 变量没做。
  - **立绘（`eomaia_char`，g10 ギャル×オタ 这类）**：v1.7 采集拿到了 `.CHAR` 和部件图集，格式清楚了——`kirara_ST_01_l.char` 是个 JSON：`size`（画布）、`base[序号] = { fileid }`（底图 PNG）、`sub[部件] = { x, y, width, height, fileid, cnt }`（部件在画布上的位置 + 图集 PNG）、`sub_map`；每个图集 PNG 配一个同名 JSON（`frames[<fileid>_<序号>].frame` = 在图集里的裁剪框，序号倒着排）。脚本里的调用（认 token，`arcfam-decode.mjs charCalls`）：`101(缩放%, 底图序号, 'xxx.char', 1)` 加载（前面 `x, y, 19` + 0x34 = 位置）、`102(0, 序号, 部件名, 1)` 选部件（`brow` / `eye-open` / `eye-close` / `mouth-open` / `mouth-close` / `cheek` / `tear`；睁眼 / 闭眼、张嘴 / 闭嘴是两个部件名）、`104(淡入毫秒, 0)` 显示、`105(…)` 去掉、`106` 清空；`103`（含义没弄清）、`107`（弹跳 / 抖动）、`109`（效果）忽略。适配器把它们合成 `stand`：底图 + 各部件的一帧（`crop` 裁图集），从虚拟文件里读 `.CHAR` / 图集 JSON（`context.mjs` 现在能读容器里的小文本，不落盘）。
    - 核对：KIRARA_ST_00_L / M 合成目视正确（brow / eye / mouth / cheek 落在脸上）；底图序号 0~11 = 6 套衣服 × 2 个手势（0~3 裸体、4~5 校服、6~7 荷叶边上衣、8~9 黑色内衣、10~11 白衬衫），脚本里 4 / 5（校服）最常见；用真实 `script.arc` + 采到的部件整条链走通（TX_2_1_W 84 个 stand，合成到 1920×1080 舞台上，M 变体全身站在画面里）。
    - **推断 / 没验证**：位置（101 前面的 `x, y, 19`）——按「图的中心 = 画面中心 + (x, 0) 横向、竖向中心 = y」放（最常见的 -200 / 640 / 100% 脚底在 1100，只超出画面底 20px，竖向合理；横向没有对照）；缩放 = 缩放% ÷ 100；同一时刻只显示一个角色（脚本里新的 101 + 104 = 换掉）；`y = 840` 的场景（L 变体）头在画面下方只露出脸，不知道是不是设计如此；`105` 去掉哪个角色没弄清（当作全部）。位置 / 大小可以在「设置 → 画面 → 立绘」里整体调。
  - 叠加层：v1.6 采集的真实图核对了——EV 底图（脸是空的）+ `FACE` / `KARADA`（手臂）/ `MOJI`（效果字）都是 1280×720 的透明整画布，叠在 (0, 0) 就是完整的 CG（目视核对 `EV11S0` + `KARADA1` + `FACE0` + `MOJI1`）。分槽方式（按文件名里的「_种类」）和层序（出现顺序）仍是按名字猜的；底图每句台词前引擎都会重发一次，重复的被去掉。
  - 说话人 / 文本的配对只看出现顺序（说话人压栈后的下一句文本）；`0x14` 文本的识别靠「至少 2 个字符的合法 utf-8 + `\0`，且不是整数 `0x14`」，没有逐条对照原引擎。
  - **g11（シルキーズプラス）的剧本是压缩的（`.MES`），算法没识别，列表是空的**；它的图是 `AKB ` 格式（layer.arc）、`data.arc` 是压缩的 `.BIN`，都没做。
- **自测**：`node scripts/dev/gal-arcfam-selftest.mjs`（合成数据，`make-arcfam-fixture.mjs` 的 `buildArcfam` / `Scre`）。

### 导入页「Gal 游戏」下拉里的预设（BGI / Artemis / 自有 arc）

- 导入页（媒体导入 → Gal 导入方案）的「Gal 游戏」下拉 + 「刷新 json」= 把所选预设的 `adapters` 和 `config.game`（id / title）填进导入方案 JSON 文本框（`web/static/gal-import-presets.js` 的 `GAL_PRESETS` 同时生成下拉和JSON；只改前端文本框，不保存）。新增通用家族只维护这一处；镜像构建和浏览器自测均检查全部已注册播放适配器都有入口，漏项直接失败：
  - `bgi` → `bgi::bs`，`game.id = bgi::game`
  - `artemis` → `artemis::ast`，`game.id = artemis::game`
  - `arcfam` → `arcfam::scre`，`game.id = arcfam::game`
  - 每个家族只一项（不再一个游戏一项）：刷新后把 JSON 里的 `config.game.id`（`<家族>::<自己起的名>`）和 `title`、路径改成自己的。
- `pac` → `pac::script`、`edo` → `edo::lua`、`sakana` → `sakana::ks` 已补齐通用入口；RPG Maker沿用通用项，不增加RJ专属预设。
- 浏览器自测：`scripts/dev/fe-gal-import-presets-selftest.mjs`，逐项选中并点击刷新，核对配置保留、适配器覆盖及无保存/提交请求。

### exe 图标当封面（`coverExe`）

- 游戏没有别的封面（布局规则 / 探测函数都没找到）时，gal-layout 在**游戏根目录**里选一个 exe，把封面写成 `exe:<相对媒体目录的 exe 路径>`；服务端取封面时才从 exe 的资源里提取最大的图标（`web/library/gal/pe-icon.mjs`：读 PE 的 `RT_GROUP_ICON` / `RT_ICON`，PNG 图标原样、老的 BMP（DIB）图标转成 PNG；只读头和 `.rsrc` 节），缓存在 `<DATA_DIR>/cache/gal-exe-icons/`，不写进媒体目录。
- 真实核对：トリプルペアリング / あざとカワイイ綾瀬ちゃん！ / ギャル×オタ / 妹(姉)は兄(弟)の 的 exe 都取出 256×256 的角色头像图标（BMP 图标只用合成的 PE 测过，没有真实样本）。
- `config.coverExe = { enabled: true, include: [], exclude: [...] }`：`include` 白名单、`exclude` 黑名单都是匹配 **exe 文件名**的正则（不分大小写，≤ 20 条、每条 ≤ 100 字符）；白名单空 = 不限；通过白名单、不在黑名单的里面取**文件最大的**。默认黑名单：`^unin`、`uninst`、`^setup`、`^install`、`^autorun`、`crash`、`redist`、`dxsetup`、`^config`、`launcher`。`enabled: false` = 不用。改完点「刷新 json」重新挑。
- 局限：图标最大 256px，卡片上放大会有点糊；exe 里没有图标 / 不是 PE → 封面 404（卡片没图，不报错）；只看根目录，不进子目录。

### 「特殊场景」汇总到首页（BGI / Artemis / 自有 arc）

- `config.views[].dirs` 现在支持通配：`'*'` = `parent` 下的所有子目录（真实目录），`'**'` = 所有层的子目录（最多 300 个）；以前只能写具体目录名（最多 10 个）。`parent` 写根（`''` / `'.'`）+ `dirs: ['*']` = 首页一个虚拟目录，把每个 arc 目录里名字匹配 `match` 的脚本都收进来（脚本卡片带来源目录当角标）。AdvHD 仍是每个 arc 目录下各一个（`parent: '*'`，没改）。
- 新家族默认规则（`LAYOUTS.*.config.views`，gal-layout 2.34.0）：
  - **BGI**：`match: (_|\d)h\d*$`（g02 / g03 / g07 核对：`nasuka_01_h`、`nasuka_05h`、`eimi_03_h1`、`211_movea01_01_h01` 共 74 个）
  - **Artemis**：`match: \dh$`（`02_共通_01h`、`04_kae_11h` 共 19 个 / 83 个剧本）
  - **自有 arc**：`match: (_H\d+$)|(\dH_)`（g09 的 `ADV_KOHAI_H01`、g14 的 `TX_1_2H_N`；名字是大写的）
  - 要改规则：改这条的 `match`，或在「更多」里的规则框改（本地覆盖）。误判的话只是多 / 少收几个，全量列表照旧（非 exclusive）。
- BGI 的系统 / 库脚本（`flow`、`function`、`main`、`setupforgallery`、`clear_*`、`complete_*`、`root_*`、`eye_*`、`sys_*` …，都在 `data0100x~0149x` 里）不再混在列表里：containers 规则 `{ match: '^data01[0-4]\\d\\d\\.arc$', skip: true }` 整个跳过（剧情从 `data0150x` 起，三个游戏核对过；别的 BGI 游戏编号不一样就改这条规则）。

### 图片预热 / 预载 / 解码不卡主线程

- **服务端预热**（`browse.mjs warmScene`）：取脚本场景时，后台按出现顺序把场景里的图（`bg` / `over` / `stand` 部件 / `overlay`，最多 80 张，2 个并发）过一遍资源接口：容器里的图（BGI 的 CBG、Artemis 的 pf8、自有 arc 等）会被取出 / 解码进缓存目录 `gal-arc-res`，不等它，进了播放器图多半已经在缓存里；同一份 5 分钟内不重复做；缺图静默跳过（播放时才报）。
- **解码放 worker 线程**（`decode-pool.mjs` / `decode-worker.mjs`）：CompressedBG → PNG 不再在主线程同步做（一张 4140×2460 的 v2 图要 3~4 秒，期间别的请求全被卡住）；最多 `GAL_DECODE_WORKERS`（默认 2，0 = 不用 worker）个，排队；worker 起不来 / 崩了退回主线程。实测：两张 4140×2460 并行 3.45 秒（顺序要 7.5 秒），主线程事件循环最大延迟 7ms。
- **播放器预载**（`gal-player.js preloadNext`）：每播完一步，往后看 4 步，把用到的图（`bg` / `over` / 立绘部件 / `overlay`）和下两步的语音先请求好（以前只预载下一步的 `bg`）；请求过的不再请求。
- 没做：BGM / 音效预载；大背景转 WebP / JPEG 缩小体积（现在 CBG → PNG，v2 的大图一张 14MB）；视频预载。

### 立绘整体缩放 / 偏移（设置 → 画面 → 立绘）

- 播放器「设置」的「画面」组里多了一行「立绘 [百分比] % 偏移 [x] [y] [重置]」：对所有 `stand` 立绘整体生效（Spine 角色不受影响）。缩放绕画面底边中心，偏移是 1920×1080 设计像素（正 = 向右 / 向下），范围缩放 20%~400%、偏移 ±设计宽高；马上重画。存在这个媒体自己的设置里（和静图放大、表情预设一样存在浏览器本地，`views.stand = { scale, x, y }`），所以 BGI / Artemis 这类「位置是推断的」立绘可以自己调到对。实现：`gal-stand.js` 的 `setAdjust`（画布整体变换），`gal-player.js` 的设置行；`fe-gal-legeclo-selftest.mjs` 里有检查。

### AdvHD 的跳转：选项跳到别的脚本（`goto`）/ 看完接着播（`scene.next`）

- 样本（LPSL `Rio1`）里选项全是「跳到别的脚本」（`ShowChoice` 的跳转类型 7，文件名）：`022_00` 的 4 个选项各去 `022_01`～`022_04`，再接到 `TW_/KA_/HI_/MG_000_00` 四条线；`HI_007_00`、`KA_013_00` 等是选项 → 另一条线。脚本结尾的 `NextFile` 几乎每个脚本都有。以前选了只显示一步「→ 脚本 X へ続く」并结束，`NextFile` 只记进 `stats.links`，「下一话」按列表顺序。
- 现在：
  1. 适配器：选项跳文件 → 带 `when`（`selN == 选项`）的 `goto { script, choice }` 指令，后面仍留着那步文字提示（目标找不到时才显示）；`NextFile` → `scene.next.script`（走到的最后一个）。
  2. 服务端（`browse.mjs linkScene`）：在同一个脚本目录里按名字找（忽略大小写和扩展名），找到的补 `command.node` / `scene.next.node`（节点 id）；找不到（比如 `TITLE` = 回标题）不补。
  3. 播放器：走到带 `node` 的 `goto` 就直接接着播那个脚本（`chapter.jump`），用户感觉不到换了文件；看完最后一句且 `scene.next.node` 有 → 接着播，不回列表；「下一话」按钮也优先跟 `scene.next`。接着播从头开始，不用那份脚本上次的进度 / 选项；每一份离开时记成「看完」。
  4. 导航：接着播（`galNavigate(…, 'chain')`）不改导航轨迹——「列表」仍回到进来时的那个列表。连续太快地跳（4 秒内 ≥ 4 次，比如脚本一开头就跳回去）拒绝，播放器退回显示文字提示。
- 样本核对：`Rio1` 99 个脚本里 106 处跳转全部找到目标，只有 7 处 `next:TITLE` 没有对应脚本（回标题 = 结束）。
- 推断 / 没验证：目标进了新脚本后背景音乐、立绘状态不继承（新脚本自己从头设）；换脚本时有一次整页重新取 reader 的间隔，不是无缝的画面连续。

### 卡片 / 画廊的图片缩略图（`resource?path=…&w=480`，sharp）

- 之前：列表阶段验证封面 / 语音存在时走会解压的 `resolveAsset`，容器（.arc）里每个候选都被解压成原图文件（一张几 MB），卡片再直接显示原图。现在：
  1. 列表阶段的存在性检查（`resolveExists`）只问 `.arc` 的虚拟索引有没有，**不解压**；
  2. 卡片请求带 `w=480`（`CARD_THUMB_WIDTH`）：服务端把图缩成 WebP（`web/library/gal/image-thumb.mjs`，sharp），缓存在 `<DATA_DIR>/cache/gal-img-thumbs/`；来源是磁盘文件就直接缩，是 `.arc` 里的条目就从 `.arc` 读出来缩——**原图不落盘**；
  3. 播放页取原图（不带 `w`）：从 `.arc` 取出来放进**缓存目录** `<DATA_DIR>/cache/gal-arc-res/<前两位>/<key>.<扩展名>`（`gal/arc-res-cache.mjs`），**不再写进媒体目录的 `arc/res/`**；总量上限默认 2048MB（环境变量 `GAL_ARC_CACHE_MB`），超过按最久没用淘汰（LRU，命中就刷新 mtime；刚写的 60 秒内不淘汰）；key = `.arc` 路径 / 大小 / mtime + 条目位置 + 转格式 + 格式版本，`.arc` 不变就一直命中。媒体目录里已有的 `arc/res` 旧文件照旧优先使用（可以直接删，会按需重新取）。**以后所有走容器 hybrid 的游戏（AdvHD、BGI、之后新增的引擎）都用这一套，不要再往媒体目录里落盘。**
- 缓存键 = 来源（`.arc` 路径 / 大小 / 修改时间 + 条目位置，或文件路径 / 大小 / 修改时间）+ 宽度档位（160 / 240 / 320 / 480 / 640 / 960 / 1280）+ 版本。`.arc` 不变就永远命中；不放大小图。
- 并发：同时最多 2 张在缩（环境变量 `GAL_THUMB_CONCURRENCY`），读 `.arc` 也在槽位里；同一张同时来多次只缩一次；libvips 线程压成 1、内存缓存 32MB；一张失败不影响排队的后面几张。
- 退回：sharp 没装 / 加载失败 / 图坏了 / 不是图片格式 = 退回原图（和以前一样）。
- 依赖：`web/package.json` 加了 `sharp`，镜像里 `npm ci` 装（Debian bookworm glibc，预编译二进制）。镜像里的实际表现要等构建后验证。
- 超长图封面（`config.coverCrop`）：AdvHD 的 `Manual/Manual.jpg` 是 2616×14696（整本说明书拼成一条），卡片按 3:4 居中裁会裁到说明书正文里，看起来像 pdf（用的就是这张 jpg，不是 pdf）。库封面和卡片缩略图遇到超长图改取最上面「宽 × `top`」高的一段，缩成 WebP 缓存；普通比例的图原样。只读文件头判断高宽，不解码。配置 `coverCrop: { enabled: true, tallRatio: 1.6, top: 0.6 }`：高 / 宽 > `tallRatio`（1–20，默认 1.6；以前写死 2.4）才裁；`top` = 取顶部的高度（宽的倍数，0.2–2，默认 0.6 是按 Manual.jpg 的封面插画高度定的，别的游戏封面插画更高 / 更矮就在这个游戏的配置里改）；`enabled: false` = 一律原图。缓存键带 `top`，改了配置会生成新图。gal-layout 的 `layouts[...].engine.coverCrop` 可以按游戏写（`ENGINE_FIELDS` 已包含）。
- 已经落盘的 `arc/res/Chip*` 原图不会被自动删，可以直接删（会按需重新生成）。

### 看完场景 / 点「列表」回到来路，并恢复滚动位置

- 进下一层（点卡片）前把当前列表的滚动位置存在 `sessionStorage`（按 单元 + 节点 id；节点 id 带页码 / 排序 / 随机种子）。「列表」按钮和看完最后一句都回到**进来时的那个列表**（导航轨迹的栈顶，比如特殊场景），不再是服务端算的语义上一级；没有来路才退回上一级。回来时恢复滚动位置。
- 宽屏滚的是 `.media-reader-content`，窄屏（≤ 900px）是整页在滚，两种都处理。

### Kamihime 胶片封面

- 胶片名字命中 `thumbFallback.skip`（black / white / blank）的不当封面也不进轮播；全是黑胶片就没有渲染图，走兜底图。
- 渲染图的地址不再进「换下一张试」的备用链（渲染图 404 只表示还没渲染，不是坏图），所以不会再因为轮播的第 2 张还没渲染出来就把封面删掉并报「加载失败」。
- 轮播里额外的渲染图：卡片进入屏幕（含 200px 预留）后空闲时就开始渲染，不用等悬停；卡片右下角有「轮播 N 张」角标。

### 场景卡片的内部轮播（`thumbRender.inner`）

- 以前一个场景卡片最多一张渲染图（胶片场景除外），而且规则给了图（`thumbnail.png` 之类）就完全不渲染。`thumbRender.inner: true` 之后：封面仍是规则给的第一张（规则没给图时是第一张渲染图），后面轮播场景**内部**的画面——**骨骼 / 立绘 / CG 渲染图在前，场景里的图在后**。
- 字段（`thumbRender` 里，都有默认值）：`inner`（默认 false）、`innerMax`（总张数上限，含封面，默认 4，1–12）、`innerRenders`（最多渲染几个不同的画面，默认 3，1–6）。渲染图优先占名额，剩下的名额用场景里的图（thumbFallback 的 CG → 立绘 → 背景顺序）补；规则给的图超出名额会被截掉，但至少留第一张。悬停轮播的张数（`item.carousel`）跟着 `innerMax`。
- 选画面：`pickRenderSteps`（`web/static/gal-thumb-pick.js`，纯函数，浏览器和服务端共用）——第 0 个 = 以前的选法（CG > 静态画面骨骼 > 叠加图 > 角色，缓存 key 不变），后面按分数从高到低，画面签名（骨骼名 + 动画 / 叠加图 / 立绘部件 / `bg.over`）相同的去重；纯背景不算。第 k 个画面的缓存 key = 在原 key 上加 `variant k`，浏览器渲染时按 `variant` 取第 k 个画面。
- 现在只给 Aku 开了（`LAYOUTS.aku.engine.thumbRender = { inner: true, innerMax: 4, innerRenders: 3 }`，gal-layout 2.20.0，要重跑 gal-layout 才会写进已导入的条目）。别的游戏（Kamihime 等）想要，在布局里加同样一行即可。
- **胶片场景（Kamihime harem）+ inner**：同一条胶片再取 `innerRenders` 个不同位置的帧（先中间帧 `filmFrame`，再 1/6、5/6 处），多条胶片时先每条的中间帧再下一个位置，总数不超过 `innerMax`（渲染描述里带 `frame`，浏览器按它取胶片的那一帧）。以前一条胶片的场景只有一张渲染图，鼠标放上去不会动。
- **浏览器里的悬停轮播**：`scripts/dev/fe-gal-carousel-selftest.mjs`（真服务 + 真浏览器，AdvHD 合成数据：导入时开 inner，鼠标悬停卡片，封面 `<img>` 的地址真的在换）。**这条测试是后来补的**：之前我只测过服务端输出和单张渲染，没测过列表卡片的悬停，这是个测试缺口。骨骼（WebGL）渲染在这个沙箱里仍然测不了。
- 没验证的：浏览器里的卡片轮播顺序（规则图 → 渲染图 → 其余图）和真实 Aku 数据下骨骼渲染（这个沙箱的无头浏览器渲染不了骨骼，`fe-gal-render-thumb-selftest` 在没改动的代码上也同样超时）；服务端部分（选画面 / key / 名额 / ruleCover 字段）有自测。顺带修了：`scriptInfo` 的缓存键以前不含 `thumbRender`，改了渲染配置要等 30 秒缓存过期才生效。

### 目录卡片封面：`dirCover.from` / `leafScan`；虚拟目录 `views` 的 parent 通配；角色头像 T5 优先 T6

- `dirCover.from`：`first`（默认，取前 `scan` 个脚本）| `last`（取最后 `scan` 个）。`dirCover.leafScan`：直接装着脚本的节点（TSK 的一本书 = 若干章）用这个数代替 `scan`（0 = 跟着 scan）。TSK 写了 `from: last, leafScan: 1`：`CharaScenario1091002` 这样的书卡片 = 最后一章的封面（和那一章自己的卡片是同一套规则 / 兜底 / 渲染）；别的目录卡片取最后 8 个脚本。
- TSK 角色头像：`thumbSources` 拆成 `Thumb_005` 和 `Thumb_006` 两条，第二条 `fallback: true`——有 Thumb_005 的图就只用它，没有才用 Thumb_006。
- `views[].parent` 现在可以带通配（`*` / `?`）：每个匹配的目录下各有一个这样的虚拟目录（以前必须写死目录名）。AdvHD 家族默认写了 `{ parent: '*', as: 'special', label: '特殊场景', match: '_[hH]$' }`：每个剧情 arc 目录下多一个「特殊场景」，里面是脚本名以 `_H` 结尾的；全量列表照旧（非 exclusive）。要改规则就改这条的 `match`；没有匹配脚本的目录不显示它。
- 都是配置字段，旧条目要重跑 gal-layout（2.21.0）才会写进去。

### AdvHD：CG 画廊按图名前缀分组（`containers.rules[].gallery`）

- 以前整个 `CG_PAGE` 是一个脚本（518 张图一串）。容器规则新增 `gallery: { functions: ['openCgBrowser'], pageFlags: [105], minCalls: 20, group: '_\\d+$' }`（Rio.arc 的规则里默认写了）：展开 `CG_PAGE.ws2` 时，除了整个的 `CG_PAGE.advhd`，还按**第一张图的名字（无扩展名）去掉 `group` 正则（默认末尾 `_数字`）之后的前缀**分组，每组一个脚本 `arc/script/Rio/CG_PAGE/<前缀>.advhd`（只留这一组的 `openCgBrowser` 和它们前面的页码标记；`BG_01` 与 `BG_01/EV_01` 叠加都归 `BG`）。适配器看到 `data.gallery` 就按画廊读（张数少也是）。
- 没验证：真实 `CG_PAGE` 里的图名长什么样（`group` 默认只去末尾 `_数字`；如果真实名字是 `CG_12_a` 之类要改这条正则）。

## WillPlus AdvHD（ADVPlayerHD 引擎家族）/ 容器（`config.containers`）

**game.id = `advhd::<游戏>`，适配器 id = `advhd::ws2`**（`::` 分段 = 引擎家族 + 具体对象）。第一个游戏是 `advhd::lpsl`（Lovey-dovey Part-time Sex Life）。同引擎的新游戏只要 id 以 `advhd::` 开头，gal-layout 就按家族项 `LAYOUTS.advhd` 处理，**不用在脚本里为每个游戏加一条**；某个游戏真有差异时再用选项 `layouts['advhd::<游戏>']`（叠在家族项上，只覆盖写了的字段）或 `layouts.advhd`（改整个家族）。没声明 game.id 时自动探测（`Script*.arc` + `AdvHD.exe` + `Rio*.arc`），认领成 `advhd::<目录名的小写字母数字>`。

```
游戏目录/  Script2.arc（引擎 Lua，不读）  Rio.arc（UI / 辅助脚本，默认 skip）  Rio1.arc（剧情 ws2）  Chip*.arc / Graphic.arc / SysGraphic.arc（图，含 .pna）
           Bgm.arc / Se*.arc / Voice*.arc（声音）  AdvHD.exe
   ──第一次浏览 / 取资源时，服务端读 arc（containers.mjs）──▶
           arc/script/<容器>/<脚本>.advhd      .ws2 → ROR2 解扰 → 解成 {"format":"advhd-ws2/1","ins":[[偏移, 指令名, 参数[, 选项表]]…]}
           arc/res/<容器>/<条目名>             图 / 声音 / 视频 原样；.pna → <名>.pna/{index.json, <帧 id>.png}（帧里的 PNG 拆出来 + 位置 / 尺寸索引）
           arc/.stamp.json                     每个容器 大小 + mtime + 规则指纹：没变不重做；变了整个容器重展开（旧条目不残留）
```

- **展开不是流式读**：arc 展开到磁盘缓存目录（要和引擎的「只认媒体目录内真实文件」一致，也让封面 / 缩略图 / 随机语音 / 视频帧等现有能力原样可用）。代价是磁盘占用翻倍；用 `containers.rules` 的 `skip` / `include` / `exclude`（正则，对容器名 / 条目名，不分大小写）控制要不要收，`maxTotalMB`（默认 8192）/ `maxEntries` 兜底。
- **容器是外来的二进制**：目录大小 / 条目数 / 偏移全部对着文件大小校验，条目名只认安全的相对路径（`..` / 隐藏 / `|` `#` / 太长 / 层数太多的拒掉，记在报告的 `bad` 里），展开先写临时目录再整体换（中途失败不留半截）。出问题在列表页的渲染诊断里：`container-failed`（哪个容器、为什么）/ `container-bad-entries` / `container-empty`（启用了但没展开出任何东西：检查 `scan` / `rules`）。
- **规则**（`rules` 第一条命中的容器名正则生效；没有任何规则命中的容器不展开）：`skip: true` = 黑名单；`kinds` ⊂ `script` / `res` / `pna`；`include` / `exclude`；`pna: frames`（默认，拆帧）/ `raw`（原样）/ `skip`。家族默认：`Script*/DX11Effect/Model/Rio` skip，别的 `.arc` 全收。新游戏的容器名不一样（`Rio2.arc` / `Voice3.arc`…）默认就收，不想要的加一条 skip。
- **脚本适配器 `advhd::ws2`**：ws2 指令 → gal-scene/1。台词 / 说话人 / 语音（`char*` 通道）/ 背景人声（`bgv*`）/ 音效 / bgm / 背景（`bg*` 图层）/ 事件图（`ev*` 图层 = `bg.over`）/ 纯色图（`EF_BLACK` 等 = `bg.color`）/ 立绘（`UsePnaPackage` + `DisplayCharacterImage` 的 id 表 + `MoveBackground` 位置 → `stand` 槽位，画 PNA 里那几帧）/ 选项（本脚本跳转 = 带 `when` 的分支，汇合点之后不带；跳到别的脚本的选项 = 一步提示，选了就在这里结束）/ 条件跳转（`SetFlag` + `Condition`）。**全部由 `adapterOptions['advhd::ws2']` 控制**（gal-layout 的 `ADAPTER_RULES` 写进 config，漂移守卫比对）：`layers` `colorImages` `channels` `speaker` `text` `fade` `flags`（`values` 默认 `{127: 0}`、`unknown`）`conditions` `conditionalJump` `functions` `skipFiles` `ignoreOps` `movie` `audioExts` `imageExts` `resDir`。
- **没做的东西看得见**：`ExecuteFunction(名字, 字符串, u16 标志号, byte)` 按 `functions` 表（`drop` = 不记，`{ setFlag: N }` = 函数把结果写进标志号（`GetMsgSkip`），别的 = 不渲染并记 `raw` `ExecuteFunction:<名字>` + `stats.skippedFunctions`，表里没有的名字走 `default`）；没映射的指令记 `raw`（`ignoreOps` 里的布局 / 计时 / 内部状态只计数进 `stats.ignored`）；解码到不认识的指令就停（`stats.truncated` 带偏移和 opcode），脚本照常打开。播放页右下角「立绘/特效等 N 条指令暂未渲染」点开能看到按指令名汇总，`stats.unresolved` 是缺的资源（容器没给全时语音 / 图都会报在这里）。
- **指令的依据：AdvHD.exe 本身**（逆向笔记没写 ws2，这部分是这次直接反编译 exe 得到的，方法：Ghidra 12.2 无界面分析 + 全程序反编译，搜 `ror 2`（FUN_140324e60，OpenMP 并行的解扰循环）→ 找到 ws2 加载函数 FUN_140127460 → 解释器主循环 FUN_14008ce80）：
  - 主循环读一个 opcode，用 `PTR_DAT_1403ea420[opcode]`（操作数**类型表**）读操作数，再调 `LegacyGame + 0x1bb0 + opcode*8` 的处理函数（161 个，在 FUN_140061fb0 里注册）。`advhd-ws2-decode.mjs` 的 `OPCODE_LAYOUTS` 就是这张表导出来的整张表（205 项），**201 个剧情 / 辅助脚本全部正好读到 FF（FileEnd）+ 8 字节尾巴**。
  - 这纠正了之前用社区表（针对 2.11）的错：SetBackground 少读了 2 个字节，解码器把它们当成一条假的 `Condition(kind 1)`（4455 处）；`0xAF` / `Condition` 的「变长」也是社区表的猜测——引擎里 Condition 永远是 5 个操作数、`0xAF` = (u16, u16, f32 × 4)，不存在 `0x7D`。
  - **处理函数读过的**（语义不是猜的）：`Condition`（标志 = 布尔位图，类型最高位 = 比较浮点寄存器；成立往下走，不成立去 p1（else）或 p2）、`SetRegister`（0x09，浮点寄存器 = / += / -= / *= / /=，位 0x80 = 值来自另一个寄存器）、`SetFlag`（值 == 1 置位）、`Unk65` = **过渡**（`%Transition%`：u16 层组、u8 类型、时长秒、遮罩图文件名）、`MoveBackground`（组 0 = 基准位置 x, y, z；位掩码 = 哪些浮点参数是寄存器）、`DragBackground`（把图层一组属性读进寄存器）、`Effect1`（给图层属性开「从 0 到目标值」的动画：种类 u16、缓动 u8（0..30，Penner 那一族：线性 / sine / quad / cubic / quart / quint / expo / circ / back / elastic / bounce 各 In / Out / InOut）、位掩码、5 个目标 / 时长浮点、重复、延迟；增量累加，播完偏移留着）、`ConditionalJump`（把当前位置压成返回点再跳到第二个目标）。
  - 游戏 Lua（`dec/LegacyGame.lua`）给出标志含义：`127` = 相册 / 回放模式，`999` = `GetMsgSkip` 写的「正在快进」，正常阅读都是 0；`ExecuteFunction(名字, 字符串, u16 标志号, byte)` 的标志号就是函数把结果写进的标志。
- **特效**（`Effect1`）：种类 1 = 位置偏移 (dx, dy)——背景 / 事件图上的是**长背景图的平移**（`bgPan`：背景按原尺寸摆，基准位置 = `MoveBackground` 组 0，平移 = 寄存器里的目标，时长 / 缓动 / 延迟照原样）；立绘上的是**晃动 / ST_QUAKE 抖动**（`standMove`：同一步里的一串小动画叠加）。播放器（gal-player.js / gal-stand.js / gal-engine.js 的 `easeOf`）实现了 `bg.pos` / `bgPan` / `standMove`。种类 0 = **图层颜色 + 透明度**（读过绘制代码核对，和推测一致，所以没改代码，仍记 raw `Effect1:kind0`，样本里 438 处：st 403、ev 33、bg 2）：图层 +0x3c / +0x40 / +0x44 / +0x48 四个浮点 = (R, G, B, A)，创建图层时 RGB = 1、A = 帧记录里的透明度；绘制函数（FUN_1400c0040）把它们各自夹到 0..1 后写进着色器常量 `g_Color`，A 再乘上图层整体透明度——是**乘色（调制）**，不是叠加。`Effect1` 种类 0 的四个属性（0..3）就是往这四个浮点上加 `目标 × 缓动(进度)`；`MoveBackground` / `DragBackground` 的组 6 读写的也是这四个值。脚本里的写法是先用 `SetRegister` 把 4 个目标放进寄存器 5..8（位掩码 240 = f0..f3 是寄存器）。没做的原因是播放器还没有图层染色（需要 canvas 乘色 / CSS 滤镜），不是语义不明；别的种类没做，记 raw `Effect1:kind<N>`；`Effect2`（停止效果）只计数；`Effect3` / `Effect44` / 下雨 / 烟雾等记 raw。
- **做了近似的**：计时器（`SetTimer` 秒数 + `StartTimer` → `wait`，`timers` 可关 / 封顶）；过渡的类型（0 / 9 / 22 / 23 / 25 / 100）和遮罩图都近似成同样时长的淡入淡出，类型 / 遮罩记进 `stats.transitions` / `stats.masks`。
- **没做的东西看得见**：`ExecuteFunction` 按 `functions` 表（`drop` = 不记，`{ setFlag: N }` = 函数把结果写进标志号，别的 = 不渲染并记 `raw` `ExecuteFunction:<名字>` + `stats.skippedFunctions`，表里没有的名字走 `default`）；没映射的指令记 `raw`（`ignoreOps` 里的布局 / 计时 / 内部状态只计数进 `stats.ignored`）；解码到不在引擎表里的指令就停（`stats.truncated` 带偏移和 opcode），脚本照常打开。播放页右下角「立绘/特效等 N 条指令暂未渲染」点开能看到按指令名汇总，`stats.unresolved` 是缺的资源。
- **CG 画廊**：游戏的画廊页逻辑在 Lua（`menu_gallery.lua`）里，没有搬；但 `Rio.arc` 的 `CG_PAGE.ws2` 就是画廊的查表（518 个 `openCgBrowser(图)` + 页码寄存器 105 的 Condition），默认只展开这一个脚本，适配器按「画廊」读成一页页 CG（每个 CG 一步，图 + 名字，页码当说话人；`gallery` 选项可调）。回放 / 标题 / 设置 / 存档界面没做（界面逻辑，不是剧情数据）；回放等价于脚本列表本身。
- **库封面**：游戏目录里的 `Manual` 目录（普通目录，名字不分大小写；不是 `Manual.arc`）里按名字排第一的图片 = 整个 G 的封面（gal-layout 的 `cover` 规则，`fromMedia`，路径 `~/Manual/…`）；没有这个目录 = 没有封面。
- **视频**：`PlayMovie ED_XX.DAT` 的文件不在 arc 里（样本包也没有）。游戏目录里有 `movie` 目录时 gal-layout 把它加进资源根和适配器 `extraDirs`，按同名找（`movie.exts` 含 `dat`）；`.DAT` 的实际封装没有样本，浏览器能不能放不确定（Content-Type 是 octet-stream）。
- **补指令 / 补格式**：新游戏遇到引擎表里没有的 opcode → 用 Ghidra 从那个版本的 exe 里导出 `PTR_DAT_1403ea420`（类型表）更新 `OPCODE_LAYOUTS`；arc 格式不同（加密等）→ 在 `containers.mjs` 加读取方式；游戏自己的 `ExecuteFunction` → 在 `functions` 里加映射。
- **仍然是推断 / 没验证的**（样本缺 Chip3/4/6/7、全部 Voice、Model 这几个 arc，立绘 / 背景 / 语音只有合成数据的测试）：
  - `MoveBackground` 组 0 的 (x, y) 的**原点 / 锚点**（我假设是图层左上角在 1280×720 舞台里的位置；引擎里画图用的是一整套 3D 矩阵，没逐行读）；`bgPan` 的方向 / 距离是照 `Effect1` 的累加算的，但长图的实际尺寸没有样本核对。
  - 立绘 PNA 里的帧到底长什么样：**样本里没有立绘 PNA**（缺 Chip3 / Chip4 …，只有 SysGraphic 的 UI 包），下面「已读」的来自 `DisplayCharacterImage`（FUN_14006bd00）/ PNA 读取（FUN_14011bdc0）/ 帧图层创建（FUN_140115930、FUN_1400b4a20）/ 绘制循环（FUN_140115ae0）的反编译，「没验证」的是立绘包里的具体内容。
  - **已读（PNA 记录 40 字节）**：u32 种类（0 = 图，1 / 2 = 组开始 / 结束标记）、i32 id（< 0 = 没有图像）、x、y、w、h、**u32 模式**（引擎按它给帧建图层：3 / 8 / 10 / 0x15 = 特殊图层，其余 0；UI 包里全是 0）、**f64 = 这一帧的透明度**（不是缩放：引擎存进图层 +0x48，画的时候乘进着色器 `g_Color.a`；UI 包里 1.00 / 0.99）、u32 数据大小；PNG 数据按顺序跟在记录表后面。WPAP / WPAS 是另一种魔数（`+0x7c = 1`），PNAP / PNAS = 0。
  - **已读（`DisplayCharacterImage [图层, A, u8, 个数, ...帧序号]`）**：序号是帧数组的下标；每个序号先建好那一帧的图层（种类 ≠ 0 的组标记帧建不成 = 引擎报错，所以脚本里不会列它）。A = 0：只加；A = 1：没列出来的帧**藏起来**（属于「组」的帧例外）；A = 2：没列出来的帧**销毁**。LPSL 的 2502 次调用全是 `[图层, 2, 1, 3, 29, 26, E]`（E = 1…20 的表情序号，前面总是先 `UsePnaPackage` 重新建同一个图层）。适配器把 A ≠ 0 都当成「只剩列出来的」，A = 0 当成在已显示的上面加。
  - **已读（绘制顺序）**：绘制循环是 `for i = 帧数 - 1 … 0`——序号**大的先画（在下面），小的后画（在上面）**，和脚本里列的顺序无关。适配器按序号从大到小排 parts。每个 part 带 `alpha`（帧的透明度，< 0.98 才写）；播放器（gal-stand.js）按它画。
  - **已读（帧的混合方式 = 记录里的第 7 个 u32，腮红「黑斑」的原因）**：引擎按这个值给每一帧选图层种类（FUN_140115930：3 → 种类 8，8 → 0x11，10 → 0x12，0x15 → 0x13，其它 → 普通），种类再去查混合状态表（FUN_1400b55f0 的表 + FUN_1400054f0 里建的 D3D11 混合状态）：种类 8 / 22 → 状态 2 = **正片叠底**（Src = DEST_COLOR，Dest = INV_SRC_ALPHA）；0x11 / 23 → 状态 3 = **滤色**（Src = INV_DEST_COLOR，Dest = ONE）；0x12 / 24 → 状态 4 = **加色**（SRC_ALPHA，ONE）；0x13 → 状态 5 = **减色**（ONE，ONE，REV_SUBTRACT）；种类 6 → 加色，20 → 直接覆盖；其它 = 普通 alpha 叠加。所以腮红 / 阴影 / 高光这类帧按普通叠加画就是一块不透明的暗斑。适配器把 3 / 8 / 10 / 0x15 翻成 `part.blend = multiply | screen | add | subtract`，gal-stand.js 用 canvas 的 `multiply` / `screen` / `lighter`（加色）/ `difference`（减色，**近似**：暗处一样，亮处不同）画。
  - **这一条的诚实说明**：以前我一直把这个 u32 当「没用的 0」丢掉（UI 包里确实全是 0），也没有立绘 PNA 样本，所以这个问题反复出现；这次是读了引擎才知道。**没验证**：LPSL 的腮红帧是不是 mode = 3（没有 Chip3 / Chip4 的 PNA）；混合是对着 stand 那张 canvas 做的（引擎是对着整个场景做），腮红帧都压在身体上所以一样，帧如果伸出身体之外会多出一块。自测里用 ImageMagick 的纯色帧核对了像素（红 × 50% 灰 = (128, 0, 0)，普通叠加会是灰色）。
  - **没有图的帧不算「没查到」**：`index.json` 每帧带 `kind`——`image`（PNG）/ `empty`（没有数据）/ `group`（标记）/ `unsupported`（有数据但不是 PNG：原样写成 `<序号>.bin`，开头 8 字节记在 `magic`）；`stats.pnaFrames` 按种类计数，`unsupported` 另记进 `stats.unresolved`（`pna-frame-format:<包>#<序号>(<magic>)`）。序号超出帧数才是 `pna-frame:<包>#<序号>`。
  - **旧缓存陷阱（真实发生过）**：容器展开出来的 `.advhd` / PNA 目录是缓存，签名 = 大小 + mtime + 规则指纹 + `CONTAINER_FORMAT_VERSION`。解码器 / 展开格式一变，**必须**把这个版本号加一，否则已展开过的游戏会一直用旧解码器的结果（指令数、Effect1 参数个数、立绘帧文件名都对不上）。这次升到 3：下次浏览会重新展开。诊断时先看 `instructions`——LPSL `021_00` 现在是 1203 条；你贴的诊断里是 1222 条，应该是旧解码器留下的缓存（旧解码器把 SetBackground 多出来的 2 个字节错当成指令；这是推断，没有拿到你那份缓存文件核对）。
  - **PNA 帧里嵌 PNG 是样本为准**：`SysGraphic.arc` 的 UI 包里帧确实是内嵌 PNG（逆向笔记 TODO 第三轮「帧只是图片名引用、像素在外部」和样本不符）。
  - `Effect1` 的最后一对（u16 重复次数、浮点延迟）只处理了延迟；缓动 22-30（back / elastic / bounce）是标准公式，没逐个对着反编译核对（0-21 核对过）。
  - 变量 / 标志 / 寄存器在真实游戏里是跨脚本持久的（存档里），这里每个脚本从默认值起；没有默认值的标志按 `flags.unknown`（默认真），所以脚本里依赖前面剧情的分支走的是「默认那条」。

## KiriKiri Z（Hxv4 加密的 XP3，`krkr::scn`，gal-layout 2.34.0）

**现状**：剧本 + 台词 + 说话人 + 语音 + BGM + 背景（PNG / JPG）+ 立绘（PIMG 分层图，TLG5 图层）+ 事件 CG（TLG6，直接的或藏在 dpak 里的）都有。用 g07（おっぱいスパイ学園）的真实 `scn.xp3` + 采集到的资源在浏览器里走了一遍整条链（导入 → gal-layout → 列表 → 播放，背景 / 台词出来，截图看过）；g08 的 256 个剧本全部能解码 + 适配器解析（41706 句台词）。

### 文件和配置
- `krkr-hxv4.mjs`：读 XP3、解「特殊索引」、按（目录, 名字）找条目、解条目；`psb.mjs`：PSB 读取；`krkr-scn.mjs`：PSB 场景 → `krkr-scn/1` JSON；`adapters/krkr-scn.mjs`：JSON → 场景；`containers.mjs` 的 `format: 'krkr'`：展开 / 虚拟索引 / 取资源。
- **密钥包**（只做「已有密钥包」的一半；从 exe 里取密钥没移植）：`params` 22B、`material` 64B、`key` 32B、`nonce0` / `nonce1` 24B（hex）。放服务端文件 **`<DATA_DIR>/gal-krkr-keys.json`**（数组，一套或多套；按 mtime 重读；每个 xp3 用第一套能打开的）——不放条目配置里是因为 gal-layout 重跑会把条目配置里没声明的字段冲掉，而且密钥是凭据；也可以写在 `config.containers.keys`（优先）。取得方法：xp3-brute 的 `inspect --exe` 加环境变量 `XP3_KEYBUNDLE=1`（见采集的 `krkr-hxv4-kit`）。
- 目录：`<根>/{scn.xp3（场景脚本）, data.xp3 / image.xp3 / fgimage.xp3 / evimage.xp3（图）, voice*.xp3（语音）, *.exe}`。导入页「Gal 游戏」下拉选「KiriKiri Z」，改 id / title，再跑 gal-layout（它认 scn.xp3 里有 Hxv4 描述符）。
- 展开：`scn.xp3` 里的 PSB 解密后压成 `<根>/arc/script/scn/<脚本>.krkr`，同时把剧本引用的图 / bgm / 语音名写进 `<根>/arc/refs/scn/names.json`。**文件名是哈希，列不出来**——虚拟索引 = refs 里的名字 × 扩展名（图 png / jpg / jpeg / webp / bmp；声音 ogg / opus / wav / mp3）算名字哈希，在每个资源 xp3 的特殊索引里命中的才进 `arc/res/<名字>.<扩展名>`，取出来时才解密。所以剧本没引用的资源（UI 之类）看不到。
- 脚本逻辑名：PSB 自带 `name`（`sc_2_st01.txt`），展开后的脚本叫 `sc_2_st01`；条目在 xp3 里的名字 = `<name>.scn`（根目录）。

### 脚本怎么读（g08 / g09 的 521 个剧本看出来的）
- **立绘位置 / 缩放（照引擎字节码推的）**：引擎的 TJS 在 `data.xp3` 里是编译过的 TJS2 字节码（`TJS2100`，几百个；采集 v1.13 起把 ≤256KB 的条目都收了），我写了个反汇编器对出来：`KAGEnvImage` / `EnvGraphicBase.calcAffineMatrix` / `calcLevel` / `interlvoffset`。结论：画布中心 = 舞台中心 + f × (xpos + xoffset, ypos + yoffset) + (leveloffset 的 x, −y)，缩放 = f；f = 100 ÷ (100 + zpos)（透视投影，`CAMERAOFFSETZ = −100`：zpos −50 = 手前 = 2 倍，+51.5 = 奥 = 0.66 倍，−55.6 = 目前 = 2.25 倍）；图 1:1 贴在 1920×1080 的舞台上；`xoffset` / `yoffset` 来自 `fgimage.xp3` 里的 `<名字>.stand`（`[%["xoffset"=>48,"yoffset"=>392,"leveloffset"=>[[0,0],[0,0],[-40,-237]],…]]`，虚拟成 `<名字>.stand.json`）；脚本动作里的 `leveloffset` = `#x0,y0,x1,y1,x2,y2`（层级 奥 66 / 前 100 / 手前 200 / 目前 225 各一对，按 zorder = 100 × f 在相邻层级间插值，层级数不够取最后一对，引擎里还会乘 100 ÷ zorder 再被透视放回来，所以等于屏幕像素）。**之前把 leveloffset 的第 4 项当缩放百分比是错的**（它是 y 偏移，每个角色一个常数 44~228）。验证：g01 的 8 个角色 8163 个立绘样本，按这个公式头顶落点最集中（−150 ~ +22，另外几种符号组合是 +11 ~ +397）；`sc_2_st01` 第 7 步浏览器里渲染出来是头顶贴舞台上沿、腰部以上的构图。**没验证的**：y 方向的符号是统计出来的（引擎字节码里 RIGHTHAND 翻转的细节没完全对上），ypos 取正（手前 + ypos 200~300 时脸才在屏幕里）；`order` 只当绘制顺序；脸窗（facexoff）不做。
- **诊断中心**（`diag-center.mjs` + `web/static/gal-diag.js`）：浏览页「更多」里有「诊断按钮」总开关（本机偏好 `gal.diag`，默认关）；打开后每张卡片左上角有个「诊」小按钮——**它只负责打开诊断窗口，不计算任何东西**。窗口里列出支持的诊断（名字 / 说明 / 开销 轻·中·重 / 参数），**点某一项的「运行」才请求服务端**，重的先确认、运行中可取消。结果统一格式 `{ summary, sections: [{ title, columns, rows }], notes }`，界面只有一份渲染（表格 + 复制为文本 + 下载 JSON），服务端加新诊断（`DIAGNOSTICS` 里加一项）不用改界面。接口：`GET /api/library/items/gal/<id>/diagnostics?scope=card|item|global`（只列出）/ `POST …/diagnostics/<诊断 id>`（`{ node: { type, id }, params }`）。现有三项：**缩略图候选与过滤**（脚本卡片：每个候选的来源规则、容器内原始大小、转换后大小、宽×高、被哪条 thumbSkip 丢掉 / 留下；会把候选图从容器里解压出来量，所以「中」开销；目录卡片暂时只列规则）、**配置检查**（配置警告 + 关键配置当前值）、**缓存占用**（五个缓存目录的大小）。测试：`fe-gal-diag-selftest.mjs`（浏览器，端口 8164）。
- **台词里的行内控制码**（`krkrSegments`；256 + 265 个剧本里统计出来的，全部识别，解析后没有残留）：`%f字体名;`（切字体，`%fuser;` 切回）忽略；`#00RRGGBB;` / `#RRGGBB;` 设颜色（♥ 是 `#00ff80c0;` = 粉色 `#ff80c0`），`#;` 恢复；`%150;` 之类的 `%数字;` 忽略（猜是文字速度，没对过引擎）；`[读音]汉字` = 注音，读音在前、只对后面一个字（`[う]宇[さ]佐[み]美` = 宇佐美 うさみ），读音只认假名，别的方括号原样保留。
- **g07 的 Live2D**：脚本里 ev 图层叫 `ev_mv001_02r5s`（不带 `.l2d`，带 139 个 `variables`），模型包在 `live2d.xp3` 里叫 `ev_cg001_02.l2d`（`ev_mvNNN_MM` ↔ `ev_cgNNN_MM.l2d`）；包里的动作文件就叫 `ev_mv001_02r1` … `r7s`，`variables` 的 139 个键和 cdi3 的参数名全部对得上（g07 的 `ev_cg001_02.l2d` 实测）。适配器：ev 层带 variables 且 `ev_cg….model3.json` 在索引里 = 输出 `live2d`（motion = 图层名，loop），否则当静态图。真实 g07 `sc_4_001_01h` 第 169 步浏览器里渲染出来了（含马赛克）。
- **什么算 Live2D 场景（おっぱいスパイ学園，对过全部 265 个脚本）**：只有 ev 层文件名是 `ev_mv<编号>_<序号>[r<n>][s|h]…` 并且带 `options.variables` 的步才是 Live2D（35 个脚本、35 个模型，live2d.xp3 里有 25 个）；`evcg…` / `eved…` 都是静态 CG，同一个脚本里两者交替出现是游戏本身的设计（如 sc_4_001_01h：第 0–167 步静态 CG，168 步起 `ev_mv001_02r1…`，中间穿插 `evcg001_02r5` 之类的静止帧）。注意：① 动作文件名的前缀不统一（`ev_cg001_02` 里是 `ev_mv001_02r1`，`ev_cg003_02` 里是 `mv003_02r1`），`pickMotionFile` 去掉 `ev_` 前缀、不分大小写再对一次，以前后者对不上、整段不动；② 后缀可以是 `r2h2`（字母数字交替）；③ 模型包不在 live2d.xp3 里的（`ev_cg003_41` 等 10 个）退回静态 CG。
- **Live2D 求值对着真正的 Cubism Core 核对过**：krkrlive2d.dll 里静态链接了一份 32 位 x86 的 Cubism Core（`csm*`），`scripts/dev/cubism-oracle/oracle.py` 用 unicorn 直接执行它当标准答案，和 `web/static/gal-moc3.js` 比顶点位置 / 绘制顺序 / 不透明度（`--dll <krkrlive2d.dll> --moc <xxx.moc3>`，DLL 和 moc3 是游戏文件、不进仓库）。查出并补上了三处：① **混合变形（blend shape，moc3 4.2）**：弯曲变形器 / 网格上挂「参数 → 偏移量」（每个绑定 3 个关键点，基准点偏移 0；目标序号是弯曲变形器的序号，不是变形器总表序号），偏移加在平时的关键形态插值结果上；② **混合变形约束**：个别绑定的偏移量要再乘「约束参数 → 倍率」的折线（`ev_cg001_02`：Param58 0→1 倍率 1.0→0.5），有约束的参数另有一个关键点更密的绑定（序号 +1），也由同一个参数驱动；③ **参数贴近关键点吸附**：离关键点不到 `0.1^小数位数`（按 float32 比较）就当正好在关键点上。以前没有这三项，ev_cg001_02 / ev_cg003_02 里一部分网格（含打码网格 ArtMesh2）位置不对，插入物（ちん）和大腿的相对位置也就不对；现在两个模型各 100+ 组随机参数 + 全部参数在每个关键点两侧的扫描，顶点 / 顺序 / 不透明度全部对上。没改的：裁剪遮罩（官方遮罩着色器不看遮罩网格的不透明度，我们的一致）、马赛克（着色器照 dll 里的原样）。
- **隐藏的遮罩网格要上传顶点（ev_cg003_02 的 ちん 被肚子盖住）**：模型里有「不透明度 0、只当遮罩用」的网格（ArtMesh37 = 肚子轮廓，反向遮罩 ちん 的 ArtMesh397，把 ちん 被肚子盖住的部分擦掉；贴图 alpha 是真的形状）。渲染器以前只给 renderOrder 里（要画的）网格上传顶点，这些隐藏的遮罩网格的位置是空的，遮罩等于没有，ちん 的龟头就叠在肚子上（像「戳破」）。现在所有网格都上传顶点；遮罩只看形状（官方遮罩着色器不看遮罩网格的不透明度，没改）。对着 sc_4_003_01h / sc_4_001_01h 的 Live2D 帧（headless Chromium + SwiftShader）看过：龟头不再叠在肚子上，从肚子下面出来；没有游戏里的参照图。
- **Live2D 的马赛克开关**：着色器马赛克网格（userdata3 里 Value=mosaic）和「更多 → 显示马赛克层」共用一个开关，**默认不显示**（要看再打开；改了立即重画，不重取脚本）。只管着色器那层：烘焙在贴图里的格子（如 ev_cg003_02 的 ArtMesh397、底图 psd 组）去不掉。
- **おっぱいバニー学園（g09，同一个 krkr::scn 适配器）的 Live2D**：脚本里 ev 层有两种写法——`mv002_02_00` / `mv001_02r1`（**没有 `ev_` 前缀**，带 variables）和 `ev_cg001_02s.l2d`（options.motions = [{ name: 'main.ev_mv001_02_01', loop: 1 }]，组名.动作名）；包在 data.xp3 里（没有单独的 live2d.xp3），名字多数带 s（ev_cg002_02s.l2d），个别不带（ev_cg001_40.l2d）。以前只认 `ev_mv…` 前缀，所以这个游戏一个 Live2D 都没渲染出来。现在 `krkrMvOf` 前缀可有可无、候选包名 `ev_cgNNN_MM` 和 `…s` 都试，`.l2d` 层的 motions 列表也认；这个游戏的密钥是第二套密钥包（scn.xp3 第一套打不开）。注意：脚本里 `mv001_02r1` 这种写法对应的动作文件（包里只有 `ev_mv001_02_00…05s`）对不上，只带参数静态显示。采集里只收到 2 个 .l2d 包（ev_cg001_02s / ev_cg002_02s），其余 22 个包没样本，没验证。
- `scenes[].lines`：`["startline","vflag",0,"name",说话人,"text",1]` 后面跟的数字 n = 台词 `texts[n - 1]`（46420 / 46420 的说话人对得上）；`texts[i] = [说话人|null, [[null, 文字（\\n 换行）, 字号]…], [{name, voice, type}]|null, 标志, {data: 此刻的图层快照}]`。
- 每句台词自带「此刻的环境快照」（`data`：bg / 立绘 / ev / bgm …），所以适配器不重放 `envupdate`，直接用快照：`bg`（stage，`showmode` 3 = 显示 / 0 = 隐藏）= 背景，`ev`（event）= 事件 CG（盖在背景上），`character` = 立绘（`imageFile.file` = `cha001.stand` + `options { dress, face, pose, add }`，位置名 `posName`：前 / 左 / 右 / 中 …）。
- 没有台词但有「等待 + 画面变了」的（黑屏、换背景）出一个无台词的步。`pre` 里的 `wait` → wait；背景语音（`playvoice` type 2）、`quake` 不渲染。
- 这些游戏没有选项（线性），`nexts` 指向别的脚本 = `scene.next`（指回 `gameloop` 的菜单 = 没有 next，`menuScripts` 可改）。
- 解出来的格式（扩展名命中得到的，内容看过的）：图 = PNG / JPG；BGM / 语音 = OGG；`.stand` = KiriKiri 文本外壳（`FE FE <模式> FF FE`）里的 TJS 字典（脸 / 身体偏移）；立绘 = `.pimg`（PSB：`layers[]` { left, top, width, height, name, visible, group_layer_id } + 每层一张 TLG 资源）；事件 CG = TLG（`TLG0.0sds` 外壳）；视频 = Matroska；`data.xp3` 里还有 `.l2d`（Live2D）。

### 立绘（PIMG）和事件 CG
- **TLG**（`tlg.mjs`）：TLG5（LZSS + 行预测）/ TLG6（Golomb + MED / 平均预测）/ `TLG0.0 sds` 外壳 → RGBA → PNG；移植自 libtlg-rs 0.2.4（MIT）。真实的 TLG5（立绘图层）和 TLG6（1920×1080 事件 CG）解出来看过，对；测试里 TLG5 用编码器（解码器的逆）逐字节回环，TLG6 没有编码器、只有真实样本。不支持带异或的变体（XXXYYY / XXXZZZ / JKMXE8）和 TLG6 的外部 Golomb 表。
- **立绘 = `.pimg`**（PSB，`krkr-pimg.mjs`）：`width` / `height` 画布 + `layers[]`（`layer_id`、`name`、`left`、`top`、`width`、`height`、`visible`、`layer_type` 0 图 / 2 组、`group_layer_id`）+ 每层一张 TLG（`<layer_id>.tlg` → 资源）。**身体层（dress）没有五官**（和 BGI 一样），表情在「表情差分」组里一层一个，腮红 / 眼镜另有层。脚本里 `options = { dress, face, pose, add }`：按层名选层，**画的顺序 = dress → pose → face → add 各项**（g07 的 PIMG 合成对过：反过来脸会被身体盖住）；`add` 用 `:` 隔开多项（`頬:眼鏡`）；**映射表 = `.sinfo`**（每个立绘一份，KiriKiri 文本外壳里的 TSV，containers 虚拟成 `<名字>.sinfo.json`）：`dress <服装> diff <pose> <层名|ダミー>`（服装 + pose → 身体层；pose 有 基本 / 弓 / HG / 髪かきあげ / 腕上げ…，ダミー = 这个组合没有图）、`face <表情> <表情差分/层名>`（取最后一段，如 `困惑` → `困惑・呆れ`、`恥じらい` → `恥じらい、照れ`）、`add <值> <层名|ダミー>`（`頬` → `頬（通常）`，`頬なし` / `手裏剣なし` = ダミー = 不画）。g07 的 22 个立绘都有。没有 `.sinfo` / 对不上时才按层名猜：层名按 NFKC 规整后比（脚本是全角括号「頬（照れ）」、PIMG 里是「頬(照れ)」）；「頬」= 层「頬」或「頬(通常)」；「xxxなし」= 不画；`pose`「基本」没有对应的层不算缺。
- containers 把 PIMG 虚拟成 `arc/res/<名字>.pimg.json`（层表，适配器读）、`arc/res/<名字>.pimg/<层 id>.png`（现算：取到时才解密整个 PIMG、取这一层的 TLG 转 PNG，不列进文件索引）、`<名字>.pimg/canvas.png`（整张画布大小的透明图）。**缓存键要带上层 id / 成员名**（以前只有条目 id，同一个 PIMG 的所有层共用一个缓存文件，取到的全是第一层——浏览器里看到整个人叠了两层才发现的）。
- 立绘的位置 / 缩放（**推断**，没有游戏画面对照）：一个角色一个槽位（slot = 角色名）；缩放 = `leveloffset`（`#0,0,0,111,0,-10`）第 4 项的百分比 × 舞台高 ÷ 画布高（真实 PIMG：身体 1948 高 / 画布 2246 高，111% 时 ≈ 舞台高）；水平 = `xpos`，没有按 `posName`（左 -480 / 右 480 / 左中 -240 / 右中 240，其余居中）；缩放后身体不超过舞台高 = 画布底边贴舞台底边，否则（特写）头顶在舞台上方 5%。`leveloffset` 的第 6 项（y）、`zpos`、`order`、`rotate`、`opacity` 都没用。位置不对就用播放器「设置 → 画面 → 立绘」调。
- **事件 CG**：脚本里是 `ev` 层（`evcg001_03u1`）。evimage.xp3 里的条目有三种：直接的 TLG（名字 = 去掉 `ev` 的逻辑名 + `.tlg`）；**重定向文本**（`psb://cg002_30__mzraya.dpak/cg002_30r4.tlg` + 一行 `psb://…/<哈希>.png`，条目自己的名字不是逻辑名也猜不出来，只能靠内容找：containers 读 evimage 里所有 ≤ 2KB 的条目、解码 KiriKiri 文本外壳、按「成员名 = 去掉 ev 的逻辑名」建表）；dpak（PSB，成员 = 完整的 1920×1080 TLG + 一两张 PNG 叠加层）。**重定向条目的名字猜不出来**，但条目 id 的顺序能对上变体名（g07 / g08 的 evimage 上核对过）：条目按名字排序，一个 CG 一组——`cg001_01`（只有底图 TLG）、`cg001_01r1 … r4`（同一张底图 TLG + 各一张 PNG 叠加层）…，后面跟这个 CG 的 dpak（`cg001_01__vkaqky.dpak`，随机后缀）；脚本里的 `evcg001_01r1` 就是其中一个条目 = 底图 + 叠加层（逐帧的特效：表情 / 液体之类）。**对应规则**：同一个 dpak 的重定向条目按 id 排，`rN` = 这一组第一个 id + N；有缺号的组用最近的锚点校准（锚点 = 没有叠加层、底图成员就是 `<组>rN` 自己的条目，名字能直接对上）。g07 有 174 个锚点、g08 有 148 个，170 + 146 个和「第一个 id + N」一致，其余是组里缺了某个 rN，改用最近的锚点就对上；`cg001_01` 的 base / r1 / r2 / r4 渲染出来表情 / 液体逐步增加、叠加层和底图严丝合缝。叠加层 PNG 自带摆放位置：PNG 的 `oFFs` 块 = 左上角在 1920×1080 页里的位置（`vpAg` = 页大小）。containers 把「底图 TLG + 叠加层（按 oFFs 摆）」用 sharp 合成一张 PNG（`ev-composite`；没有 sharp 就只给底图）。不是 `rN` 的后缀（`u1` / `w1` / `s`…）对不上位置，仍用同一个 CG 编号（`001_02`）里已经对上的底图顶替（没有叠加层）；`ev_mv…`（动态版，mpg 视频）没做，`.l2d`（Live2D）见下一节。g07 的采集数据上：856 个 ev 名字里 829 个有图（其余 27 个是采集的 evimage 没收全的 `evcgx…` / `eved…` 之类）。
- **Live2D（`.l2d`，`live2d` 指令，`gal-moc3.js` / `gal-live2d.js`）**：脚本里 ev 层的文件是 `ev_cg001_02s.l2d`（options = `{ motion, motions, loop, reset, variables }`）。真实 g08 的 14 个 `.l2d` 在 data.xp3 里（每个约 22MB，采集收到 13 个；想收全设 `GAL_COLLECT_KRKR_MB=600`）。**`.l2d` 是个 ZIP**：`<名字>.moc3`（Cubism 4，moc3 版本 4 = 4.02）/ `.model3.json` / `.cdi3.json`（参数显示名）/ `.userdata3.json` / `motions/*.motion3.json` / `<名字>.4096/texture_00.ktx`（KTX 1.1，BC7 压缩，4096²）。containers 只读 ZIP 尾部目录，把每个成员虚拟成 `<名字>.l2d/<成员>`（纹理 `.ktx` 虚拟成 `.png`，`model3.json` 里写的就是 `.png`）；取成员时才解密 + 解 ZIP（解密好的 ZIP 留最近 2 个）。纹理 BC7 → RGBA 用 `bc7.mjs`（移植自 bcdec，MIT / 公有领域；和 texture2ddecoder 对过，4096² 一张 1677 万像素逐像素一致），在 worker 线程里解（要 2 秒），再用 sharp 压成 PNG（17MB 左右）。适配器 `krkr::scn`：ev 是 `.l2d` → `live2d { src: <名字>.l2d/<名字>.model3.json, motion, loop, variables }`（底下的背景照常显示；模型取不到记 `unresolved["l2d:<名字>"]`）。
  - **moc3 求值（`gal-moc3.js`，纯 JS，不用官方 Cubism Core）**：移植自 [moc3-rs](https://github.com/MahouTechnologies/moc3-rs)（MIT OR Apache-2.0）：偏移表（版本 1~4.02）、关键形态的多线性插值（第一个绑定的参数变化最快）、弯曲 / 旋转变形器链（含出界外推、旋转变形器在弯曲父变形器下的角度修正）、胶水、部件透明度、绘制顺序组、4.02 的乘色 / 屏幕色。**混合形状参数（4.02 的 blend shape，这个模型有 15 个绑定）没做**（moc3-rs 也没做完）；物理 / 姿势 / 表情 / 口型 / 眨眼 / motion 的淡入淡出没做。
  - **渲染约定（真实模型对过）**：顶点 y 向下，画布像素 = 位置 × pixelsPerUnit + 画布原点；UV 直接用，纹理按解出来的原样（第一行在上）——四种翻转组合各渲染一遍，只有这一种是连贯的画面。剪裁蒙版（clipping mask）：蒙版网格的纹理 alpha 取并集，**不乘不透明度**（Cubism 里不透明度 0 的蒙版照样剪裁；moc3-rs 乘了，会把被反转剪裁的网格画出来）；flags bit3 = 反转（只画蒙版之外）。混合：普通 = 预乘 alpha、加 = (ONE, ONE)、乘 = (DST_COLOR, ONE_MINUS_SRC_ALPHA)。
  - **动作 / 参数**：motion3.json 的曲线（线性 / 贝塞尔 / 阶梯 / 反向阶梯，`AreBeziersRestricted` 两种）每帧写参数；脚本的 `motion` = 动作文件名（去掉 `.motion3.json`），或 `r0 r1 r2 r3 r3h r5 r5s` 这种简写 = 「…_00 / _01 / _02 / _03 / _03h / _05 / _05s」（ev_cg001_02s 的 7 个动作文件正好对上）；`variables` 的键是**参数显示名**（cdi3 的 Name，如「角度 X」，g08 的 113 个键全部对上 Id），值是动作之前的初始参数；`loop: "true"` = 循环，没写 = 播一遍停在最后一帧。
  - **马赛克（引擎代码里查到的）**：`plugin/krkrlive2d.dll`（采集时收的引擎插件，32 位）里有 Live2D 的着色器源码字符串和马赛克逻辑。每个模型的 `<名字>.userdata3.json` 里把一个 ArtMesh 标成 `{ Target: "ArtMesh", Id: "ArtMesh485", Value: "mosaic" }`——就是那块纯绿色（64, 255, 0）的「●マン」网格。插件对这类网格换成马赛克着色器：把**到这个网格为止已经画好的画面**拷一份，按格子取样（`texCoord = ceil(v * param) / param`，v = 屏幕坐标），alpha 恒为 1，网格的形状 + 剪裁蒙版（被「●♂」反向剪裁）决定哪里打码；网格自己的纹理不看。`param = (画布宽, 画布高) / 格子大小`，格子大小是 dll 里模型类构造函数给的默认值 **16**（反汇编读到的：`mov [edi+0x120], 0x41800000`，浮点 16.0，x / y 各一个；另有一处会从别的对象拷值进来，可能是脚本 / TJS 能改的格子大小——样例脚本没用，没做）。`gal-live2d.js` 按这个做：先 `copyTexSubImage2D` 拷画面，再用马赛克着色器画这个网格。对过：cg001 的绿块变成胯部的像素马赛克。
  - Live2D 只出现在 g08 的 `dummy_l2d.txt` / `dummy_001_01h.txt`（Live2D 样例脚本）里，正式剧情用的是普通 CG；g07 的 `live2d.xp3`（36 个包，21~84MB）没有脚本引用，名字不知道，没做。
- 密钥只验证了 g07 / g08（采集里的 g08 / g09）两个游戏的 scn.xp3、以及它们的 data / image / voice 等 xp3 的索引（同一套密钥包都能解开）；别的 KiriKiri 游戏要自己的密钥包。
- **转场**：脚本里 envupdate 的 `"trans", {method, time, rule}`（g07：crossfade 6k+ / universal（带遮罩图 map31 等的擦除）1.8k / mosaic / ripple / rotateswap 个位数；时长 50~1500ms）→ 换背景 / 事件图时的 fade 秒数（全部近似成淡入淡出，方式 + 遮罩记进 `stats.transitions`；选项 `transitionMax` 封顶 3 秒，0 = 不要转场；没写时长的转场不淡）。
- **镜头动作没做，而且数据里没有那种东西**：真实脚本（g07 / g08 的 521 个）里背景（stage）/ 事件图（event）上**没有 MoveAction**（只有立绘上的 RandomAction / SinAction 抖动，纯装饰，没做）；背景 / 事件图上只有静态的 `xpos` / `ypos` / `zoomx` / `zoomy`（例如背景 `bg01` 2320×2960 的 ypos = ±2420、事件图 xpos = ±1058 / zoom 150…），其中缩放能对上（`ubg01` 3000 宽 × 64% = 1920；`bg38` 2320 × 83% ≈ 1920），但位置的原点 / 单位对不上（按图中心算，缩放后的背景放不满舞台），没有对照图没法验证，所以不渲染，大尺寸背景仍按铺满显示。
- `krkr-hxv4.mjs` 的细节：特殊索引 = XChaCha20-Poly1305 + zlib（nonce 由 Hxv4 描述符 kind 低位选）；条目内容 = XOR，由 params + SHAKE256(material) 的控制表生成 128 个小虚拟机程序按 entry_key 算（`Hxv4Filter`）；名字 = BLAKE2s-256(UTF-16LE(名字 + "xp3hnp"))，目录 = SipHash-2-4（小端存放）；移植自 xp3-brute 0.3.7（MIT）。g08 / g09 的 `scn.xp3`（265 / 256 条）全部解密并通过 adlr 校验、和 xp3-brute 的输出逐字节一致。
- `KRKR_SAMPLE=<含 scn.xp3 的目录>:<密钥包.json>` 给 `gal-krkr-hxv4-selftest.mjs` / `gal-krkr-selftest.mjs` 再多跑一段真实样本（样本和密钥不进仓库）。

## Liar-soft codeX RScript（.xfl + .gsc；`rscript::gsc`，game.id = `rscript::<游戏>`）

誰ソ彼のシェイプシフター（RScript 1.11.0.3）。格式和解释器移植自 [vn-web-engine](https://github.com/SirOlaf/vn-web-engine) 的 `src/formats/rscript` / `src/engines/rscript`（MIT；对照过 GARbro 的 `ImageWCG.cs`）。真实 g10 的 64 个 `.gsc` 全部解码 + 执行（9213 句台词），没有未知操作码。

- **目录**：`<根>/{scr.xfl（脚本）, grpe.xfl（背景 + 事件 CG，1920×1080）, grpo_bu0 / grpo_bu1.xfl（立绘，每张 1920×1680 的整张画布：身体 / 表情 / 嘴各一层）, grpo_cu.xfl（过场）, grpo_ef.xfl（特效屏）, grpo_ex.xfl（缩略图）, grpo.xfl（名牌）, voice.xfl（里面嵌套 1.xfl … 7.xfl = 语音分库）, wav.xfl（音效）, bgm.xfl（PCM）, mov/*.mpg, *.exe}`。
- **XFL**：`LB` 01 00 + u32 目录字节数 + u32 条目数 + 条目 × 40（名字 32 字节 CP932 + 偏移 + 大小）；条目是 `.xfl` 的会再读一层（嵌套）。**GSC**：9 个 dword 的头 + 代码 / 字符串 / 数组 / 标签；指令 = u16 操作码 + 操作数（表达式族高 4 位非 0）。**WCG**：`WG` + 标志（版本 1；两个 16 位平面 / 四个字节平面）+ 调色板 + MSB 位流（游程 2~17），像素 B G R + 透明字节（0 = 不透明）→ PNG（A = 255 − 透明字节；放 decode worker，不卡主线程）。**声音**：`voice` / `wav` 里是带 Vorbis ACM 外壳的 WAVE（fmt 标签 0x6771），`data` 里就是完整的 Ogg Vorbis → 取出来就是 `.ogg`；`bgm.xfl` 里是 PCM 的 `TrackNN.wav`，原样。
- **展开 / 虚拟索引**（`config.containers.format = 'xfl'`，只支持 hybrid，不 flat）：`scr.xfl` 里的 `.gsc` **执行一遍**（`rscript-run.mjs`）→ 事件流（`rscript-gsc/1`）展开到 `<根>/arc/script/scr/<脚本号>.rscript`；资源只在虚拟索引里：`arc/res/<档案名>[/<分库>]/<编号>.png | .ogg | .wav`，被请求时才转。**执行**：u16 操作码解释器（变量 / 寄存器是带符号 16 位字，未知值按 0）；调用别的脚本（`0x0f`）和局部调用（`0xc8`，立绘 / 台词的「宏」就是这样）**内联执行**；选择（`0x0e`）每个选项走到「汇合点」（所有分支都经过的第一条指令），汇合点之后只留一份；`goto`（`0x0c`）= 这个脚本到此为止（`scene.next`）；死循环有步数 / 事件上限（`run.truncated`）。**bootstrap**：引擎启动时设好的各层资源目录 / 锚点（`0x79` / `0x26`）不在每个脚本里，展开时先找一个跑完有 ≥ 10 个目录的脚本，把它的目录 / 锚点当作所有脚本的初始状态。
- **适配器映射**（`adapters/rscript-gsc.mjs`）：台词（说话人 / 语音号 / 文本；`|汉字[かな]` 或 `汉字[かな]` = ruby，`^N` 换行，`^C ^B ^I ^S ^D ^F ^L ^V` 样式标记去掉；`0x52` 接在上一页后面）；背景 / 事件 CG（`grpe/<编号 4 位>.png`，1 层 = 事件 CG）；立绘 = 每层一个槽位 `L<层号>`，**锚点 cx / cy = 1 → x / y 是图的中心**（真实脚本里立绘层全是 (1, 1)），移动（`0x21` 绝对 / `0x22` 相对 / 目标 0 = 所有层、> 100 = 编组）只要落点；`grpo_cu` = 铺满的叠加层；bgm = `bgm/Track<NN>.wav`；音效 = `wav/<号 4 位>.ogg`；语音 = `voice/<号>.ogg`，号 ≥ 10000 = 分库 `voice/<号 ÷ 10000>/<号 mod 10000>.ogg`；选择 = choice + 带 `when` 的分支。
- **没验证**：没有游戏截图对照——立绘位置直接把「锚点 + (x, y)」当舞台（1920×1080）坐标，叠放顺序 = 出现顺序（不是引擎的层序）；`^C` 颜色（调色板在 exe 里）没做；转场 / 抖动 / 闪屏 / 按钮 / 存档界面不做；`mpg` 视频不播；脚本之间的变量（旗标）从 0 开始，所以靠旗标分支的地方走的是「值为 0」那条；`voice.xfl` 的嵌套分库（1.xfl … 7.xfl）只用合成数据测过，真实 g10 的采集里只有头 8MB，没验证过。
- 测试：`node scripts/dev/gal-rscript-selftest.mjs`（合成的 XFL / GSC / WCG / Vorbis ACM 夹具：格式、执行、适配器、containers、gal-layout；`RSCRIPT_SAMPLE=<游戏根>` 时再把真实 scr.xfl 的所有脚本过一遍）。

## Unity「GameMaterial」系（data.dsm + .psm；`unity::dsm`，game.id = `unity::<游戏>`）

気になるあの娘はえろちゅーばー！（Calcite，Unity Mono，`Assembly-CSharp.dll` 没混淆，用 IL 反汇编对照过）。脚本不在 Unity 资源包里，而是 `GameMaterial/data.dsm`；图 / 声音是磁盘上的普通文件。

- **目录**：`<游戏>/GameMaterial/{data.dsm（加密脚本）, env.cof（加密的品牌 / 标题）, bgimage（背景 `b_*` + 事件 CG `ev_*`）/ fgimage（立绘 `CHAxx_pN_MM_a_K`，1920×1080 整张画布）/ endingdata / … 的 *.psm, voice / sound（bgm）/ se 的 ogg, system/*（StandPos / name / bgm …，明文）}`。gal-layout 的 base = `GameMaterial` 目录。
- **data.dsm / env.cof**：.NET Rijndael = AES-256-CBC（PKCS7），密码 `pass`，盐 UTF-8「saltは必ず8バイト以上」，PBKDF2-HMAC-SHA1 1000 轮取 48 字节（前 32 = key，后 16 = IV），输入是（带 BOM 的）base64 文本。`system/*` 不加密。用真实文件验证过（data.dsm → 409838 字符，32472 行）。
- **.psm** = PNG，第一个字节 `0x89` 被改成 `0xED`。hybrid 虚拟索引：每个 `.psm` 一个 `<base>/arc/res/<名>.png`（flat），被请求时改回首字节。
- **展开**（`config.containers.format = 'dsm'`，只支持 hybrid，flat）：`data.dsm` 解密后按章节切开写到 `<base>/arc/script/data/<序号>_<章节>.dsm`：边界标签 `*EpNNN` / `*chaN_ex` / `*chaN_end`（真实 g09 共 13 段）；每段第一行 `;//@dsm {"id","next","labels"}`，labels = 这一段里引用、但在别的段里的标签 → 段名（跳转 / 选项用）。**特殊路线**（所有选择都选同一个女主才进的 `*chaN_ex`）是单独的一段，不接在主线上（脚本里是 `[if exp="ChaNflg == 3"][jump]`，变量只由选项累加，播放器不模拟）。
- **适配器映射**（`adapters/unity-dsm.mjs`）：KAG 风格标签——文字 = 直接写的行，`[cpg]` / `[cpg1]` 换页（一页可以几行）；`[OnName num=…]` 说话人（只管这一页，颜色取 `system/name`）；`[pv f="Yume001]` 语音（注意只有开头引号）→ `voice/Yume001.ogg`；`[BG g=…]` / `[Event g=…]` 背景 / 事件 CG（`black` / `white` = 纯色，带 `rule` = 淡入淡出）；`[FG f="名" f="序号" pos=…]` 或 `[FG g=“名" f=序号 pos=…]`（引号可以不成对）→ `fgimage/<名>_a_<序号>`；`[FO layer="A"]` 清立绘；`[plbgm bg=…]` → `sound/<名>.ogg`，`[stbgm]` 停；`[ps se=se001]` → `se/se001.ogg`；`[SQ]` + `[link target=*标签]文字` … `[s]` → choice + 带 `when` 的分支，分支结尾 `[jump]` 到同一个标签 = 汇合；目标在别的段 = 带 `when` 的 `goto <段名>`。
- **立绘位置**（`Sprite2DTestScript.ShowFGImage` 的 IL）：`x = 画布中心 + {LL −750, L −420, C 0, R +420, RR +750} + system/StandPos 的修正（LX −50 / RX +50 / RRX +10 …）`，y 同理（StandPos 的 *Y，真实值全是 0）。对着 1920×1080 的整图成立（真实样本都是）。
- **没验证**：没有游戏截图对照——立绘位置公式的 y（`h − 540`）、`[cpg1]` / `[cpg cn=true]` 的区别（都当换页）、`[wait]` 的单位（没发）、`[t_move]` 立绘动作 / `[lbox]` / `[stopse]`（没做）、换背景时立绘一并清掉（推断；真实脚本里只有 4 处换背景时立绘还在）。真实语音里 `Ritsu307` 在文件清单里找不到（脚本引用了、磁盘上没有）。
- 测试：`node scripts/dev/gal-dsm-selftest.mjs`（合成加密脚本：加解密 / 切章节 / 词法 / 适配器 / containers / gal-layout；`DSM_SAMPLE=<GameMaterial 目录>` 时再把真实 data.dsm 整份解密 + 解析一遍）。

## MahotanArchive（まほろば妖女奇譚 アーカイブ，Tauri；`mahotan::json`，game.id = `mahotan::<游戏>`）

Tauri 2 的图鉴 / 剧情查看器（私有仓库 `mahotan-archive/` 有前期分析）。内容全在 `assets/*.mhp`（**就是 ZIP**，Store / Deflate；文件名可以改，看里面的内容）：data（`data/scripts/**.json` 剧情 1001 个：`scene/{general,adult}` 465 + `stories/{main,events,…}` 536，共 40252 句台词）、images（5610）、audio（41884，语音 + bgm，4.8GB）、videos、sites、ui、更新包（`update-received-…`，里面有新语音 / 图，同路径覆盖底包）；`translations/*.mhp` 是翻译包，不是资源。

- **展开 / 虚拟索引**（`config.containers.format = 'mhp'`，只支持 hybrid，不 flat，只扫 `assets`）：data 包的 `data/scripts/**.json` 原样展开到 `<base>/arc/script/<mhp 名>/<路径>`；别的条目（图 / 声音 / 视频 / 字体）只在虚拟索引里，路径 = 条目名（`arc/res/images/backgrounds/background-001.jpg`），被请求时才读本地头 + 数据（Deflate 解压）。更新包先处理，同路径的覆盖底包。`data/`、`metadata/` 不进虚拟索引。
- **脚本格式**：每个脚本 = `commands`（`text` name / content / voice、`background` bg_N、`bgm`、`chara_show` / `chara_hide`、`transition_in` / `transition_out`、`emotion` / `aura_*` / `chara_jump` / `chara_shake` / `chara_blink` / `eye` 特效）+ `storyAssets`（visuals / voices / backgrounds / bgm / metadata，**每个脚本自己一张表**：同一个 `bg_3` 在不同脚本里指向不同的 `background-NNN.jpg`；表里是 `null` 的 = 没有图）。stories 的表在 `playback.storyAssets` 里。
- **适配器映射**（`adapters/mahotan-json.mjs`，行为对照 exe 里提出来的前端 `index-*.js`：故事播放器的命令循环、`Qd` / `Su` / `Q8` 立绘布局、CSS）：同时只有一个角色；`kind = standing` → 头对齐：`adapters/mahotan-heads.json`（`scripts/dev/extract-mahotan-heads.mjs` 从前端 JS 提的 287 个头框）里有头框的，头框长边 = 舞台高度的 20%、头框中心在高度的 25%、水平居中；没有头框的退回「bounds 撑满舞台高度、脚对齐底边」；`kind = cg` → 铺满舞台（contain）；`transition_out` 渐黑 1 秒、`transition_in` 渐出 2 秒；文字去掉换行连起来（日文不加空格）；`%player_name`：别人说话时 = 称呼（默认「主様」），旁白 / 玩家 = 名字（默认「主人公」），`%player_nameさん` 称呼已是さん / 様结尾就不再加（和前端 `$s` / `d0` 一样）；名字 / 称呼可以在适配器参数 `protagonistName` / `protagonistAddress` 里改。
- **验证了什么**：真实 data 包 1001 个脚本全部嗅探 + 解析（40252 句 = 全部 `text`），所有引用的图 / 语音 / bgm 都在 images / audio / 更新包的目录里（图 19215 + 语音 33156，没有缺的）。
- **没验证**：没有游戏截图对照——立绘位置只是照前端公式算（非故事 scene 模式的容器按和故事模式一样处理）；虚拟索引 / 取资源只用合成 zip 测过（真实的大 mhp 没在这边跑过：images / audio / 更新包只采到了目录清单）；表情 / 光环 / 跳动 / 震动 / 眨眼没做；翻译包（`translations/*.mhp`）没接。
- 测试：`node scripts/dev/gal-mahotan-selftest.mjs`（合成 data / images / 更新包 mhp：展开、虚拟索引、更新覆盖、Deflate、适配器、gal-layout；`MAHOTAN_SAMPLE=<含 assets/mahotan-data.mhp 的目录>` 时再把真实 data 包整份解析一遍）。

## ArcRecord_D（幻想天街 Kuusoutengai；`arcrecord::dialog`，game.id = `arcrecord::<游戏>`）

Unity 2018 Mono，`Assembly-CSharp.dll` 没混淆（私有仓库 `arcrecord-d/` 有反编译）。采集到的是**导出的 Unity 资源**（`ArcRecordExport/Assets/Game/…`，约 20GB、4.9 万个文件）：`StaticData/`（`@` 分隔的明文表）+ `BG/*.png` + `Sound/{BGM,Dialog}/*.wav` + `Hero/H0xx/Sound/*.wav`（角色语音）+ `Hero/H0xx/…`（Spine 骨骼 + fbx 预制体）+ `CG/…`（Spine 场景）。**没有容器**：资源全是磁盘上的普通文件。

- **剧情表**：`StaticData/Dialog.txt`（41 列：Role1-3 / RoleMotion / TalkSound / Sound / Music / DialogBGPerfab / Speaker / Dialog / Scene …，44321 行）；一段 drama = 从 `DramaID` 非空的行起到下一个非空的行前（真实 1719 段，id 会重复 → `_2`）。台词 / 说话人是 `T_` 开头的键，文本在 `StaticData/Text/<JPN|CHS|CHT|ENG|…>.txt`（`Key@Value`）；Dialog.txt 里有一行带坏字节（游戏自己的数据）。
- **展开**（`config.containers.format = 'arcdrama'`，只扫 `Game/StaticData`）：按 DramaID 切成每段一个 JSON（`arcrecord-dialog/1`，带 JPN / CHS / CHT / ENG 四种语言里这一段用到的键）展开到 `<base>/arc/script/Dialog/<DramaID>.arcdrama`；base = 含 `Game` 的那一层（导出里是 `ArcRecordExport/Assets`）。
- **适配器映射**（`adapters/arcrecord-dialog.mjs`）：台词（`<br>` 换行、`<color=#…>` 取颜色、`<size>` 去掉、`{0}` / 说话人 `player` = 主角名 `playerName`）；`language` 选语言（默认 JPN）；`DialogBGPerfab` → `BG/<名>.png`（没有 png 的预制体目录取目录里的 png，`BG/BG_Black` = 黑，`CG/…` 的 Spine 场景没做）；`Music` → `Sound/BGM/<名>.wav`（`Blank` = 停）；`Sound` 音效 → wav（默认的 `Effect_Dialog` 每句都有，不放）；`TalkSound`（`Hero/H0xx/Sound/<名>`）= 角色语音。
- **验证了什么**：真实表切 1719 段、43288 句台词；引用的 BG png 1928 个 / BGM 2536 / 语音 4431 / 音效 6988 个都在导出资源的目录清单里，没找到的是文件本身就缺（BG 预制体目录只有 fbx、个别音效 / 语音）。
- **角色（`Role1-3`，gal-layout 2.41.0）**：`Role` 空 = 沿用，`no` = 去掉；骨骼 `Hero/H0xx/H0xx/H0xx.skel.asset` + `.atlas.asset`（Spine 4.1.23，播放器的 4.1 运行时读得了，真实 H047 / H090 骨骼 + 图集解析、渲染过）。动画名是 `00_Idle`、`90_Emo1_normal … 90_Emo9_eyeclose`、`91_Emo_talk`、`99_dizzy / 99_sleep`，`RoleMotion` 用 `~` 分段：表情名（Normal / Angry / Sad / Happy / Panic / Shame / Serious / Worry / Eyeclose）→ `90_Emo<n>_<名>`，`talkup`（说话的人）→ 再叠 `91_Emo_talk`，`BoolMotion` Dizzy / Sleep；`left` / `enter_3s` / `white` 等忽略。三条轨道：0 = 待机、1 = 表情、2 = 说话。**站位是猜的**（预制体的位置不在导出资源里）：1 个角色居中，2 个 ±0.7 × spread，3 个 -/0/+（`options.roles.spread`，默认 0.28 × 骨架宽 3700）。采集里只有 H047 / H090 两套骨骼，别的角色记 unresolved；在 E1_04_02 上渲染看过（角色出来了，没有游戏截图对照）；`RoleOrder` / `RoleEffects` / `BoolMotion` 的其它值没用。
- **没做 / 没验证**：角色站位、图层顺序（`RoleOrder`）、`RoleEffects`、非 H047 / H090 的角色；Spine 骨骼是 **4.1.23**（`Hero/H047/H047/H047.skel.asset` + `.atlas.asset` + png），播放器的运行时现在有 3.6 / 3.8 / 4.0 / 4.1 / 4.2（4.1 = 官方 4.1.24，fetch-spine-runtime.sh 下载）；`CG/…` 的 Spine 场景同理；LINE 聊天剧情（`LineDrama.txt` / `LineDialog.txt`，230 段 / 1 万行，有分支）没接；背景的缩放 / 位置不知道（原样铺）；音效 / 语音是在这一行开始时放，实际时机不详。没有游戏截图对照。
- 测试：`node scripts/dev/gal-arcrecord-selftest.mjs`（合成 Dialog.txt + Text：切段 / 坏字节 / 重复 id / 适配器 / containers / gal-layout；`ARC_SAMPLE=<…/Game 目录>` 时再把真实表整份切段 + 解析一遍）。

- **皮肤（骨架里的衣服）**：Spine 骨架有 `default`（头发 / 脸 / 手，**没有衣服和身体**）+ `LV1 / LV2 / LV3`（衣服破损等级，`_M` 结尾 = 带马赛克部件的版本）。预制体变体决定用哪个：`H0xx_Dialog` = LV1，`_Dialog_1` = LV2，`_Dialog_2` = LV3，`_UI` = LV1（选项 `roles.skins`；变体 ↔ 等级是按用法推的：H090 的 `_1` / `_2` 出现在 H 剧情 / 被打倒之后，**没有预制体对照**）。以前只用默认皮肤，所以人物没有躯干；`_Dialog_1` / `_UI` 这类变体以前被当成不认识的角色。`_M`（马赛克）没用。
- **CG**（`DialogBGPerfab` = `CG/<编号>/<名>`，选项 `cg`）：338 个 CG 里 88 个有 Spine 骨架（`CG/<编号>/<编号>/<编号>.skel.asset`，按全屏 `still` 播，轨道 `00`（待机）/ `BG` + BGMotion 里和骨架动画同名的 token，如 `20_Loop1`；`S` / `B` / `Opening` / `Vision` 是 Unity Animator 状态机的状态名，没有映射表，**没做**），其余 250 个是静态图（`Img/<编号>.png`、`<编号>.png`、`Image/CG_<编号>.png` …）直接当背景。**验证**：静态图 / 骨架查找 / 轨道 / 换回普通背景去掉 CG 有自测；**没有渲染验证**（采集样本里 A0012 的 11MB 主贴图被跳过了，画不出来）。
- **目录分组与合并**：展开路径 `script/Dialog/<分组>/<剧情>.arcdrama`，分组 = 角色（`H153_03` / `H153_Event_S1_01` → `H153`，同一个角色的放一起）或章（`E1_01_02` → `E1_01`）。短剧情的合并版也各出一份：`H153_Event_S1_01/02/03` → `H153_Event_S1`，`E1_01_02…` → `E1_01`（按编号排）。
- **CG 动画（H153_03 这类，采集 v1.26 的 A0275 验证）**：CG 骨架 = 阶段动画（`00_Idle_ani`、`10_Loop_ani`、`19_Idle_ani`、`20_Idle_ani`、`21..25_Loop_ani`、`30_Finish_ani`、`40_End_ani` + 背景轨道 `90_BG`）；`BGMotion` 里的名字有两类：① `NextStage` = 进下一阶段（**按次数推的，没采到 Animator 状态机 .controller，是猜的**；骨架里没有的动画名会被过滤掉）② `CG/<编号>/<名>_Controller/<名字>.anim` 的镜头剪辑（`ZoominFace` / `FacetoBoobs` / `View_1` …，Unity AnimationClip YAML，展开时解析：取位置 / 缩放曲线最后一个关键帧作终点、最后关键帧时间作时长）→ `camera { ui: true, to: [x, y, 缩放] }`（位置 = Unity UI 单位，按 1920×1080 画布，y 向上）。渲染验证：A0275 的贴图 + 骨架出画，镜头推拉生效。`O` / `W` / `EC` / `B` 这几个没有对应剪辑（可能是 Animator 状态 / 触发器），记 ignored；`Shake` / `Loop` 类循环抖动不展开（只取终点）。**没验证**：CG 在舞台里的摆法（左右有黑边，游戏里可能是铺满）、镜头 pivot、阶段推进是否对。
- **ラブトーク（`LineDialog.txt`，230 段，`H145_01` 这类）**：LINE 风格的聊天剧情（角色编号 + 主角的回复 / 选项，`NextDialogIDs` 的 `~` = 分支），按文件顺序线性展开到 `script/LineDialog/<DramaID>.arcdrama`（选项行前加 ▶，主角的回复说话人 = 主角名，角色名从 `Role.txt` 的 SpineObject → NAME 来；重复的行只留第一次）。以前整个没展开；`Dialog.txt` 里同名的 `H145_01` 只是一句话 + 一张 CG（和聊天剧情配套，不是聊天本身）。分支没做（只线性读），Reward 行只显示奖励说明。

## 友恵の探偵物語（Cyberworks TinkerBell；`tomoe::arc04`，game.id = `tomoe::<游戏>`，gal-layout 2.40.0）

32 位 MFC + ChakraCore（脚本里有 JS，对话流程是字节码）。全部从真实采集文件逆出来的（`tomoe.exe` 用 capstone 反汇编核对过操作号；每一条格式结论都在真实数据上验证过）：

- **Arc00–03**：头 16 字节 = 两个 8 位十进制数（每位 = 数字 ^ 0x7f，0xff = 0）：解压后大小 / 压缩后大小；后面是 Okumura LZSS（N=4096 F=18 阈值 2，环初值 0，写指针 4078，标志位 LSB 先）。**Arc03** 解压后 = 声音表：27 字节一条（`u32 0x17, u32 id, u32 size, u32 size, u32 offset, u16 type, u32 -1, u8 0`），第 k 条 = 声音 k（6046 条）。
- **Arc06**：声音数据，每条前面有 44 字节 WAV 头（表里的 offset 指向头之后），内容 = Ogg Vorbis，**前 3615 字节加密**：头 4 字节被换成 `Tink`，第 4..3614 字节与密钥流异或；密钥 = exe 里的字符串 `DBB3206F-F171-4885-A131-EC7FBA6FF491 Copyright 2004 Cyberworks "TinkerBell"., all rights reserved.` + NUL，第一轮从下标 0 开始，之后每轮从下标 1 重新开始（周期 98）。解密后每一页的 CRC 都对、以 EOS 结尾（23 个真实样本全部通过 Ogg 页遍历）。声音号 6018..6045 = BGM（脚本 `#131 n` → 6018 + n）。
- **`Resources/Data00.dat` + `Data000–025.dat`**：Data00 = 图索引（`u32 文件数` + 每个 Data 文件 3 张表，只有第一张有内容：`u32 个数` + 16 字节记录 `(解压大小, 存储大小, 偏移, 0)`，解压大小 0 = 没压缩）；**全局图编号 = 按 Data000, 001, … 连续编**（共 1496）。条目解压后第 0 字节是类型：`0x61` 位图（33 字节头：w@9 h@13 标志@17；0 = BGR 自上而下，7 = Alpha 平面 + BGR，1 = 1 位遮罩 + 遮罩内像素的 BGR = 带遮罩的补丁 / 差分），`0x62` JPEG（找 `ff d8 ff`），`0x63` PNG（头 6 字节）。
- **剧本 `Arc04.dat`**（没压缩）：前 2.7MB 是记录流 `[u32 长度（含自己）][正文][u32 9999]`（68611 条），后面是对象表 + JS 源。正文 = 令牌：`M#` / `M$` / `ML` + 若干 `N`（i32）/ `A`（u32）/ `T`（u32 id, u32 n, n 个 UTF-16 单元各异或 n）。`ML` 把流切成块（真实 80 块，文本 >= 20 行的 12 块是剧情；前面几百条是调试 / 测试菜单）；每块再按场景切成小节（画面切换 `#29` 后面紧跟着在背景层上显示一张真图，且这一节已有 >= 80 行文本才切；超过 300 行后任何一次画面切换都切）：真实数据共 150 节，展开到 `script/Arc04/<章>/<节>.tomoe`，后一节的开头带「接上一节的现场」（还在显示的图层 / BGM / 循环音效），单独打开也有对的画面。文字里的注音：`ÿÿ<注音长度><注音><正文长度><正文>`。
- **操作号**（对照反汇编 + 引擎自带的测试脚本 + 全文统计）：`#87` 行末等点击、`#70` 页末；`#43 声音号 声道` 语音（声道 = 说话人序号：1 友恵 2 真由美 3 依子 4 聡子 …，23 个）；`#46` 音效、`#114`（-1 停）循环音效、`#131 n -1` BGM（-1 停）；`$204 1 a 图号 b 层 1` = 在层上显示图（真实用到 762 个不同图号）；`#29 2` … `#13 2` 画面切换。`#134 … #136` 选项只在调试菜单里；`#1 #2 #3 #8 #10` 跳转 / 变量（剧情是一条线，没处理）。
- **展开**（`config.containers.format = 'tomoe'`，扫 `.` 和 `Resources`）：`Arc04.dat` 切成章节 JSON（`tomoe-arc04/1`）展开到 `<base>/arc/script/Arc04/<序号>.tomoe`；图 / 声音只在 hybrid 虚拟索引里：`arc/res/img/<编号>.jpg|.png|.p.png`（`.p.png` = 带遮罩的补丁，透明底）、`arc/res/snd/<编号>.ogg`，被请求时才解压 / 转格式 / 解密。
- **适配器映射**（`adapters/tomoe-arc04.mjs`）：连续的 `T` = 一行（折行）；每次点击一步，**默认只显示这一次点击对应的那一段（一句句）**；`pageMode: 'page'` 才是游戏原样（同一页的行累计显示，页末 `#70` 清页）；语音只管紧跟着的那一行（说话人 = 声道名）；背景层 132 / 120 / 127 / 117 / 121 / 9999 → `bg`（同一层「清空 + 显示」合成一次切换），层 2 / 140 / 141 / 4 → 叠加层（z 10 / 20 / 30 / 40：层 2 常整张图连续替换、层 140 常是 18% 面积的抠图补丁，补丁要盖在整张图上才看得见），**每一层 = 整张图 + 之后累计叠上去的补丁**（整张图换掉这一层全部内容，补丁只含和上一帧不同的像素，一张一张累计盖上去；H 场景 CG 差分连发就是这样，只画最后一张补丁会得到碎片 —— 用 263 + 264 + 265 的真实图合成验证过：三张叠起来是完整的一帧，只叠 263 + 265 是碎片）；**叠放顺序 = 最近画的在上面（不看层号）**（H 场景里 140 层的特写和 2 层的帧交替出现：[2:817 清][140:266 特写][2:267 整张] 里 267 必须盖住 266；层号当 z 会让 140 永远压在上面，没有游戏截图对照，是按这几段的用法推的）；有 CG 的小节（2 / 140 / 141 层上画了 >= 4 张图）名字带 `_cg`，首页多一个虚拟目录「CG 场景」（`views`，非独占，章节里照旧都在）；`#35 层` 清掉这一层（9999 = 全部层，每次换场景都有一条，标题卡 / 上一个场景的 CG 靠它清）；图号 >= 816 当「清空这一层」；`#29 … #13` 里的切换带 0.5 秒淡入淡出。
- **验证了什么**：真实 `Arc04.dat` 切 12 章、解析出 25038 页；声音表 6046 条；23 个真实声音样本解密 + Ogg 页遍历全部通过；257 个真实图条目（Data000 / 003 / 004 / 013）全部能转（31 JPEG / 138 位图 / 79 补丁 / 9 PNG）；用真实索引 + 稀疏还原的 Data / Arc06 文件跑了 containers（虚拟索引 6824 条、取资源、整本解析）。
- **没验证 / 没做**：没有游戏截图对照——层的叠放顺序、补丁盖在哪一层、图号 817 / 818 当「清空」用（它们在 Data004 里其实是 `END` 补丁 / 「第二話」标题卡，脚本里却用了 800 / 54 次，所以认定是特殊值）、切换时间都是推测；章节标题卡（Data004 的 816、818 …）的触发方式没查出来；选项 / 跳转没做（剧情一条线，标签编号对不上）；采集样本里只有脚本用得最多的一部分图，其余图在样本里没有。
- 测试：`node scripts/dev/gal-tomoe-selftest.mjs`（合成 LZSS / Arc / 声音表 / 加密 Ogg / 位图 / 补丁 / 剧本：切章、适配器、containers 展开 + 虚拟索引 + 取资源、gal-layout；`TOMOE_SAMPLE=<含 Arc04.dat 的目录>` 时再把真实剧本整份切章 + 解析一遍）。

### 资源接口：Range / ETag、Ogg 清理、`resourceRootsForce`

- `GET …/resource` 对磁盘文件（含容器取出后放进 `cache/gal-arc-res` 的）流式发送，带 `Accept-Ranges: bytes`、`ETag`（大小 + mtime），支持 `Range`（206 / 416）和 `If-None-Match`（304）。以前整个读进内存、回 200 不带 Range，Chrome 对「预加载取一半就取消」的音频会缓存成残缺的，之后语音播到一半就当播完。`gal-arc-res` 的 LRU 命中只改 atime，不动 mtime（否则 ETag 每次都变，304 永远命中不了）。
- RScript 的 Vorbis ACM wav：data 块里的 Ogg 夹着序列号 `0xffffffff` 的空页和结尾填充，Chrome 当成链接式 Ogg 处理而中断；`cleanOggPages` 只保留第一页的序列号、到 EOS 为止。同一个 xfl 里 Vorbis / PCM wav 混用，按条目判断（Vorbis → `.ogg`，PCM 保持 `.wav`）。
- gal-layout 的 `resourceRootsForce: true`（Unity GameMaterial 用）：资源根不做「第一个存在的」筛选，全部写进 `resourceRoots`（`arc/res` 是虚拟目录，磁盘上不存在，但里面的 `.psm` → png 要取得到）。
- `scripts/dev/gal-e2e-selftest.mjs`：起真的服务端，走导入 → gal-layout → 浏览 → 资源接口，覆盖 Unity / Mahotan / RScript 三种的虚拟资源和 Range / 304。


## Imys（Unity 6 / IL2CPP 手游的离线图库；`imys::adv`，game.id = `imys::<游戏>`，gal-layout 2.42.0）

根 = 离线图库的 `content` 目录（没有 exe）：`bundles/scenarios/<类别>/<id>.jp.encrypted`（剧本，6614 个：combo 496 / dress 1568 / event 1957 / favorite 301 / quest 329 / training 1962）、`bundles/backgrounds` / `bundles/characters/tati`（图）、`raw/{BGM,VOICE,SCENARIO,SCENARIO_SE}`（CRI 的 ACB / AWB）。

- **剧本（做了，真实数据验证）**：`.encrypted` = AES-256-CBC（key = HMAC-SHA256(密钥 `dB3aqcLtAmBd`，消息 `RWd3NusabzRc`)，IV = 文件前 16 字节，密文 = 其后全部）→ **UnityFS**（Unity 6000.0.68f1，blocks info + 数据块都是 LZ4；`flags & 0x200` = blocks info 前要 16 对齐）→ **SerializedFile v22**（对象表 `pathID / byteStart(u64) / byteSize / 类型`）→ **TextAsset**（classID 49，name + script）= 纯文本剧本。`web/library/gal/unity-bundle.mjs`（只读 TextAsset，LZMA 没做）；采集里 84 个剧本 + 4 个 textdefine 全部解得开。
- **展开**（`config.containers.format = 'imys'`，`scan: ['bundles/scenarios']`）：逐个 bundle 解密、取 TextAsset，展开到 `<根>/arc/script/<类别>/<id>.imys`（`imys-adv/1` JSON）；`default_chars`（字库）不展开；目录的「文件名 + 大小 + mtime」没变就跳过。声音有虚拟资源索引（见下「声音」）；图还没有。
- **适配器映射**（`adapters/imys-adv.mjs`）：`说话人「台词」` = 对白，没有「」的行 = 旁白（每行一步），`<R 注音>汉字</R>` = ruby；`BGDraw` / `BGMPlay`（`bNNNN` → `bgm_NNNN`）/ `SEPlay` / `Voice` 按名字在资源索引里找同名文件（现在索引是空的，只记 `stats`）；`TimeWait` → wait；`FadeoutBlack / FadeinBlack`（White 同）→ 黑 / 白场；`Tati` / `ClrTati` / `TatiEffect` / `ScreenEffect` / `WindowOFF` / `ChangeUI` 记 `stats.ignored`。
- **验证了什么**：导入真实 `content` 目录 → 6 个类别 14 项一份、第一份剧本 17 步（16 句台词，说话人 / 台词对得上）；`gal-imys-selftest.mjs`（合成 bundle 走完整链 + `IMYS_SAMPLE=<目录>` 时真实 bundle 全部解一遍）。
- **声音（做了；解码对着 clhca 参考实现逐样本核对）**：`raw/**/*.acb`（和 `bundles` 同级）→ 虚拟路径 `<dir>/res/<voice|bgm|se>/<cue 名>.wav`（`BGM` 目录 → bgm，`SCENARIO_SE` → se，其余 → voice；单 cue 的 ACB 另按文件名登记别名，供 `bNNNN` / `sNNNN` 这类按文件名引用的）。取出来时：ACB（`@UTF` 表：CueNameTable / CueTable / SynthTable / WaveformTable / AwbFile）→ AFS2 取 HCA → cipher type 56 解密 + HCA 解码 → 16 位 PCM WAV。`cri-acb.mjs`、`cri-hca.mjs`（解码器与常量表 `cri-hca-data.mjs` 移植自 vgmstream 的 clhca，来源 nyaga / kode54 / bnnm）。**64 位密钥 `62049655719861786`**（`IMYS_HCA_KEY`）：在 `imys_r_Data/level0` 场景里名为 `HachirokuCri` 的 GameObject 的 CriWareInitializer 序列化数据中（字符串 `StreamingAssets` 之后）；clhca 的 `TestBlock` 判定 6 个 ACB / 30 个波形全对（好帧 > 0、坏帧 = 0），错一位全部判错；JS 解码与 C 参考实现逐样本相差 ≤ 1 LSB。流式 ACB（波形在同名 `.awb`）读同目录的 `.awb`（**没有流式样本，未验证**）。`gal-cri-selftest.mjs`（合成 HCA / ACB；`CRI_SAMPLE=<目录>` 真实样本，`CRI_REF=<clhca 的 drv>` 逐样本对照）。**没做**：HCA 循环点（BGM 的 loop 字段已解出但播放器不用）、多声道 / ms_stereo / VBR（样本全是单声道 44.1kHz）。
- **图（做了；真实样本验证）**：`bundles/backgrounds/<名>.jp.encrypted` = UnityFS → Texture2D（RGB24 1280×720，数据在同包 `.resS`，Unity 纹理自下而上要翻）→ `res/bg/<名>.png`。`bundles/characters/tati/<编号>.encrypted` = 图集（RGBA32 1024×2048）+ Sprite（`stand` 身体 + `default / smile / shy / ang / gag`（+ `option…`）脸）+ SpriteAtlas（每个 Sprite 在图集里的矩形，渲染键对应）+ TextAsset `setting`（`stand:x,y`、`face:x,y`、`emotion:x,y`）→ 服务端合成成舞台大小（1280×720）的整张 PNG：`res/tati/<编号>/<表情号 01..11>.png`（身体中心 = 舞台中心 + stand，y 向上为正；脸中心 = 身体中心 + face）。`unity-assets.mjs`。`Tati(槽,角色 3 位,衣装 2 位,表情号,位置)`：文件 = 角色 + 衣装（`001` + `01` = `00101`；衣装 `00` 找不到时试 `01`）；表情号 → 脸：`01 default / 02 smile / 03 shy / 04 ang / 05 gag / 06.. option / option2 / option3…`（**按剧情上下文对的**：03 对「恥ずかしい」、02 对「あらあら」、04 对生气，这几个吻合；06 起的 option 脸没有对照）；位置 ±1 / ±2 = 水平偏移 spacing（160 像素）× 位置（**猜的**）。`ClrTati` 去掉。`TatiEffect`（气泡）没做。
- **没做（旧）**：① ~~背景 / 立绘图~~（已做，见上）：`bundles/backgrounds/<名>.jp.encrypted`（2~3MB）、`characters/tati/<编号>.encrypted`（1~6MB）里是什么（Texture2D？）没样本；立绘 `Tati(槽,角色,服装,表情,位置)` 怎么对到 `00101` 这类文件名也没样本（采集 v1.24 补收）。② BGM / SE 的 cue 命名没样本（只验证了 `VOICE`/`SCENARIO` 的 cue 名 = 剧本 `Voice("…")` 的参数）。③ 没有游戏截图对照。


## E-mote（Artemis「妹(姉)は兄(弟)の性癖を歪ませたい！」的 `image/fg/*.psb`）：PSB 头解密（做了，真实文件验证）；渲染没做

- **两层加密**：pf8 外层（索引 SHA1 当密钥，`pf8Decrypt`）解开后是 `PSB\0` 版本 4、标志 1。标志 1 = 头字段加密：魔数 + 版本 + 标志（8 字节）之后到头长度（0x38）的 48 字节，与密钥流异或。头长度本身也加密，先解 4 字节读出来。
- **密钥流 = xorshift128**，逆向自 `emotedriver.dll` 的 `StructCryptFilter`（RTTI → 虚表第 1 项 = 解密函数，构造处 `x=123456789 y=362436069 z=521288629 w=<种子>`；种子 = 字符串 `"49327924"` 经 `strtol` 十进制）。每 4 字节取一个新 w，低字节在前。**种子是每个游戏自己的**（在它的 emotedriver.dll 里）；`psb.mjs` 的 `new Psb(buf, { seed })`、`EMOTE_SEED_YUGAMASE = 49327924`。
- **验证**：4 个真实 PSB（dummy / kae_0 / kae_2 / sat_0）头解密后头长度 0x38、names 246 / strings 246 全部读通；`gal-psb-selftest.mjs`（6 项，合成 + `PSB_SAMPLE` 真实）。
- **结构（kae_0）**：`source.tex.texture` = 4096×2048 RGBA8（`pixel` = resources[0]，33554432 字节，未压缩），`source.tex.icon[0000..]` = 贴图里每个部件的矩形（`left/top/width/height/originX/originY/zorder`）；`object.<all_parts|body_parts|ex_body_a..e|ex_parts_a..e|face_parts|…>.motion` = 时间线 / 层级（`layer[].children[]`，网格变形在 `meshCombinator.combinatorList[].rawMeshList` → v4 的 extra 资源，188 个 384 / 640 字节）；`metadata` = 各种控制（`bustControl` 胸摇、`hairControl` 发摇、`eyeControl` 眨眼、`variableList` 变量…）。贴图画出来是部件拼图（身体 / 头发 / 眼 / 嘴…，灰蓝色底色）。`psb.mjs` 新增 v4 的 extra 引用（类型 0x22..0x25）和 `extras()`。
- **没做**：E-mote 的播放（部件层级 + 网格变形 + 时间线插值 + 变量，相当于重写一个 emotedriver）、`artemis::ast` 里 `fg` 标签（`file="kae_2" face=… x= lv= id=`）到 E-mote 的映射、脚本里 `face` 和模型变量的对应。这是一个单独的大工程，要不要做、做多深需要你定。

- **E-mote 渲染的现成方案（验证过）**：[yu-emote](https://github.com/NotFaceGUI/yu-emote)（MIT / Apache-2.0，内含 MPL-2.0 的 eluna）的 `psb-render`（Rust，`cargo build --release --bin psb-render`，约 45 秒、二进制 2.3MB）。把 pf8 外层和 PSB 头都解开（`decryptPsbHeader`，头里加密标志清零）写成文件后：`psb-render kae_2.plain.psb --timeline 通常Ａ --settle 60 --out x.png --canvas 900x1400`，一次约 0.8 秒，出整身全彩立绘（网格变形、遮罩、颜色都对）；`--timeline` 的名字 = 脚本 `fg` 标签的 `face`（`通常Ａ` / `笑顔Ａ` / `照れＡ` …，已验证 4 种表情脸不一样）。我自己写的 JS 软件合成器（只做部件摆放，没做网格 / 遮罩 / 颜色）出来是灰蓝色底色的错脸，**不要用**；真要自己做就是移植 eluna（`emote.rs` 8k 行 + `runtime.rs` 7k 行）。
- **和现有立绘的关系**：`artemis::ast` 现在用 `image/fg/_blog/<file>/<face>.png`（576×324 半身像，游戏自带，脚本里 3209 次使用全部对上），已经能显示；E-mote 渲染能多给的是整身 / 任意缩放的高清立绘，网页里动（眨眼 / 摇晃）还要在浏览器里跑引擎（eluna 编 wasm + WebGL，或服务端逐帧出图），没做。`fg` 的 `file="sat_1"` / `kae_1`（脚本里用得最多）的 PSB 采集里没有（只有 kae_0 / kae_2 / sat_0）。

### E-mote 立绘（Artemis；做了，一个模型 kae_2 上验证过）

- **开关**：播放器设置里的「E-mote 立绘」（只有场景里有 E-mote 立绘时才出现），**默认开**；关了 = 用静态立绘（`image/fg/_blog/*.png`）；按媒体存（`views.emote`）。开关关着不会加载引擎、不会请求 PSB。运行时没下载到 / 单个模型加载失败：自动继续画静态立绘。
- **数据流**：`config.containers.emote = { enabled, seed, textureOrder, driver }`（`artemis` 的布局默认 `enabled: true, seed: 'auto', textureOrder: 'auto', driver: 'emotedriver.dll'`；其它引擎默认关）→ pf8 里 `image/fg/<名>.psb` 虚拟成 `arc/res/image/fg/<名>.emote.psb`，被请求时才转（`emote-psb.mjs`：pf8 解密 → PSB 头解密（xorshift128 种子）→ 规格 `win` 改 `common` → 贴图字节序对调），结果和别的虚拟资源一样落到 `cache/gal-arc-res`（键含原档案的大小 / mtime / emote 配置），不动游戏目录。一次转换约 0.15 秒（33MB），取一次约 0.1~0.8 秒。
- **种子 `seed: 'auto'`**：在游戏目录的 `driver`（`emotedriver.dll`）里找十进制数字串，逐个用头验证（头长度合理 + 名字表紧跟头），这个游戏 27ms 找到 49327924；找不到或没有 dll 又没写 seed = 取 PSB 时报错说明（不会给一张颜色错的图）。
- **贴图字节序 `textureOrder: 'auto'`**：`win` 规格存 B G R A，`common`（SDK 只认它）要 R G B A，auto = win 对调红蓝、其它不动；**只在 kae_2 上验证过**（不对调：紫发蓝皮肤；对调：粉发米色开衫）。别的模型 / 游戏不对就改这个配置（`rgba` / `bgra` / `argb` / `abgr`）。只支持未压缩的 `RGBA8`，别的格式直接报错。
- **播放**（`web/static/gal-emote.js`）：FreeMote SDK 的 WebGL 引擎（`vendor/FreeMoteDriver.js` + `emoteplayer.js`，**构建镜像时 `scripts/fetch-emote-runtime.sh` 固定提交 + 校验哈希下载**；CC BY-NC-SA 4.0 / LGPLv3，不进仓库；下载失败不让构建失败）。脚本 `fg` 的 `always` = 主时间线、`face` = 差分时间线（表情）；适配器给 stand 部件加 `emote: { slot, src, main, diff, x, view, zoom, top }`，播放器看开关决定画哪个。**引擎的 asm.js 堆写死 96MB，一个模型就占掉大半（两个角色同屏 / 重新加载会 `Cannot enlarge memory arrays`）**，所以加载前预先定义 `Module.TOTAL_MEMORY`（试 384 / 192MB；实测三个模型同时加载 + 卸载后重新加载都通过）。
- **构图（猜的）**：`view: 'bust'`（默认）按 `zoom: 0.72` 缩放、头顶留 `top: 0.04` 的比例，下半身出画；`'full'` 整身塞进舞台；水平 = `x × xScale(1.5)`。没有游戏画面对照，`_blog` 的 576×324 半身框怎么裁的也没看到，所以位置 / 大小要在真机上对一下再调（`adapterOptions['artemis::ast'].emote`）。
- **没验证**：只有 kae_2 一个模型；脚本里用得最多的 `sat_1`（1451 次）/ `kae_1` 采集里没有；多角色同屏的构图；真实 GPU 上的性能（我的测试是 SwiftShader 软渲染）；`always` 里换主时间线、`always` 里别的名字；`mx` / `size` / `lv` 这些 fg 参数没用；E-mote 的物理（胸摇发摇）是引擎自己的，没调。
- 测试：`gal-emote-selftest.mjs`（合成数据 19 项 + `EMOTE_SAMPLE` / `EMOTE_DLL` 真实模型 4 项）、`fe-gal-emote-selftest.mjs`（真实 Chromium：默认开出画 / 关闭回静态 / 再打开；缺模型 / dll / 运行时就 SKIP）、`gal-psb-selftest.mjs`。


## 第 N+1 轮（gal-layout 2.44.0，采集 v1.28）：Artemis 立绘 / 图层、Imys H CG / 角色分组、Ark Re 分组封面、友恵 BGM 淡出 / CG 封面

**Artemis（`artemis::ast`）——对着引擎自带的 Lua（`system/image/image_bg.lua`、`e-mote.lua`）改的**
- `bg` 不带 `id`（= 主背景）：引擎的 `image_view` 里 `fgdelall()`（删所有立绘）+ `reset_bg()`（重置所有图层），`face = 1` 除外。以前适配器换背景不清立绘，所以 04_kae_07h 第 108 句（`bg black` 之后）立绘还在。现在换主背景 = `standOff` + 去掉所有图层。
- `bg` 带 `id`（≥ 1）：叠在主背景上的**图层**（`no = id + 1 > 1`），不换背景、不动立绘：`cinema01`（电影黑边，`lv=5 id=5`）、`reco`（回想标记 `id=1`）、白闪（`white`，`id=9 lv=9`，带 `alpha` / `time`）、`sd_kae_s01_00N`（小人，`id=6`）。以前把它们当主背景 → 04_kae_02 第 40 句开始满屏黑（`cinema01.png` 是黑边图）。现在 → `overlay`（槽 `bg<id>`、`z = lv`、`alpha` / 255、第一次出现的 `time` 当淡入、`stage` = 1280×720）。**真实样本核对（v1.28 采集）**：`cinema01~15` / `reco` / `frame_*` / `sd_kae_s01_00N` / `black` / `white` 都是 1280×720 的整幅画布（`sd` 带透明，`cinema01` 的 alpha 铺满整幅 = 黑边在画布里），所以按舞台原样叠，不用缩放；`zbg*` 是 2560×1440（长背景平移用，没做）。选项 `layers` 现在只有 `enabled` / `maxFade`（`cover` 取消了）。`cgdel`（`id = -1` 去掉所有图层，`id = N` 去掉一个）→ `overlayOff`。选项 `layers`（`enabled` / `cover` / `maxFade`）。
- `fg mode = -1` = 删这个角色的立绘（以前记 ignored）。
- **没做**：`zbg*` 长背景的平移（`x2 / y2 / speed`）、`bg` 的 `x / y / zoom`；`fgact`（跳 / 鞠躬 / 点头）；`fgf`（画框里的立绘）；嘴型同步（`sound/vobin` 是什么还没看）；`reco` / `sd` 图的位置（没有图的大小）。
- **视频 CG（`.ogv`）黑屏（02_共通_07 第 66 句起）——找到原因了**：解开 pf8 的 3 个 .ogv 是标准 Ogg Theora（1280×720、30fps、4 秒循环，没有音轨），适配器的 `movie` 指令也是对的；但 **Chrome 系浏览器 2024 年起不再支持 Theora**（实测 Playwright 的 Chromium：`canPlayType('video/ogg; codecs=theora')` = 空、`<video>` error code 4），所以黑屏。修法：`config.containers.video = { enabled, crf }`（artemis 布局默认开）——pf8 里的 `.ogv` 虚拟成 `<名>.mp4`，取出来时服务端用 **ffmpeg 转 H.264 mp4**（`-preset veryfast -crf 23 -pix_fmt yuv420p -movflags +faststart`，有音轨就转 AAC；镜像里有 ffmpeg；4 秒 / 1.9MB 的样本 0.8 秒转完 → 0.5MB），结果和别的虚拟资源一样落盘缓存；适配器 `videoExts` 改成 `mp4` 在前，没转（`video.enabled: false`）才用 `.ogv`（Firefox 能直接播）。**没验证**：转出来的 mp4 在真 Chrome 里播放（沙箱里的 Chromium 没有 H.264）；`CONTAINER_FORMAT_VERSION` 20，缓存会重建。
- E-mote：`kae_1.psb` / `sat_1.psb`（脚本里最常用，各 67.5MB）v1.28 采到了：pf8 解密 + 头解密 + 转换都通过（`textureOrder: auto`），`sat_1` 在真实 Chromium（SwiftShader）里加载、出画、开关都过（`fe-gal-emote-selftest`）；颜色没有肉眼核对。

**Imys**
- **H CG 缺（cloth_030_0603 第 200 句左右）**：剧本写 `BGDraw("R18/hcg_0270301")`，图在 `bundles/backgrounds/r18/`（1296 个：`hcg_*` / `eve_*`），虚拟索引只扫了 `backgrounds` 这一层。现在 `r18` 子目录也扫，虚拟路径 `res/bg/R18/<名>.png`，适配器按文件名对上。v1.28 采到的 5 个 r18 bundle 用现成的 `backgroundPng` 都解得开（RGB24 1280×720）。
- **按角色分组**：`groups`：`dress` 的 `cloth_<角色 3 位>_<衣装码>`、`training` 的 `gakuen_<角色>_…`、`favorite` 的 `sin_<角色 3 位><2 位>` → 一个角色一张卡片；角色名（`labels`）= 这个角色的剧本里说话最多的人（84 个样本核对：`Tati` 的角色号和说话人一一对上）。已有名字的 25 个（001 アシュリー、002 クリス、003 ソフィ、004 ラディス、006 コト、008 パトリシア、010 ポリン、011 エルミナ、012 セシル、013 ティセ、014 イリーナ、015 ファム、016 ラウラ、017 クルチャ、018 ヴァレリア、019 シャロン、020 ウィル、021 ルージェニア、023 リディア、024 ギゼリック、025 ナジャ、026 アナスチガル、027 フリッカ、029 アリン、030 ユー）；005 / 007 / 009 / 022 / 028 / 031 / 032 / 051 以后没有样本 → 先显示编号（采集 v1.28 每个角色每个类别收最小的一份）。`event` / `quest` / `combo` 的编号规律没样本，不分组。
- **封面**：脚本卡片 = 兜底封面（脚本里的 H CG / 背景，扫前 60 步，最多 3 张）；角色 / 类别卡片 = `dirCover`（里面前 6 个剧本的封面，最多 4 张轮播）。**已做（v1.28 样本核对：`characters/icon/*` 100×100、`memorial/thumbnails/*` 320×180、`memorial/banners` 332×112，都是 Texture2D，`backgroundPng` 直接解）**：虚拟资源 `res/icon/<名>.png`、`res/memorial/<名>.png`、`res/sicon/<脚本名>.png`（脚本卡片的图标别名：衣装 / 学园 `<角色><衣装码前两位>`，没有就 `<角色>01`；亲密度 `<角色>01`）；角色分组卡片 = `icon/<角色>01.png`（`dirThumbs`），脚本卡片 = `scriptThumbs: ['sicon/{stem}.png']` + 兜底封面补到 3 张。用真实样本起服务端验证过：分组卡片名字 / 图标、脚本卡片图标、脚本列表都对（`/tmp` 里的 e2e，不是自动测试）。memorial 缩略图（H CG 的小图）还没挂到卡片上。
- **`cloth_001_0702` 第 13 句左右的「奇怪字符」**：这份剧本里有个「摸身体」小游戏：`InitializeBodyTouchItem` / `Select 3,…` / `switch( %0 ) { case 0: … break … }`，适配器把 `switch( %0 )` / `{` / `case 0:` / `break` 当旁白显示了。现在 `Select n` → `choice`（选项标签 = case 前面的 `//--タッチ①結果` 去掉「結果」，没有就「選択 N」），`case N:` 里的步骤带 `when`（var == N+1），`break` 结束这一支；`InitializeBodyTouchItem` 记 ignored。真实样本：33 步，第 11 步弹「タッチ① / ② / ③」三选一，选了哪个只播哪一支。触摸的位置参数（`020:180,…`）没用。

**Ark Re（`arcrecord::dialog`）**：`dirCover`（`enabled: true, scan: 8, max: 6, prefer: [image]`）——没有规则给图的角色 / 章分组卡片（`H153` …）用里面前 8 个剧情的封面轮播（最多 6 张）。（这条以前只写在 Aku / Kamihime / TSK 的布局里，ArcRecord 没写，所以分组卡片没图。）

**友恵（`tomoe::arc04`）**
- `#132 毫秒` = BGM 淡出：整个剧本 99 处，全是 `#132 2000`，后面紧跟换场景（`#29 #35 9999 …`），有的后面没有新的 `#131`；`#131 -1 -1`（停）只出现 1 次，游戏靠 `#132` 停音乐。以前适配器忽略 `#132`、切节时还把上一节的 BGM 带到下一节 → CG 场景里响着不该有的（或上一场的）BGM。现在 `#132` → `bgmStop`（淡出 2 秒），切节的「接上一节的现场」也跟着清掉。这是**读脚本的用法推出来的**，没有游戏对照。
- **CG 场景没有缩略图**：CG 的图全在叠加层（2 / 140 层）上、背景是黑的，兜底封面只看 `bg` / `stand` → 没图。新增 `thumbFallback.overlays`（默认 false；tomoe 布局开着）：叠加层的整张图也算 CG，补丁（`<编号>.p`，用 `skip` 去掉）不要。
- **`#35 9999` 不清背景层（用真实图核对）**：CG 场景「第 20 句左右缺背景」的真正原因。CG 是**抠图补丁（flag 1）盖在原来的背景上**：`#29 #35 9999 $204 817@2 $204 477@140 …`——`#35 9999` 之后背景层（132 / 120 / 127 / 117 / 121）的图还在，只清叠加层（2 / 140 / 141 / 4），背景层靠 `817` 之类的图号 ≥ 816 清。以前 `#35 9999` 全清 → 抠图的人物站在黑底上（用 v1.28 采到的真实图合成：第 7 章第 12 节第 20 句 = 车站背景 `196.jpg` + 补丁 `477.p` / `478.p`；旧逻辑只剩黑底上的人物）。现在 `keepBg35: true`（适配器选项，false = 旧），切节的「接上一节的现场」也留背景层。`live` 每层上限 40 → 200（第 12 章有一层 87 张连续绘制，旧上限会把整张底图挤掉，后面的节就剩补丁碎片）。
- **脚本名重名**：CG 场景视图（`_cg$`）把所有章的 `03_cg` 排在一起，名字重复，你说的「前两个 03_cg」其实是第 4 章和第 10 章的。展开文件名改成 `<章>_<节>[_cg]`（例：`04/04_03_cg.tomoe`），`CONTAINER_FORMAT_VERSION` 20 重新展开。
- **没解决**：`03_cg` 的「错误背景音」——`#131 n` → 声音号 6018 + n 的对应没有疑点（28 个 BGM 条目 n = 0~27，大小 1~4MB；n = 27 / 声音 6045（最大，4MB）脚本里没用），第 4 / 10 章的 `03_cg` 开头带的 BGM 是上一节还在放的（`#131 11` / `#131 1`），和剧本一致；`#132` 修了之后就是 `bgmStop`。到底哪里「错误」，要你说是哪一章、听到的是什么。
- 数据：`chakra:cgs` 的 `__catalog.tsv`（全局编号 / 类型 / 宽 / 高 / 标志）：图都是 1920×1080（535 个补丁 + 144 位图 + 100 个 JPEG + …）。补丁解码核对过：颜色起点 = 33 + 遮罩大小（平滑度最小），解码没错。

**采集 v1.28 的规则**：`artemis:named`（pf8 里按名字：3 个 .ogv、image/sys 全部、image/sd、bg 的 black / white / bg04a / zbg04a、`kae_1.psb` / `sat_1.psb`，≤ 200MB）；`imys:r18` / `imys:thumb` / `imys:chars` / `imys:named`；`chakra:cgs`（每个 `Data00x.dat` 出 `__catalog.tsv`：全局编号 / 类型 / 宽 / 高 / 标志，+ CG 场景图原样，≤ 120MB / 文件）。本轮只收这几个（`ROUND_RULES`）。

- `thumbFallback.overlays`（见上）：`config.mjs` 的 `DEFAULT_THUMB_FALLBACK` 多了 `overlays: false`。


## 第 N+2 轮（gal-layout 2.45.0，采集 v1.29）：友恵声音错位、Artemis 视频切换、Imys 选项 / 跳转点 / 封面顺序、Ark Re 分组封面顺序

**友恵：声音全错 = 声音号差 1（统计确认，不是猜的）**
- 脚本里的声音号 N 对应声音表的第 **N + 1** 条（表的第 0 条是 24 字节的文件头，`id 0, size 24, offset 0`；表的 id k 的偏移 = Arc06 里第 k 个 RIFF 的偏移 + 44，6046 条表项 ↔ 6045 个 RIFF + 1 个头）。以前用 `snd/<表 id>` = 差 1，所有声音（语音 / 音效 / 循环音效 / BGM）都错一条。
- 验证（`#43` 语音，6604 个）：语音文件大小 ↔ 它后面那行台词的字数，按旧对应相关系数 0.335；同一个说话人的语音序列错一位（拿「下一条语音」的大小去配）时 **0.813**；改成 N + 1 后直接对 **0.828**。BGM：`#131 n` 的 n = 0..26 共 27 个，对 N + 1 后正好是表里最后 27 条（6019..6045；以前对 6018..6044，把一个不是 BGM 的声音当成了 n = 0）。
- 改法：虚拟索引 `snd/<表 id − 1>.ogg`（`CONTAINER_FORMAT_VERSION` 20 重新建索引；`bgmBase` 6018 不变）。
- 从 `tomoe.exe` 核对到的（`#` 操作的分派：`op + 1` 查 196 项表，每项一个 `call 方法`）：`#43 id ch` 的 id 交给声音管理器取表项；`#87` = 置「等点击」标志、`#70` = 置「翻页」标志，和之前的读法一致。**`$204` 在引擎里是一个叫 204 的绘制对象**（`$` 记录读出来的操作号是 9999 → 进 `$` 的处理函数，参数 = [对象号 204, 模式 1, …, 图号, …, 层, …]），**图层的叠放规则我没读出来**。

**友恵：还没定的**
- 03_21_cg 第 7 步开始的「碎片」：第 7 步 = `#35 9999; $204 817@2; $204 314@140`（314 是补丁，压缩后只有 324KB，面积很小）+ 背景 36。碎片 = 补丁盖在没有它的底图上。底图在哪一层、叠放顺序，我从脚本里推不出来；用第 7 章第 12 节的真实图试过（`195` 办公室 / `196` 车站两张 1920×1442 的长背景，补丁都是 1920×1080 的人物抠图，旁白说 CG 发生在品质保证部的房间，但最后画的背景是车站），**最近画的层在上面**这条规则和旁白对不上。需要游戏里同一时刻的截图来定（03_21_cg 第 7 句、第 7 章第 12 节第 20 句）。采集 v1.29 补收 03_21_cg / 04_02_cg 用到的 33 张图。
- `#35 9999`：从 `tomoe.exe` 看，操作 35 的处理函数遍历图层表把每一项标成「已清除」（没读它的参数）；但清了之后 CG 的补丁（抠图）没有底，所以背景大概率在别的缓冲里留着。`keepBg35: true`（背景层留着）是目前最像的，没有截图对照。

**Artemis：视频 CG 切换时黑一下**
- 原因：同一个视频每一步都重设 `src`（浏览器重新加载 → 黑）；换视频时先隐藏再加载。现在：同一个视频不动；换视频时在另一个 `<video>` 里先加载到第一帧，再换过去（旧画面留到新的就绪，3 秒超时也换）；`preloadNext` 预载后面 4 步里的视频（最多 3 个，静音）；服务端 `warmScene` 把场景里的视频（每个 `movie` 指令前 2 个）也提前转好（`ogv → mp4` 第一次要 ffmpeg）。**没有真 Chrome 对照**（沙箱的 Chromium 没有 H.264）。

**Imys**
- `Select n, {选项文字};`（选项文字在同一行的 `{ }` 里，`cloth_030_0603`）→ 选项文字；`Select 3,020:180,…`（触摸）没有文字 → 用 `//--タッチ①結果`。`InitializeSelectedItem` / `InitializeBodyTouchItem` 这类**没有括号的驼峰命令**不再当台词。选择前后的 command 文本就是这个。
- **场景跳转点**（`sceneMarkers`）：H 开始（切到 `R18/` 的 CG）、BGM 切换、BGM 停止。样本 `cloth_030_0603`（265 步）：BGM 停止 20 / 98 / 113，H 开始 139。
- **封面顺序**：`thumbFallback.cgFirst`（新，默认 false）= 规则给了图（角色图标）时，脚本里的 CG 排在规则的图前面；顺序 = H CG → 角色图标 → 背景。`BGDraw("R18/…")` / `hcg_` / `eve_` 的 `bg` 指令带 `cg: true`（适配器选项 `cgBg`）。兜底封面扫 400 步（`cloth_030_0603` 的 CG 在 139 步之后）。

**Ark Re**：分组卡片封面按 `dirCover.scriptOrder`（新）排：脚本名以 `_03` / `_02` / `_01` 结尾的排前面（H153_03 → 02 → 01），其余在后面轮播。

**采集 v1.29**：`chakra:cgs` 的 CG 图加 03_21_cg / 04_02_cg 用到的 33 张（约 104MB）；本轮只收这一条。

## 2.46.0 轮次要点

- **Tomoe 图层保留模型**（`retainLayers`，替换 keepBg35/clearOp35）：每层保留 base + 补丁栈（`maxPatches` 96），`#35` 只隐藏不清内容，817+ 为清层标记；可见层按最近绘制顺序叠放。层间 z 序仍是按「最近绘制」推断，未经游戏内截图核对。
- **缩略图分级 `cgFirst`**：有 CG 只用 CG，否则按规则（cloth 图标等），最后才是 bg；该分级下不再补满。
- **dirCover**：`scriptOrder`（按脚本顺序取封面）、`perScript`（每个脚本轮流取一张）。
- **视频**：Artemis ogv（Theora）→ 服务端 ffmpeg → H.264 mp4（虚拟 `.mp4`）；movie 的 `fade` 取自 bg `time`；前端同源视频不重置、预加载下一段、交叉淡入，避免逐句切换停顿。纯视频脚本的卡片缩略图走 `frame=1` 截帧（已用真实 ogv 验证）。
- **播放器**：bg 先解码再显示、frame 循环跳过未加载图，修 girlscreation 多图轮播闪黑。
- **采集脚本 v1.30**：`chakra:cgs`（44 张 base）、`mhp:named`、`otogi:still/list`。
- 自动速度：三个引擎的「自动」速度在各自播放器设置里；Mahotan CG 为静图（Spine 仅 `animation/*_anim_standby`）。

## 2.46.x 补充

- **视频交叉淡入**：`paintMovie` 在 `display:none → 显示` 之后必须强制重排（`void next.offsetWidth`）再设 opacity 过渡，用 `requestAnimationFrame` 不会触发过渡 = 硬切。`fe-gal-movie-fade-selftest.mjs` 听 `transitionrun` 验证（不要在测试里读 computed style，会强制样式计算让老写法碰巧能过渡）。
- **自动滚动频率**：媒体库「更多」和图集 / 图片浏览沉浸条的「更多」共用 `copymanga.scrollAutoRate`（11 档，每秒 0.2 到 10 次 + 持续）。图集 / 图片里 `⇊` 自动 = 每隔 1/N 秒「点一下 ▼」（分段模式：跳一次，距离 / 动画 / 分段比例都是 ▼ 原来的设置，不设上限；间隔比一跳的动画短时只压缩这一跳的动画到间隔的 70%，< 40ms 直接到位）；连续模式和「持续」= 一直按住 ▼（原样，速度用 px/秒滑块）。老的模式 / 速度 / 分段比例只管 ▼ 自己，没有被替换。
- **Otogi 多骨架静态画面**：`<Id>.json` 是 `skeleton_list` 清单、没有 `<Id>.atlas.txt` 时，同目录 `<名>_S<n>.json + .atlas.txt` 按数字叠成 still1…n（`stats.multiSkeleton`）。用 222951 的真实 json / atlas + 合成贴图在真浏览器里渲染过：7 个骨架都加载、画面非黑。
- **采集 v1.31**：`otogi:still` 放行 png（1.30 被 EXCL 过滤了）、`gc:scene`（Girls Creation 系整个场景目录，`GAL_GC_SCENES`，默认 story1020043）。
- **视频亮度 / 对比度**：设置 → 画面里两个输入框（本机设置，30–200%，100 = 原样），CSS filter（`--gal-movie-filter`），只影响视频。
- **采集 v1.32**：规则 `gc:cast`（`GAL_GC_CASTS`，默认 cast001001 = maid 场景 story1020043 的 Spine 角色 iroha_001）。1.31 收到的场景数据：`FRAME_ANIM,102004,3,62,33` 的 60 帧是 1024×576 jpg，亮度 145–147，没有黑帧；EV 图在 `images/`，帧在 `animations/`。
- **帧动画用 canvas 播**（`FRAME_ANIM` / `ANIM_PLAY`）：每帧下载一次、`createImageBitmap` 解码，之后只 `drawImage`；没就绪的帧保持上一帧，不会露出背景层底色。原来每 33ms 换 CSS `background-image`，缓存被禁用（DevTools 勾 Disable cache）/ 被挤掉时新图没取到 = 闪黑（用 story1020043 的真实脚本和帧在禁用缓存下录屏：旧 6 个暗帧，新 0 个）。换进 / 换出帧动画背景至少 0.3 秒交叉淡入；首尾混合（设置 → 画面，默认 3 帧）：第一遍从头播，之后在 [S, n) 里循环，最后 S 帧渐变到开头 S 帧。位图总量超 400MB / 没有 createImageBitmap / 只有一帧 → 退回 CSS 老办法。脚本里的每帧毫秒（`FRAME_ANIM` 第 4 项）仍然不用，速度走设置里的帧率。`fe-gal-frames-selftest.mjs` 覆盖。

## 友恵（Tomoe）图层模型 `layerModel: 'engine'`（逆向 + 数据核对）

- **`#35` 不是「隐藏图层」**：tomoe.exe 里 `#` 分发表在 0x47d548（下标 = 操作号 + 1），`#35` 的处理函数 0x4748f0 把参数交给 0x47bd70，那是「转场效果」选择（0–8、2000、≥3000 对应不同时长；9999 = 不要效果）。旧模型把它当「藏起所有层」是错的（03_21 的碎片 / 超市 CG 一直显示都来自这个）。
- **`$` 记录**：`['$', 204, 模式, a, 图号, 滚动, 层号, 标志]`，204 是固定对象号，模式 1 = 画图；层号写进对象的 +0x40。
- **层的叠放**（数据核对，没有逆到画帧函数）：每层留着整张图 + 累计的补丁（图号 ≥ 817 清空这一层）；**号小的在前**（2 层最前，9999 最后），前面第一张整图盖住后面所有层。核对：ch12 s3 的 H-CG = 2 层的 685 + 补丁 687…；140 层里留着上一个 CG（772 + 683），2 层盖住它才和台词对得上；把 140 放前面就成了另一个蓝发女孩。
- 适配器：从前往后找第一个有整张图的层 → 它的整图 = `bg`，它的补丁和更前面的层 = 叠加层（z 按层号）；更后面的层被盖住，不发。`layerModel: 'legacy'` 保留旧行为。
- 还没验证 / 没逆到：画帧函数里真实的排序（只是「号小在前」和数据一致）；03_21 第 67 步以后 319/320 的画面和台词对不上，可能是图号 → 内容的对应问题（本次没有这些图）。

### Debonosu PAC 外置剧情（`pac::script`）与新版 eomaia

`pac::script` 读取 `data/Script` / `data/AdditionalScript` 的 `#MSG` 文本；资源由 `format: pac, mode: hybrid, flat: true` 按 PAC 索引延迟读取。背景、CG、立绘及声音命名模板在 `adapterOptions`，未命中的资源计入 `stats.unresolved`，未实现指令保留 raw。战斗/奖励不模拟。新家族的实际验证范围及未完成项目见 [采集与接入状态](../../../scripts/dev/gal-new-games-status.md)。

`arcfam::scre` 兼容夜勤病棟新版 audio/角色调用及不带括号的说话人；未知调用计数，不执行原始游戏代码。`systeminfo.json` 提供舞台尺寸，布局表的 `systemProfiles` 提供游戏命名/分类差异。CG 仅在首句出现的场景仍可归入特殊场景；卡片中途开始按钮继续省略起止位置。

## Silky MES / Edoire DRAW_*（layout 2.64.8）

`fuyukuru` 使用独立 `silky::mes`（`silky::fuyukuru` 配置），不改变旧 `arcfam::scre` 对 SCRE 的识别。支持 LZSS MES、AKB/AKB+、角色/表情、CG、原始图音、选择及可配置回想视图；续章可通过 `entryFrom` 指定父剧本与分支恢复初始状态；部分原生演出尚未还原，保留脚本/偏移/message 诊断。

`えどわ～る` 使用隔离的 `edo::ikunyu` 配置，复用 ARCH000 容器，并按原始 SYSTEMEX 展开 DRAW_*；支持原始 VideoClip/resource 中的 MP4，沿用共享播放器。旧 `edo::lua` 的坐标/家族匹配不变。导入下拉、layout、参数表、缩略图、CG 中途进入和特殊场景视图一同提供。

两者需要新版镜像与统一 tag 包，执行 layout 2.64.8。采集证据、配置示例、实测范围及已知限制见 [本轮分析](../../../scripts/dev/gal-fuyu-edo-20261114.md)。

### 浏览缓存及后台刷新（2026-11-27）

底部「缓存」按钮可查看状态、建立时间、文件数/可统计的场景数、阶段、原因、耗时、全局排队数及错误，并触发刷新。状态读取不重建；刷新异步入队，不跳目录；完成后点「应用更新」保留当前目录 ID（含页码、排序、筛选）、滚动位置。不会自动重置正在播放的场景或改进度。

- 浏览页优先使用兼容快照。进入时最多每10秒排一次文件变化检查；浅层目录/显式上下文文件变化，或快照超过5分钟时后台重建。更深层的变更由5分钟刷新覆盖。检查不在命中快照的响应链路上。
- 浏览缓存与上下文重建共用**单服务进程内、并发1**队列，重复任务合并。手动刷新期间旧结果可读，成功后替换；失败显示错误并保留旧结果。自动重试退避30秒，手动重试不受此限制。独立的容器预展开/媒体解码沿用现有机制，不视为浏览缓存任务。
- 首页快照按配置、适配器、游戏来源、浏览核心代码指纹保存到 `<DATA_DIR>/cache/gal-browse/`，原子写入，单份最多8MiB。其他浏览页放内存，最多256页且合计64MiB。重启后先显示兼容首页快照，再后台预热；配置或代码不兼容时不复用。完全首次打开、尚无快照的目录仍需等待建立。
- 适配器上下文包含函数，不直接序列化；上下文采用有界LRU，不再达到200个后全部清空。请求内共享上下文Promise，防止同页卡片重复解析；目录索引状态仅统计本请求实际使用的上下文，避免配置变化后旧索引重复累计。
- RPG对白资源目录每8个场景让出事件循环，减少后台统计对其他请求的影响。没有换解析算法、资源解码器或新增依赖；重型单个同步解析仍可能占用一段事件循环，不承诺所有引擎完全无等待。
- 原游戏目录只读；保存的是目录/卡片结果，不复制游戏图音资源。播放场景沿用原解析路径，不持久化为固定的播放结果。无需重新执行layout，更新镜像即可。

接口：`GET /api/library/items/gal/<id>/cache-status`；`POST …/index-refresh` 接受当前 `sectionId`、`showMosaic`、`viewRules`，立即返回任务状态。reader 的 `cache` 字段包含当前可用快照和队列状态。

### NekoSDK / YU-RIS / BISHOP 与原生分层 Artemis

新增家族导入方案分别为 `nekosdk::advscript2`、`yuris::ystb`、`bishop::bsx`；Artemis 继续使用 `artemis::ast`。在“刷新 JSON”下拉选择家族，修改 rootDir、game.id 和 title，然后执行 gal-layout。新家族需要新版镜像及 layout 2.90.0。

NEKOPACK4A / YPF / BSA 容器按需读取图片和声音，脚本转换后进入现有浏览流程，不执行原游戏程序。原生回想目录来自菜单/脚本的真实入口。未知指令保留定位诊断，基础音画可播放不代表全部原生动画或流程已经模拟。支持范围、真实画面/语音验收及剩余演出限制见 [四作接入记录](../../../scripts/dev/gal-native-four-20261201.md)。

### 收藏场景

每个游戏的首页新增「收藏场景」卡片；任意列表的「更多」也能进入。场景卡片的 ☆ / ★ 用于添加或取消收藏，不会打开场景。同一脚本在不同分类出现时按原始节点 ID 去重并同步状态。收藏页复用场景卡片，保留语音预览、中途开始标签、合成／骨骼缩略图，并支持分页、搜索、按名称或最近收藏排序。

「更多 → 收藏当前页有封面的场景」只检查当前分页筛选结果，不递归目录或处理其他页。检查普通图片与已有渲染缩略图能否加载，不为批量收藏解析所有脚本或强制生成缩略图。确认框展示封面、标题和可调整的勾选列表；已收藏项标记并禁用，坏图／无图和目录跳过。取消不写入，确认后合并去重；保存失败保持原状态并显示错误。

收藏单独保存在 `<DATA_DIR>/library-state/gal-scene-favorites/<游戏ID的sha256>.json`，不属于解析缓存；重启、刷新解析缓存、重新执行 gal-layout 不清除收藏。条目包含场景路径和卡片显示快照，原始场景或路径被移动后需要重新收藏。每个游戏最多20000项、16MB；一次最多增删2000项。存储使用按文件串行锁与临时文件原子替换，避免同时操作丢失更新。

接口：`GET /api/library/items/gal/:itemId/scene-favorites` 返回 `{nodes,count}`；`POST` 接收 `{add:[场景卡片],remove:[节点ID]}`，返回 `{nodes,count,added,removed}`。收藏页阅读节点为 `x:favorites`，支持原有分页查询形式。收藏数据在阅读缓存外叠加，操作收藏不触发剧情目录缓存重建。适配器无需分别实现。


### QLIE / FVP / AST native archives

Import presets include `qlie::scene`, `fvp::hcb`, and `ast::adv`. Choose the family, set this game's `config.game.id` (for example `qlie::mygame`) and optional title, then run `gal-layout`. These are three independent families; `ast::adv` is not `artemis::ast`. Original archives stay in place, normalized scripts go to `arc/script`, and decoded images/audio/video use the existing on-demand cache. The configured title takes priority. Per-game text encoding uses `config.encoding`.

Native replay lists feed the special-scene catalog, and normal thumbnail/scene-marker settings remain available. QLIE 3.0/3.1, FVP BIN/HCB/NVSG, AST ARC1/ARC2 and ANM codecs run in Node with existing Sharp/ffmpeg only. No runtime installation or network decoder fetch. AST numbered archive mounts can be overridden in this game's `adapterOptions["ast::adv"].mounts`. Unsupported native instructions are reported with source locations; compound QLIE ABMP object timelines and some engine-specific effects still require additional rendering support. See `scripts/dev/gal-omega-20261206.md` for captured game coverage and verification.

### Softpal PAC / Sv20

导入方案的“刷新 JSON”下拉选择 **Softpal PAC / Sv20**（`softpal::src`）。已用 AMUSE CRAFT EROTICA 下两作「声に恋して、恋こがれ」「養花師の背徳愛」验证原生导入、回想目录、PGD 差分及 Ogg 配音。修改生成配置的 rootDir、game.id/title，执行 gal-layout（2.98.0 及以后）。图片和音频按请求从 PAC 读取，不执行 EXE/DLL，不下载外部运行时。

`config.adapterOptions["softpal::src"]` 可设 `encoding`、`maxCommands`、`maxWait`、`standingHeight`。`standingHeight` 默认1.5，控制超高人物图的阅读器展示高度，设0保留原尺寸；该归一化尚未与原游戏逐帧对照。复杂 ANI/遮罩等演出仍有不等价部分，未实现指令显示原生偏移诊断。两作的 OP/其他作品宣传视频不计为动态回想 CG。实现边界及证据见 `scripts/dev/gal-amuse-20261206.md`。

### Ciel / RPM (`ciel::txt`)

FaultSA可作为一个G导入，layout按目录路径声明A/S共享图包，列表分剧情/原生回想/动态CG/GirlsSide。通用导入下拉选Ciel / RPM，再改rootDir、game.id及title。运行时使用现有Node和ffmpeg，图片/语音/视频按需读取原包并缓存；不执行游戏EXE。布局、配置、真实素材验证和已知限制见 [FaultSA分析](../../../scripts/dev/gal-fault-20261206.md)。

本G的`adapterOptions["ciel::txt"]`可调整`stage`、`encoding`、`indexKeys`、`sharedResources`、`initialVariables`、`animationFps`、`maxCommands`、`maxBranches`、`maxWait`。`animation:false`禁用眨眼并优先使用循环CG声明的静态图。常规剧本按文件提供入口；跨文件下一段、未支持效果及原包缺失资源会记录源脚本/行号诊断。


### CROWD / ANIM (`crowd::sce`)

アニム（hs-crowd）系的自家引擎，`format: crowd`，走 classic-native 那一层。导入下拉选「CROWD / ANIM」，layout 按 `*_sce.dat` + `*_system.dat` 找本体（bases 含 `data/`，启动器在上一层的也能认）。不执行游戏 EXE，只读：
- **加密**：`*_sce.dat` / `*_define.dat` / `*_system.dat` / `.gax` = `00 00 00 01` + 16 字节密钥 + 滚动 XOR（与 GARbro `Crowd/ImageGAX.cs` 相同）；`.gax` 解出 PNG，2 的幂贴图（如 1280×720 放在 2048×2048 左上）在外面全透明时裁到舞台。
- **包**：`*_wave.pck` / `cg/psbpack.dat` = 条目数 + {0, 偏移, 大小} + 名字表；`.eog` = `CRM\0` + 4 字节 + Ogg。E-mote 头加密种子从同目录 `emotedriver.dll` 自动找（`emoteSeed` 可指定）；A8 贴图展开成 RGBA8。
- **剧本**：body = 标签表偏移 + 字符串池偏移 + 字节码 + {名字, 偏移} + 按序号引用的字符串池。**操作码编号随引擎版本变**（已见 2017 / 2020 两版在 0xd7 之后错一位），所以「命令名 → 操作码」从游戏自己的 exe 里读（编译器的 push 命令名 → stricmp → push 操作码 → call emit），每个命令的操作数格式按命令名固定（取自同一 exe 的运行时解释器：u8 / u16 / u32 / 类型值 `40|41`+u16 变量、`43`+u32 立即数）；文本指令 = `TextSet − 4..1`（语音+名字+台词 / 名字+台词 / … / 台词）。
- **场景**：回想 = `MemNN` 播到第一个 `VideoEnd`（或跳进 ViewEnd 块），标题与简介取自 `*_define.dat` 的 type-8 记录；剧情 = 每个流程图节点标签 `NNN-NNN[a-z]*` 一个脚本，播到下一个节点标签接着播那个节点，选项按 `SelectDefault N` case 表编进读取图。`@[漢字:かな]` 注音、`@n` 换行、`@k` / `@gn01` / `@gn02` 主人公名（`define.dat` 的名字表，`heroNames` 可改）。
- **映射**：`CgFull` + 随后的 `Effect` → 带淡入的 bg；`CgMidAuto 槽, *.psb` → E-mote（`native` 坐标：舞台 1280×720、槽位 x 由 `SetPosInit` 系子程序算出、缩放 `EMOTESizeSetLocal`），`CgEmoteAnimSet` → 差分时间轴，`StackCommand` 的 EMT 序列取最后一个表情；`MusicPlay N` → `bgm/NN`，`WPD` → se，`SoundEffectPlayLoopABCD` / `SEPLADTalk` → bgvoice，`MoviePlay*` → movie（ffmpeg 转 mp4）。等待循环里的 `TimeGet` 用单调时钟、`ClickGet` 视为已点击。
- **未实现**（只进 `stats.raw` / `stats.rawAt`，带脚本字节偏移）：`CycloneSet/Stop`、`AnimeStage`、`CFSC`、`ColorFilter` / `ColorLayerChange*`、`EmoteRotSet`、`CgEmoteUnionMove/Size`、`CgMidBlendMode`、StackCommand 的 `cmm` / `sleep` / `sep` 等。E-mote 的纵向基准（`emoteOffset`）需要对照真实画面再定。
- 测试：`scripts/dev/gal-crowd-native-selftest.mjs`（合成：加解密、包、exe 操作码表、字节码、VM；`GAL_CROWD_FIXTURE=<目录>` 时用 `make-crowd-fixture.mjs` 从采集数据拼出的真实目录跑导入 → layout → 导出 → 每个脚本 → 读资源）。真实浏览器：`fe-gal-crowd-native-selftest.mjs`（背景 / CG、E-mote 出画、原生语音播放）。分析、采集轮次与验证记录见 [ANIM 接入记录](../../../scripts/dev/gal-anim-20261230.md)。

CROWD 播放更新（layout 2.117.0）：章节发现与播放共享每 G 的 `storyLabels`，补充两位数字章节和三段式标签；循环菜单按执行快照续读，计数器改变的菜单按当前选择在浏览器继续解释，保存选择、回退重选及音频重分类均保留。原生 `SelectSwitch` 控制选项可用性；没有游戏解锁存档且全部选项锁定时会明确记录阅读模式兜底。旧图层与 E-mote 互换会清理残留，部分旋转/组合模型变换支持原生终点。没有新增依赖或运行时下载；未实现时序和缺少资源仍记录偏移。真实解码缓存回归、浏览器测试、配置与剩余缺口见 [ANIM 播放修复记录](../../../scripts/dev/gal-anim-playback-20261231.md)。
