// Shared audio reclassification for server-built scenes and selected-path browser continuations.
const plain = segments => (Array.isArray(segments)?segments:[]).map(s=>s?.text??'').join('').replace(/\s+/g,' ').trim().slice(0,300)
function convert(command, as) {
  if (command.op === as) return command
  const base = command.when ? { when: command.when } : {}
  const src = command.src
  if (as === 'bgse') return { op: 'bgse', src, loop: command.loop === undefined ? true : Boolean(command.loop), ...base }
  if (as === 'bgvoice') return { op: 'bgvoice', slot: command.slot ?? 'classified', src, volume: command.volume ?? 1, ...base }
  return { op: as, src, ...base }
}

// 原地改 steps；返回改了几条（改类型 + 删除；命中但类型没变的不算）
export function applyCompiledClassify(steps, rules) {
  const compiledRules = rules.map(r=>r.re instanceof RegExp?r:{...r,re:new RegExp(r.match,r.flags)})
  if (!compiledRules.length) return 0
  let count = 0
  let speaker = ''
  for (const step of steps || []) {
    let stepText = ''
    for (const command of step.commands || []) if (command.op === 'text') { stepText = plain(command.segments); if (stepText) break }
    const next = []
    for (const command of step.commands || []) {
      if (command.op === 'speaker') speaker = plain(command.segments)
      if (!['voice','se','bgm','bgse','bgvoice'].includes(command.op) || typeof command.src !== 'string' || !command.src) { next.push(command); continue }
      const rule = compiledRules.find((r) => r.from.includes(command.op) && r.re.test(r.on === 'src' ? command.src.slice(0, 300) : r.on === 'speaker' ? speaker : stepText))
      if (!rule) { next.push(command); continue }
      if (rule.as === 'drop') { count += 1; continue }
      const converted = convert(command, rule.as)
      if (converted !== command) count += 1
      next.push(converted)
    }
    step.commands = next
  }
  return count
}
