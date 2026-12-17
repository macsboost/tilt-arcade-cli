import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import vm from 'node:vm'
import { game } from './helpers.mjs'

/** Run the starter game with a stub page, stepping animation frames by hand. */
function play(dir, tilt) {
  const listeners = {}, pad = { buttons: [{ pressed: false }] }, anything = () => new Proxy(function () {}, {
    get: (_, key) => key === Symbol.toPrimitive ? () => 0 : anything(), set: () => true, apply: () => anything(), construct: () => anything(),
  })
  let next, now = 0
  const listen = (type, handler) => { listeners[type] = handler }
  vm.runInNewContext(readFileSync(join(dir, 'src/game.js'), 'utf8'), {
    window: { tilt }, document: { getElementById: () => ({ getContext: anything, addEventListener: listen }) },
    addEventListener: listen, navigator: { getGamepads: () => [null, pad] }, AudioContext: anything(),
    requestAnimationFrame: callback => { next = callback },
  })
  return {
    step(seconds) { for (let left = seconds; left > 0; left -= 0.05) next(now += 50) },
    key: () => listeners.keydown({ code: 'Space', repeat: false, preventDefault() {} }),
    pointer: () => listeners.pointerdown(),
    pad(pressed) { pad.buttons[0].pressed = pressed; this.step(0.05) },
  }
}

test('the starter game plays, ends and restarts with every input', t => {
  const dir = game(t), calls = []
  const run = play(dir, { start: () => calls.push('start'), score: n => calls.push(n), gameOver: n => calls.push('over ' + n) })
  run.step(0.2)
  run.key()
  assert.deepEqual(calls, ['start'])
  run.step(Math.PI / 2) // from the far side round to the target, at 2 radians a second
  run.pointer()
  assert.deepEqual(calls, ['start', 100])
  run.step(31)
  assert.deepEqual(calls, ['start', 100, 'over 100'])
  run.pad(true)
  run.pad(false)
  assert.equal(calls.at(-1), 'start')
})

test('the starter game runs outside the arcade', t => {
  const run = play(game(t), undefined)
  run.step(0.1)
  run.key()
  run.step(1)
  run.key()
  run.step(32)
})
