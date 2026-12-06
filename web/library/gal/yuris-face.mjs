// Recover the native ERIS FACE widget from its own declarations and function.
// Never substitute a same-basename standing portrait for a missing UI resource.
import { yurisExpr } from './yuris.mjs'
const values = (c, scope) =>
  Object.fromEntries(
    c.args.map((a) => {
      try {
        return [a.name, yurisExpr(a.hex, scope)]
      } catch {
        return [a.name, undefined]
      }
    }),
  )
function assign(c, scope) {
  if (!['LET', 'INT', 'STR', 'FLT'].includes(c.name) || c.args.length % 2) return
  for (let i = 0; i < c.args.length; i += 2)
    try {
      const key = yurisExpr(c.args[i].hex, scope, { reference: true }),
        value = yurisExpr(c.args[i + 1].hex, scope),
        op = c.args[i].assign || 0
      if (key && op === 0) scope[key] = value
    } catch {}
}
export function yurisFaceDefinition(definitions, program, label, initialVariables = {}) {
  if (!program || !label) return null
  const scope = { ...initialVariables },
    rules = []
  for (const d of [...definitions].sort((a, b) => a.id - b.id)) {
    let blocked = 0
    for (const c of d.commands) {
      if (['IF', 'LOOP'].includes(c.name)) {
        blocked++
        continue
      }
      if (['IFEND', 'LOOPEND'].includes(c.name)) {
        blocked = Math.max(0, blocked - 1)
        continue
      }
      if (blocked) continue
      assign(c, scope)
      if (c.name === 'GOSUB') {
        const a = values(c, scope)
        if (a['#'] === 'es.FACE.DEF.SET' && typeof a.PSTR === 'string' && typeof a.PSTR2 === 'string')
          rules.push({ prefix: a.PSTR, directory: a.PSTR2, x: Number(a.PINT3) || 0, y: Number(a.PINT4) || 0 })
      }
    }
  }
  // PSTR is the native YU-RIS argument ABI, not a project variable ID.
  scope['36:55[1]'] = '__face_file__'
  const body = program.commands.slice(label.pc),
    out = { source: program.name, rules }
  let beforeBranch = true
  for (const c of body) {
    if (c.name === 'RETURN') break
    if (c.name === 'IF') beforeBranch = false
    if (beforeBranch || ['INT', 'LET'].includes(c.name)) assign(c, scope)
    if (c.name === 'GOSUB') {
      const a = values(c, scope)
      if (a['#'] === 'es.BT.CG.SET' && typeof a.PSTR === 'string' && a.PSTR.endsWith('__face_file__'))
        out.directory = a.PSTR.slice(0, -13)
      // The last XY declaration is the ordinary text-window branch; fullscreen
      // alternatives remain distinct from the default native widget geometry.
      if (a['#'] === 'es.BT.XY.SET' && Number.isFinite(a.PINT) && Number.isFinite(a.PINT2)) {
        out.x = a.PINT
        out.y = a.PINT2
      }
      if (a['#'] === 'es.BT.Z.SET' && Number.isFinite(a.PINT)) out.z = a.PINT
    }
    if (c.name === 'CGACT') {
      const a = values(c, scope)
      if (a.GRADATION && Number.isFinite(a.SET) && Number.isFinite(a.SET2) && a.SET2 > a.SET)
        out.fadeRight = [a.SET, a.SET2]
    }
  }
  if (typeof out.directory !== 'string' || ![out.x, out.y, out.z].every(Number.isFinite))
    throw Error('Native ERIS FACE definition incomplete: ' + program.name)
  return out
}
