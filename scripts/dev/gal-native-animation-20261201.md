# 原生动画补充（2026-12-01）

状态：代码及可移植/浏览器测试已完成；mkmp 两段原动画的头和各前三帧已采回，前三帧真实浏览器显示、像素变化、暂停/恢复和清除验证通过。没有采完整 60/61 帧的原文件，不把前三帧验收称作完整原生剧情播放验证。

## mkmp / BISHOP

- BSS-Composition 不再只暴露第一帧：按每帧 BSS-Graphics 头索引独立范围，分别转换为 PNG。首次静态显示也只读第一帧，不把整个约 80MB 动画读入内存后取首帧。
- 从原包 define.bsa 读取原生 `<layer fps begin end continue count>` 与 `<frame no layer>` 定义。18 份真实动画 XML 已全部通过时间轴解析；BSX 中 28 处 `0x3f` 调用都与之前装载的动画图对应，未按游戏 ID 硬编码。
- 原定义中 `g20220_anim_sc` 为 60 帧/50FPS，`g104b21_anim_sc` 为 61 帧/50FPS。读取原生帧坐标，支持循环、有限循环、暂停/继续；换图/删除图层后不保留旧动画。
- 已追到原生回想 `Makoto_rp01` 的第 256 个文本步骤（零基 step=255）有 g20220 动画调用；源函数 Makoto_ev04_01。Miyuki_ev08_03 也有 g104b21 调用。
- 可移植测试完整走 BSA → 分帧资源/坐标 JSON → BSX → 播放指令；浏览器验证三张不同帧确实改变像素，暂停冻结、恢复继续、清图移除。
- **真实前三帧已验证**：采集 3.14（ef62317）已回传两段动画的全部帧头及各前三帧。两段都从原 BSX 解析出动画指令，经原 BSA 虚拟资源读取后在浏览器显示；实际帧改变像素，暂停/恢复、删除均通过。SHA256 和范围校验通过，不复制整个 80MB 动画，也不写源目录。完整 60/61 帧的整段播放尚未逐帧验收。

## TODAYS2X / NekoSDK

- 补上实际使用的 CSV 循环位移与缩放，按原节点的循环标志、延迟和时长插值。
- 已用真实 ep_001_001_100 中节点 117 的原始 CSV、原 CG 验证：1.5 → 1.53 → 1.5，周期 0.32 秒。浏览器截图像素随时间改变，暂停/恢复通过。
- anime_cfg.ini 中有很多未找到对应本作资源的旧定义，不能把配置行数当作有效动态 CG 数量。本轮没有虚构缺失帧，也没有把镜头运动说成已证实的逐帧 CG。
- bright / blur 等未确认语义仍报告到具体节点；不擅自把 bright=0 解释成黑屏。

## Artemis 分层 PNG

- PNG pos 注释声明多个纵向单元格时，按单元格间 1 像素间隔裁切、往返播放；默认等待间隔与帧时长可在 adapterOptions 的 nativePortraitAnimation 配置。
- 格式合成用的 PNG 注释 → AST → 分层立绘 → 浏览器可见裁切动画已通过，越界单元格拒绝。
- 现有采到的 bokukano2 立绘样本没有检出多帧条带，因此这证明通用格式支持，不能据此声称本作确有某段未接动态 CG。

双子本轮没有新增已证实的动态 CG 类型，不根据未知演出宏臆造动画。

## 共用播放与测试

- 动画帧可带独立裁切/原点；旧帧没有这些字段时沿用旧渲染行为。
- 有限次数动画播放结束后停止刷新；BISHOP 高频时间轴按原始时间推进，显示器刷新率低时跳过帧而不拖慢整段。
- 切走动画时释放不再使用的帧图缓存，避免每段 CG 的几十张解码图一直留在播放器内存中。
- 图片仍通过现有资源接口/缓存读取，无新增生产依赖，无运行时下载解码器或安装软件。
- 检查：gal-native-animation-selftest、gal-native-vn-selftest、gal-collect-nov29-definitions-selftest、gal-layout-rules-selftest、旧 Artemis、原动作序列/Hakubox 回归；浏览器含原 TODAYS2X 运动、BSS 合成动画、Artemis 裁切动画与旧动画暂停/清理检查。

本地证据在 `.cache/gal-five-20261129/` 的 neko-motion-browser、bss-animation-portable-browser、artemis-strip-browser 与 mkmp-animation-definitions-audit.json；游戏资源不提交 Git。

layout 为 2.90.1；本轮随显示修复运行标准统一 Release 构建。上一版基础支持记录见 [四作接入](gal-native-four-20261201.md)。
