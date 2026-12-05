// Exact-ID compatibility bridge, not an alternative AST family detector.
// Read declarative tables only. The original game's Lua is never executed.
import { LuaTable, parseLua } from './artemis-lua.mjs'

const table = (list = [], entries = []) => Object.assign(new LuaTable(), { list, map: new Map(entries) })
const command = (name, entries = []) => table([name], entries)
const keyOf = (block, count = 1) => `r${block}_${count}`
export function reaani2Condition(expression) {
  return String(expression).split('&&').map(part => {
    const m = /^\s*([fg]\.[A-Za-z0-9_]+)\s*(==|!=|>=|<=|>|<)\s*(-?\d+)\s*$/.exec(part)
    if (!m) throw Error(`Reaani2 条件尚未支持: ${expression}`)
    return { var: m[1], op: m[2], value: Number(m[3]) }
  })
}
export function reaani2Assignment(expression) {
  const m = /^\s*([fg]\.[A-Za-z0-9_]+)\s*=\s*(?:(-?\d+)|([fg]\.[A-Za-z0-9_]+)\s*([+-])\s*(\d+))\s*$/.exec(String(expression))
  if (!m || (m[3] && m[3] !== m[1])) throw Error(`Reaani2 赋值尚未支持: ${expression}`)
  return { op: 'set', var: m[1], value: Number(m[2] ?? m[5]), calc: m[4] === '+' ? 'add' : m[4] === '-' ? 'sub' : 'set' }
}
export function reaani2Catalog(files, texts) {
  const config = Object.entries(texts || {}).find(([name]) => /(?:^|\/)system\/table\/list_windows\.tbl$/i.test(name))
  if (!config) return null
  const section = /\bextra_scene\s*=\s*(\{[\s\S]*?\r?\n\})/.exec(config[1])
  if (!section) throw Error('Reaani2 原生回想表 extra_scene 缺失或被截断')
  const entries = parseLua('scenes=' + section[1], { longStrings: true }).get('scenes')
  const scripts = files.filter(name => /\.ast$/i.test(name))
  const byName = new Map(scripts.map(name => [name.replace(/\\/g, '/').split('/').at(-1).replace(/\.ast$/i, ''), name]))
  const children = []
  for (const [id, row] of entries.map) {
    const [, , name, label, thumb] = row.list
    if (typeof name !== 'string' || typeof label !== 'string') throw Error(`Reaani2 回想表条目无效: ${id}`)
    const script = byName.get(name)
    if (!script) throw Error(`Reaani2 回想剧本缺失: ${id} → ${name}`)
    children.push({ id, title: name, script: script + '::' + label, ...(thumb ? { thumb: `image/thumb/${thumb}.png` } : {}) })
  }
  return { children: [
    { id: 'special', title: '特殊场景', children },
    { id: 'story', title: '剧情', children: scripts.filter(name => !/\/(?:brandlogo|gamestart|pack)\.ast$/i.test(name)).map(script => ({ id: script, title: script.split('/').at(-1).replace(/\.ast$/i, ''), script })) },
  ] }
}
const dump = value => {
  if (value instanceof LuaTable) return '{' + [...value.list.map(dump), ...[...value.map].map(([key, item]) => `[${dump(key)}]=${dump(item)}`)].join(',') + '}'
  if (value === null) return 'nil'
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value)
  throw Error('Reaani2 AST 包含不可执行的数据表达式')
}

export function convertReaani2Ast(buffer, { name = '' } = {}) {
  const source = buffer.toString('utf8').replace(/^\uFEFF/, '')
  const root = parseLua(source, { longStrings: true }), ast = root.get('ast')
  if (!(ast instanceof LuaTable) || !(ast.get('text') instanceof LuaTable) || !(ast.get('label') instanceof LuaTable)) throw Error('Reaani2 缺少 ast/text/label 表')
  if (ast.map.size !== 2 || ast.list.some(block => !(block instanceof LuaTable))) throw Error('Reaani2 顺序块结构不匹配')
  const labels = ast.get('label'), text = ast.get('text'), output = table(), targetLabels = table()
  const starts = new Map(ast.list.map((block, index) => [index + 1, new Set([1])]))
  for (const [label, value] of labels.map) {
    const b = value?.get?.('block'), c = value?.get?.('label') ?? 1
    if (!Number.isInteger(b) || !Number.isInteger(c) || !starts.has(b) || c < 1 || c > ast.list[b - 1].list.length) throw Error(`Reaani2 标签越界: ${label}`)
    starts.get(b).add(c)
    targetLabels.map.set(label, table([], [['block', keyOf(b, c)]]))
  }
  if (!targetLabels.get('top') && ast.list.length) targetLabels.map.set('top', table([], [['block', keyOf(1)]]))
  const nodes = []
  for (const [index, block] of ast.list.entries()) {
    const b = index + 1
    // A jump terminates a segment. Labels can enter the middle of a block.
    block.list.forEach((item, i) => { if (item?.list?.[0] === 'excall' && i + 1 < block.list.length) starts.get(b).add(i + 2) })
    const offsets = [...starts.get(b)].sort((a, b) => a - b)
    offsets.forEach((start, n) => {
      const stop = offsets[n + 1] ?? block.list.length + 1
      const items = block.list.slice(start - 1, stop - 1)
      const value = table([], [['sourceBlock', b], ['sourceLine', block.get('line') ?? 0]])
      const row = text.get(b)
      if (row instanceof LuaTable) {
        const ja = row.get('ja'), who = row.get('name')?.get?.('name') ?? ''
        if (ja instanceof LuaTable && items.some(item => item?.list?.[0] === 'text')) value.map.set('text', table([], [
          ['ja', table(ja.list.map(line => table([...line.list], [...line.map, ['name', table(who ? [who] : [])]])))],
          ['vo', row.get('vo') ?? table()],
        ]))
        if (row.get('select')) value.map.set('select', row.get('select'))
      }
      let jump = null, selected = false
      for (const item of items) {
        const kind = item?.list?.[0]
        if (kind === 'select') {
          const file = item.get('file'), label = item.get('label')
          if (typeof file === 'string' || typeof label === 'string') {
            const target = (file || name) + (label ? `::${label}` : '')
            value.list.push(command('select', [['file', target], ['reaaniExp', item.get('exp') ?? '']])); selected = true
          } else if (item.get('mode') !== 'sys') value.list.push(command('reaani2:select-unsupported'))
        } else if (kind === 'excall' && !item.get('cond') && !item.get('call')) {
          const file = item.get('file'), label = item.get('label')
          if (!file && label) {
            jump = targetLabels.get(label)?.get('block')
            if (!jump) throw Error(`Reaani2 跳转标签不存在: ${label}`)
          } else if (file) { value.list.push(command('excall', [['file', file + (label ? `::${label}` : '')]])); jump = '' }
        } else if (kind === 'excall' && item.get('cond') && !item.get('call')) {
          reaani2Condition(item.get('cond'))
          value.list.push(command('reaani2:goto', [['file', (item.get('file') || name) + (item.get('label') ? `::${item.get('label')}` : '')], ['condition', item.get('cond')]]))
        } else if (kind === 'excall') value.list.push(command('reaani2:conditional-call', [['file', item.get('file') ?? ''], ['label', item.get('label') ?? '']]))
        else value.list.push(item)
      }
      // The native selection instruction opens the choice itself, without text.
      if (selected) value.list.push(command('text'))
      nodes.push({ key: keyOf(b, start), value, jump, selected })
    })
  }
  for (const [i, node] of nodes.entries()) {
    const next = node.jump ?? (node.selected ? '' : nodes[i + 1]?.key)
    if (next) node.value.map.set('linknext', next)
    output.map.set(node.key, node.value)
  }
  output.map.set('label', targetLabels)
  return `astver = 2.0\nreaani2ver = 1\nastname = ${JSON.stringify(name)}\nast = ${dump(output)}\n`
}
