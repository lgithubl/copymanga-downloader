import { readFileSync } from 'node:fs'
import { decodeMonoData } from './unity-mono-data.mjs'

const extended = JSON.parse(readFileSync(new URL('./unity-wadv-schema.json', import.meta.url)))
// Both layouts are verified against native Assembly-CSharp fields. Select a
// complete controller pair by strict object consumption, never by game title
// or Unity version (different WAdv builds share the same Unity version).
const compactOmissions = {
  WAdvSystem: new Set(['extraJumpBScript', 'extraJumpAScript', 'extraJump2AScript', 'extraJump2AScriptLabel1', 'extraJump2AScriptLabel2', 'extraJump2BScript', 'extraJump2BScriptLabel1', 'extraJump2BScriptLabel2']),
  CGCtrl: new Set(['cgModeFileList16', 'cgModeFileList17']),
}
const compact = Object.fromEntries(Object.entries(extended).map(([type, fields]) => [type, fields.filter(([name]) => !compactOmissions[type]?.has(name))]))
export const WADV_SCHEMA_PROFILES = Object.freeze({ extended, compact })
export function decodeWadvData(bytes, type, schemas, source = '') {
  try { return decodeMonoData(bytes, type, schemas) }
  catch (e) { throw Error(`WAdv ${type}${source ? ' (' + source + ')' : ''}: ${e.message}`, { cause: e }) }
}
export function decodeWadvControllers(objects) {
  for (const type of ['WAdvSystem', 'CGCtrl'])
    if (!objects[type]) throw Error('WAdvSystem native controller/recall definitions missing: ' + type)
  const matches = [], errors = []
  for (const [profile, schemas] of Object.entries(WADV_SCHEMA_PROFILES)) {
    try {
      const controllers = Object.fromEntries(['WAdvSystem', 'CGCtrl'].map(type => [type, decodeWadvData(objects[type].bytes, type, schemas, objects[type].source)]))
      matches.push({ profile, schemas, controllers })
    } catch (e) { errors.push(profile + ': ' + e.message) }
  }
  if (matches.length !== 1) throw Error('WAdv controller layout ' + (matches.length ? 'ambiguous' : 'unsupported') + '; ' + errors.join('; '))
  return matches[0]
}
