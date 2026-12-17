// tilt.json, schema 3. One decoder for the packer, the registry scanner and
// the arcade. Never spread untrusted input: every field is copied by name.
export const MAX = {
  preview: 3 * 1024 * 1024,
  game: 50 * 1024 * 1024,
  attract: 8 * 1024 * 1024,
  // Largest cabinet of any form in metres: width, depth, height.
  cabinet: [1.5, 3.2, 2.4],
  screen: 4096,
  hosts: 8,
}
import { ASPECTS, CONTROLS, LIMITS, SCREENS, SCREEN_DEFAULTS, SIDES, screenSize } from './cockpit.mjs'
export const FORMS = ['upright', 'pinball', 'cocktail', 'sitdown', 'rideon', 'motion', 'custom']
// Floor space and height each form may take, in metres: width, depth, height.
// Depth runs from the back of the cabinet to the back of the player.
export const ENVELOPES = {
  upright: [0.9, 1.1, 2.2],
  pinball: [0.8, 1.6, 2.0],
  cocktail: [1.1, 1.1, 1.0],
  sitdown: [1.2, 2.2, 2.2],
  rideon: [1.4, 3.2, 2.4],
  // A motion platform needs a clear circle: the pod sweeps all the way round.
  motion: [2.6, 2.6, 2.4],
  custom: MAX.cabinet,
}
// Stock cabinets for each form. The first is the default.
//   upright  the square classic, two rounded 1980s shapes and a slim modern one
//   sitdown  a racing seat with a wheel, or a flight seat with a yoke
//   rideon   a motorcycle or a jet ski in front of a large screen
//   motion   a seat pod on a three-axis platform, with screens on the pod or a headset
export const STYLES_BY_FORM = {
  upright: ['classic', 'retro', 'swoop', 'modern'],
  sitdown: ['racing', 'flight'],
  rideon: ['motorcycle', 'jetski'],
  motion: ['screens', 'headset'],
}
export const STYLES = Object.values(STYLES_BY_FORM).flat()
// How far a ride-on or sit-down cabinet may move: degrees of roll and pitch, metres of heave.
export const MOTION = { roll: 20, pitch: 15, heave: 0.1 }
// Motion platforms and the axes each one has, with the most a game may ask
// of each: degrees for roll, pitch and yaw, metres for sway, surge and heave.
//   gimbal  seat pod on a mast: roll, pitch and yaw. Slip rings let yaw turn without a stop
//   gt      full race chassis with six axes
//   ct      compact chassis with four axes: pitch, yaw, sway and surge
//   yaw     small rig that only yaws
export const PLATFORMS = {
  gimbal: { roll: 45, pitch: 45, yaw: 180 },
  gt: { roll: 25, pitch: 25, yaw: 40, sway: 0.15, surge: 0.15, heave: 0.1 },
  ct: { pitch: 25, yaw: 40, sway: 0.15, surge: 0.15 },
  yaw: { yaw: 40 },
}
export const LIGHTS = ['free', 'vehicle', 'aircraft']
// Where the game is played: on its cabinet's screen in the hall, or filling the view.
export const DISPLAYS = ['fullscreen', 'cabinet']
// Control hardware shown on the cabinet deck. Each maps to standard browser input.
export const LAYOUTS = ['stick', 'rotary', 'twin', 'trackball', 'spinner', 'wheel', 'yoke', 'gun', 'flippers', 'buttons', 'pointer', 'keys', 'custom']
// Parts a creator may place on a custom deck.
export const PARTS = ['stick', 'rotary', 'trackball', 'spinner', 'wheel', 'yoke', 'gun', 'button']
// Who a game is suitable for. Shown on its card, and used to filter the hall.
export const RATINGS = ['everyone', 'teen', 'mature']

function check(pass, message) { if (!pass) throw new Error(message) }
function record(v, path, allowed) {
  check(v && typeof v === 'object' && !Array.isArray(v), path + ' must be a JSON object.')
  for (const key of Object.keys(v)) check(allowed.includes(key), path + ' does not support ' + (/^[\w-]{1,40}$/.test(key) ? key : 'that field') + '.')
  return v
}
function label(v, max, path) {
  check(typeof v === 'string' && v.trim().length > 0 && v.length <= max &&
    !/[<>\p{Cc}\p{Cf}]|(?:https?:|javascript:|data:|www\.|\/\/)/iu.test(v),
    path + ' must be plain text of 1–' + max + ' characters without links or markup.')
  return v.trim()
}
const color = (v, path) => (check(typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v), path + ' must be a six-digit hex color.'), v.toLowerCase())
const integer = (v, min, max, path) => (check(Number.isInteger(v) && v >= min && v <= max, path + ' must be an integer from ' + min + ' to ' + max + '.'), v)
const file = (v, ext, path) => (check(typeof v === 'string' && new RegExp('^[a-z0-9][a-z0-9._-]{0,63}\\.' + ext + '$').test(v), path + ' must be a lowercase file name ending in .' + ext.replace(/[()?:]/g, '') + ' at the repository root.'), v)

function archive(v, path, max, extra = [], ext = 'zip') {
  const raw = record(v, path, ['file', 'bytes', 'sha256', ...extra])
  check(typeof raw.sha256 === 'string' && /^[0-9a-f]{64}$/.test(raw.sha256), path + '.sha256 must be 64 lowercase hex characters.')
  return { file: file(raw.file, ext, path + '.file'), bytes: integer(raw.bytes, 22, max, path + '.bytes'), sha256: raw.sha256 }
}

export function parseManifest(input) {
  const raw = record(input, 'tilt.json', ['schemaVersion', 'engine', 'version', 'name', 'genre', 'difficulty',
    'description', 'instructions', 'primary', 'secondary', 'discoverable', 'derivedFrom', 'cabinet', 'controls',
    'vr', 'display', 'network', 'preview', 'game', 'attract', 'motion', 'hands', 'rating'])
  check(raw.schemaVersion === 3 && raw.engine === 'tilt-v3', 'Use schemaVersion 3 and engine tilt-v3.')
  check(typeof raw.version === 'string' && /^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})$/.test(raw.version), 'version must look like 1.0.0.')
  check(['Easy', 'Medium', 'Advanced', 'Expert'].includes(raw.difficulty), 'difficulty must be Easy, Medium, Advanced or Expert.')
  check(raw.discoverable === undefined || typeof raw.discoverable === 'boolean', 'discoverable must be true or false.')
  check(raw.derivedFrom === undefined || (typeof raw.derivedFrom === 'string' && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(raw.derivedFrom)), 'derivedFrom must be a machine ID.')

  const cab = record(raw.cabinet, 'cabinet', ['form', 'style', 'platform', 'model', 'screen', 'size', 'motion', 'lights', 'cockpit', 'screens'])
  check(FORMS.includes(cab.form), 'cabinet.form must be one of ' + FORMS.join(', ') + '.')
  const screen = record(cab.screen, 'cabinet.screen', ['width', 'height'])
  const cabinet = {
    form: cab.form,
    screen: { width: integer(screen.width, 160, MAX.screen, 'cabinet.screen.width'), height: integer(screen.height, 160, MAX.screen, 'cabinet.screen.height') },
  }
  const styles = STYLES_BY_FORM[cab.form]
  check(cab.style === undefined || (styles && styles.includes(cab.style)),
    styles ? 'cabinet.style for ' + cab.form + ' must be one of ' + styles.join(', ') + '.' : 'cabinet.style is not used by the ' + cab.form + ' form.')
  if (styles) cabinet.style = cab.style ?? styles[0]
  // A whole custom cabinet, or the vehicle on a ride-on cabinet.
  if (cab.form === 'custom') check(cab.model !== undefined && cab.size !== undefined, 'A custom cabinet needs cabinet.model and cabinet.size.')
  check(cab.model === undefined || cab.form === 'custom' || cab.form === 'rideon', 'cabinet.model is for the custom and rideon forms.')
  if (cab.model !== undefined) cabinet.model = file(cab.model, 'glb', 'cabinet.model')
  check(cab.platform === undefined || cab.form === 'motion', 'cabinet.platform is for the motion form.')
  if (cab.form === 'motion') {
    cabinet.platform = cab.platform ?? 'gimbal'
    check(Object.hasOwn(PLATFORMS, cabinet.platform), 'cabinet.platform must be one of ' + Object.keys(PLATFORMS).join(', ') + '.')
  }
  // Which named lamps the cabinet carries for the game to drive.
  if (cab.lights !== undefined) {
    check(LIGHTS.includes(cab.lights), 'cabinet.lights must be one of ' + LIGHTS.join(', ') + '.')
    cabinet.lights = cab.lights
  }
  const envelope = ENVELOPES[cab.form]
  if (cab.size !== undefined) {
    check(Array.isArray(cab.size) && cab.size.length === 3, 'cabinet.size must be [width, depth, height] in metres.')
    cabinet.size = cab.size.map((v, i) => {
      check(typeof v === 'number' && Number.isFinite(v) && v >= 0.2 && v <= envelope[i],
        'cabinet.size[' + i + '] must be from 0.2 to ' + envelope[i] + ' metres for the ' + cab.form + ' form.')
      return v
    })
  }
  if (cab.motion !== undefined) {
    check(['sitdown', 'rideon', 'motion', 'custom'].includes(cab.form), 'cabinet.motion is for the sitdown, rideon, motion and custom forms.')
    if (cab.form === 'motion') {
      const limits = PLATFORMS[cabinet.platform], motion = record(cab.motion, 'cabinet.motion', ['roll', 'pitch', 'yaw', 'sway', 'surge', 'heave'])
      cabinet.motion = {}
      for (const key of Object.keys(motion)) check(Object.hasOwn(limits, key), 'The ' + cabinet.platform + ' platform has no ' + key + ' axis.')
      for (const key of Object.keys(limits)) {
        const v = motion[key] ?? 0
        if (key === 'yaw' && cabinet.platform === 'gimbal') {
          check(v === 'continuous' || motion[key] === undefined || (typeof v === 'number' && v >= 0 && v <= limits.yaw), "cabinet.motion.yaw must be 'continuous' or from 0 to " + limits.yaw + '.')
          cabinet.motion.yaw = motion[key] ?? 'continuous'
        } else {
          check(typeof v === 'number' && v >= 0 && v <= limits[key], 'cabinet.motion.' + key + ' must be from 0 to ' + limits[key] + ' on the ' + cabinet.platform + ' platform.')
          cabinet.motion[key] = v
        }
      }
    } else {
      const motion = record(cab.motion, 'cabinet.motion', ['roll', 'pitch', 'heave'])
      cabinet.motion = {}
      for (const key of ['roll', 'pitch', 'heave']) {
        const v = motion[key] ?? 0
        check(typeof v === 'number' && v >= 0 && v <= MOTION[key], 'cabinet.motion.' + key + ' must be from 0 to ' + MOTION[key] + '.')
        cabinet.motion[key] = v
      }
    }
  }

  // Controls round the seat of a motion platform, each with its own buttons, knobs and displays.
  const models = []
  if (cab.cockpit !== undefined) {
    check(cab.form === 'motion', 'cabinet.cockpit is for the motion form.')
    check(Array.isArray(cab.cockpit) && cab.cockpit.length >= 1 && cab.cockpit.length <= LIMITS.controls, 'cabinet.cockpit takes 1 to ' + LIMITS.controls + ' controls.')
    cabinet.cockpit = cab.cockpit.map((entry, i) => {
      const at = 'cabinet.cockpit[' + i + ']', c = record(entry, at, ['type', 'model', 'side', 'buttons', 'knobs', 'displays', 'count'])
      check(CONTROLS.includes(c.type), at + '.type must be one of ' + CONTROLS.join(', ') + '.')
      check(cab.cockpit.findIndex(other => other?.type === c.type) === i, 'cabinet.cockpit lists ' + c.type + ' twice.')
      const out = { type: c.type }
      const labels = (list, max, name) => {
        check(list === undefined || (Array.isArray(list) && list.length <= max), at + '.' + name + ' takes up to ' + max + ' labels.')
        return (list ?? []).map((text, n) => label(text, LIMITS.label, at + '.' + name + '[' + n + ']'))
      }
      out.buttons = labels(c.buttons, LIMITS.buttons, 'buttons')
      out.knobs = labels(c.knobs, LIMITS.knobs, 'knobs')
      out.displays = c.displays === undefined ? 0 : integer(c.displays, 0, LIMITS.displays, at + '.displays')
      if (c.side !== undefined) {
        check(SIDES[c.type]?.includes(c.side), SIDES[c.type] ? at + '.side must be one of ' + SIDES[c.type].join(', ') + '.' : at + '.side is for a joystick or shifter.')
        out.side = c.side
      }
      if (c.count !== undefined) {
        check(c.type === 'pedals' && (c.count === 2 || c.count === 3), at + '.count is 2 or 3, for pedals.')
        out.count = c.count
      }
      if (c.model !== undefined) { out.model = file(c.model, 'glb', at + '.model'); models.push(out.model) }
      return out
    })
  }
  // Monitors that ride on a motion platform.
  if (cab.screens !== undefined) {
    check(cab.form === 'motion', 'cabinet.screens is for the motion form.')
    const sc = record(cab.screens, 'cabinet.screens', ['count', 'size', 'aspect', 'distance', 'curve', 'angle', 'height'])
    const range = (key, fallback) => {
      const v = sc[key] ?? fallback, [low, high] = SCREENS[key]
      check(typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high, 'cabinet.screens.' + key + ' must be from ' + low + ' to ' + high + '.')
      return v
    }
    const screens = { count: integer(sc.count ?? SCREEN_DEFAULTS.count, ...SCREENS.count, 'cabinet.screens.count'), size: range('size', SCREEN_DEFAULTS.size), aspect: sc.aspect ?? SCREEN_DEFAULTS.aspect,
      distance: range('distance', SCREEN_DEFAULTS.distance), curve: sc.curve === undefined || sc.curve === 0 ? 0 : range('curve'), height: range('height', 0) }
    check(Object.hasOwn(ASPECTS, screens.aspect), 'cabinet.screens.aspect must be one of ' + Object.keys(ASPECTS).join(', ') + '.')
    if (sc.angle !== undefined) screens.angle = range('angle')
    check(screenSize(screens).chord * screens.count <= SCREENS.span, 'cabinet.screens are ' + (screenSize(screens).chord * screens.count).toFixed(2) + ' m across in total. The limit is ' + SCREENS.span + ' m.')
    cabinet.screens = screens
  }

  const ctl = record(raw.controls ?? { layout: 'keys' }, 'controls', ['layout', 'buttons', 'items', 'model', 'guns'])
  check(LAYOUTS.includes(ctl.layout), 'controls.layout must be one of ' + LAYOUTS.join(', ') + '.')
  const buttons = ctl.buttons ?? []
  check(Array.isArray(buttons) && buttons.length <= 8, 'controls.buttons takes up to 8 labels.')
  // A custom deck lists each part and where it sits: x from the left edge to
  // the right, y from the back of the deck to the front, both 0 to 1.
  check((ctl.layout === 'custom') === (ctl.items !== undefined), 'controls.items is required for the custom layout and only allowed there.')
  const items = ctl.items === undefined ? undefined : (check(Array.isArray(ctl.items) && ctl.items.length >= 1 && ctl.items.length <= 12,
    'controls.items takes 1 to 12 parts.'), ctl.items.map((item, i) => {
    const part = record(item, 'controls.items[' + i + ']', ['type', 'x', 'y'])
    check(PARTS.includes(part.type), 'controls.items[' + i + '].type must be one of ' + PARTS.join(', ') + '.')
    for (const axis of ['x', 'y']) check(typeof part[axis] === 'number' && part[axis] >= 0 && part[axis] <= 1,
      'controls.items[' + i + '].' + axis + ' must be a number from 0 to 1.')
    return { type: part.type, x: part.x, y: part.y }
  }))

  // A creator's own steering wheel or yoke, in place of the stock part.
  const steers = ['wheel', 'yoke', 'gun'].includes(ctl.layout) || (items ?? []).some(item => ['wheel', 'yoke', 'gun'].includes(item.type))
  check(ctl.model === undefined || steers, 'controls.model replaces a wheel, yoke or gun. Use a layout that has one.')
  // One or two light guns. Each is a pointer on the screen with a trigger.
  check(ctl.guns === undefined || (ctl.layout === 'gun' && (ctl.guns === 1 || ctl.guns === 2)), 'controls.guns is 1 or 2, for the gun layout.')
  const guns = ctl.layout === 'gun' ? ctl.guns ?? 1 : undefined
  const controlModel = ctl.model === undefined ? undefined : file(ctl.model, 'glb', 'controls.model')
  check(!controlModel || controlModel !== cabinet.model, 'controls.model and cabinet.model need different files.')
  check(raw.vr === undefined || raw.vr === 'cabinet' || raw.vr === 'none', 'vr must be cabinet or none.')
  check(raw.display === undefined || DISPLAYS.includes(raw.display), 'display must be fullscreen or cabinet.')
  const network = raw.network ?? []
  check(Array.isArray(network) && network.length <= MAX.hosts &&
    network.every(h => typeof h === 'string' && /^(?=.{4,100}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(h)),
    'network lists up to ' + MAX.hosts + ' lowercase host names such as api.example.com.')

  const game = archive(raw.game, 'game', MAX.game, ['entry'])
  const entry = raw.game.entry ?? 'index.html'
  check(typeof entry === 'string' && /^(?:[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,63}\/){0,4}[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,63}\.html$/.test(entry) && !entry.includes('..'),
    'game.entry must be an .html path inside the game archive.')
  const preview = archive(raw.preview, 'preview', MAX.preview)
  check(preview.file !== game.file, 'preview and game need different files.')
  // Optional attract clip. A separate file so the hall can fetch it only for
  // the cabinet a player is facing.
  const attract = raw.attract === undefined ? undefined : archive(raw.attract, 'attract', MAX.attract, [], '(?:mp4|webm)')

  const out = {
    schemaVersion: 3, engine: 'tilt-v3', version: raw.version,
    name: label(raw.name, 36, 'name'), genre: label(raw.genre, 24, 'genre'), difficulty: raw.difficulty,
    description: label(raw.description, 220, 'description'),
    primary: color(raw.primary, 'primary'), secondary: color(raw.secondary, 'secondary'),
    discoverable: raw.discoverable !== false,
    cabinet, controls: { layout: ctl.layout, buttons: buttons.map((b, i) => label(b, 8, 'controls.buttons[' + i + ']')), ...(items ? { items } : {}), ...(controlModel ? { model: controlModel } : {}), ...(guns ? { guns } : {}) },
    vr: raw.vr ?? 'cabinet', display: raw.display ?? 'fullscreen', network: [...new Set(network)],
    preview, game: { ...game, entry },
  }
  if (raw.instructions !== undefined) out.instructions = label(raw.instructions, 400, 'instructions')
  if (raw.derivedFrom !== undefined) out.derivedFrom = raw.derivedFrom
  if (attract) out.attract = attract
  // The game can be played with hands alone in VR: pinch to press, no controller buttons.
  if (raw.hands !== undefined) { check(typeof raw.hands === 'boolean', 'hands must be true or false.'); if (raw.hands) out.hands = true }
  check(raw.rating === undefined || RATINGS.includes(raw.rating), 'rating must be one of ' + RATINGS.join(', ') + '.')
  out.rating = raw.rating ?? 'everyone'
  // The game calls tilt.motion(), so a player with a motion seat can ride it.
  if (raw.motion !== undefined) { check(typeof raw.motion === 'boolean', 'motion must be true or false.'); if (raw.motion) out.motion = true }
  return out
}

// What the preview archive may hold. The hall loads these and nothing else.
export const PREVIEW_FILES = {
  'cover.webp': { required: true, max: 400 * 1024 },
  // Cabinet art, shown on the 3D cabinet in the hall and in VR.
  'marquee.webp': { max: 400 * 1024 },
  'side.webp': { max: 400 * 1024 },
  'side-right.webp': { max: 400 * 1024 },
  'front.webp': { max: 400 * 1024 },
  'bezel.webp': { max: 400 * 1024 },
  // Control panel overlay, printed on the deck under the hardware.
  'panel.webp': { max: 400 * 1024 },
  // Still or short animated image for the cabinet screen.
  'attract.webp': { max: 1024 * 1024 },
}
export function checkPreview(entries, manifest) {
  const allowed = { ...PREVIEW_FILES }
  for (const model of [manifest.cabinet.model, manifest.controls.model, ...(manifest.cabinet.cockpit ?? []).map(c => c.model)])
    if (model) allowed[model] = { required: true, max: 2 * 1024 * 1024 }
  for (const e of entries) {
    const rule = allowed[e.name]
    check(rule, 'preview archive does not support ' + e.name + '.')
    check(e.size > 0 && e.size <= rule.max, e.name + ' must be at most ' + Math.round(rule.max / 1024) + ' KB.')
  }
  for (const [name, rule] of Object.entries(allowed))
    check(!rule.required || entries.some(e => e.name === name), 'preview archive needs ' + name + '.')
}
export function checkGame(entries, manifest) {
  check(entries.some(e => e.name === manifest.game.entry), 'game archive needs ' + manifest.game.entry + '.')
  check(!entries.some(e => e.name.startsWith('__tilt/')), 'The __tilt folder is reserved for the arcade.')
}
