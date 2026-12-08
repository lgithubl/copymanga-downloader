import { nativeVoiceCommands } from '../native-vn-scene.mjs'
import { completeJsonSamples } from '../context-complete-json.mjs'
import { createIndexResolver } from '../resolve.mjs'
import { createOptionsReader } from './options-merge.mjs'
import { yurisExpr } from '../yuris.mjs'
import { compileReadGraph } from '../read-graph.mjs'
export const ADAPTER_ID = 'yuris::ystb'
export const DEFAULT_OPTIONS = {
  resDir: 'arc/res',
  stage: [1280, 720],
  maxInstructions: 200000,
  maxWait: 5,
  runtime: 'eris',
  language: 'auto',
  imageExts: ['png', 'jpg', 'bmp', 'webp'],
  audioExts: ['ogg', 'wav'],
  aliases: {},
  initialVariables: {},
}
const opts = createOptionsReader(DEFAULT_OPTIONS)
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"yuris-ystb\/1"/.test(String(t))
export const contextDirs = (o) => [opts(o).resDir]
export async function prepare({ options, files = [], texts = {}, toResourcePath = String, resourceResolve, mediaDir }) {
  if (mediaDir) texts = await completeJsonSamples({ texts, files, mediaDir }, (r) => /native-catalog\.json$/i.test(r))
  let metadata = null
  const priority=rel=>Number(/(?:^|\/)update(\d*)\//i.exec(rel)?.[1]||(/(?:^|\/)update\//i.test(rel)?1:0))
  for (const [,text] of Object.entries(texts).sort(([a],[b])=>priority(a)-priority(b)||a.localeCompare(b))) {
    try {
      const d = JSON.parse(text)
      if (d.format === 'yuris-catalog/1') {
        const programs=new Map((metadata?.programs||[]).map(p=>[p.name,p]));for(const p of d.programs||[])programs.set(p.name,p)
        const replay=new Map((metadata?.replay||[]).map(r=>[r.target.script+':'+r.label,r]));for(const r of d.replay||[])replay.set(r.target.script+':'+r.label,r)
        metadata={...metadata,...d,programs:[...programs.values()],replay:[...replay.values()]}
      }
    } catch {}
  }
  if(metadata?.profile==='external-text'){
    const language=opts(options).language==='auto'?'en':opts(options).language
    metadata={...metadata,programs:metadata.programs.filter(p=>!p.language||p.language===language),replay:metadata.replay.filter(r=>!r.language||r.language===language)}
  }
  if(metadata?.languageVariables){
    const language=opts(options).language==='auto'?'en':opts(options).language,folder={en:'en','zh-CN':'zhcn','zh-TW':'zhtw'}[language]
    files=files.filter(rel=>{const m=/(?:^|\/)(en|zhcn|zhtw)(?:\/)/i.exec(rel);return !m||m[1].toLowerCase()===folder})
  }
  // Native scripts often use a directory suffix (role/CG01) rather than a
  // basename. Preserve that directory before considering the legacy basename
  // fallback: several roles deliberately share CG01_01.png.
  const suffixes = new Map()
  for (const file of files.map(toResourcePath)) {
    const parts = String(file).replace(/\\/g, '/').split('/')
    for (let i = 0; i < parts.length - 1; i++) {
      const key = parts.slice(i).join('/').toLowerCase()
      if (!suffixes.has(key)) suffixes.set(key, new Set())
      suffixes.get(key).add(file)
    }
  }
  const resolveSuffix = (name) => {
    const hits = suffixes.get(String(name).toLowerCase())
    return hits?.size === 1 ? [...hits][0] : ''
  }
  const story = (metadata?.programs || []).filter(p=>!metadata?.languageVariables||!/(?:^|\/)_credit\.txt$/i.test(p.name)).map((p) => ({
      id: p.rel,
      title: p.name
        .split('/')
        .at(-1)
        .replace(/\.[^.]+$/, ''),
      script: p.rel,
    })),
    special = [],
    groups = new Map(),
    resolver = createIndexResolver({
      index: new Set(files.map(toResourcePath)),
      cfg: { ...resourceResolve, caseInsensitive: true },
    })
  for (const r of metadata?.replay || []) {
    const p = metadata.programs.find((p) => p.id === r.target.script)
    if (p) {
      const thumbName = r.thumb && 'cg/thumb_rp/' + r.thumb + (/\.[a-z0-9]+$/i.test(r.thumb) ? '' : '.png'),
        thumb =
          thumbName &&
          (resolver.resolve(thumbName) || resolveSuffix(thumbName) || resolver.resolveByName(r.thumb + '.png')),
        entry = {
          id: p.rel + '::' + r.label,
          title: r.label,
          script: p.rel + '::' + r.label,
          ...(thumb ? { thumb } : {}),
        }
      if (r.role || Number.isInteger(r.id)) {
        const roleId = r.role || r.id
        if (!groups.has(roleId)) {
          const group = {
            id: 'role:' + roleId,
            title: r.roleName || (metadata.replay.some((row) => row.role) ? '其他场景' : '角色 ' + r.id),
            children: [],
          }
          groups.set(roleId, group)
          special.push(group)
        }
        groups.get(roleId).children.push(entry)
      } else special.push(entry)
    }
  }
  for (const group of groups.values()) {
    const thumbs = [...new Set(group.children.map((c) => c.thumb).filter(Boolean))].slice(0, 6)
    if (thumbs.length) Object.assign(group, { thumb: thumbs[0], thumbs })
  }
  return {
    catalogTree: metadata
      ? {
          children: [
            { id: 'special', title: '特殊场景', children: special },
            { id: 'story', title: '剧情', children: story },
          ],
        }
      : null,
    initialVariables: metadata?.initialVariables || {},
    languageVariables: metadata?.languageVariables || null,
    forwarders: metadata?.forwarders || {},
    programs: metadata?.programs || [],
    nativeFace: metadata?.face || null,
    nativeFaceError: metadata?.faceError || '',
    imageOrigins: metadata?.origins || {},
    imageAliases: metadata?.aliases || {},
    opts: opts(options),
    resolver,
    resolveSuffix,
    hasIndex: files.length > 0,
  }
}
export const contextTextFilter = () => (rel) => /native-catalog\.json$/i.test(rel)
export const catalog = (ctx) => ctx?.catalogTree
function compileUtf8Choices(text,ctx,meta){
 const nodes=[],stats={messages:0,choices:0,raw:{},unresolved:{},warnings:[]};let branches=0
 const compile=(decisions,prefix=0)=>{
  if(++branches>64)throw Error('YU-RIS native selection branch limit (64)')
  const run=parse(text,{...ctx,_choiceRun:true,_decisions:decisions},meta),start=nodes.length
  Object.assign(stats.raw,run.stats.raw);Object.assign(stats.unresolved,run.stats.unresolved);stats.warnings.push(...run.stats.warnings)
  for(const step of run.steps.slice(prefix))nodes.push({...step,endStep:true,next:nodes.length+1})
  if(run.pendingChoice){const c=run.pendingChoice,at=nodes.length;stats.choices++;nodes.push({commands:[{op:'choice',numbered:false,var:c.key,options:c.captions.map((text,value)=>({value,segments:[{text}]}))}],endStep:true,next:at+1})
   const tests=c.captions.slice(0,-1).map((_,value)=>{const id=nodes.length;nodes.push({commands:[],test:{var:c.key,op:'==',value},yes:-1,no:-1});return id})
   const children=c.captions.map((_,value)=>compile([...decisions,value],run.steps.length))
   for(let i=0;i<tests.length;i++){nodes[tests[i]].yes=children[i];nodes[tests[i]].no=tests[i+1]??children.at(-1)}
  }else{if(nodes.length===start)nodes.push({commands:[],next:-1});nodes.at(-1).next=-1}
  return start
 };compile([])
 stats.warnings=[...new Map(stats.warnings.map(w=>[JSON.stringify(w),w])).values()]
 const result=compileReadGraph(nodes,{maxPasses:8,maxCommands:400000,stats});stats.messages=result.steps.reduce((n,s)=>n+s.commands.filter(c=>c.op==='text'&&c.segments?.length).length,0);return result
}
export function parse(text, ctx = {}, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'yuris-ystb/1') throw Error('Not YU-RIS YSTB')
  if(d.encoding==='utf-8'&&!d.externalText&&!ctx._choiceRun)return compileUtf8Choices(text,ctx,meta)
  let choiceIndex=0,pendingChoice=null
  const o = ctx.opts || opts(meta.options),
    textDecoder = new TextDecoder(d.encoding || 'shift-jis'),
    expr = (hex,vars,options={}) => yurisExpr(hex,vars,{encoding:d.encoding||'shift_jis',...options}),
    stage = d.stage || o.stage,
    steps = [],
    stats = { messages: 0, raw: {}, unresolved: {}, warnings: [] }
  let pending = [],
    imageRequest = null,
    primaryBackground = false,
    speaker = '',
    selected = 'BG',
    pc = meta.scene ? (d.labels?.find((l) => l.name === meta.scene)?.pc ?? -1) : 0,
    variables = { ...ctx.initialVariables, ...o.initialVariables }
  if(d.encoding==='utf-8' && ctx.languageVariables){
    const language=o.language==='auto'?'en':o.language
    for(const [name,key] of Object.entries(ctx.languageVariables))variables[key]=Number(name===language)
    if(!(language in ctx.languageVariables))throw Error('YU-RIS language unavailable: '+language)
  }
  const state = new Map(),
    bodies = new Map(),
    poses = new Map(),
    properties = {},
    propertyMotions = {},
    stack = [],
    branches = []
  let textCamera={x:0,y:0,z:0},motionSequence = 0
  const emit = (c) => pending.push(c),
    finish = () => {
      if (pending.length) {
        steps.push({ index: steps.length, commands: nativeVoiceCommands(pending, 'yuris:line:', steps.length) })
        pending = []
      }
    },
    raw = (c, what) => {
      stats.raw[what] = (stats.raw[what] || 0) + 1
      emit({ op: 'raw', cmd: 'yuris:' + what, args: `${d.name} @${c.at} line ${c.line} opcode ${c.op}` })
      if (stats.warnings.length < 200)
        stats.warnings.push({
          script: d.name,
          offset: c.at,
          line: c.line,
          opcode: c.op,
          step: steps.length,
          reason: what,
        })
    }
  const find = (file, exts) => {
    file = String(file || '').replace(/\\/g, '/')
    if (!file) return ''
    const alias = o.aliases[file] || ctx.imageAliases?.[file] || file
    const candidates = [alias, ...exts.map((e) => alias + '.' + e)]
    for (const n of candidates) {
      const hit = ctx.resolver?.resolve(n) || ctx.resolveSuffix?.(n)
      if (hit) return hit
    }
    // A directory-qualified reference must not silently pick another role's
    // same-named asset when the requested directory is missing.
    if (!alias.includes('/'))
      for (const n of candidates) {
        const hit = ctx.resolver?.resolveByName(n)
        if (hit) return hit
      }
    if (ctx.hasIndex) stats.unresolved[file] = (stats.unresolved[file] || 0) + 1
    return ctx.hasIndex ? '' : file
  }
  const emitLayer = (slot, spec) => {
    const body = bodies.get(slot)
    if (body)
      for (const [i, part] of (Array.isArray(body) ? body : [body]).entries())
        emit({
          ...spec,
          ...part,
          slot: spec.slot + (i ? ':part' + i : ':body'),
          z: spec.z - 0.001 * ((Array.isArray(body) ? body.length : 1) - i),
        })
    emit(spec)
  }
  const removeLayer = (slot) => {
    if (slot === 'BG' && primaryBackground) {
      emit({ op: 'bgoff' })
      primaryBackground = false
    }
    emit({ op: 'overlayOff', slot: 'yuris:' + slot })
    emit({ op: 'overlayOff', prefix: 'yuris:' + slot + ':' })
    state.delete(slot)
    bodies.delete(slot)
    poses.delete(slot)
  }
  const clearProperties = () => {
    for (const key of Object.keys(properties)) delete properties[key]
    for (const key of Object.keys(propertyMotions)) delete propertyMotions[key]
    imageRequest = null
  }
  const project = (p) => {
    // ERIS depth: camera distance 0/100/200 -> 400%/200%/100%.
    const zoom = 4 * 2 ** (-p.depth / 100)
    return { x: p.x * zoom, y: p.y * zoom, scaleX: p.scaleX * zoom, scaleY: p.scaleY * zoom, alpha: p.alpha }
  }
  const place = (slot, spec, placement) => {
    const previous = poses.get(slot) || { x: 0, y: 0, depth: 200, scaleX: 1, scaleY: 1, alpha: 1 }
    const next = { ...previous, ...placement },
      timed = Object.keys(placement).some((k) => propertyMotions[k]?.seconds > 0)
    const out = { ...spec, ...project(next) }
    if (timed) {
      const channels = Object.fromEntries(
        Object.keys(previous).map((key) => {
          const m = propertyMotions[key]
          return [
            key,
            {
              from: m?.seconds > 0 ? (m.from ?? previous[key]) : next[key],
              to: next[key],
              seconds: m?.seconds || 0,
              ease: m?.ease || 0,
            },
          ]
        }),
      )
      const start = project(Object.fromEntries(Object.entries(channels).map(([k, v]) => [k, v.from])))
      out.motion = {
        key: `yuris:${d.name || d.id}:${motionSequence++}`,
        projection: 'eris-depth',
        channels,
        from: [start.x, start.y],
        to: [out.x, out.y],
        fromScale: [start.scaleX, start.scaleY],
        toScale: [out.scaleX, out.scaleY],
        fromAlpha: start.alpha,
        toAlpha: out.alpha,
        seconds: Math.max(...Object.values(channels).map((c) => c.seconds)),
      }
    } else if (Object.keys(placement).length) out.motion = null
    poses.set(slot, next)
    return out
  }
  const imageOrigin = (file) => {
    const lower = String(file).toLowerCase(),
      origins = ctx.imageOrigins || {},
      key = Object.keys(origins)
        .filter((k) => lower.startsWith(k.toLowerCase()))
        .sort((a, b) => b.length - a.length)[0]
    return key ? origins[key] : undefined
  }
  const layer = (slot, file, kind, placement = {}) => {
    const parts =
      kind === 'stand'
        ? String(file || '')
            .split('>')
            .filter(Boolean)
        : [file]
    const src = find(parts.at(-1), o.imageExts)
    if (!src) return
    if (slot === 'BG' && primaryBackground) {
      emit({ op: 'bgoff' })
      primaryBackground = false
    }
    const previous = state.get(slot),
      spec = place(
        slot,
        {
          ...previous,
          op: 'overlay',
          slot: 'yuris:' + slot,
          src,
          stage,
          fit: 'none',
          origin: imageOrigin(parts.at(-1)) || imageOrigin(parts[0]),
          z: previous?.z ?? (kind === 'stand' ? 10 + state.size : 1),
          kind,
          cg: kind === 'cg',
        },
        placement,
      )
    // E-ris registers the body with SPC.DEF.SET. The longer expression name
    // names a separate transparent overlay, not a complete standing portrait.
    const base =
      kind === 'stand' &&
      Object.keys(ctx.imageAliases || {})
        .filter((key) =>
          String(file)
            .toLowerCase()
            .startsWith(key.toLowerCase() + '_'),
        )
        .sort((a, b) => b.length - a.length)[0]
    const bodySrc = base ? find(base, o.imageExts) : ''
    if (parts.length > 1) {
      emit({ op: 'overlayOff', prefix: spec.slot + ':' })
      bodies.set(
        slot,
        parts
          .slice(0, -1)
          .map((part) => ({ src: find(part, o.imageExts), origin: imageOrigin(part) || spec.origin }))
          .filter((part) => part.src),
      )
    } else if (bodySrc && bodySrc !== src) {
      bodies.set(slot, { src: bodySrc, origin: imageOrigin(base) || spec.origin })
    } else {
      if (bodies.has(slot)) emit({ op: 'overlayOff', prefix: spec.slot + ':' })
      bodies.delete(slot)
    }
    state.set(slot, spec)
    emitLayer(slot, spec)
  }
  let end = 0
  if (pc < 0) throw Error('YU-RIS label missing: ' + meta.scene)
  for (; pc < d.commands.length && end++ < o.maxInstructions; pc++) {
    const c = d.commands[pc]
    let args = {}
    for (const a of c.args) {
      if (c.name === 'WORD') {
        args[a.name] = textDecoder.decode(Buffer.from(a.hex, 'hex'))
        continue
      }
      try {
        args[a.name] = expr(a.hex, variables)
      } catch {
        args[a.name] = undefined
      }
    }
    if (c.name === 'WORD' || d.encoding==='utf-8' && c.name==='_') {
      let body = Object.values(args).join('')
      // ERIS emits interpolated names as WORD, _, WORD within one native
      // line. They must not create extra pages or lose the expression token.
      if (d.commands[pc + 1]?.name === '_') {
        while (['_', 'WORD'].includes(d.commands[pc + 1]?.name)) {
          const fragment = d.commands[++pc]
          if (fragment.name === 'WORD')
            body += fragment.args.map((a) => textDecoder.decode(Buffer.from(a.hex, 'hex'))).join('')
          else
            for (const a of fragment.args) {
              try {
                body += String(expr(a.hex, variables) ?? '')
              } catch {
                raw(fragment, 'unresolved-inline-text')
              }
            }
        }
      }
      const m = /^【([^】]+)】/.exec(body)
      speaker = m ? m[1] : ''
      if (m) body = body.slice(m[0].length)
      emit({ op: 'speaker', segments: speaker ? [{ text: speaker }] : [] })
      emit({ op: 'text', segments: [{ text: body }] })
      stats.messages++
      finish()
    } else if (c.name === 'LET') {
      try {
        if (c.args.length % 2) throw Error('odd assignment operands')
        for (let i = 0; i < c.args.length; i += 2) {
          const a = c.args[i],
            key = expr(a.hex, variables, { reference: true }),
            value = expr(c.args[i + 1].hex, variables),
            old = variables[key] ?? 0
          if (!key) throw Error('invalid assignment target')
          const operations = [
            () => value,
            () => old + value,
            () => old - value,
            () => old * value,
            () => old / value,
            () => old % value,
            () => old & value,
            () => old | value,
            () => old ^ value,
          ]
          if (!operations[a.assign]) throw Error('unknown assignment')
          variables[key] = operations[a.assign]()
        }
      } catch (error) {
        raw(c, 'assignment:' + error.message)
        break
      }
    } else if (c.name === 'IF') {
      let condition
      try {
        condition = expr(c.args[0].hex, variables)
      } catch {
        raw(c, 'unresolved-condition')
        break
      }
      const otherwise = c.args[1]?.size,
        stop = c.args[2]?.size
      if (!Number.isInteger(stop) || stop <= pc || stop >= d.commands.length) {
        raw(c, 'invalid-if-target')
        break
      }
      if (condition) branches.push({ stop, taken: true })
      else if (otherwise) {
        branches.push({ stop, taken: false })
        pc = otherwise - 1
      } else pc = stop
    } else if (c.name === 'ELSE') {
      const branch = branches.at(-1)
      if (!branch) {
        raw(c, 'unmatched-else')
        break
      }
      if (branch.taken) {
        branches.pop()
        pc = branch.stop
      } else {
        let condition = true
        try {
          if (c.args[0]?.hex) condition = expr(c.args[0].hex, variables)
        } catch {
          raw(c, 'unresolved-condition')
          break
        }
        if (condition) branch.taken = true
        else if (c.args[1]?.size) pc = c.args[1].size - 1
        else {
          branches.pop()
          pc = branch.stop
        }
      }
    } else if (c.name === 'IFEND') {
      if (branches.at(-1)?.stop === pc) branches.pop()
    } else if (['LABEL', 'RETURNCODE', 'PREP', 'IFBLEND'].includes(c.name)) continue
    else if (c.name === 'END') break
    else if (c.name === 'RETURN') {
      if (stack.length) pc = stack.pop()
      else break
    } else if (c.name === 'GOSUB' || c.name === 'GO') {
      let label = args['#']
      const wrapper = ctx.forwarders?.[label]
      if (wrapper) {
        try {
          const scope = { ...variables }
          for (const [key, value] of Object.entries(args)) {
            const m = /^P(INT|FLT|STR)(\d*)$/.exec(key)
            if (m) scope[{ STR: '36:55', INT: '64:53', FLT: '64:54' }[m[1]] + '[' + (m[2] || '1') + ']'] = value
          }
          const mapped = Object.fromEntries(wrapper[0].args.map((a) => [a.name, expr(a.hex, scope)]))
          for (const assignment of wrapper.slice(1)) {
            if (assignment.name !== 'LET' || assignment.args.length % 2) throw Error('unsafe forwarding macro')
            for (let i = 0; i < assignment.args.length; i += 2) {
              const a = assignment.args[i]
              if (a.assign !== 0) throw Error('unsupported forwarding assignment')
              const key = expr(a.hex, scope, { reference: true })
              if (!key) throw Error('invalid forwarding assignment')
              variables[key] = scope[key] = expr(assignment.args[i + 1].hex, scope)
            }
          }
          args = mapped
          label = args['#']
        } catch (error) {
          raw(c, 'forwarding-call:' + label + ':' + error.message)
          continue
        }
      }
      const v = (n) =>
        Object.entries(args).find(([key]) => new RegExp('^P(?:INT|FLT|STR)' + (n === 1 ? '' : n) + '$').test(key))?.[1]
      if (typeof label !== 'string') {
        raw(c, 'dynamic-call')
        continue
      }
      if(d.encoding==='utf-8'&&label==='ES.SEL.GO'){
        let captions=Object.entries(args).filter(([k,v])=>/^PSTR[0-9]*$/.test(k)&&typeof v==='string'&&v).map(([,v])=>v)
        const nearby=d.commands.slice(pc+1,pc+40),translated=nearby.find(row=>row.name==='GOSUB'&&row.args.some(a=>{try{return expr(a.hex,variables)==='ES.SEL.SET'}catch{return false}}))
        if(translated&&captions.length){const texts=translated.args.filter(a=>/^PSTR/.test(a.name)).map(a=>{try{return expr(a.hex,variables)}catch{return''}}),language=o.language==='auto'?'en':o.language,index=['en','zh-TW','zh-CN'].indexOf(language),set=texts.slice(Math.max(0,index)*captions.length,(Math.max(0,index)+1)*captions.length);if(set.length===captions.length&&set.every(Boolean))captions=set}
        const candidates=new Map();for(const row of d.commands.slice(pc+1)){if(row.name!=='IF')continue;const m=/^480300([0-9a-f]{6})420100([0-9a-f]{2})3d0000$/i.exec(row.args[0]?.hex||'');if(!m)continue;const n=parseInt(m[2],16);if(n>=captions.length)continue;const bytes=Buffer.from(m[1],'hex'),key=bytes[0]+':'+bytes.readUInt16LE(1);if(!candidates.has(key))candidates.set(key,new Set());candidates.get(key).add(n)}
        const key=[...candidates].find(([,values])=>values.has(0))?.[0]
        if(!key||captions.length<2){raw(c,'choice-state-unresolved');continue}
        const selected=ctx._decisions?.[choiceIndex++];if(selected===undefined){pendingChoice={key:'yuris:choice:'+choiceIndex,captions};break}
        if(!Number.isInteger(selected)||selected<0||selected>=captions.length)throw Error('YU-RIS native selection invalid');variables[key]=selected
      }else if(d.encoding==='utf-8'&&['ES.SEL.N','ES.SEL.SET'].includes(label)){
        // Language-specific captions were folded into the native selection above.
      }else if(d.externalText && label==='_reader.camera'){
        const instruction=String(v(1)),m=/^CM\.(Z|2|S)(XYZ|XY|XZ|YZ|X|Y|Z)$/.exec(instruction),keys=m?.[2].toLowerCase().split('')||[],n=keys.length,values=Array.from({length:n},(_,i)=>Number(v(i+2+(m?.[1]==='2'?n:0))))
        const previous={...textCamera};for(let i=0;i<n;i++)if(Number.isFinite(values[i]))textCamera[keys[i]]=values[i]+(m[1]==='S'?previous[keys[i]]:0)
        const project=c=>{const scale=2**(c.z/100);return[-c.x*scale,-c.y*scale,scale]},seconds=Math.max(0,Math.min(120,(Number(v(2+(m?.[1]==='2'?2*n:n)))||0)/1000))
        emit({op:'camera',from:project(previous),to:project(textCamera),seconds})
      }else if(d.externalText && label==='_reader.sound.stop'){
        const op={BGM:'bgmStop',SE:'seStop',VO:'voiceStop'}[v(1)];if(op)emit({op});else raw(c,'sound-stop-kind')
      }else if(d.externalText && label==='_reader.bgvoice'){
        const src=find(v(2),o.audioExts);if(src)emit({op:'bgvoice',slot:'yuris:text:'+v(1),src,loop:true})
      }else if(d.externalText && label==='_reader.bgvoice.stop'){
        const name=String(v(1)).replace(/\.STOP.*$/i,'');emit({op:'bgvoiceOff',...(/ALL$/i.test(String(v(1)))?{prefix:'yuris:text:'}:{slot:'yuris:text:'+name})})
      }else if (['eris','eris-text'].includes(o.runtime) && ['MAC.BG', 'MAC.EV'].includes(label)) {
        const f = v(1)
        // Native MAC.BG / MAC.EV finish with DELALL keeping only BG.
        // This includes portraits and their separately registered bodies.
        for (const slot of state.keys()) removeLayer(slot)
        clearProperties()
        if (typeof f === 'string' && /black|white/i.test(f) && !find(f, o.imageExts)) {
          emit({ op: 'bg', color: /white/i.test(f) ? [255, 255, 255] : [0, 0, 0] })
          primaryBackground = true
        } else if (f) {
          const src = find(f, o.imageExts)
          if (src) {
            emit({ op: 'bg', src, cg: label === 'MAC.EV' })
            primaryBackground = true
          }
        }
      } else if (['eris','eris-text'].includes(o.runtime) && label === 'es.FACE') {
        const face = ctx.nativeFace,
          file = String(v(1) || ''),
          slot = 'yuris:ui:face'
        if (!file) {
          emit({ op: 'overlayOff', slot })
          continue
        }
        if (!face) {
          raw(c, 'face-definition:' + (ctx.nativeFaceError || 'absent'))
          continue
        }
        const rule = face.rules.find((r) => file.toLowerCase().startsWith(r.prefix.toLowerCase())),
          qualified = face.directory + (rule?.directory || '') + file,
          src = find(qualified, o.imageExts)
        if (!src) {
          emit({ op: 'overlayOff', slot })
          stats.nativeMissing ??= {}
          stats.nativeMissing.face = (stats.nativeMissing.face || 0) + 1
          continue
        }
        const x = face.x + (rule?.x || 0),
          y = face.y + (rule?.y || 0)
        emit({
          op: 'overlay',
          slot,
          src,
          stage,
          fit: 'none',
          anchor: [0, 0],
          x: x - stage[0] / 2,
          y: y - stage[1] / 2,
          z: face.z,
          kind: 'ui',
          ...(face.fadeRight ? { fadeRight: face.fadeRight } : {}),
          crossfade: true,
          fade: 0.15,
        })
      } else if (['eris','eris-text'].includes(o.runtime) && label === 'es.SND') {
        const mode = Number(v(1)),
          file = v(2)
        if (file) {
          const src = find(file, o.audioExts)
          if (src) emit({ op: mode >= 20 && mode < 30 ? 'voice' : mode >= 10 && mode < 20 ? 'se' : 'bgm', src })
        } else if (mode < 10) emit({ op: 'bgmStop' })
      } else if (['eris','eris-text'].includes(o.runtime) && ['MAC.FIN', 'MAC.FOUT'].includes(label)) {
        emit({
          op: 'fade',
          to: label === 'MAC.FIN' ? 'clear' : /white/i.test(String(v(3))) ? 'white' : 'black',
          seconds: Math.min(o.maxWait, Number(v(1) || 0) / 1000),
        })
      } else if (['eris','eris-text'].includes(o.runtime) && label === 'es.STEXEC') {
        selected = String(v(1) || 'character')
        if (v(2) === '') {
          removeLayer(selected)
          clearProperties()
          continue
        }
        // TIME is argument 3; X/Y/Z are optional arguments 4/5/6. Omitting
        // them on a new expression keeps the sprite's current placement.
        const placement = { ...properties }
        for (const [n, key] of [
          [4, 'x'],
          [5, 'y'],
          [6, 'depth'],
        ])
          if (Number.isFinite(v(n)) && v(n) !== -999999999) placement[key] = v(n)
        layer(selected, v(2), 'stand', placement)
        clearProperties()
      } else if (['eris','eris-text'].includes(o.runtime) && label === 'es.SP.SET.SET') {
        selected = String(v(1) || 'BG')
        // SP property setters build a transaction; SET.SET chooses its target.
        // Applying them to the previous STEXEC target can fade/move the wrong
        // person when two characters are present (RP_012 line 786 onward).
        const old = state.get(selected)
        if (imageRequest) {
          const kind =
            imageRequest.kind || (/^char/i.test(selected) ? 'stand' : /^BG(?:F)?$/i.test(selected) ? 'bg' : 'cg')
          if (imageRequest.kind === 'stand' && imageRequest.file === '') removeLayer(selected)
          else layer(selected, imageRequest.file, kind, properties)
        } else if (old && Object.keys(properties).length) {
          const spec = place(selected, old, properties)
          state.set(selected, spec)
          emitLayer(selected, spec)
        }
        clearProperties()
      } else if (['eris','eris-text'].includes(o.runtime) && label === 'es.SP.ST.SET' && Number(v(1)) === 5) {
        imageRequest = { file: v(2), kind: 'stand' }
      } else if (['eris','eris-text'].includes(o.runtime) && label === 'es.SP.CG.SET') {
        imageRequest = { file: v(2) }
      } else if (['eris','eris-text'].includes(o.runtime) && label === 'es.SP.DEL.SET') {
        const slot = String(v(1) || selected)
        removeLayer(slot)
      } else if (['eris','eris-text'].includes(o.runtime) && label === 'es.SP.DELALL.SET') {
        const keep = new Set([v(1), v(2), v(3), v(4)].filter((x) => typeof x === 'string' && x))
        for (const slot of state.keys()) if (!keep.has(slot)) removeLayer(slot)
        if (primaryBackground && !keep.has('BG')) removeLayer('BG')
      } else if (['eris','eris-text'].includes(o.runtime) && /^es\.SP\.(XY|XZ|YZ|XYZ|BXY)\.SET$/.test(label)) {
        const kind = label.split('.')[2],
          keys = {
            XY: ['x', 'y'],
            XZ: ['x', 'depth'],
            XYZ: ['x', 'y', 'depth'],
            YZ: ['y', 'depth'],
            BXY: ['scaleX', 'scaleY'],
          }[kind],
          convert = (n) => (kind === 'BXY' ? n / 100 : n)
        for (let i = 0; i < keys.length; i++) {
          const value = v(i + keys.length + 1),
            from = v(i + 1)
          if (!Number.isFinite(value)) {
            raw(c, 'dynamic-layer-property')
            continue
          }
          properties[keys[i]] = convert(value)
          propertyMotions[keys[i]] = {
            from: Number.isFinite(from) && from !== -999999999996 ? convert(from) : undefined,
            seconds: Math.min(120, Math.max(0, Number(v(keys.length * 2 + 1)) || 0) / 1000),
            ease: Number(v(keys.length * 2 + 2)) || 0,
          }
        }
      } else if (['eris','eris-text'].includes(o.runtime) && /^es\.SP\.(X|Y|A|Z|BX|BY)\.SET$/.test(label)) {
        const k = label.split('.')[2],
          value = v(2)
        if (Number.isFinite(value)) {
          const key = { X: 'x', Y: 'y', A: 'alpha', Z: 'depth', BX: 'scaleX', BY: 'scaleY' }[k]
          const convert = (n) =>
            k === 'A' ? Math.max(0, Math.min(1, n / 256)) : k === 'BX' || k === 'BY' ? n / 100 : n
          properties[key] = convert(value)
          let from
          const first = c.args.find((a) => /^P(?:INT|FLT|STR)$/.test(a.name))
          if (first) {
            try {
              const value = expr(first.hex)
              if (Number.isFinite(value) && value !== -999999999996) from = convert(value)
            } catch {
              if (Number(v(3)) > 0) raw(c, 'motion-start-from-current')
            }
          }
          propertyMotions[key] = {
            from,
            seconds: Math.min(120, Math.max(0, Number(v(3)) || 0) / 1000),
            ease: Number(v(4)) || 0,
          }
          if (propertyMotions[key].seconds > 0) {
            if (Number.isFinite(v(5)) && v(5) !== 1) raw(c, 'motion-repeat:' + v(5))
            if (Number.isFinite(v(4)) && ![0, 1, 2, 3, 4].includes(v(4))) raw(c, 'motion-easing:' + v(4))
          }
        } else raw(c, 'dynamic-layer-property')
      } else if (['eris','eris-text'].includes(o.runtime) && label === 'es.WA.SET') {
        emit({ op: 'wait', seconds: Math.min(o.maxWait, Math.max(0, Number(v(1)) || 0) / 1000) })
      } else if (['eris','eris-text'].includes(o.runtime) && label === 'es.SP.WA.SET') {
        const seconds = state.get(String(v(1) || selected))?.motion?.seconds || 0
        if (seconds > 0) emit({ op: 'wait', seconds: Math.min(o.maxWait, seconds) })
      } else if (d.labels?.some((l) => l.name === label && l.script === d.id)) {
        const target = d.labels.find((l) => l.name === label && l.script === d.id)
        if (c.name === 'GOSUB') stack.push(pc)
        pc = target.pc - 1
      } else if (['eris','eris-text'].includes(o.runtime) && /^GO\.TITLE(?:\.|$)/i.test(label)) {
        stats.nativeReturn = label
        break
      } else if(d.externalText && /^[a-z]+[0-9]?[MLS]?$/i.test(label) && !/^(?:FIN|FOUT|RETURN)$/i.test(label)){
        const key=label.replace(/[MLS]$/,'').toUpperCase(),file=v(1)
        if(file==='')removeLayer(key)
        else if(typeof file==='string')layer(key,file,'stand',Number.isFinite(v(2))?{x:v(2)}:{})
        else raw(c,'call:'+label)
      } else if(d.externalText && ctx.programs?.some(p=>p.name.split('/').at(-1).replace(/\.txt$/i,'')===label)){
        const target=ctx.programs.find(p=>p.name.split('/').at(-1).replace(/\.txt$/i,'')===label);emit({op:'goto',script:target.rel.split('/').at(-1)})
      } else raw(c, 'call:' + label)
    } else if (c.name === 'CG') {
      if (args.FILE) {
        const slot = String(args.ID ?? args.IDNO ?? selected)
        layer(slot, args.FILE, 'stand')
      }
    } else if (c.name === 'CGEND') {
      const slot = String(args.ID ?? args.IDNO ?? selected)
      removeLayer(slot)
    } else if (c.name === 'SOUND') {
      const src = find(args.FILE, o.audioExts)
      if (src) emit({ op: 'se', src })
    } else if (c.name === 'WAIT') {
      emit({ op: 'wait', seconds: Math.min(o.maxWait, Math.max(0, Number(args.TIME) || 0) / 1000) })
    } else if (c.name === 'IF' || c.name === 'ELSE' || c.name === 'LOOP') {
      raw(c, 'control-flow:' + c.name)
      break
    } else raw(c, c.name)
  }
  if (end >= o.maxInstructions) raw(d.commands[Math.min(pc, d.commands.length - 1)], 'instruction-limit')
  finish()
  if (!stats.messages && !pendingChoice)
    throw Error(`YU-RIS ${d.name}: no reachable dialogue; inspect unsupported instruction diagnostics`)
  return { steps, stats, ...(pendingChoice?{pendingChoice}:{}) }
}
export const yurisAdapter = {
  id: ADAPTER_ID,
  label: 'YU-RIS YSTB / E-ris（开发中）',
  sniff,
  prepare,
  parse,
  contextDirs,
  contextTextFilter,
  catalog,
  sceneInPath: true,
  contextWalkLimit: 800000,
  sceneThumbs: true,
}
