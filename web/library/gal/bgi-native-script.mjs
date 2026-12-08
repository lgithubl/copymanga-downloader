import { burikoPayload, runBurikoScript } from './bgi.mjs'
const caches = new WeakMap()
export function executeBgiNative(entry, ctx, { maxSteps = 2000000, maxEvents = 100000 } = {}) {
  let cache = caches.get(ctx)
  if (!cache) {
    cache = new Map()
    caches.set(ctx, cache)
  }
  const replay = entry.replay || entry.labels?.some((l) => /^Hreplay/i.test(l))
  let count = 0,
    replayEnded = false
  const diagnostics = [],
    active = new Set()
  const execute = (name, labels = [], depth = 0) => {
    name = String(name).toLowerCase()
    const p = ctx.programs && Object.hasOwn(ctx.programs, name) ? ctx.programs[name] : null,
      key = name + '::' + labels.join(',')
    if (!p || depth > 32 || active.has(key)) {
      diagnostics.push({ source: name, offset: 0, reason: !p ? 'scenario-not-found' : 'scenario-call-cycle' })
      return []
    }
    active.add(key)
    if (!cache.has(name)) {
      cache.set(name, burikoPayload(Buffer.from(p.packed, 'base64')))
      while (cache.size > 32) cache.delete(cache.keys().next().value)
    }
    const run = runBurikoScript(cache.get(name), { maxSteps, maxEvents, labelMode: true, labels, replay }),
      out = []
    if (run.truncated) diagnostics.push({ source: p.source, offset: 0, reason: 'execution-limit' })
    const walk = (events) => {
      const rows = []
      for (const e of events) {
        if (replayEnded) break
        if (++count > maxEvents) {
          diagnostics.push({ source: p.source, offset: e.at, reason: 'event-limit' })
          break
        }
        if (e.k === 'choice') {
          const before = replayEnded,
            branches = (e.branches || []).map((b) => {
              replayEnded = before
              return walk(b)
            })
          replayEnded = before
          rows.push(['x', e.at, e.name, e.options, branches, e.merge ?? null])
          continue
        }
        if (e.k === 'sys' && ['call_scenario', 'jump_scenario'].includes(e.name)) {
          const target = e.args.find((a) => typeof a === 'string' && Object.hasOwn(ctx.programs, a.toLowerCase()))
          if (target && !replay && e.name === 'jump_scenario') {
            const labels = e.args.filter((a) => typeof a === 'string' && a !== target),
              key = JSON.stringify([target.toLowerCase(), labels]),
              file = ctx.links?.[key]
            if (file) rows.push(['s', 'jump_scenario', e.at, [file.split('/').at(-1)], p.source])
            else if (ctx.storyPrograms?.includes(target.toLowerCase()))
              diagnostics.push({ source: p.source, offset: e.at, reason: 'story-link-missing', args: e.args })
            break
          }
          if (target) {
            for (const row of execute(
              target,
              e.args.filter((a) => typeof a === 'string' && a !== target),
              depth + 1,
            ))
              rows.push(row)
          } else
            diagnostics.push({ source: p.source, offset: e.at, reason: 'scenario-target-unresolved', args: e.args })
          continue
        }
        if (e.k === 'call') rows.push(['c', e.name, e.at, e.args, p.source])
        else if (e.k === 'cmd') rows.push(['k', e.token, e.at, e.args, p.source])
        else if (e.k === 'sys' && e.name === 'msgbox')
          diagnostics.push({ source: p.source, offset: e.at, reason: 'native-msgbox', text: e.args[0] })
      }
      return rows
    }
    for (const row of walk(run.events)) out.push(row)
    if (run.replayEnded) replayEnded = true
    active.delete(key)
    return out
  }
  const events = execute(entry.program, entry.labels || [])
  return { events, diagnostics }
}
