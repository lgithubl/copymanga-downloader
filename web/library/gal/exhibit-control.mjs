// ExHIBIT's native FindLabel accepts opcode5 message labels as well as opcode47 subroutine labels.
export const exhibitParams = (r) => (r.ints.length ? r.ints : r.strings[0]?.split(',') || [])
export function exhibitLabels(records) {
  const targets = new Map(),
    at = new Map()
  let current = 0
  for (const [i, r] of records.entries()) {
    let id
    if (r.op === 5) {
      const explicit = Number(exhibitParams(r)[0])
      current++
      if (Number.isInteger(explicit) && explicit !== -1) current = explicit
      id = current
    } else if (r.op === 47) id = r.ints[0]
    if (Number.isInteger(id)) {
      at.set(i, id)
      if (!targets.has(id)) targets.set(id, i)
    }
  }
  return { targets, at }
}
export function exhibitCondition(expr, variables) {
  if (!expr || expr === '*') return true
  const m = /^([RSL]\d+)(＝|==|=|≠|!=|≧|≦|>=|<=|＞|＜|>|<)(-?\d+)$/.exec(expr)
  if (!m || !variables.has(m[1])) return undefined
  const a = variables.get(m[1]),
    b = Number(m[3])
  switch (m[2]) {
    case '＝':
    case '==':
    case '=':
      return a === b
    case '≠':
    case '!=':
      return a !== b
    case '≧':
    case '>=':
      return a >= b
    case '≦':
    case '<=':
      return a <= b
    case '＞':
    case '>':
      return a > b
    case '＜':
    case '<':
      return a < b
  }
}
// Replay state is evidenced by original menu assignments, matching exit guards
// and original exit-menu resets. No game-specific register number or save mutation.
export function exhibitReplayState(scripts, gallery) {
  const docs = scripts.map((s) => s.data || s),
    menu = docs.find((d) => d.id.toLowerCase() === 'replay'),
    exit = docs.find((d) => d.id.toLowerCase() === 'exitreplay'),
    ids = new Set(gallery.map((g) => g.scene.toLowerCase()))
  if (!menu || !exit) return {}
  const assignments = (d) => {
      const out = new Map()
      for (const r of d.records) {
        if (![6, 8].includes(r.op)) continue
        const p = exhibitParams(r)
        if (
          Number(p[0]) !== 0 ||
          Number(p[2]) !== 0 ||
          !/^\d+$/.test(String(p[1])) ||
          !/^-?\d+$/.test(String(p[3])) ||
          (p[4] && p[4] !== '*')
        )
          continue
        const key = 'R' + p[1]
        if (!out.has(key)) out.set(key, new Set())
        out.get(key).add(Number(p[3]))
      }
      return out
    },
    start = assignments(menu),
    end = assignments(exit),
    state = {}
  for (const d of docs.filter((d) => ids.has(d.id.toLowerCase())))
    for (const r of d.records) {
      if (r.op !== 17) continue
      const p = r.strings[0]?.split(',') || [],
        m = /^(R\d+)(?:＝|==|=)(-?\d+)$/.exec(p[1] || '')
      if (p[0]?.toLowerCase() !== 'exitreplay' || !m) continue
      const value = Number(m[2]),
        values = start.get(m[1]),
        reset = end.get(m[1])
      if (values?.size === 1 && values.has(value) && reset?.size === 1 && !reset.has(value)) state[m[1]] = value
    }
  return state
}
