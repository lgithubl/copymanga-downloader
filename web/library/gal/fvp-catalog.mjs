// Native call-graph catalog: story functions are referenced by the route
// dispatcher and its developer chapter selector. Replay functions additionally
// occur together in the gallery dispatcher. No game offsets are hardcoded.
export function fvpCatalog(program) {
  const candidates = new Map(
      program.functions
        .filter(
          (fn) =>
            !fn.args &&
            fn.strings.filter(
              (s) => /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(s.text) && s.text.length > 4,
            ).length >= 4,
        )
        .map((fn) => [fn.at, fn]),
    ),
    inbound = new Map(),
    dispatchers = new Map()
  for (const ins of program.instructions.values())
    if (ins.op === 2 && candidates.has(ins.args[0])) {
      const callers = inbound.get(ins.args[0]) || new Set()
      callers.add(ins.function)
      inbound.set(ins.args[0], callers)
      const children = dispatchers.get(ins.function) || new Set()
      children.add(ins.args[0])
      dispatchers.set(ins.function, children)
    }
  const scenes = [...candidates.values()].filter((fn) => (inbound.get(fn.at)?.size || 0) >= 2),
    sceneSet = new Set(scenes.map((fn) => fn.at)),
    galleries = [...dispatchers]
      .filter(
        ([, children]) =>
          children.size >= 8 && [...children].every((at) => sceneSet.has(at) && (inbound.get(at)?.size || 0) >= 3),
      )
      .sort((a, b) => b[1].size - a[1].size)
  return { scenes, replay: galleries[0]?.[1] || new Set(), galleryDispatcher: galleries[0]?.[0] ?? null }
}
