import path from 'node:path'
import { readdir } from 'node:fs/promises'
import { readNativeIndex, readNativeEntry } from './native-vn-archives.mjs'
import { decodeNekoScript } from './nekosdk.mjs'
import { decodeYurisScript, yurisExpr } from './yuris.mjs'
export function yurisReplayRows(programs, labels, initialVariables = {}) {
  const replay = new Map()
  let thumb = '',
    label = ''
  for (const d of programs) {
    const variables = { ...initialVariables }
    for (const c of d.commands) {
      if (['LET', 'INT', 'STR', 'FLT'].includes(c.name) && c.args.length % 2 === 0) {
        for (let i = 0; i < c.args.length; i += 2) {
          try {
            const key = yurisExpr(c.args[i].hex, variables, { reference: true }),
              value = yurisExpr(c.args[i + 1].hex, variables),
              op = c.args[i].assign || 0
            if (key && op === 0) variables[key] = value
            else if (key && op === 1 && key in variables) variables[key] += value
            else if (key && op === 2 && key in variables) variables[key] -= value
          } catch {}
        }
        continue
      }
      if (c.name !== 'GOSUB') continue
      const args = {}
      for (const a of c.args)
        try {
          args[a.name] = yurisExpr(a.hex, variables)
        } catch {}
      switch (args['#']) {
        case 'es.RPMODE.THUMB.SET':
          thumb = args.PSTR || ''
          break
        case 'es.RPMODE.LABEL.SET':
          label = args.PSTR || ''
          break
        case 'es.RPMODE.DEF.SET': {
          const target = labels.find((l) => l.name === label)
          if (target) {
            const row = { label, thumb, id: args.PINT, group: args.PINT2, target }
            const slot =
              Number.isInteger(row.id) && Number.isInteger(row.group)
                ? row.id + ':' + row.group
                : row.target.script + ':' + row.label
            replay.set(slot, row)
          }
          break
        }
      }
    }
  }
  return [...replay.values()]
}
// Associate native replay labels with explicitly declared voice prefixes.
// The displayed name comes from the first corresponding voiced WORD in that
// replay, not from game IDs, folder names, or registration order.
export function yurisReplayRoles(replay, programs) {
  const prefixes = new Set(),
    sjis = new TextDecoder('shift-jis')
  for (const d of programs)
    for (const c of d.commands) {
      if (c.name !== 'GOSUB') continue
      try {
        if (yurisExpr(c.args.find((a) => a.name === '#').hex) === 'es.VO.PATH.STR.SET') {
          const prefix = yurisExpr(c.args.find((a) => a.name === 'PSTR').hex)
          if (typeof prefix === 'string' && /^[A-Z0-9]+_$/i.test(prefix)) prefixes.add(prefix)
        }
      } catch {}
    }
  for (const r of replay) {
    const prefix = [...prefixes]
      .filter((p) => r.label.toLowerCase().startsWith(p.toLowerCase()))
      .sort((a, b) => b.length - a.length)[0]
    if (!prefix) continue
    const d = programs.find((p) => p.id === r.target.script)
    if (!d) continue
    let voiced = false
    for (const c of d.commands.slice(r.target.pc, r.target.pc + 800)) {
      if (c.name === 'GOSUB') {
        const a = {}
        for (const p of c.args)
          try {
            a[p.name] = yurisExpr(p.hex)
          } catch {}
        if (a['#'] === 'es.SND' && a.PINT >= 20 && a.PINT < 30)
          voiced = String(a.PSTR2).toLowerCase().startsWith(prefix.toLowerCase())
      } else if (c.name === 'WORD' && voiced) {
        const text = c.args.map((a) => sjis.decode(Buffer.from(a.hex, 'hex'))).join(''),
          name = /^【([^】]+)】/.exec(text)?.[1]
        r.role = prefix
        r.roleName = name || prefix.replace(/_$/, '')
        break
      }
    }
    if (!r.role) {
      r.role = prefix
      r.roleName = prefix.replace(/_$/, '')
    }
  }
  return replay
}
// Only straight-line forwarding macros are safe to collapse. Complex game
// functions retain their unsupported-call diagnostics instead of being guessed.
export function yurisForwarders(programs, labels) {
  const out = {}
  for (const label of labels) {
    const program = programs.find((p) => p.id === label.script)
    if (!program) continue
    const body = program.commands.slice(label.pc, label.pc + 16)
    const stop = body.findIndex((c) => c.name === 'RETURN')
    if (stop < 1) continue
    const commands = body.slice(0, stop)
    if (commands[0].name !== 'GOSUB' || commands.slice(1).some((c) => c.name !== 'LET')) continue
    let target
    try {
      target = yurisExpr(commands[0].args.find((a) => a.name === '#').hex)
    } catch {
      continue
    }
    if (!['MAC.EV', 'MAC.BG', 'es.STEXEC', 'es.SND'].includes(target) || label.name === target) continue
    if (labels.some((l) => l.script === label.script && l.pc > label.pc && l.pc <= label.pc + stop)) continue
    out[label.name] = commands
  }
  return out
}
export async function nekoNativeCatalog(file) {
  const dir = path.dirname(file),
    names = await readdir(dir),
    cfg = names.find((n) => /^cfg\.pak$/i.test(n)),
    flow = names.find((n) => /^flow\.pak$/i.test(n))
  if (!cfg || !flow) return { scenes: [], flows: [], warnings: ['Native CFG/FLOW menu metadata missing'] }
  const cf = path.join(dir, cfg),
    ff = path.join(dir, flow),
    ci = await readNativeIndex(cf, 'nekopack'),
    fi = await readNativeIndex(ff, 'nekopack'),
    menu = ci.entries.find((e) => /(?:^|\/)scene_select\.ini$/i.test(e.name))
  if (!menu) return { scenes: [], flows: [], warnings: ['Native scene_select.ini absent'] }
  const text = new TextDecoder('shift-jis').decode(await readNativeEntry(cf, menu)),
    scenes = [],
    flows = [],
    warnings = []
  let group = ''
  for (const line of text.split(/\r?\n/)) {
    if (/^\/\/[^：:\[※\s][^：:\[\]]{0,24}$/.test(line.trim())) group = line.trim().slice(2)
    const parts = line.trim().split(',')
    if (parts.length < 9 || !/^\d+$/.test(parts[0])) continue
    scenes.push({
      group: group || '角色 ' + (Number(parts[0]) + 1),
      episode: Number(parts[1]),
      thumb: parts[2],
      special: parts[5] === '1',
      flow: parts[8].replace(/\\+/g, '/').split('/').at(-1),
    })
  }
  for (const e of fi.entries.filter((e) => /\.txt$/i.test(e.name))) {
    try {
      const d = decodeNekoScript(await readNativeEntry(ff, e)),
        byId = new Map(d.nodes.map((n) => [n.id, n])),
        seen = new Set(),
        calls = []
      let pc = 1,
        valid = true
      while (pc) {
        const n = byId.get(pc)
        if (!n || seen.has(pc)) {
          valid = false
          break
        }
        seen.add(pc)
        if (n.op === 1 && /\.txt$/i.test(n.strings[1]))
          calls.push(
            n.strings[1]
              .replace(/\\+/g, '/')
              .split('/')
              .at(-1)
              .replace(/\.txt$/i, ''),
          )
        else if (![0, 9, 11, 43].includes(n.op)) {
          valid = false
          warnings.push('Unresolved native flow ' + e.name + ' opcode ' + n.op)
          break
        }
        pc = n.next
      }
      if (valid) flows.push({ name: e.name.split('/').at(-1), calls })
    } catch (error) {
      warnings.push(e.name + ': ' + error.message)
    }
  }
  return { scenes, flows, warnings }
}

export function yurisImageDefinitions(programs) {
  const origins = {},
    aliases = {}
  for (const d of programs)
    for (const c of d.commands) {
      if (c.name !== 'GOSUB') continue
      const a = {}
      for (const p of c.args)
        try {
          a[p.name] = yurisExpr(p.hex)
        } catch {}
      if(a['#']==='es.BGMDEF'&&typeof a.PSTR==='string'&&typeof a.PSTR2==='string')aliases[a.PSTR]=a.PSTR2
      // Older ERIS signatures start with the resource name; newer ones have
      // an integer selector before PSTR2. Both are declared by native YSCM.
      if (
        a['#'] === 'es.CGCXY.DEF.SET' &&
        typeof a.PSTR === 'string' &&
        Number.isFinite(a.PINT2) &&
        Number.isFinite(a.PINT3)
      )
        origins[a.PSTR] = [a.PINT2, a.PINT3]
      if (
        a['#'] === 'es.CGCXY.DEF.SET' &&
        typeof a.PSTR2 === 'string' &&
        Number.isFinite(a.PINT3) &&
        Number.isFinite(a.PINT4)
      )
        origins[a.PSTR2] = [a.PINT3, a.PINT4]
      if (a['#'] === 'es.SPC.DEF.SET' && typeof a.PSTR === 'string' && typeof a.PSTR3 === 'string')
        aliases[a.PSTR] = a.PSTR3
    }
  return { origins, aliases }
}
