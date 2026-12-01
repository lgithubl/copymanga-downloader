# YU-RIS：RP_007 清层与 amanee 开场运动

## 原始证据与根因

`futagonokoihaminukenai / RP_007` 的第 166 句创建 `char1`（han_m_sei_02_h / a0），缩放 150%。第 168 句调用 `MAC.BG(bg05a_s)` 后创建 `char3`（man_s_sei_01_m / k1）。旧快捷映射只删除背景/CG，故 char1 身体和表情一起残留。原包 Scripts.ypf 中的 MAC.BG / MAC.EV 分别在原生函数 PC 2216 / 2307 调用 DELALL，仅保留 BG；上一次修复的“保留其他角色”假设不符合此宏。

第 175 句还调用 `STEXEC(char3, "")`，这是人物退场，不应把空路径当成无操作。旧实现留着 char3。第 189 句前后先换黑背景再调用 `MAC.EV(ev08a_1na_2na, 300, ...)`，第 190 句的新 CG 本身是正确的；错误是旧 char3 仍叠在它前面。

`amanee / 06_002h` 原始 PC 5—10 准备 CG2，X 172→-136、Y -84→68、Z 150→160，均 3000ms；PC12 FIN 等待 5000ms，随后 PC17 换正常 CG，然后才出现第一句。此前只取变换终点，又把 SP.Z 当绘制优先级，开场镜头运动缺失。

官方依据：
- https://yu-ris.net/manual/eris/html/sprite/03a.html ：相机距离 Z=0/100/200/300 对应显示比例 400%/200%/100%/50%。本轮使用 `4 * 2^(-depth/100)`。
- https://yu-ris.net/manual/eris/html/sp/sp_xyz.html ：XYZ、毫秒时长与快慢变化模式；位置以图层中心为基准。
- 原生 es.SP.XYZCALC 调用 MATH3D，并把返回的坐标/尺寸传到 CGACT_SIZE，进一步确认此处 SP.Z 不能直接写 CG 的排序值。

## 修复范围

- MAC.BG / MAC.EV 换场清理旧人物及其身体/表情子层；新场景随后显式创建的人物不受影响。直接 DEL BG 与主背景保持同一生命周期。
- 空图片 STEXEC 执行退场。
- 属性事务保留起点、终点、各通道时长；提交目标后，移动、深度、BX/BY、透明度共用有限时间轴。深度参与尺寸/位置投影，不改变排序。表情替换保留同一运动 key。
- 深度运动支持暂停、恢复、静态定位及动画倍速；旧 Neko 变换路径保持原行为。
- 原脚本声明的 SP.WA 等待接入有限运动；独立开场 FIN 仍使用原有淡入机制。不新增模糊或其他原作未声明的视觉效果。
- 简单原生转发宏的 FLT 参数使用独立的 64:54 数组（INT 为64:53，STR为36:55）。

限制：加速曲线按官方描述的快慢方向近似，未声称与私有 MATH3D 数值逐帧相同；未模拟所有相机、旋转或无限重复指令。起始值依赖未执行的原生全局宏时，以当前图层位置衔接并记录 motion-start-from-current 诊断，不拿初始全局变量中的无关值作运动起点。本轮只验证下述真实样本，不宣称所有场景已完整复刻。

## 验证

- 先用便携回归复现 MAC 换场残留与缺少 timed motion，再修复。覆盖身体子层清理、空 STEXEC、DEL BG、RP007 放大立绘→新人物→新 CG。
- 采集3.22只读补7份原始图片精确范围，大小/偏移/SHA-256 校验；未删除或写入 NAS 源目录。第166/168/190句真实资源通过生产 virtualEntry 在完整播放器显示；第168句只有char3身体+表情，第190句没有旧立绘。
- 完整 import→layout→特殊场景RP_007→player 共341步通过。
- amanee 原始第一步通过完整播放器播放，台词前CG像素随时间改变；不是只测人工合成终态。正常CG恢复后，临时CG2被清理。
- 确定时钟的真实canvas测得深度200→300对应90→约64→45像素宽度，暂停冻结、恢复、有限RAF结束通过；倍速不修改缓存场景。
- 原图旧场景10个状态回归通过；native-vn、旧身体/表情、Neko变换及layout默认值守卫通过。

本地证据：`.cache/gal-five-20261129/round14`、`rp007-fixed-browser`、`rp007-provider-verification.json`、`amanee-opening-browser`、`yuris-lifecycle-regression-browser`。游戏数据不提交。
