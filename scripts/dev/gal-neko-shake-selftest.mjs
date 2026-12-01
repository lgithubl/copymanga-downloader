import assert from 'node:assert/strict'
import { nekoMotion } from '../../web/library/gal/nekosdk-animation.mjs'
import { cyclePose } from '../../web/static/gal-overlay-animation.js'
import { cleanNekoShake, combinedNekoShake, isNekoShake, withNekoShake } from '../../web/static/gal-neko-shake.js'
const csv =
  'relative_pos_x,-10,0,200,liner\nrelative_pos_y,6,0,200,liner\nrelative_pos_x,10,200,200,liner\nrelative_pos_y,-6,200,200,liner'
const cycle = nekoMotion(csv, {}, { key: 'neko:scene:1', loop: true }).cycle
const motion = { key: 'pan', from: [0, 0], to: [10, 10], seconds: 2 },
  spec = { slot: 'image', x: 17, scaleX: 1.5, motion, cycle },
  before = JSON.stringify(spec)
assert.ok(isNekoShake(cycle))
assert.equal(withNekoShake(spec, {}), spec)
const adjusted = withNekoShake(spec, { frequency: 25, amplitude: 30 })
assert.equal(adjusted.cycle.period, 1.6)
assert.equal(cyclePose(adjusted.cycle, 0.4).x, -1.5)
assert.ok(Math.abs(cyclePose(adjusted.cycle, 0.4).y - 0.9) < 1e-10)
assert.equal(adjusted.motion, motion)
assert.equal(adjusted.x, 17)
assert.equal(adjusted.scaleX, 1.5)
assert.equal(withNekoShake(spec, { enabled: false }).cycle, null)
assert.equal(withNekoShake(spec, { amplitude: 0 }).cycle, null)
assert.equal(withNekoShake(spec, { enabled: false }).motion, motion)
assert.equal(JSON.stringify(spec), before)
for (const other of [
  { ...spec, cycle: { ...cycle, control: undefined, key: 'other:loop' } },
  { ...spec, cycle: nekoMotion('scale,1.1,center,center,0,200,linear', {}, { key: 'neko:zoom' }).cycle },
  { ...spec, cycle: { ...cycle, loop: false } },
])
  assert.equal(withNekoShake(other, { enabled: false }), other)
assert.deepEqual(cleanNekoShake({ frequency: 0, amplitude: 999 }), { enabled: true, frequency: 1, amplitude: 400 })
assert.deepEqual(cleanNekoShake({ frequency: '', amplitude: NaN }), { enabled: true, frequency: 100, amplitude: 100 })
assert.deepEqual(combinedNekoShake({frequency:25,amplitude:30},{frequency:50,amplitude:40}),{enabled:true,frequency:12.5,amplitude:12})
const globalAdjusted=withNekoShake(spec,{frequency:25,amplitude:30},{frequency:50,amplitude:40})
assert.equal(globalAdjusted.cycle.period,3.2)
assert.ok(Math.abs(cyclePose(globalAdjusted.cycle,.8).x-(-.6))<1e-10)
assert.equal(withNekoShake(spec,{enabled:true},{enabled:false}).cycle,null)
assert.equal(withNekoShake(spec,{enabled:false},{enabled:true}).cycle,null)
assert.equal(withNekoShake(spec,{}, {amplitude:0}).cycle,null)
assert.equal(combinedNekoShake({frequency:400,amplitude:400},{frequency:400,amplitude:400}).frequency,1600)
assert.equal(withNekoShake(spec,{frequency:400},{frequency:400}).cycle.period,.025)
assert.equal(JSON.stringify(spec),before)
console.log(
  'PASS Neko shake frequency/amplitude/off, neutral defaults, immutable scene, normal pan/zoom and other adapters unaffected',
)
