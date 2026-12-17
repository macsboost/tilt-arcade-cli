// Starter game. Replace everything in this file with your own game.
// The rules that keep it working in the arcade: https://tilt-arcade.com/agents.md
const canvas = document.getElementById('screen'), c = canvas.getContext('2d')
const ROUND = 30 // seconds
const game = { state: 'ready', angle: 0, score: 0, hits: 0, time: ROUND, flash: 0, rest: 0 }
let audio = null

// Audio may only start after the first input, so it is created on a press.
function beep(frequency) {
  audio ??= new AudioContext()
  const tone = audio.createOscillator(), gain = audio.createGain(), now = audio.currentTime
  tone.frequency.value = frequency
  gain.gain.setValueAtTime(0.15, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15)
  tone.connect(gain).connect(audio.destination)
  tone.start(now)
  tone.stop(now + 0.15)
}

function press() {
  if (game.state !== 'playing') {
    if (game.rest > 0) return // a late tap must not skip the final score
    Object.assign(game, { state: 'playing', angle: Math.PI, score: 0, hits: 0, time: ROUND, flash: 0 })
    // window.tilt exists only inside the arcade, so every call is guarded.
    window.tilt?.start()
    beep(440)
    return
  }
  const hit = Math.cos(game.angle) > 0.96
  if (hit) { game.score += 100; game.hits++; game.flash = 1 } else game.score = Math.max(0, game.score - 50)
  beep(hit ? 880 : 160)
  window.tilt?.score(game.score)
}

function update(dt) {
  game.flash = Math.max(0, game.flash - dt * 3)
  game.rest = Math.max(0, game.rest - dt)
  if (game.state !== 'playing') return
  game.angle += dt * (2 + game.hits * 0.3)
  game.time = Math.max(0, game.time - dt)
  if (game.time === 0) {
    game.state = 'over'
    game.rest = 0.8
    window.tilt?.gameOver(game.score)
  }
}

function draw() {
  c.fillStyle = '#080c22'; c.fillRect(0, 0, 1280, 720)
  c.strokeStyle = '{{PRIMARY}}'; c.lineWidth = 10; c.beginPath(); c.arc(640, 330, 200, 0, Math.PI * 2); c.stroke()
  c.fillStyle = game.flash ? '#ffffff' : '{{SECONDARY}}'; c.fillRect(810, 300, 60, 60)
  c.fillStyle = '#ffffff'; c.beginPath(); c.arc(640 + Math.cos(game.angle) * 200, 330 + Math.sin(game.angle) * 200, 24, 0, Math.PI * 2); c.fill()
  c.textAlign = 'center'; c.font = 'bold 54px sans-serif'
  if (game.state === 'playing') c.fillText(String(Math.ceil(game.time)), 640, 350)
  c.fillText(game.state === 'ready' ? 'PRESS SPACE OR TAP' : game.state === 'over' ? 'FINAL ' + game.score : String(game.score), 640, 660)
}

addEventListener('keydown', e => {
  if (e.code !== 'Space' && e.code !== 'Enter') return
  e.preventDefault()
  if (!e.repeat) press()
})
canvas.addEventListener('pointerdown', press)

let padDown = false, before = 0
function frame(now) {
  const dt = Math.min(0.1, (now - before) / 1000)
  before = now
  const down = [...navigator.getGamepads?.() ?? []].some(pad => pad?.buttons[0]?.pressed)
  if (down && !padDown) press()
  padDown = down
  update(dt)
  draw()
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
