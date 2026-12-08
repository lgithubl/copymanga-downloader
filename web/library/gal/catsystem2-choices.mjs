import { executeCatScene } from './catsystem2-script.mjs'

// Compile each selected native path with its own VM and renderer state. Keep
// only the continuation after its parent choice; never concatenate both paths
// into an unconditional replay or share mutable image/register state.
export function renderCatSceneChoices(entry, ctx, render) {
  const steps = [], stats = { messages: 0, voices: 0, choices: 0, raw: {}, unresolved: {}, warnings: [] }
  let paths = 0, executed = 0, records = 0, serial = 0
  const append = (step, guard) => {
    const index = steps.length
    steps.push({ ...step, index, commands: step.commands.map(c => ({ ...c,
      ...(guard.length || c.when?.length ? { when: [...guard, ...(c.when || [])] } : {}),
      ...(c.op === 'raw' ? { args: { ...c.args, step: index } } : {}),
    })) })
  }
  const limit = (guard, site) => {
    stats.raw['choice-expansion-limit'] = (stats.raw['choice-expansion-limit'] || 0) + 1
    append({ commands: [{ op: 'raw', cmd: 'catsystem2:choice-expansion-limit', args: {
      script: site?.source || entry.source + '.cst', offset: site?.offset,
      detail: 'Native choice expansion budget exceeded',
    } }, { op: 'text', segments: [] }] }, guard)
  }
  function visit(selected, skip, prefixStats, prefixRecords, guard, depth, site) {
    if (depth > 16 || paths >= 128 || executed >= ctx.options.maxCommands * 16) { limit(guard, site); return }
    paths++
    let choice
    const rows = executeCatScene(entry, ctx, {
      maxMessages: ctx.options.previewMessages || 0, choices: selected,
      onChoice: value => { choice = value }, onExecuted: count => { executed += count },
    })
    const result = render(rows)
    records += Math.max(0, rows.length - prefixRecords)
    for (const key of ['messages', 'voices']) stats[key] += Math.max(0, result.stats[key] - (prefixStats[key] || 0))
    for (const key of ['raw', 'unresolved']) for (const [name, count] of Object.entries(result.stats[key] || {})) {
      const delta = count - (prefixStats[key]?.[name] || 0)
      if (delta > 0) stats[key][name] = (stats[key][name] || 0) + delta
    }
    stats.warnings.push(...(result.stats.warnings || []).slice(prefixStats.warnings?.length || 0))
    const start = steps.length
    for (const step of result.steps.slice(skip)) append(step, guard)
    if (!choice) return
    const id = 'catsystem2-choice-' + serial++, variable = id
    let host = steps.length > start ? steps.at(-1) : null
    if (!host || host.commands.some(c => c.op === 'choice')) {
      append({ commands: [{ op: 'text', segments: [] }] }, guard)
      host = steps.at(-1)
    }
    stats.choices++
    host.commands.push({ op: 'choice', id, var: variable,
      options: choice.options.map((o, i) => ({ value: i + 1, segments: [{ text: o.text }] })),
      ...(guard.length ? { when: guard } : {}),
    })
    for (const [i, option] of choice.options.entries()) visit(
      { ...selected, [choice.key]: option.value }, result.steps.length, result.stats, rows.length,
      [...guard, { var: variable, op: '==', value: i + 1 }], depth + 1, choice,
    )
  }
  visit({}, 0, {}, 0, [], 0)
  stats.native = { source: entry.source, records, patches: ctx.patches || [], choicePaths: paths, executed }
  return { steps, stats }
}
