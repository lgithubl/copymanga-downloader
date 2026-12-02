# Sakuranomori2 / WH3 通用解析失败分析

日期：2026-12-02。范围：只分析；未修改生产适配器，未声明播放验证通过。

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
