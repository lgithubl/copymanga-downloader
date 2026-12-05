# H×3 / ナデレボ！采集分析（2026-12-05）

## 当前实现（gal-layout 2.96.0）

已接入现有 `artemis::ast`，没有新增重复适配器。新增配置只影响当前 G：`compatibility.artemis: "imel-lua-v1"`（H×3）或 `"imel-text-v1"`（ナデレボ！）。原 AST、二代 sequential-table-v1 默认行为保持不变。更新镜像和统一 tag 脚本包后执行 layout。

导入配置示例：

```json
{
  "rootDir": "/data/library/gal/自宅すたじお/リアルエロゲシチュエーション！ H×3",
  "adapters": ["artemis::ast"],
  "defaultMetadataActions": ["gal-layout"],
  "dryRun": false,
  "config": {
    "game": {"id": "artemis::reaeroh3", "title": "リアルエロゲシチュエーション！ H×3"},
    "compatibility": {"artemis": "imel-lua-v1"}
  }
}
```

ナデレボ！改 rootDir/title、id（例如 artemis::naderevo）以及 profile 为 imel-text-v1。也支持 layout overrides 按路径设置：

```json
[
  {"path":"*リアルエロゲシチュエーション！ H×3*","config":{"compatibility":{"artemis":"imel-lua-v1"}}},
  {"path":"*ナデレボ！*","config":{"compatibility":{"artemis":"imel-text-v1"}}}
]
```

### 验证与范围

- 原始完整文本库：ナデレボ！203 个脚本、23 个回想；H×3 正式/辅助共 302 个脚本（排除 label.lua 和测试表）、59 个回想。全部解析及全部回想入口检查通过。
- 原生回想按角色分组，使用原生标题与缩略图映射；中途开始由 CG 图层指令生成。游戏标题优先使用用户配置。
- 已接背景、CG 底图/差分、服装/表情合成、位置、对白语音、BGM/SE/BGV、选择/标签/跨脚本跳转、相机位置/缩放和循环动态 CG 清理。后台仅原子写出小剧本，资源按请求读取/转换缓存。
- 浏览器实际导入→layout→列表→特殊场景→reader→资源通过；原始 CG、从真实剧本抽取的身体/表情组件、两作语音元数据、H×3 视频像素随时间变化及暂停/销毁通过。
- 截图 `.cache` 不提交；实际验证输出 `/var/folders/lj/wtydf09515xcgcgn6xkdtjjc0000gn/T/jitaku-browser-Ed1pjj`。立绘组件测试用中性底色隔离未采集的周边素材，不把它宣称为整段原生演出逐帧验证。
- 没有引入新运行时或包：使用原有 sharp/ffmpeg；Lua 配置只读数据、闭包保留不执行，不启动 EXE/Lua 程序。
- 尚未完整复现的原生装饰特效/自定义宏及原素材中缺失的差分仍逐句保留 raw/unresolved 诊断（脚本、源行、渲染步）。例如射精/白转等自定义组合效果、部分作者差分名、ナデレボ！特定小组件，不宣称全游戏原生效果完全一致。

以下为接入前的证据和分析记录，原先“尚未实现”描述只代表当时阶段。

## 结论

两作都是 Artemis / iMel 系 pf6，资源读取、PNG/音频/视频转换和场景播放器可以复用。当前 `artemis::ast` 只分类 `.ast`，这两作实际是原生 Lua 场景表或 TXT 命令脚本，不能直接选现有选项就宣称支持。也不属于上一轮 KAG/XP3 或 NonColor/ACV。

| 项目 | リアルエロゲシチュエーション！ H×3 | ナデレボ！ |
| --- | --- | --- |
| 归档 | root.pfs + .000～.004，均 pf6 | naderevo.pfs + .000/.001，均 pf6 |
| 归档内容加密 | 无；不应套用 pf8 XOR | 无；不应套用 pf8 XOR |
| 目录下剧本 | scenario/*.lua 303 条，含启动/辅助/测试 | scenario/*.txt 203 条，含启动/辅助 |
| 剧本结构 | `scenario[场景名]` → 序号块 → text/tag/prev；独立 label 表 | 方括号命令、日文宏、name+语音、正文、标签和分支 |
| 编码 | 样本 UTF-8 | 样本 CP932；归档日文路径也是 CP932 |
| 原生回想 | csv.extra_event 59 个，9 组 | csv.extra_event 23 个，5 组 |
| 回想目标检查 | 59/59 脚本与 label 表存在 | 23/23 脚本存在，尚未补齐全部目标正文验证标签 |
| 动态媒体证据 | 516 个 OGV，其中 image/mv 下 473 个，另含转场/插入等视频 | 索引未发现 OGV/AVI/MPG/WMV/MP4 或 PSB/Spine 类条目 |
| 语音引用检查 | 10 个剧本样本 843/843 匹配真实索引 | 已采 TXT 样本 1744/1744 匹配真实索引（按原生规则排除 kaz 主角） |

注意：语音“匹配”是按系统源码还原路径并核对归档索引，不等于已经采集音频正文或在浏览器完整播放。516 也不是“516 个特殊场景”。ナデレボ！没有视频/骨架条目不排除平移缩放、差分、摇动等脚本动画。

## 核心证据

H×3 的 system/csv.lua 有 init、csv.bg/bgtime/ev/fg/fgbase/fgpos/voice/extra_event 等。安全声明式解析器去掉尾部函数定义后能读数据区；10 个原生场景表全部解析成功。59 个回想均能通过 scenario/label.lua 对上目标脚本和标签。原生 image.lua 明确从 EV 的 /ev/ 路径映射 /mv/、检查同名 .ogv，加入 video 层、循环并服从 hanime 开关。因此动态 CG 接入必须跟随 EV 差分替换/清理，不能只处理 `[movie]`（后者也可能是 ED）。

ナデレボ！system/adv/csv.lub 是 Lua 5.1 字节码，编号分卷 .001 有更新版本。已静态解出其结构及字面量表：24053 条顶层指令、3075 个常量、49 个子函数。顶层只有数据装表/常量/全局读写/函数引用与返回，没有调用指令。回想、背景、CG、立绘、语音等数据表可静态提取；子函数只保留引用，不执行。23 个回想及角色分组已恢复。system/adv/fg.lua、grph.lua、sound.lua 等源码提供实际显示和语音规则，不需要 Windows 运行游戏。

ナデレボ！当前 PFS 运行时代码硬编码 UTF-8 文件名，会读坏 CP932 路径；必须以游戏配置限定编码或提供无损、经过验证的回退。不要为了这一作改变所有旧 PFS 游戏的默认处理。

## 接入建议

1. 复用现有 PFS 索引/媒体缓存/播放器，加入配置控制的 iMel 剧本兼容层，分别处理 native-lua 和 native-text。不能简单把文件改后缀为 ast，也不能直接打开二代 sequential-table-v1。
2. 复用安全 Lua 数据解析器；补顶层带索引赋值及场景块转换；TXT 用共用标签词法层，执行语义按实际系统宏；Lua 5.1 配置只静态读表。
3. 同步原生 bg/ev/fg/voice 映射、服装/表情叠层和坐标、标签/分支、BGM/SE/BGV。H×3 动态 EV 与差分图层一并替换清理。
4. 用原生 extra_event 建“特殊场景 → 角色 → 场景”，复用原生缩略图映射；中途开始复用标签支持。
5. 用 layout 路径规则按 G 开启方言和编码，旧游戏默认行为保持原样。若最终仍使用 artemis::ast，不新增重复的下拉适配器。
6. 实现后必须另补真实 BG/立绘/表情/动态 EV/语音正文并做浏览器显示测试。当前证据足够开始写解析层，尚不足以声称画面渲染已经正确。

无需新增运行时或联网下载依赖。当前只完成采集和分析，没有修改生产适配器、没有触发镜像构建。

## 采集和本地证据

- 采集分支 vibe-test-20261008，3.86 / 3.87，最后提交 45f80ce。
- 首轮 gal-collect-20261205-053743-aa2a3042；补采 gal-collect-20261205-054118-e961380e。
- 本地 `.cache/gal-jitaku-next-20261205/` 下 probe、detail、decoded-final、h3-static-audit.json、h3-reference-audit.json、naderebo-luac-structure.json、naderebo-static-tables.json、naderebo-reference-audit.json。
- g01 = ナデレボ！；g02 = H×3。补采 original-text 共 59 / 43 项（含系统文件），清单 omitted 均为空。
- 所有 original-text 都核对采集清单 SHA256，pf6 直接读原始字节。源目录只读，未执行 EXE/Lua/字节码，未批量收媒体。
- gal-collect-jitaku-next-selftest.py 及上一轮 gal-collect-jitaku-two-selftest.py 均通过；精确目录、相似标题排除、软链去重、内容校验、源文件未改变。
