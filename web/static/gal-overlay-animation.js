// Declarative timelines only: no game JS is executed. Time is seconds.
export function transformPose(motion, seconds) {
  const m = motion
  if (!m) return null
  if (m.projection === 'eris-depth' && m.channels) {
    const pose = {}
    let moving = false
    for (const key of ['x', 'y', 'depth', 'scaleX', 'scaleY', 'alpha']) {
      const c = m.channels[key]
      if (!c || ![c.from, c.to, c.seconds].every(Number.isFinite)) return null
      const elapsed = seconds - Math.max(0, Number(m.delay) || 0)
      const p = m.done ? 1 : c.seconds > 0 ? Math.max(0, Math.min(1, elapsed / c.seconds)) : 1
      // Preserve the native acceleration direction; curves are approximations
      // of the documented fast/slow modes, not the proprietary MATH3D runtime.
      const eased = c.ease === 1 ? 1 - (1 - p) ** 2 : c.ease === 2 ? p * p : c.ease === 3 ? p * p * (3 - 2 * p) : c.ease === 4 ? (p < .5 ? Math.sqrt(p * .5) : 1 - Math.sqrt((1 - p) * .5)) : p
      pose[key] = c.from + (c.to - c.from) * eased
      moving ||= p < 1
    }
    const zoom = 4 * 2 ** (-pose.depth / 100)
    return { x: pose.x * zoom, y: pose.y * zoom, scaleX: pose.scaleX * zoom, scaleY: pose.scaleY * zoom, alpha: pose.alpha, moving }
  }
  const delay = Math.max(0, Number(m.delay) || 0)
  const p = m.done ? 1 : m.seconds > 0 ? Math.max(0, Math.min(1, (seconds - delay) / m.seconds)) : seconds >= delay ? 1 : 0
  const value = (a, b) => a + (b - a) * p
  const pose = { x: value(m.from[0], m.to[0]), y: value(m.from[1], m.to[1]) }
  if ([m.fromScale, m.toScale].every(v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite))) {
    pose.scaleX = value(m.fromScale[0], m.toScale[0])
    pose.scaleY = value(m.fromScale[1], m.toScale[1])
  }
  if (Number.isFinite(m.fromAlpha) && Number.isFinite(m.toAlpha)) pose.alpha = value(m.fromAlpha, m.toAlpha)
  if (Number.isFinite(m.fromRotation) && Number.isFinite(m.toRotation)) pose.rotation = value(m.fromRotation, m.toRotation)
  return { ...pose, moving: p < 1 }
}
export function animationFrame(animation, seconds) {
  const frames = animation?.frames
  if (!Array.isArray(frames) || !frames.length || frames.length > 10000) return null
  const minFrameSeconds=Number.isFinite(animation.minFrameSeconds)?Math.max(1/240,Math.min(1/60,animation.minFrameSeconds)):1/60
  let total = 0, loopAt = 0
  const ends = frames.map((f, i) => { if (i === animation.loopStart) loopAt = total; total += Math.max(minFrameSeconds, Math.min(120, Number(f.seconds) || minFrameSeconds)); return total })
  let time = Math.max(0, seconds), iteration = 0, finished=false
  if (time >= total) { iteration = Math.floor((time-loopAt)/(total-loopAt)); finished=animation.loop===false||Number.isSafeInteger(animation.iterations)&&animation.iterations>0&&iteration>=animation.iterations; time = finished ? total - 1e-9 : loopAt + (time - loopAt) % (total - loopAt) }
  const index = ends.findIndex(end => time < end)
  return { ...frames[Math.max(0, index)], index: Math.max(0, index), token: `${iteration}:${Math.max(0,index)}`, finished }
}
export function cyclePose(cycle, seconds) {
  let scale = 1, alpha = 1
  if(Array.isArray(cycle?.tracks)&&cycle.period>0){const time=cycle.loop===false?Math.min(cycle.period,Math.max(0,seconds)):Math.max(0,seconds)%cycle.period,out={scale:1,alpha:1,x:0,y:0,scaleX:1,scaleY:1,finished:cycle.loop===false&&seconds>=cycle.period};for(const t of cycle.tracks.slice(0,8192)){if(!['x','y','scaleX','scaleY'].includes(t.property)||!Number.isFinite(t.from)||!Number.isFinite(t.to)||!(t.seconds>0))continue;if(time<t.at)continue;const u=Math.min(1,(time-t.at)/t.seconds);out[t.property]=t.from+(t.to-t.from)*u}return out}
  const s = cycle?.scale
  if (s && s.rise > 0 && s.fall > 0 && s.max >= s.min) {
    const t = Math.max(0, seconds) % (s.rise + s.fall)
    // Native Rex starts at1 descending, then rises from1 to1.01.
    scale = t < s.rise ? s.min + (s.max - s.min) * t / s.rise : s.max - (s.max - s.min) * (t - s.rise) / s.fall
  }
  const v = cycle?.visibility
  if (v?.period > 0 && Array.isArray(v.windows)) {
    const t = Math.max(0, seconds) % v.period
    const inside = v.windows.some(([a,b]) => t >= a && t < b)
    alpha = (v.invert ? !inside : inside) ? 1 : 0
  }
  const o=cycle?.offset
  if(o?.duration>0){
    const total=o.duration*Math.max(1,Math.min(16,o.loops||1));let x=0,y=0
    if(seconds<total){const p=Math.max(0,seconds)%o.duration/o.duration,power=Math.max(0,Math.min(100,Number(o.power)||0))
      if(o.kind==='shake'){const amplitude=power*(p<.5?1-(1-p)**2:1-(p-.5)*2),d=Math.sin(p*Math.PI*2*(o.frequency||1))*amplitude;if(o.dir==='vertical')y=d;else x=d}
      else if(o.kind==='rumble'){const frames=o.duration*60,step=Math.max(1,o.frequency||1),at=p*frames/step,index=Math.floor(at),u=at-index,ease=u<.5?2*u*u:1-(-2*u+2)**2/2,point=i=>{if(i<1)return[0,0];const r=n=>{const f=Math.sin(n*127.1+31.7)*43758.5453;return f-Math.floor(f)},angle=r(i)*Math.PI*2,strength=(.7+.3*r(i+59))*power*Math.max(0,1-i*step/frames);return[Math.cos(angle)*strength,Math.sin(angle)*strength]},a=point(index),b=point(index+1);x=a[0]+(b[0]-a[0])*ease;y=a[1]+(b[1]-a[1])*ease}
    }
    return{scale,alpha,x,y}
  }
  return { scale, alpha }
}
