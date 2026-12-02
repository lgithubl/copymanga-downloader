// Compile command-based interactions into the ordinary player's choice history.
// Native counters/conditions stay in the adapter's commands; each round has its
// own choice ID so seeking and changing an earlier choice reconstructs the path.
export function interactionChoices({ id, initial, areas, rounds = 32, returnNode = null }) {
  rounds = Math.max(1, Math.min(128, Math.round(Number(rounds) || 32)))
  const key = 'inline-touch:' + id, active = key + ':active', selected = key + ':selected'
  const enabled = [{ var: active, op: '===', value: 1 }], steps = []
  const push = (commands, flow = true) => steps.push({ index: steps.length, flow, interactionChoice: true, commands })
  const guarded = (command, when) => ({ ...command, when: [...when, ...(command.when || [])] })
  const leave = (when) => [
    ...(returnNode ? [{ op: 'goto', node: returnNode, when }] : []),
    { op: 'set', var: active, value: 0, when },
  ]
  push([...initial, { op: 'set', var: active, value: 1 }])
  for (let round = 0; round < rounds; round++) {
    push([{ op: 'choice', numbered: false, id: key + ':' + round, var: selected, autoReuseVar: selected, when: enabled,
      options: [...areas.map(a => ({ value: a.id, segments: [{ text: a.title }], when: a.choiceWhen })),
        { value: 'continue', segments: [{ text: '继续剧情' }] }] }])
    // A separate departure step lets the reply voice finish before navigation.
    const reply = [], departure = []
    for (const area of areas) {
      const when = [...enabled, { var: selected, op: '===', value: area.id }]
      for (const command of area.commands) {
        if (command.op === 'interactionNavigate') {
          departure.push(guarded({ ...command, op: 'goto' }, when))
          departure.push(guarded({ op: 'set', var: active, value: 0, when: command.when }, when))
        } else reply.push(guarded(command, when))
      }
    }
    push(reply)
    push([...departure, ...leave([...enabled, { var: selected, op: '===', value: 'continue' }])])
  }
  push([{ op: 'text', segments: [{ text: `本段互动已达 ${rounds} 轮上限，选择继续剧情；可在配置中调整 interactionRounds。` }], when: enabled }])
  push([{ op: 'choice', numbered: false, id: key + ':limit', var: selected, when: enabled,
    options: [{ value: 'continue', segments: [{ text: '继续剧情' }] }] }])
  push(leave(enabled))
  return steps
}
