# KKC6 / WBC2 / straysheep1 原生接入

实现位于 `feat/gal-download`，gal-layout 2.91.0。刷新 JSON 下拉已增加三个通用家族；选择对应家族，修改 rootDir / game.id / title，导入时执行 gal-layout。需要同时更新镜像和统一包里的 tag 脚本。

| 游戏 | adapters | game.id 示例 | 原始输入 |
|---|---|---|---|
| KKC6 | `wadv::table` | `wadv::kkc6` | Unity 原生 WAdvSystem 表、Addressables、Spine 预制体 |
| WBC2 | `systemc::act` | `systemc::wbc2` | SystemC FPK，内含保留的 ACT 作者源码 |
| straysheep1 | `exhibit::rld` | `exhibit::straysheep1` | ExHIBIT RLD v3、GYU、GRP、EXE 密钥位图、INI |

```json
{
  "rootDir": "/data/library/gal/KKC6",
  "adapters": ["wadv::table"],
  "defaultMetadataActions": ["gal-layout"],
  "dryRun": false,
  "config": {"game": {"id": "wadv::kkc6", "title": "自定义标题"}}
}
```

其他两作替换路径、adapter 与 id 即可。标题保留用户配置。没有扩大既有 krkr、Artemis、Neko、YU-RIS、BISHOP 等家族的匹配范围。

## 实际数据与列表

- KKC6：130 张源表中，仅原生入口和后续跳转可达的 43 张剧情表入库；另生成 8 个原生触摸入口。列表 18 个特殊场景、25 个剧情入口、8 个互动入口。Spine 4.2.27，原生 Canvas 为 1600×900；从预制体读取位置、缩放、动画和贴图。触摸次数、部位互斥重置、回复语音及阈值跳转取原表，不靠猜测生成。
- WBC2：418 段作者场景源码，完整静态检查为 17,670 条文本 / 9,466 条语音引用；原索引资源引用均能解析。目录显示 203 个普通剧情入口，31 个原生回想按 12 个角色组分类；菜单和短跳转入口不冒充完整剧情。补丁 FPK 覆盖同名源脚本和资源。CV 分卷根据真实文件存在情况解析。
- straysheep1：65 个 RLD 均完成解密及类型记录边界校验（含空 exit）；45 个普通剧情入口、6 个原生回想。315 个角色姿态定义对应 63 种姿态×5 种尺寸。所有当前角色定义均为身体＋表情，无附加头发/其他部件计数。GRP 索引 3,179 条声音资源，实际消息是否配音由消息指令内的 ID 决定。

## 原始媒体验证

本地采集只读，保存原文件大小、精确区间及 SHA256。测试使用原始完整元数据及精确采到的媒体区间；没有把稀疏文件未采到的零区间当成正常媒体。游戏 EXE/DLL 仅静态读取，没有执行。

- 三作均验证：导入配置 → generateTags/layout → 容器展开 → context → catalog → scene → virtualEntry 读取真实 PNG；用户 title 保留；配置无警告。
- KKC6 `m000_00` 第 12 个渲染状态：真实背景、角色 Spine、语音；`m000_01_h` 第 38 个状态：真实场景 Spine。浏览器间隔取帧，像素变化，非静态截图；无 Spine 加载错误。`m002_00` 源行 43 触摸使用原生 `ser_0618` 回复。
- WBC2 `A0100_110` 首个状态：原生 BG64126 和 CV13/0001 音频，通过完整文本播放器加载/播放。原生纯白/纯黑转场使用颜色，避免要求解包一张同色图片。
- straysheep1 `1_01_10_000d` 状态 88：原生 CG0313＋GRP 语音1722实际播放；`1_01_00_003` 状态138：实际角色4姿态2身体＋表情条裁切，目视确认拼接和透明色键。视频 CG `res/g/ev/02/0297.wmv` 使用原镜像已有 ffmpeg 转为浏览器 MP4，单独验证。

验证产物在忽略的 `.cache/gal-dec02-three/`，不提交游戏内容。

## 明确边界

这是可实际显示、播放的首版，不能视为三个引擎所有原生功能完整还原：

- WAdvSystem：不导入原生存档/已读路线。`extraJump2` 依赖原生完成标记与回想模式，当前保留源行诊断，不按未设置变量擅自跳转。主要背景、Spine、声音、选项、普通跳转、触摸已接入；未还原效果会记录诊断。
- SystemC：必须有保留的 ACT 作者源码；只有编译 SPT 的同类作品暂不支持。SPT 做边界校验，不能因此宣称有通用 SPT 虚拟机。部分 EF 效果及独立文本框头像尚未还原，按源行诊断；普通立绘是完整 KG 图。00/01 FPK 内视频按 ASF 识别，原始整片未采集，不宣称已逐个验证。
- ExHIBIT：RLD v3 与当前原生密钥方案；复杂寄存器/存档条件及部分演出尚未还原。DLT 动画转场指令 115 尚未实现（保留偏移/操作码诊断）；WMV 视频 CG 与 DLT 是不同格式。未承诺整段路线所有原生分支完全等价。出现诊断时可定位具体脚本和偏移继续补齐，不能将可解密等同完整播放。
- 不引入运行时 Python、UnityPy、解码器下载或新 npm 依赖。图像/归档解码为 Node；视频复用已有 ffmpeg。原始目录只读；仅派生脚本和媒体缓存写入受管理目录，旧派生脚本移入 cache/script-backups。

## 可重跑检查

- `node scripts/dev/gal-classic-native-selftest.mjs`
- `node scripts/dev/gal-wadv-selftest.mjs`
- `node scripts/dev/gal-layout-rules-selftest.mjs`
- `node scripts/dev/gal-native-vn-selftest.mjs`
- `node scripts/dev/gal-native-display-regression-selftest.mjs`
- `scripts/dev/fe-gal-import-presets-selftest.mjs`（Playwright）
- `scripts/dev/fe-gal-native-vn-selftest.mjs`（原媒体 fixtures；未设置时明确 SKIP）
