import assert from 'node:assert/strict'
import { parse } from '../../web/library/gal/adapters/nekosdk-advscript2.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
import * as animation from '../../web/static/gal-overlay-animation.js'
const nodes = []
const node = (op, fields = {}, strings = {}) => {
  const id = nodes.length + 1,
    u = Array(53).fill(0),
    s = Array(33).fill('')
  Object.assign(u, fields)
  Object.assign(s, strings)
  nodes.push({ id, next: id + 1, op, fields: u, strings: s, at: id * 212 })
}
const text = (t) => node(5, {}, { 2: t })
node(15, { 7: 102 }, { 1: 'cg/base.bmp' })
node(18, { 5: 40, 6: 50, 7: 102, 8: 1700, 9: 1700, 19: 256 })
node(19, { 4: 102, 5: 1 }, { 1: 'relative_pos_x,-10,0,200,liner\nrelative_pos_x,10,200,200,liner' })
text('Original pose')
node(23, { 7: 102 }, { 1: 'cg/expression.bmp' })
text('Expression preserves pose and clock')
node(25, { 7: 102, 8: 1800, 9: 1800, 21: 1, 29: 60, 32: 1 })
text('Scale interpolates without changing position')
node(20, { 4: 102 })
text('Loop stopped')
node(15, { 7: 102 }, { 1: 'cg/new.bmp' })
text('A fresh image does not inherit old effects')
nodes.at(-1).next = 0
const scene = parse(JSON.stringify({ format: 'nekosdk-advscript2/1', name: 'native-pattern', nodes }))
const image = (i) => stateAt(scene, i).overlays[0]
assert.equal(image(1).scaleX, 1.7)
assert.equal(image(1).x, 40)
assert.equal(image(1).y, 50)
assert.deepEqual(image(1).cycle, image(0).cycle, 'diff switch keeps the same running motion key')
assert.equal(image(2).motion.seconds, 1)
assert.deepEqual(image(2).motion.fromScale, [1.7, 1.7])
assert.deepEqual(image(2).motion.toScale, [1.8, 1.8])
assert.equal(image(2).x, 40)
assert.equal(image(3).cycle, null)
assert.equal(image(4).motion, undefined)
assert.equal(image(4).cycle, undefined)
const m = {
  from: [0, 10],
  to: [100, 30],
  fromScale: [1, 2],
  toScale: [2, 4],
  fromAlpha: 0,
  toAlpha: 1,
  seconds: 2,
  delay: 1,
}
assert.deepEqual(animation.transformPose(m, 0), { x: 0, y: 10, scaleX: 1, scaleY: 2, alpha: 0, moving: true })
assert.deepEqual(animation.transformPose(m, 2), { x: 50, y: 20, scaleX: 1.5, scaleY: 3, alpha: 0.5, moving: true })
assert.deepEqual(animation.transformPose(m, 3), { x: 100, y: 30, scaleX: 2, scaleY: 4, alpha: 1, moving: false })
assert.deepEqual(
  animation.transformPose({ ...m, done: true }, 0),
  animation.transformPose(m, 3),
  'seeking uses terminal pose',
)
console.log(
  'PASS Neko difference state/clock continuity, EX selective scale interpolation, loop stop/new load and finite pose timing',
)
