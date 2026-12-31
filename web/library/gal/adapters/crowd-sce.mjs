// CROWD / ANIM scenario adapter: data-only interpreter over the decoded *_sce.dat program (crowd-native.mjs).
// Replay scenes run from MemNN to the first VideoEnd (or a jump into the native ViewEnd block); story chapters run
// between configured chapter labels. Finite choices compile to a graph; repeating native menus continue on selection.
// Unsupported native presentation (shakes, colour layers, blur, zoom) is counted in stats.raw, not approximated.
import { createOptionsReader } from './options-merge.mjs'
import { compileReadGraph } from '../read-graph.mjs'
import {runCrowd as run} from '../../../static/gal-crowd-vm.js'
import {materializeCrowdRead} from '../../../static/gal-crowd-read.js'
import { CROWD_STORY_LABELS } from '../crowd-scenes.mjs'

export const ADAPTER_ID = 'crowd::sce'
export const DEFAULT_OPTIONS = {
  dir: 'arc',
  stage: [1280, 720],
  heroNames: {},
  mediaAliases: {},
  emoteSeed: null,
  // keyword → opcode table chosen by gal-layout ({ source: exe|inferred, profile, repairs, table }); the server only decodes with it
  opcodes: null,
  emoteOffset: [0, 0],
  initLabels: ['SetPosInit'],
  maxInstructions: 2000000,
  maxSteps: 20000,
  maxBranches: 16, // retained for old saved configs; native snapshots use maxChoiceStates
  maxChoiceStates: 64,
  maxNativeDecisions: 512,
  maxTotalInstructions: 4000000,
  storyLabels: CROWD_STORY_LABELS,
  maxPasses: 8,
  maxCommands: 200000,
  maxWait: 3,
}
const optionsOf = createOptionsReader(DEFAULT_OPTIONS)
export const contextFiles = (o) => [(o?.dir || 'arc') + '/native.json']
export const contextDirs = (o) => [(o?.dir || 'arc') + '/res']
export const contextTextFilter = () => () => false
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"crowd-scene\/1"/.test(String(t))

export function prepare({ texts = {}, options = {} }) {
  const opts = optionsOf(options), data = JSON.parse(texts[contextFiles(opts)[0]] || 'null')
  if (data?.format !== 'crowd-context/1') throw Error('CROWD context missing; run gal-layout')
  return { ...data, opts }
}

export function catalog(ctx) {
  const group = (id, title, rows) => {
    const children = rows.map((s) => ({ id: s.id, title: s.title, script: s.script, ...(s.thumbnail ? { thumb: s.thumbnail } : {}) }))
    const thumbs = [...new Set(children.map((c) => c.thumb).filter(Boolean))].slice(0, 6)
    return children.length ? { id, title, children, thumb: thumbs[0] || '', thumbs } : null
  }
  const chapters = new Map()
  // nodes without dialogue are routing points: kept as goto targets, hidden from the list
  for (const s of (ctx.scenes || []).filter((x) => !x.empty)) { if (!chapters.has(s.chapter)) chapters.set(s.chapter, []); chapters.get(s.chapter).push(s) }
  const story = [...chapters].map(([c, rows]) => group('chapter:' + c, c, rows)).filter(Boolean)
  const storyThumbs = [...new Set(story.map((g) => g.thumb).filter(Boolean))].slice(0, 6)
  return { children: [group('special', '回想', ctx.special || []), story.length ? { id: 'story', title: '剧情', children: story, thumb: storyThumbs[0] || '', thumbs: storyThumbs } : null].filter(Boolean) }
}


export function parse(text, ctx, meta = {}) {
  const scene = JSON.parse(text)
  if (scene.format !== 'crowd-scene/1') throw Error('不是 CROWD 场景')
  if (ctx?.format !== 'crowd-context/1') throw Error('CROWD context missing; run gal-layout')
  const cfg = optionsOf({ ...(ctx.opts || {}), ...(meta.options || {}) })
  const nodes = [], stats = { script: scene.start, messages: 0, choices: 0, raw: {}, unresolved: {}, notes: ['CROWD 原生剧本只读解释；回想从 MemNN 播到 VideoEnd，剧情按本 G 的 storyLabels 分段。未实现的原生演出只计入 raw。'] }
  if (ctx.warnings?.length) stats.warnings = [...ctx.warnings]
  const leaves = [], seen = new Map()

  let states = 0, executed = 0
  stats.rawAt = {};stats.unresolvedAt={}
  const merge = (s) => {
    for (const k of ['raw', 'unresolved']) for (const [n, c] of Object.entries(s[k])) stats[k][n] = (stats[k][n] || 0) + c
    for (const [n, list] of Object.entries(s.unresolvedAt)) stats.unresolvedAt[n]=[...new Set([...(stats.unresolvedAt[n]||[]),...list])].slice(0,8)
    for (const [n, list] of Object.entries(s.rawAt)) stats.rawAt[n] = [...new Set([...(stats.rawAt[n] || []), ...list])].slice(0, 8)
  }
  const compile = (resume) => {
    const start = nodes.length
    if (++states > Math.min(cfg.maxChoiceStates,Math.max(1,cfg.maxBranches)*4) || executed >= cfg.maxTotalInstructions) {
      const at = ctx.program.ops[resume?.pc]?.[0] ?? 0
      const issue = { reason:'choice-state-budget', at }
      ;(stats.incomplete ||= []).push(issue)
      nodes.push({commands:[{op:'raw',cmd:issue.reason,args:scene.start+' @'+at}],source:at,next:-1,endStep:true})
      return start
    }
    const r = run(ctx, scene, cfg, resume)
    executed += r.executed; merge(r.stats)
    if (r.blocked) (stats.incomplete ||= []).push(r.blocked)
    for (const e of r.events) {
      nodes.push({ commands:e.commands, source:e.source, endStep:e.commands.some(c=>c.op==='text'), next:nodes.length+1 })
      stats.messages += e.commands.filter(c=>c.op==='text').length
    }
    if (r.pending) {
      const c=r.pending, snapshot=c.snapshot
      // Exact paused state: changing counters remain distinct and can fall back to selected-path reading.
      const key=JSON.stringify(snapshot)
      const previous=seen.get(key)
      if(previous!==undefined){
        stats.reusedChoices=(stats.reusedChoices||0)+1
        if(nodes.length===start)nodes.push({commands:[],source:c.source,next:previous})
        else nodes.at(-1).next=previous
        return start
      }
      const choiceNode=nodes.length
      seen.set(key,choiceNode);stats.choices++
      nodes.push({commands:[{op:'choice',var:c.key,options:c.options}],source:c.source,endStep:true,next:choiceNode+1})
      const tests=c.options.slice(0,-1).map(o=>{const i=nodes.length;nodes.push({test:{var:c.key,op:'==',value:o.value},yes:-1,no:-1,commands:[],source:c.source});return i})
      const cases=new Map(c.cases)
      const children=c.options.map(o=>compile({...structuredClone(snapshot),pc:cases.get(o.value)}))
      if(!tests.length)nodes[choiceNode].next=children[0]
      for(let i=0;i<tests.length;i++){nodes[tests[i]].yes=children[i];nodes[tests[i]].no=tests[i+1]??children.at(-1)}
    } else {
      if(nodes.length===start)nodes.push({commands:[],source:0,next:-1})
      nodes.at(-1).next=-1;leaves.push({node:nodes.length-1,next:r.next})
    }
    return start
  }
  compile(null)
  if(stats.reusedChoices||stats.incomplete?.some(x=>x.reason==='choice-state-budget'))return nativeReadingScene(scene,ctx,cfg)
  stats.choiceStates=states;stats.executedInstructions=executed

  const next = leaves.length && leaves[0].next && leaves.every((l) => l.next === leaves[0].next) ? leaves[0].next : ''
  if (!next) for (const l of leaves) if (l.next) nodes[l.node].commands.push({ op: 'goto', script: l.next })
  let result
  try{result=compileReadGraph(nodes, { maxPasses: cfg.maxPasses, maxCommands: cfg.maxCommands, stats })}
  catch(error){if(error.message==='剧情导出指令超过上限')return nativeReadingScene(scene,ctx,cfg);throw error}
  if (next) result.next = { script: next }
  return result
}

function nativeReadingScene(scene,ctx,cfg){
  const {emoteSeed,opcodes,...publicCfg}=cfg
  const nativeRead={format:'crowd-read/1',program:ctx.program,media:ctx.media,heroNames:ctx.heroNames||{},scene,cfg:publicCfg,targets:(ctx.scenes||[]).map(s=>({script:s.id}))}
  return materializeCrowdRead({nativeRead})
}

export const crowdSceAdapter = {
  id: ADAPTER_ID,
  DEFAULT_OPTIONS,
  label: 'CROWD / ANIM',
  catalogViews: true,
  sniff,
  prepare,
  parse,
  catalog,
  contextFiles,
  contextDirs,
  contextTextFilter,
}
