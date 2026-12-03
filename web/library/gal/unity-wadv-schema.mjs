import { readFileSync } from 'node:fs'
import { decodeMonoData } from './unity-mono-data.mjs'

const extended = JSON.parse(readFileSync(new URL('./unity-wadv-schema.json', import.meta.url)))
// These layouts are verified against native Assembly-CSharp fields. Select a
// complete controller pair by strict object consumption, never by game title
// or Unity version (different WAdv builds share the same Unity version).
const compactOmissions = {
  WAdvSystem: new Set(['extraJumpBScript', 'extraJumpAScript', 'extraJump2AScript', 'extraJump2AScriptLabel1', 'extraJump2AScriptLabel2', 'extraJump2BScript', 'extraJump2BScriptLabel1', 'extraJump2BScriptLabel2']),
  CGCtrl: new Set(['cgModeFileList16', 'cgModeFileList17']),
}
const compact = Object.fromEntries(Object.entries(extended).map(([type, fields]) => [type, fields.filter(([name]) => !compactOmissions[type]?.has(name))]))
// Older single-actor builds serialize fewer scene/audio channels and have no
// BustupMasterTable.type. Their native startTouchIvent advances only the selected
// part's counter; leaving type absent preserves that independent-counter mode.
const legacyOmissions = {
  WAdvSystem: new Set(['extraJump3YesCount', 'BgVoiceVolume', 'debugBustUpCount5', 'bgSeVolume', 'seCtrl2', 'seCtrl3', 'seLoopCtrl2', 'seLoopCtrl3', 'bgTitlebackObject', 'bgTitleReCollectionObject', 'bustUpPosObject2', 'bustUpPosObject3']),
  CGCtrl: new Set(['cgModeFileList12', 'cgModeFileList13', 'cgModeFileList14', 'cgModeFileList15', 'page1ButtonCtrl', 'page2ButtonCtrl']),
  SceneMasterTable: new Set(['f_bustup_priority', 'f_bustup2', 'f_bustup_face2', 'f_bustup_effect2', 'f_bustup_priority2', 'f_bustup3', 'f_bustup_face3', 'f_bustup_effect3', 'f_bustup_priority3', 'f_se2', 'f_se_effect2', 'f_se3', 'f_se_effect3', 'b_bustup_effect2', 'b_bustup_effect3']),
  BustupMasterTable: new Set(['type', 'name2']),
}
const legacy = Object.fromEntries(Object.entries(compact).map(([type, fields]) => [type, fields.filter(([name]) => !legacyOmissions[type]?.has(name))]))
const earlyOmissions = {
  WAdvSystem: new Set(['titleButtonObject', 'titleToReturnButtonObject']),
  CGCtrl: new Set(['reCollectionModeExecutionFileName', 'cgObject']),
  BustupMasterTable: new Set(['mode', 'name']),
}
const early = Object.fromEntries(Object.entries(legacy).map(([type, fields]) => [type, fields.filter(([name]) => !earlyOmissions[type]?.has(name))]))
const localizedJumps = new Set(['extraJump2Script', 'extraJump2ScriptLabel1', 'extraJump2ScriptLabel2'])
const multilingual = {
  ...early,
  WAdvSystem: [['language', 'str'], ...early.WAdvSystem.flatMap(([name, type]) => [
    [name, type],
    ...(localizedJumps.has(name) ? [[name + '_EN', 'str'], [name + '_ZH', 'str']] : []),
    ...(name === 'noTitleDialogButton' ? ['langDialogObject', 'langDialogGroup', 'enTitleDialogButton', 'jpTitleDialogButton', 'zhTitleDialogButton'].map(n => [n, 'ptr']) : []),
  ]), ['langControl', 'ptr']],
}
// This intermediate native layout shares compact CGCtrl/scene columns but
// predates name2 and the title background references. Its pointer-array tail
// can also pass compact's byte bounds, so table evidence must disambiguate it.
const transitional = {
  ...compact,
  WAdvSystem: compact.WAdvSystem.filter(([name]) => !['bgTitlebackObject', 'bgTitleReCollectionObject'].includes(name)),
  BustupMasterTable: compact.BustupMasterTable.filter(([name]) => name !== 'name2'),
}
export const WADV_SCHEMA_PROFILES = Object.freeze({ extended, compact, transitional, legacy, early, multilingual })
export function decodeWadvData(bytes, type, schemas, source = '') {
  try { return decodeMonoData(bytes, type, schemas) }
  catch (e) { throw Error(`WAdv ${type}${source ? ' (' + source + ')' : ''}: ${e.message}`, { cause: e }) }
}
export function decodeWadvControllers(objects, tables = []) {
  for (const type of ['WAdvSystem', 'CGCtrl'])
    if (!objects[type]) throw Error('WAdvSystem native controller/recall definitions missing: ' + type)
  const matches = [], errors = []
  for (const [profile, schemas] of Object.entries(WADV_SCHEMA_PROFILES)) {
    try {
      const controllers = Object.fromEntries(['WAdvSystem', 'CGCtrl'].map(type => [type, decodeWadvData(objects[type].bytes, type, schemas, objects[type].source)]))
      const tableData = tables.map(record => decodeWadvData(record.bytes, record.type, schemas, record.source))
      matches.push({ profile, schemas, controllers, tableData })
    } catch (e) { errors.push(profile + ': ' + e.message) }
  }
  if (matches.length !== 1) throw Error('WAdv controller layout ' + (matches.length ? 'ambiguous' : 'unsupported') + '; ' + errors.join('; '))
  return matches[0]
}
