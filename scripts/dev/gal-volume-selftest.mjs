import assert from 'node:assert/strict'
import { GAL_VOLUME_KEYS, loadGalVolume, loadGalVoiceVolume, volumeGain } from '../../web/static/gal-volume.js'
import { volumeGain as playerGain } from '../../web/static/gal-engine.js'
import { voiceGain } from '../../web/static/gal-voice.js'
const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), values = new Map()
try {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => values.get(key) ?? null } })
  for (const [voice, legacy, expected] of [['0.4', '0.9', 0.4], ['0', '1', 0], [null, '0.5', 0.5], [null, null, 1], ['broken', '0.5', 0.5], ['broken', 'broken', 1], ['2', '0.5', 1], ['-1', '0.5', 0], ['', '1', 0]]) {
    values.clear()
    if (voice !== null) values.set(GAL_VOLUME_KEYS.voice, voice)
    if (legacy !== null) values.set(GAL_VOLUME_KEYS.se, legacy)
    assert.equal(loadGalVoiceVolume(), expected, JSON.stringify({ voice, legacy }))
    assert.equal(volumeGain(loadGalVoiceVolume()), expected ** 2)
  }
  for (const key of Object.keys(GAL_VOLUME_KEYS)) {
    values.clear()
    assert.equal(loadGalVolume(key, 0.7), 0.7)
    values.set(GAL_VOLUME_KEYS[key], '0'); assert.equal(loadGalVolume(key, 0.7), 0)
    values.set(GAL_VOLUME_KEYS[key], 'invalid'); assert.equal(loadGalVolume(key, 0.7), 0.7)
    values.set(GAL_VOLUME_KEYS[key], '2'); assert.equal(loadGalVolume(key, 0.7), 1)
  }
  assert.equal(playerGain, volumeGain, 'text-mode API exports the shared gain implementation')
  assert.equal(voiceGain(0.4), volumeGain(0.4))
  assert.equal(voiceGain('invalid'), 1, 'legacy public helper keeps its documented fallback')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('storage denied') } })
  assert.equal(loadGalVoiceVolume(), 1)
  assert.equal(loadGalVolume('bgm', 0.7), 0.7)
  console.log('PASS shared Gal volume: current voice preference, legacy fallback, zero, bounds, all groups, unavailable storage and player gain API')
} finally { Object.defineProperty(globalThis, 'localStorage', original || { configurable: true, value: undefined }) }
