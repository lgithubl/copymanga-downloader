# 通用特殊场景匹配检查与补齐（2026-12-09）

检查注册的 61 个适配器：47 个带 catalog，原先仅 4 个声明 catalogViews，其余 43 个在自建列表中缺少通用匹配入口；普通目录是否有入口还取决于 config.views。ExHIBIT 的原生回想列表来自 gallery，并不等于通用匹配视图。

## 行为

- catalog 注册时统一提供匹配能力，后续新增适配器自动继承。目录、原生 catalog、自动或手写 config.nodes 节点图共用现有 name/path/marker 匹配引擎。
- 没有根级预设规则时，在「更多」提供「特殊场景（匹配）」规则。初始为空、关闭：不显示额外目录，不做匹配或递归扫描，不猜测特殊场景文件名。
- 填写非空正则并应用后启用并进入匹配目录；留空应用或恢复默认后关闭，回到本套文本根。原生回想、角色分类、封面、场景内容保持不变。
- 浏览器规则沿用原本按 itemId 保存的本地存储和请求级 vr 参数；不写服务端元数据、不影响其他游戏。已有明确配置的预设规则沿用原语义（包括旧规则的空值表示全部），不注入第二份默认规则。
- 新增视图只引用原有场景路径，不替换首次登记的场景父级或进度键。file::scene 路径支持精确匹配场景后缀，同时保持原文件名规则有效。
- 兼容只包含根级脚本的原生 catalog 使用 dirs:['*'] 的旧预设，普通磁盘目录的预设语义不变。
- 普通目录原有递归目录上限、内容匹配上限等仍沿用；catalog 匹配范围是它登记的场景叶子，不额外把非场景文件当剧情。

## 补齐的 catalog 适配器

- sas5::sec5
- nekopack::text
- nekosdk::advscript2
- yuris::ystb
- bishop::bsx
- resister::unity
- kaiju::unity
- unityspine::gallery
- catpaw::script
- orcx::script
- rexex::event
- djibril-json
- celltalk::native
- naninovel::script
- utage::native
- rpgmaker-unite
- pac::script
- edo::lua
- noncolor::script
- kag::ks
- musica::sc
- catsystem2::cst
- catsystem::cstx
- exhibit::rld
- systemc::act
- wadv::table
- sakana::ks
- rpgmaker-json
- tenkeiprdx-json
- misttrain-json
- tyrano-ks
- girlscreation-tag
- grenze-xml
- utage-book
- krkr::scn
- artemis::ast
- bgi::bs
- otogi-json
- ciel::txt
- softpal::src
- qlie::scene
- fvp::hcb
- ast::adv

## 验证

- gal-common-catalog-views-selftest.mjs：修复前首先失败于 43 个缺少能力的适配器；修复后 47 个全部通过登记检查，并验证未来新增适配器自动接入。实际 ExHIBIT prepare/catalog/parse + browse 测试覆盖默认关闭、名称/路径/跳转点、清空关闭、恢复默认、请求隔离、原生回想保留、预设兼容、file::scene、节点图、普通目录根级脚本归集和进度父级不变。
- fe-gal-common-catalog-views-selftest.mjs：实际 Web 服务与浏览器，导入两份小型 ExHIBIT fixture，验证填写规则开启、刷新保留、另一个游戏默认关闭、清空及恢复默认关闭；未修改服务端配置。进入页面正常产生的 history/progress 请求独立于规则设置。
- fe-gal-viewrules-selftest.mjs：原 AdvHD 目录匹配 11/11 通过；更新旧测试里已过时的默认字符串断言为当前 layout 的 _[hH][0-9]*$，未修改产品预设。
- 普通 BGI 58/58，ExHIBIT 回想 / 配对 WAdv 与编码回归通过；sprite 真实角色列表及缩略图资源请求正常。
- 导入下拉 70 个模板覆盖 61 个适配器通过；layout 默认参数漂移守卫 8/8 通过。

镜像代码修复，不增加运行时依赖，不需要采集新素材或重跑 layout。构建结果由原有 Action 更新统一 Release。
