# Sakuranomori2 / WH3 通用解析失败分析

日期：2026-12-02。下文先记录原始分析；实现与验证状态见文末。

## 真实采集

采集器 3.43，分支 vibe-test-20261008，提交 47eb29f；新增只读定向轮次 `^new-games:compat-audit$`。
成功回包：`gal-collect-20261202-062611-54c12de5-truenas_`。
排除存档和媒体主体，采集 RLD、引擎配置、程序集、Unity 元数据和指定对象原文。Unity 本地还原文件仅供结构分析：未采区间为稀疏空洞，不能用它证明媒体损坏或测试完整画面。

3.42 首轮 Sakuranomori2 回包成功，WH3 采集失败；采集器误读 stripped type tree 的依赖字段，已在 3.43 修正。这与用户的运行时报错无关。

## Sakuranomori2

原因：实际脚本是 GBK 汉化文本，`exhibit-rld.mjs` 的字符串读取固定为严格 Shift-JIS。

真实样本含 247 个 RLD 头、32 个完整 RLD；EXE 位图和 INI 算出的普通脚本正确 seed 为 `0x0c328491`。`def.rld` 使用现有固定 seed `0xae85a916`。正确 seed 已经能通过解密头校验，library.rld 也能以现有解析器完整读取，所以不是整套密钥找错。

仅在本地审计程序中替换字符串解码为 GBK，保持解密与记录结构不变：32/32 文件严格读至文件结尾，6,161 条记录，6,206 个字符串，GBK 解码错误 0；原 Shift-JIS 有 871 处错误。

误导性错误链：`decodeExhibit()` 尝试多个 seed，却最终只展示第一个候选错误；第一个候选头无效，正确候选实际是文本编码失败。于是日志只显示 decrypted header invalid。导出中断后没有 arc/script，继而出现 context missing；这些是下游错误，不是用户目录配置错误。

后续建议：复用 exhibit::rld；加可配置/严格验证的编码选择，兼容 Shift-JIS 与 GBK，不能把所有游戏强制改 GBK；保留候选、文件及实际失败阶段。配套 RNF 文本读取也需审查。解析通过尚未验证图层、舞台尺寸、语音与播放语义。

## WH3

原因：当前 `unity-wadv-schema.json` 是另一款 WAdv 游戏的固定字段布局，WH3 控制器字段数量不同，读取时错位。引擎识别正确，Unity 为 2021.3.21f1。

用生产 `unityNativeIndex()` 在真实对象样本上复现相同错误：level0，class 114，pathId 2384，WAdvSystem，完整对象 1,660 字节。旧模板在 offset 128 读取 extraJump2ScriptLabel2 的字符串长度，实际字节 `00 00 00 3f` 是浮点数 0.5；误读成 1,056,964,608 字节，于 offset 132 抛出 truncated。132 是读取游标，不是少了 132 字节。

从 WH3 自带 Assembly-CSharp.dll 的序列化字段提取并对比：

| 类型 | 现模板字段数 | WH3 字段数 | 差异 |
| --- | ---: | ---: | --- |
| WAdvSystem | 147 | 139 | WH3 没有 extraJumpBScript / extraJumpAScript 及 extraJump2A/BScript 连同其 Label1/2 共 8 字段 |
| CGCtrl | 33 | 31 | WH3 没有 cgModeFileList16 / cgModeFileList17 |
| SceneMasterTable | 45 | 45 | 相同 |
| BustupMasterTable | 24 | 24 | 相同 |
| MovieMasterTable | 10 | 10 | 相同 |

本地使用 WH3 字段布局严格解码至对象末尾：WAdvSystem 1、CGCtrl 1、SceneMasterTable 94、BustupMasterTable 16、MovieMasterTable 1，错误 0。ResourceManager 192 个条目亦能正常读取。

后续建议：复用 wadv 适配器，按程序集/序列化字段特征选择并验证布局；保留旧游戏布局，不能直接用 WH3 的模板覆盖共享模板，也不能忽略字段错误继续生成半成品。错误日志补对象、类、字段上下文。完成结构修复后仍需真实画面、语音、互动和旧游戏回归验证。

## 本轮验证

- 定向采集回归：精确两游戏、排除相似名、只读校验、内容预算、Unity 17/22 无 type tree 元数据：通过。
- 原 nov29 采集回归：通过。
- shell 语法：通过。
- 生产适配器和镜像未修改；现有错误尚未修复发布。

## 修复实现

- G 维度的顶层 `config.encoding`，未配置沿用引擎默认；当前 ExHIBIT 同时用于 RLD 和 replay RNF。配置参与原生索引及导出缓存签名，切换编码会重建。没有修改其他游戏的全局编码，也没有添加运行时依赖。
- ExHIBIT 错误保留所有密钥候选及实际字符串解码阶段，补源文件、记录与字节位置。
- WAdv 按严格完整读取两个控制器的结果选择已验证的 extended / compact 布局；未知或不一致布局拒绝导出，旧布局保留。没有以标题特判，也没有改写共享模板以适配 WH3。
- 更新两类缓存版本，旧的失败/半成品不复用。

Sakuranomori2 的 gal-layout overrides 示例：

```json
{
  "path": "*Sakuranomori2*",
  "config": { "encoding": "gbk" }
}
```

也可以直接给该 G 的导入配置加 `config.encoding`，layout 默认合并会保留；无需给 WH3 加新参数。需要更新镜像，只有 tag 脚本包不能更新这些服务端解析器。

实际链路验证：Sakuranomori2 layout override → clean/normalize → GBK 原生导出 32 个脚本 → 上下文 → 29 个剧情脚本共 1,936 步；默认编码仍严格拒绝汉化样本，另一个日文 G 不受影响。媒体主体没有在此轮采集中收取，不能据此宣称全部画面/语音验证通过。

旧 KKC6 / WBC2 / straysheep1 的 layout → 导出 → 目录 → 场景 → 图片资源读取通过；KKC6 原始 ev06 的浏览器骨架/互动流程回归通过（本地样本未覆盖后续 ev06d/e 静态图，明确报告 partial）。

回归 `gal-exhibit-wadv-compat-selftest`、classic-native、exhibit-replay、wadv、wadv-flow、layout-rules、定向采集回归通过。广泛配置回归 113 通过、2 个大小写/Unicode 文件名严格区分用例失败：当前 macOS 文件系统不区分这些名称，与本轮变更无关。

浏览器下拉实际检查通过：58 个方案覆盖全部 49 个适配器，刷新保留其他字段且不保存（本机 networkidle 被后台请求阻塞，使用同一测试的 DOMContentLoaded 等待方式复测通过）。配置回归改前版本也同样是 113 通过、同两个文件名用例失败。完整旧 layout fixture 套件因本机缺少 ImageMagick convert 未运行成功；本轮未安装新依赖。

最终 WH3 验证回包：`gal-collect-20261202-070143-55efd0de-truenas_`，采集器 3.46。累计采集约 17.9 MB 的程序集、原生对象和 0.53 MB Addressables 目录表，未采媒体主体。补齐 46 个材质、一个 3.2 MB 骨架 TextAsset 后，完整原生索引通过。加入原始 catalog 后实际执行 layout → 导出 → 上下文 → 目录 → 全部场景解析，通过：15 个特殊场景、16 个剧情、4 个互动入口，共 35 个入口 / 3,957 步；7 套骨架，原生舞台 1600×900；互动语音引用校验通过。此前本地“touch voice absent”是缺少采集目录表，未为此修改解析器去静默跳过语音。尚未采集图像/音频主体，因此本轮不宣称这两款全部画面与实际出声验证完成。
