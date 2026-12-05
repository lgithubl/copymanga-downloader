# 自宅すたじお两款游戏采集分析（2026-12-05）

本轮仅采集和分析，未修改生产适配器，未验证场景播放。不要为这两款套用二代的 Artemis sequential-table-v1 配置。

## 证据位置

本地 `.cache/gal-jitaku-two-20261205/`：第一轮目录、档案头尾；`followup/`：第二轮完整索引和少量原始剧本段。
采集轮次 `gal-collect-20261205-034002-6bfe4a4b`、`gal-collect-20261205-034650-520db61c`。第二轮所有 __followup/index.json 文件记录均通过 SHA256 核对。NAS 原目录只读，未采存档、图片/音频正文。
采集模式 `^new-games:jitaku-two$`，处理全角标点、发布商目录及符号链接别名，排除二代和名称相似的其他游戏。

## Honey＊Honey＊Honey！

根目录 arc0/arc1/arc3/arc4.dat 均为 ACV1，分别有 3209/5491/10/216 条索引，共 8926 条。另有完整 script.dat：398014 字节，也是 ACV1，含 47 条 flags=6 压缩剧本记录。不能把它当作已解包的明文剧本。

ACV1 对照 GARbro NonColor/ArcACV.cs 与 ArcDAT.cs：索引为哈希文件名，部分条目的偏移/长度和解密还依赖原始文件名；压缩脚本还涉及游戏方案的 master key。仅按条目低 32 位哈希异或后 zlib 解压，47 条均未成功，因此目前没有可靠的剧本命令证据，不猜测语法。

现有仓库没有 ACV/NonColor 读取器或相应脚本适配器。需要先确认本游戏的解密方案、文件名映射并完整导出至少一个剧本，再确定文本/图片/语音/回想映射。通用实现应为档案格式及剧本语法模块，具体解密参数由布局配置提供，不能凭游戏 ID 绕过校验。

参考源码：https://github.com/morkt/GARbro/blob/master/ArcFormats/NonColor/ArcACV.cs
https://github.com/morkt/GARbro/blob/master/ArcFormats/NonColor/ArcDAT.cs

## リアルエロゲシチュエーション！（一代）

XP3 索引完整解析：

| 档案 | 条目数 | 主要类型 |
| --- | ---: | --- |
| data.xp3 | 2687 | KS 248、TJS 89、PNG 1357、TLG 618、MPG 165、OGG 103、TXT 37、CSV 30、FUNC 24、STAND 9、STAGE 1、INI 4、ASD 2 |
| evimage.xp3 | 5286 | PNG 5285、TXT 1 |
| voice.xp3 | 12612 | OGG 12537、SLI 74、TXT 1 |

抽样包括 AppConfig.tjs、main/custom.ks、宏/主程序及分散剧情、角色定义和函数。21 个原始段可按 segm 标记解压到声明长度，但全部不符合索引记录的 Adler32，内容也不是可读剧本。文件保护标志本身不能确定具体算法，不能把解压成功当作解密成功。当前尚未确定 XP3 过滤/解密方案。

现有 krkr::scn 处理 PSB/SCN 场景树，这款索引显示的是 KS/TJS 和角色定义文件，不能直接复用该场景解析器。XP3 索引、TLG/PNG 解码、媒体显示等底层有复用价值；待解密后才能确认 KAG 宏、立绘组合、声音和回想入口的实际命令。tyrano-ks 也不能仅凭同为 .ks 扩展名就认定支持。

MPG 165 仅表示视频条目候选，不等于 165 个动态 CG 场景；大量 OGG 也不能直接等同逐句对白配音，均需脚本引用验证。

## 当前结论和下一步

两款都不能靠现有导入 JSON 直接接入。建议先处理一代 XP3 解密，再基于真实 KS 命令实现可复用场景解析；Honey 则先解决 ACV 游戏方案和文件名映射。只有真实剧本、资源引用及浏览器画面/声音验证通过后才能宣称支持。当前不提供看似可用但实际无法播放的新适配器选项。

## 采集验证

`python3 scripts/dev/gal-collect-jitaku-two-selftest.py` 通过：两个精确目标、全角标点、二代/相似目录排除、启动器目录及别名去重、原始加密样本/索引校验、源文件未改变。
