# YU-RIS 三作通用性审计

范围：karakoiinvitation、secretdrawing、amanee / 06_002h。用户本轮要求分析；没有修改生产展开/适配器代码，也没有为本轮运行镜像构建。

## karakoiinvitation / secretdrawing：实际失败点

已用采回的完整 pac/ysbin.ypf 直接运行 expandNative，两作都复现：

```
YU-RIS XOR key ambiguous (2); provide a verified key
```

- 包版本分别是 494 / 487，在当前 YPF 支持区间内。
- 两作 YSTL 正文路径也确实是 data/script/userscript/story/...，并非本次因正文路径过滤而遗漏。该路径限制是另一个通用性缺口，不能当成本次原因。
- NAS 的 pac/arc/.stamp.json 中都没有 ysbin.ypf 的成功记录；只有图片和声音包。脚本展开前就失败，所以 pac/arc/script 没有生成。前台通用「目录没有按标准结构放」提示没有突出实际解密推断错误。
- 当前猜测函数只用包索引里第一个正文文件验证。两作的首样本分别为 common_05 / com_18h，碰巧都允许两个结构候选。继续交叉验证其他正文后，候选交集唯一为 605e414a，与现有双子所用的验证结果一致；无需给游戏名字硬编码密钥。
- 本地用唯一候选完整结构解析：karakoiinvitation 99 个正文脚本、24133 个 WORD；secretdrawing 47 个正文脚本、10708 个 WORD；所有数字脚本解码结构检查均无错误。这证明可以修通展开，不代表全部演出已通过浏览器播放验收。

建议：在同包多个独立脚本中逐步求候选交集，唯一后再使用；仍歧义则明确报告样本及候选数量，不随意挑选。浏览首页应优先显示容器展开错误，避免只提示重跑 layout。

## amanee / 06_002h：同一 CG 被画到两个独立表面

已采到原始 pac/data.ypf、NAS 原样展开的 06_002h.yuris 和 native-catalog.json。用其真实初始变量、图片别名及包索引 prepare/parse，不改开场分支，复现前 3 步均含：

```
bg.src                  = cg/ev/cg09_amane_a.png
overlays[yuris:BG].src   = cg/ev/cg09_amane_a.png
```

原脚本顺序：

1. 命令 #5：es.SP.CG.SET 准备 cg09_amane_a。
2. #6—9：准备透明度、X/Y/Z 等属性。
3. #10：es.SP.SET.SET 指定 CG2，提交前面的图片与属性。
4. #17：MAC.EV 使用同一张 cg09_amane_a，执行正常 CG 切换。

当前实现的问题：

- 图片 setter 立即使用旧 selected=BG，提前创建 yuris:BG；图片没有和属性一起暂存。随后指定 CG2 时该槽不存在，属性没有应用到这张提前画出的图。
- MAC.EV 又走单独的 bg 命令，同一图片同时留在背景与 overlay。
- overlay 使用 fit:none / 舞台像素，而 bg 走背景铺放，因此同一个资源可以显示成不同尺寸。不是发现两份不同分辨率的 CG 文件。
- 读取原生 MAC.EV 宏还可看到 es.SP.SET.SET(BG/BGF)、es.SP.DELALL.SET 等生命周期处理；当前快捷映射只发 bg，遗漏原宏中的图层替换与清理。

这次重复图并非双子的「身体+表情」拼接产生：复现状态只有普通背景和 yuris:BG，没有 :body 槽。

建议：图片和变换都通过同一 sprite 事务暂存，SET.SET 统一绑定目标；按原宏执行 CG 层的替换/清理，避免 bg 和 overlay 双重登记。对双子已有的身体/表情、角色独立位置和退场做回归，不能以「同图全部删掉」代替正常多图层语义。

## 通用性结论与下一步

继续使用 yuris::ystb；这三作不需要仅因本次故障再注册独立适配器。现有入口/基础格式共用，但密钥采样策略与 E-ris 图片事务尚不完整，不能称作已兼容所有同引擎游戏。

后续修复应以格式/原生表/宏定义区分能力：多样本密钥验证、图像 setter 延迟提交、CG 替换生命周期及真实浏览器验收。本轮结论没有把结构解码或 stateAt 结果当作实际画面播放通过。

采集 3.19/3.20 只读，原游戏目录未改动；只取包索引、有限脚本包和现有运行证据。样本与本地输出保留于 .cache/gal-five-20261129/round11、round12、yuris-audit-runtime、yuris-key-audit.json、yuris-corpus-audit.json、amanee-real-render-audit.json，不提交游戏资源。
