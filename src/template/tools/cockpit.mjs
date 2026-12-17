// Cockpit controls and screens for motion platforms.
//
// cabinet.cockpit lists the controls fitted round the seat. Each one may
// carry its own buttons, knobs and small displays, and may be replaced by a
// creator's model:
//   wheel, yoke          on the column in front of the seat
//   joystick             side "right" (the default), "left" or "center"
//   shifter              side "right" (the default) or "left"
//   pedals               count 2 or 3
// cabinet.screens sets the monitors that ride on the platform.
export const CONTROLS = ['wheel', 'yoke', 'joystick', 'shifter', 'pedals']
export const SIDES = { joystick: ['right', 'left', 'center'], shifter: ['right', 'left'] }
export const LIMITS = { controls: 6, buttons: 16, knobs: 8, displays: 4, label: 12, text: 24 }
export const ASPECTS = { '16:9': 16 / 9, '21:9': 21 / 9, '32:9': 32 / 9 }
// count, diagonal in inches, metres from the eye, curve radius in metres
// (0 is flat), degrees between neighbours, metres above or below eye level.
export const SCREENS = { count: [1, 5], size: [15, 65], distance: [0.4, 1.5], curve: [0.8, 4], angle: [0, 75], height: [-0.3, 0.3], span: 3.6 }
export const SCREEN_DEFAULTS = { count: 3, size: 27, aspect: '16:9', distance: 1, curve: 0, height: 0 }

// Width and height of one screen in metres, and its width across the chord when curved.
export function screenSize(cfg) {
  const ratio = ASPECTS[cfg.aspect], diagonal = cfg.size * 0.0254
  const w = diagonal * ratio / Math.hypot(ratio, 1), h = w / ratio
  return { w, h, chord: cfg.curve ? 2 * cfg.curve * Math.sin(Math.min(Math.PI / 2, w / (2 * cfg.curve))) : w }
}
// Degrees between neighbouring screens when none is given: each one square to the eye.
export const defaultAngle = cfg => Math.min(SCREENS.angle[1], 2 * Math.atan(screenSize(cfg).chord / 2 / cfg.distance) * 180 / Math.PI)

// Where each screen sits, hinged edge to edge and wrapped round the rider.
// The rider looks along -Z from the origin. Returns, for each screen from
// left to right, its centre { x, z } and its turn about Y in radians.
export function screenLayout(cfg) {
  const { chord } = screenSize(cfg), step = (cfg.angle ?? defaultAngle(cfg)) * Math.PI / 180, n = cfg.count, right = []
  let hinge, angle
  if (n % 2) { right.push({ x: 0, z: -cfg.distance, turn: 0 }); hinge = { x: chord / 2, z: -cfg.distance }; angle = step } else { hinge = { x: 0, z: -cfg.distance }; angle = step / 2 }
  while (right.length < Math.ceil(n / 2)) {
    const dir = { x: Math.cos(angle), z: Math.sin(angle) }
    right.push({ x: hinge.x + dir.x * chord / 2, z: hinge.z + dir.z * chord / 2, turn: -angle })
    hinge = { x: hinge.x + dir.x * chord, z: hinge.z + dir.z * chord }
    angle += step
  }
  const left = right.slice(n % 2 ? 1 : 0).map(s => ({ x: -s.x, z: s.z, turn: -s.turn })).reverse()
  return [...left, ...right]
}

// Check what a game sent to tilt.cockpit(): text for the displays on its
// controls. Returns { wheel: { displays: ['3', '142'] }, ... } or null.
export function normalizeCockpit(input, cockpit = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const out = {}
  for (const control of cockpit) {
    const sent = input[control.type]
    if (!control.displays || !sent || typeof sent !== 'object' || !Array.isArray(sent.displays)) continue
    out[control.type] = { displays: sent.displays.slice(0, control.displays).map(v => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').slice(0, LIMITS.text)) }
  }
  return Object.keys(out).length ? out : null
}
