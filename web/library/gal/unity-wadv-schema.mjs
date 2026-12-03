import { readFileSync } from 'node:fs'
import { decodeMonoData } from './unity-mono-data.mjs'

const extended = JSON.parse(readFileSync(new URL('./unity-wadv-schema.json', import.meta.url)))
// These layouts are verified against native Assembly-CSharp fields. Select a
// complete controller pair by object consumption and native references, never by game title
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
// can also pass compact's byte bounds; native object references disambiguate it.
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
// Object framing is necessary but not sufficient: a trailing pointer array can
// balance missing fields. Resolve every candidate's actual PPtr references too.
export function validateWadvReferences(value, asset, referenceAssets = new Map([[0, asset]]), source = '') {
  function visit(v, field) {
    if (!v || typeof v !== 'object') return
    if (Object.hasOwn(v, 'm_PathID') && Object.hasOwn(v, 'm_FileID')) {
      if (String(v.m_PathID) === '0') return
      const fileId = v.m_FileID, target = referenceAssets.get(fileId)
      if (!Number.isInteger(fileId) || fileId < 0 || fileId > asset.externals.length || !target?.byId.has(String(v.m_PathID)))
        throw Error(`WAdv reference invalid ${source} ${field}: file ${fileId}, object ${v.m_PathID}`)
      return
    }
    for (const [key, child] of Object.entries(v)) visit(child, field ? field + '.' + key : key)
  }
  visit(value, '')
}
function decodeTableLayouts(tables) {
  const byType = new Map(), schemas = {}, profiles = {}, values = new Map()
  for (const record of tables) {
    if (!byType.has(record.type)) byType.set(record.type, [])
    byType.get(record.type).push(record)
  }
  for (const [type, records] of byType) {
    const seen = new Set(), matches = [], errors = []
    for (const [profile, candidate] of Object.entries(WADV_SCHEMA_PROFILES)) {
      const fingerprint = JSON.stringify(candidate[type])
      if (!candidate[type] || seen.has(fingerprint)) continue
      seen.add(fingerprint)
      try {
        const decoded = records.map(record => decodeWadvData(record.bytes, type, candidate, record.source))
        matches.push({ profile, candidate, decoded })
      } catch (e) { errors.push(profile + ': ' + e.message) }
    }
    if (matches.length !== 1) throw Error(`WAdv table layout ${matches.length ? 'ambiguous' : 'unsupported'} ${type}; ` + errors.join('; '))
    const selected = matches[0]
    schemas[type] = selected.candidate[type]; profiles[type] = selected.profile
    records.forEach((record, i) => values.set(record, selected.decoded[i]))
  }
  return { schemas, profiles, data: tables.map(record => values.get(record)) }
}
export function decodeWadvControllers(objects, tables = []) {
  for (const type of ['WAdvSystem', 'CGCtrl'])
    if (!objects[type]) throw Error('WAdvSystem native controller/recall definitions missing: ' + type)
  // Controllers evolve together, but Bustup/scene/movie tables do not have to
  // change in the same release. Validate one uniform layout per actual type.
  const tableLayout = decodeTableLayouts(tables), matches = [], errors = []
  for (const [profile, schemas] of Object.entries(WADV_SCHEMA_PROFILES)) {
    try {
      const controllers = Object.fromEntries(['WAdvSystem', 'CGCtrl'].map(type => {
        const record = objects[type], data = decodeWadvData(record.bytes, type, schemas, record.source)
        if (record.asset) validateWadvReferences(data, record.asset, record.referenceAssets, record.source)
        return [type, data]
      }))
      matches.push({ profile, schemas: { ...schemas, ...tableLayout.schemas }, controllers, tableData: tableLayout.data, tableProfiles: tableLayout.profiles })
    } catch (e) { errors.push(profile + ': ' + e.message) }
  }
  if (matches.length !== 1) throw Error('WAdv controller layout ' + (matches.length ? 'ambiguous' : 'unsupported') + '; ' + errors.join('; '))
  return matches[0]
}
