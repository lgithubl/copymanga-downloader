// 元数据脚本配置的分层覆盖。脚本配置原来只有一份全局的（manifest 默认值 + 配置页里改的 JSON），
// 同一个脚本跑在不同类型的条目上只能用同一套参数。现在配置里可以再写两层覆盖：
//
//   {
//     ...全局配置,
//     "byType":    { "<条目类型>":   { ...覆盖 } },    // archive / media / gal / epub
//     "byProfile": { "<导入方案>":   { ...覆盖 } },    // 条目的 sourceProfile：archive-gallery / lrr-init / text-media / rj-media / gal-import ...
//   }
//
// 生效顺序（越往后越具体、覆盖前面的）：manifest 默认值 → 用户全局配置 → byType[类型] → byProfile[导入方案]。
// 各层都是深合并：嵌套对象（比如 namespaces）只写想改的字段就行；数组和其它值整个替换。
//
// 服务端自己读的键（和 scriptTimeoutMs 一样以 script 开头，保留给服务端，脚本不要拿来当自己的选项名）：
//   "scriptEnabled": false —— 对这一类条目不运行这个脚本（服务端直接跳过，已有的标签原样保留）；不会传给脚本。
//   不叫 "enabled"：anidb-udp-v1 已经有一个叫 enabled 的选项（意思是「运行但什么都不做」），会撞名。
//   "scriptTagMap": {...}  —— 脚本产出的标签写入前先改名 / 换值 / 丢弃（见 applyTagMap），用来把不同脚本的标签统一
//   （比如 rj-dlsite 的「DL社团: 枕」和 vndb 的「社团: 枕」）。不配置就不改。

import { createHash } from 'node:crypto'

export const LAYER_KEYS = ['byType', 'byProfile']
// 只给服务端用、不传给脚本的键
export const SERVER_ONLY_KEYS = ['scriptEnabled', 'scriptTagMap']

export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function deepMerge(base, override) {
  if (!isPlainObject(base)) base = {}
  if (!isPlainObject(override)) return { ...base }
  const out = { ...base }
  for (const [key, value] of Object.entries(override)) {
    out[key] = isPlainObject(value) && isPlainObject(out[key]) ? deepMerge(out[key], value) : value
  }
  return out
}

function stripServerKeys(options) {
  return Object.fromEntries(Object.entries(options).filter(([key]) => !SERVER_ONLY_KEYS.includes(key) && !LAYER_KEYS.includes(key)))
}

// 返回 { options, enabled, layers }：options 是交给脚本的最终配置（不含 byType / byProfile / scriptEnabled），
// layers 记下实际套用了哪几层，方便配置页展示「这个值是从哪来的」。
export function resolveScriptOptions({ defaultOptions = {}, userOptions = {}, type = '', profile = '' } = {}) {
  const merged = deepMerge(defaultOptions, userOptions)
  const byType = isPlainObject(merged.byType) ? merged.byType : {}
  const byProfile = isPlainObject(merged.byProfile) ? merged.byProfile : {}
  let effective = Object.fromEntries(Object.entries(merged).filter(([key]) => !LAYER_KEYS.includes(key)))
  const layers = []
  if (type && isPlainObject(byType[type])) {
    effective = deepMerge(effective, byType[type])
    layers.push(`byType.${type}`)
  }
  if (profile && isPlainObject(byProfile[profile])) {
    effective = deepMerge(effective, byProfile[profile])
    layers.push(`byProfile.${profile}`)
  }
  const tagMap = isPlainObject(effective.scriptTagMap) ? effective.scriptTagMap : null
  return { options: stripServerKeys(effective), enabled: effective.scriptEnabled !== false, tagMap, layers }
}

// —— 标签映射（scriptTagMap）——
// {
//   "drop":   ["DL站点"],                          这些前缀的标签整个丢掉
//   "values": { "DL标签": { "学園もの": "校园" } },  按原前缀换值（值不在表里保留原值；换成 "" = 丢掉）
//   "prefix": { "DL社团": "社团", "DL标签": "" },   前缀改名（"" = 去掉前缀只留值）
//   "rules":  [{ "match": "^DL年龄: 全年齢$", "replace": "年龄: 全年龄", "flags": "" }]  正则替换整个标签（结果为空 = 丢掉）
// }
// 按 drop → values → prefix → rules 的顺序处理。前缀、值的比较不分大小写（标签本身也不分大小写）
function splitTag(tag) {
  const match = /^([^:：]+?)\s*[:：]\s*(.*)$/.exec(String(tag || '').trim())
  return match ? { prefix: match[1].trim(), value: match[2].trim() } : { prefix: '', value: String(tag || '').trim() }
}
const lowerKeyMap = (object) => new Map(Object.entries(isPlainObject(object) ? object : {}).map(([key, value]) => [key.trim().toLowerCase(), value]))

export function compileTagMap(map) {
  if (!isPlainObject(map)) return null
  const errors = []
  const rules = []
  for (const rule of Array.isArray(map.rules) ? map.rules : []) {
    try {
      // g = 一个标签里的所有匹配都换（不写只换第一处）；y 这种对整串替换没意义的标志丢掉
      rules.push({ re: new RegExp(String(rule?.match ?? ''), [...new Set(String(rule?.flags ?? '').replace(/[^gimsu]/g, ''))].join('')), replace: String(rule?.replace ?? '') })
    } catch (error) {
      errors.push(`scriptTagMap.rules 里的正则无效，忽略：${rule?.match}（${error.message}）`)
    }
  }
  const values = new Map([...lowerKeyMap(map.values)].map(([prefix, table]) => [prefix, lowerKeyMap(table)]))
  return {
    drop: new Set((Array.isArray(map.drop) ? map.drop : []).map((prefix) => String(prefix).trim().toLowerCase())),
    values,
    prefix: lowerKeyMap(map.prefix),
    rules,
    errors,
  }
}

// 返回映射后的标签（丢掉的不返回）；一个标签只映射成一个
export function mapTag(tag, compiled) {
  if (!compiled) return String(tag)
  let { prefix, value } = splitTag(tag)
  const key = prefix.toLowerCase()
  if (prefix && compiled.drop.has(key)) return ''
  const table = prefix ? compiled.values.get(key) : null
  if (table?.has(value.toLowerCase())) value = String(table.get(value.toLowerCase()) ?? '')
  if (prefix && !value) return ''
  let out = prefix ? `${prefix}: ${value}` : value
  if (prefix && compiled.prefix.has(key)) {
    const renamed = String(compiled.prefix.get(key) ?? '').trim()
    out = renamed ? `${renamed}: ${value}` : value
  }
  for (const rule of compiled.rules) out = out.replace(rule.re, rule.replace)
  return out.trim()
}

export function mapTags(tags, compiled) {
  if (!compiled) return tags
  const seen = new Set()
  const out = []
  for (const tag of tags || []) {
    const mapped = mapTag(tag, compiled)
    if (!mapped || seen.has(mapped.toLowerCase())) continue
    seen.add(mapped.toLowerCase())
    out.push(mapped)
  }
  return out
}

// 互斥标签组跟着改名：丢掉的、去掉前缀的组不再是组；改名的换成新名字
export function mapTagGroups(groups, compiled) {
  if (!compiled) return [...(groups || [])]
  const out = []
  for (const group of groups || []) {
    const key = String(group).trim().toLowerCase()
    if (compiled.drop.has(key)) continue
    if (compiled.prefix.has(key)) {
      const renamed = String(compiled.prefix.get(key) ?? '').trim()
      if (renamed) out.push(renamed)
      continue
    }
    out.push(String(group))
  }
  return out
}

// 一个脚本配置里出现过的所有 scriptTagMap（全局 / 各 byType / 各 byProfile）：手动改标签时，
// 服务端要按改名后的名字认「这是哪个互斥组」
export function allTagMaps(defaultOptions = {}, userOptions = {}) {
  const merged = deepMerge(defaultOptions, userOptions)
  const maps = []
  if (isPlainObject(merged.scriptTagMap)) maps.push(merged.scriptTagMap)
  for (const layer of LAYER_KEYS) {
    for (const entry of Object.values(isPlainObject(merged[layer]) ? merged[layer] : {})) {
      if (isPlainObject(entry?.scriptTagMap)) maps.push(deepMerge(merged.scriptTagMap || {}, entry.scriptTagMap))
    }
  }
  return maps
}

// 生效配置的指纹：记进脚本的运行记录。配置改了（哪怕脚本版本没变），「同版本已生成，跳过」就不再成立。
export function optionsFingerprint(options) {
  const stable = (value) => {
    if (Array.isArray(value)) return value.map(stable)
    if (isPlainObject(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]))
    return value
  }
  return createHash('sha1').update(JSON.stringify(stable(options || {}))).digest('hex').slice(0, 16)
}

// manifest 里声明的 libraryTypes：空 = 不限类型
export function scriptAppliesToType(script, type) {
  const types = Array.isArray(script?.libraryTypes) ? script.libraryTypes : []
  return !types.length || types.includes(type)
}
