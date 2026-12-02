import { interactionChoices } from '../interaction-choices.mjs'
import { initialState, applyCommand } from '../../../static/gal-engine.js'
const labels = { head: '头部', lip: '嘴部', bust: '胸部', hip: '下身' },
  animations = { head: 'touch_head', lip: 'touch_lips', bust: 'touch_bust', hip: 'touch_crotch' },
  parts = Object.keys(labels)
export function wadvInteraction(d, ctx, meta, parseTable) {
  const source = ctx.sourceTables?.[d.sourceId]
  if (!source) throw Error('WAdvSystem interaction source table missing: ' + d.sourceId)
  const parsed = parseTable({ id: d.sourceId, table: source }, ctx, { stopRow: d.row }),
    state = initialState()
  for (const step of parsed.steps) for (const c of step.commands) applyCommand(state, c)
  const initial = Object.values(state.spines).map((s) => ({ op: 'spine', ...s }))
  if (state.bg)
    initial.unshift({
      op: 'overlay',
      slot: 'wadv:bg',
      ...state.bg,
      under: true,
      stage: ctx.stage,
      rect: [0, 0, ...ctx.stage],
    })
  const table = ctx.touch[d.touchId],
    key = 'wadv-touch:' + d.id + ':',
    bounds = {},
    areas = []
  for (const part of parts) {
    const texts = table[part + '_mes'] || [],
      counter = key + part
    bounds[counter] = { min: 0, max: 10, mode: 2 }
    initial.push({ op: 'set', var: counter, value: 0 })
    const commands = [{ op: 'set', var: key + 'pick', valueVar: counter }]
    for (let i = 0; i < texts.length; i++)
      if (texts[i]) {
        const when = [{ var: key + 'pick', op: '===', value: i }]
        commands.push({ op: 'set', var: counter, calc: 'add', value: 1, when })
        if (table.type === 1)
          for (const other of parts) if (other !== part) commands.push({ op: 'set', var: key + other, value: 0, when })
        for (const spec of initial.filter((c) => c.op === 'spine' && c.slot.startsWith('wadv:actor:' + d.slot + ':'))) {
          const model = Object.values(ctx.models).find((m) => m.skel === spec.skel),
            anim = animations[part]
          if (model.animations.some((a) => a.name === anim)) commands.push({ ...spec, anim, loop: false, restart: true, when })
        }
        const voice = table[part + '_voice']?.[i]
        if (voice) {
          const src = ctx.media['voice/' + voice.toLowerCase()]
          if (!src) throw Error('WAdvSystem touch voice absent: ' + voice)
          commands.push({ op: 'voice', src, when })
        }
        commands.push({ op: 'text', segments: [{ text: texts[i] }], when })
        if (i + 1 === table[part + '_count']?.[0]) {
          const target = table[part + '_scene']?.[0],
            scene = target && ctx.byId[target.split(':')[0].toLowerCase()]
          if (!scene) throw Error('WAdvSystem touch destination absent: ' + target)
          commands.push({
            op: 'interactionNavigate',
            node:
              's:' +
              scene.script.replace(ctx.options.dir + '/script/', '') +
              (target.includes(':') ? '::' + target.split(':').slice(1).join(':') : ''),
            when,
          })
        }
      }
    const firstEmpty = texts.findIndex(t => !t)
    if (texts.some(Boolean)) areas.push({
      choiceWhen: [{ var: counter, op: '<', value: firstEmpty < 0 ? texts.length : firstEmpty }],
      id: part, title: labels[part], buttonOnly: true, replies: [], commands,
      ...(meta.config?.player?.interactionMode === 'choices' && Array.isArray(meta.config.player.interactionExtraTriggers) ? {
      repeatReplies: texts.flatMap((text,i) => text ? [commands.filter(c =>
        !['set','interactionNavigate'].includes(c.op) && c.when?.some(w => w.var === key + 'pick' && w.value === i)
      ).map(c => ({...c,when:(c.when||[]).filter(w=>w.var!==key+'pick')}))] : []),
      } : {}),
    })
  }
  const finish = state.vars['wadv:finish-enabled']
  if (typeof finish === 'string') {
    const [id, label] = finish.split(':'),
      scene = ctx.byId[id.toLowerCase()]
    if (!scene) throw Error('WAdvSystem finish destination absent: ' + finish)
    areas.push({
      id: 'finish',
      title: '结束互动',
      buttonOnly: true,
      replies: [],
      commands: [
        {
          op: 'interactionNavigate',
          node: 's:' + scene.script.replace(ctx.options.dir + '/script/', '') + (label ? '::' + label : ''),
        },
      ],
    })
  }
  if (!areas.length) throw Error('WAdvSystem touch definition has no original replies')
  const role = {
      id: d.id,
      title: table.name || d.id,
      characterId: 'native',
      characterTitle: table.name || '角色',
      sceneId: d.id,
      sceneTitle: d.sourceId,
      model: { commandModel: 'wadv:' + d.id, initialCommands: initial, nativeStateBounds: bounds },
      tools: [{ id: 'touch', title: '触摸', areas }],
      faces: [],
      outfits: [],
      hitAreas: [],
    },
    result = {
      steps: [{ index: 0, commands: initial }],
      stats: { unresolved: {}, notes: ['触摸次数、部位重置和剧情阈值使用原生表；不读写游戏存档'] },
    }
  if (meta.scene === 'cover') return result
  if (meta.config?.player?.interactionMode === 'choices') {
    const sourceScene = ctx.byId[d.sourceId.toLowerCase()]
    const returnNode = meta.inlineCall ? null : 's:' + sourceScene.script.replace(ctx.options.dir + '/script/', '') + '::row-' + (d.row + 1)
    return { ...result, steps: interactionChoices({
      id: d.id, initial: initial.map(c=>c.slot==='wadv:bg' ? {op:'bg',src:c.src,color:c.color} : c),
      areas, rounds: meta.config.player.interactionRounds, returnNode,
      extraTriggers: meta.config.player.interactionExtraTriggers,
    }) }
  }
  return {
    ...result,
    interaction: {
      format: 'gal-interaction/1',
      initialRole: d.id,
      roles: [role],
      destinations: ctx.scenes
        .filter((s) => s.kind === 'interaction')
        .map((s) => ({ id: s.id, title: s.sourceId, node: 's:' + s.script.replace(ctx.options.dir + '/script/', '') })),
      diagnostics: [],
    },
  }
}
