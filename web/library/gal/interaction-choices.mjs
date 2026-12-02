// Compile command-based interactions into the ordinary player's choice history.
// Native counters/conditions stay in the adapter's commands; each round has its
// own choice ID so seeking and changing an earlier choice reconstructs the path.
export function interactionChoices({ id, initial, areas, rounds = 32, returnNode = null, extraTriggers }) {
  if (Array.isArray(extraTriggers)) return delayedInteractionChoices({ id, initial, areas, rounds, returnNode, extraTriggers })
  rounds = Math.max(1, Math.min(128, Math.round(Number(rounds) || 32)))
  const playable=areas.filter(a=>a.id!=='finish')
  const redundantFinish=playable.length===1
  if(redundantFinish)areas=playable
  const key = 'inline-touch:' + id, active = key + ':active', selected = key + ':selected'
  const enabled = [{ var: active, op: '===', value: 1 }], steps = []
  const push = (commands, flow = true) => steps.push({ index: steps.length, flow, interactionChoice: true, commands })
  const guarded = (command, when) => ({ ...command, when: [...when, ...(command.when || [])] })
  const leave = (when) => [
    ...(returnNode ? [{ op: 'goto', preservePresentation:true, node: returnNode, when }] : []),
    { op: 'set', var: active, value: 0, when },
  ]
  push([...initial, { op: 'set', var: active, value: 1 }])
  for (let round = 0; round < rounds; round++) {
    push([{ op: 'choice', numbered: false, id: key + ':' + round, var: selected, autoReuseVar: selected, autoSingle:true, when: enabled,
      options: [...areas.map(a => ({ value: a.id, interaction:a.id!=='finish', segments: [{ text: a.title }], when: a.choiceWhen })),
        ...(!redundantFinish?[{ value: 'continue', segments: [{ text: '继续剧情' }] }]:[]) ] }])
    // A separate departure step lets the reply voice finish before navigation.
    const reply = [], departure = []
    for (const area of areas) {
      const when = [...enabled, { var: selected, op: '===', value: area.id }]
      for (const command of area.commands) {
        if (command.op === 'interactionNavigate') {
          departure.push(guarded({ ...command, op: 'goto', preservePresentation:true }, when))
          departure.push(guarded({ op: 'set', var: active, value: 0, when: command.when }, when))
        } else reply.push(guarded(command, when))
      }
    }
    push(reply)
    steps.at(-1).interactionReplyFor=key+':'+round
    push([...departure, ...leave([...enabled, { var: selected, op: '===', value: 'continue' }])])
  }
  push([{ op: 'text', segments: [{ text: `本段互动已达 ${rounds} 轮上限，选择继续剧情；可在配置中调整 interactionRounds。` }], when: enabled }])
  push([{ op: 'choice', numbered: false, id: key + ':limit', var: selected, when: enabled,
    options: [{ value: 'continue', segments: [{ text: '继续剧情' }] }] }])
  push(leave(enabled))
  return steps
}

// The quota is an automatic, persisted choice, never random during parsing or
// state reconstruction. Native routes latch once; extra replies cannot change it.
function delayedInteractionChoices({ id, initial, areas, rounds, returnNode, extraTriggers }) {
  rounds = Math.max(1, Math.min(128, Math.round(Number(rounds) || 32)))
  const key = 'inline-touch:' + id, active = key + ':active', ready = key + ':ready',
    pending = key + ':pending', quota = key + ':quota', extra = key + ':extra', selected = key + ':selected'
  const steps = [], enabled = [{ var: active, op: '===', value: 1 }]
  const eq = (v, value) => ({ var: v, op: '===', value })
  const guard = (c, when) => ({ ...c, when: [...when, ...(c.when || [])] })
  const push = commands => steps.push({ index: steps.length, flow: true, interactionChoice: true, commands })
  const targets = [...new Set(areas.flatMap(a => a.commands.filter(c => c.op === 'interactionNavigate').map(c => c.node)))]
  const finish = areas.find(a => a.id === 'finish')?.commands.find(c => c.op === 'interactionNavigate')?.node
  const initialTarget = finish ? targets.indexOf(finish) + 1 : 0
  const [min, max] = extraTriggers
  push([...initial, { op: 'set', var: active, value: 1 },
    { op: 'set', var: pending, value: initialTarget }, { op: 'set', var: ready, value: Number(Boolean(finish)) },
    { op: 'set', var: extra, value: 0 },
    ...areas.map(a => ({ op: 'set', var: key + ':repeat:' + a.id, value: 0 })),
    ...(min === max ? [{ op: 'set', var: quota, value: min }] : [{
      op: 'choice', id: key + ':quota', var: quota, autoPick: 'random', persistOnReselect: true,
      options: Array.from({length:max-min+1},(_,i)=>({ value:String(min+i), segments:[] })),
    }]),
  ])
  const routes = (when) => targets.flatMap((node, n) => {
    const condition = [...when, eq(pending, n + 1)]
    return [{ op: 'goto', preservePresentation:true, node, when: condition }, { op: 'set', var: active, value: 0, when: condition }]
  })
  const fallback = when => [
    ...(returnNode ? [{ op: 'goto', preservePresentation:true, node: returnNode, when }] : []),
    { op: 'set', var: active, value: 0, when },
  ]
  push(routes([...enabled,eq(ready,1),eq(quota,0)]))
  const playable = areas.filter(a => a.id !== 'finish')
  for (let round = 0; round < rounds; round++) {
    const selection = key + ':selection:' + round, wasReady = key + ':was-ready:' + round
    push([{ op:'choice', numbered:false, id:key+':'+round, var:selection, autoReuseVar:selected, autoSingle:true, when:enabled,
      options:[...playable.flatMap(a => [
        { value:a.id, interaction:true, segments:[{text:a.title}], when:[eq(ready,0),...(a.choiceWhen||[])] },
        { value:a.id, interaction:true, segments:[{text:a.title}], when:[eq(ready,1)] },
      ]), ...(playable.length===1?[]:[{ value:'continue', segments:[{text:'结束互动'}], when:[eq(ready,1)] }]) ],
    }])
    const reply = [{ op:'set', var:wasReady, valueVar:ready }]
    for (const area of playable) {
      const when = [...enabled, eq(selection,area.id)]
      reply.push({ op:'set', var:selected, value:area.id, when })
      const nativeWhen = [...when, eq(wasReady,0)]
      // Keep native control commands intact until the first valid route.
      for (const c of area.commands) if (c.op !== 'interactionNavigate') reply.push(guard(c,nativeWhen))
      for (const c of area.commands) if (c.op === 'interactionNavigate') reply.push({
        op:'set', var:pending, value:targets.indexOf(c.node)+1,
        when:[...nativeWhen,eq(pending,0),...(c.when||[])],
      })
      const repeated = area.repeatReplies || [area.commands.filter(c=>!['set','interactionNavigate'].includes(c.op))]
      const repeatVar = key + ':repeat:' + area.id, pick = key + ':repeat-pick:' + area.id
      const extraWhen = [...when, eq(wasReady,1)]
      reply.push({op:'set',var:pick,valueVar:repeatVar,when:extraWhen},
        {op:'set',var:pick,calc:'mod',value:repeated.length,when:extraWhen})
      repeated.forEach((commands,n)=>{for(const c of commands)reply.push(guard(c,[...extraWhen,eq(pick,n)]))})
      reply.push({op:'set',var:repeatVar,calc:'add',value:1,when:extraWhen},
        {op:'set',var:extra,calc:'add',value:1,when:extraWhen})
    }
    reply.push({op:'set',var:ready,value:1,when:[...enabled,{var:pending,op:'>',value:0}]})
    push(reply)
    steps.at(-1).interactionReplyFor=key+':'+round
    push([
      ...routes([...enabled,eq(selection,'continue')]),
      ...routes([...enabled,{var:extra,op:'>=',valueVar:quota},eq(ready,1)]),
    ])
  }
  push([{op:'text',segments:[{text:`本段互动已达 ${rounds} 轮保护上限，可选择退出；原生结束条件可能尚未满足。`}],when:enabled}])
  push([{op:'choice',numbered:false,id:key+':limit',var:selected,when:enabled,
    options:[{value:'continue',segments:[{text:'退出互动 / 继续剧情'}]}]}])
  push([...routes(enabled),...fallback([...enabled,eq(pending,0)])])
  return steps
}
