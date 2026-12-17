import { templateManifest } from './manifest.js'
import { playUrl, releaseSteps } from './release.js'
import { ASPECTS, CONTROLS, LIMITS, SCREENS, SIDES } from './template/tools/cockpit.mjs'
import { MODEL } from './template/tools/glb.mjs'
import * as rules from './template/tools/manifest.mjs'
import { limits } from './template/tools/zip.mjs'

/** The schema 3 rules. Lists and limits come from the arcade's own decoder. */
export function tiltSpec() {
  return {
    schemaVersion: 3,
    engine: 'tilt-v3',
    references: {
      rules: 'https://tilt-arcade.com/agents.md',
      skill: 'https://tilt-arcade.com/skill.md',
      format: 'https://tilt-arcade.com/docs/game-format',
      template: 'https://github.com/macsboost/tilt-game-template',
    },
    layout: {
      'src/': 'The whole game, packed as it is into game.zip. Everything it loads is here, with relative paths. There is no build step.',
      'src/index.html': 'Entry page (game.entry). One main <canvas>.',
      'preview/cover.webp': 'Required listing image, at most 400 KB.',
      'preview/': 'Optional cabinet art and .glb models named in tilt.json. Other files are rejected.',
      'tilt.json': 'Manifest and listing.',
      'attract.mp4 or attract.webm': 'Optional clip beside tilt.json, at most 8 MiB.',
      'tools/': 'The packer run by the release workflow. Do not edit.',
      '.github/workflows/release.yml': 'Packs and publishes on every push to main. Do not edit.',
    },
    limits: {
      gameZipBytes: rules.MAX.game,
      previewZipBytes: rules.MAX.preview,
      attractBytes: rules.MAX.attract,
      archiveFiles: limits.files,
      archiveExpandedBytes: limits.expanded,
      archivePathLength: limits.name,
      previewFiles: rules.PREVIEW_FILES,
      model: MODEL,
    },
    manifest: {
      example: templateManifest(),
      unknownFields: 'rejected',
      required: {
        schemaVersion: '3',
        engine: '"tilt-v3"',
        version: 'x.y.z. The release workflow moves the patch number when the tag exists',
        name: 'plain text, 1-36 characters, no links or markup',
        genre: 'plain text, 1-24 characters',
        difficulty: ['Easy', 'Medium', 'Advanced', 'Expert'],
        description: 'plain text, 1-220 characters',
        primary: '#rrggbb',
        secondary: '#rrggbb',
        cabinet: {
          form: rules.FORMS,
          screen: `{ width, height }, integers from 160 to ${rules.MAX.screen}`,
          style: rules.STYLES_BY_FORM,
          size: { description: 'optional [width, depth, height] in metres, each from 0.2 up to', max: rules.ENVELOPES },
          model: 'a .glb in preview/. Required with size for custom, optional for rideon',
          lights: rules.LIGHTS,
          motion: { sitdownRideonCustom: rules.MOTION, motionPlatforms: rules.PLATFORMS, note: 'gimbal yaw may be "continuous"' },
          platform: 'motion form only: ' + Object.keys(rules.PLATFORMS).join(', '),
          cockpit: { form: 'motion only', controls: CONTROLS, sides: SIDES, limits: LIMITS },
          screens: { form: 'motion only', ranges: SCREENS, aspect: Object.keys(ASPECTS) },
        },
        preview: '{ file, bytes, sha256 }. The packer writes bytes and sha256',
        game: '{ file, bytes, sha256, entry }. entry is an .html path inside src/, default index.html',
      },
      optional: {
        instructions: 'plain text, 1-400 characters',
        discoverable: 'boolean, default true',
        controls: {
          layout: rules.LAYOUTS,
          buttons: 'up to 8 labels of 1-8 characters',
          items: { description: 'custom layout only, and required there: 1-12 of { type, x, y } with x and y from 0 to 1', types: rules.PARTS },
          model: 'a .glb in preview/ that replaces a wheel, yoke or gun',
          guns: '1 or 2, gun layout only',
        },
        vr: ['cabinet', 'none'],
        display: rules.DISPLAYS,
        network: `[] by default. Up to ${rules.MAX.hosts} lowercase host names. Instant links never get network access`,
        rating: rules.RATINGS,
        hands: 'boolean: playable in VR with pinches alone',
        motion: 'boolean: the game calls tilt.motion()',
        attract: '{ file, bytes, sha256 } for an .mp4 or .webm beside tilt.json',
        derivedFrom: 'a machine ID',
      },
    },
    gameRules: [
      'No network by default. Bundle every library, font, image and sound in src/. No CDN links or API calls.',
      'Draw the game into one main <canvas>, sized with CSS to fit any window shape.',
      'Drive the game with requestAnimationFrame, not setInterval or setTimeout.',
      'Start audio only after the first key, click, tap or button press.',
      'No frames, pop-ups, forms or links that leave the page.',
      'No pause menu or exit button. The arcade handles pause, mute, volume, fullscreen and leaving.',
    ],
    input: {
      keyboard: 'keydown and keyup with event.code',
      pointer: 'pointerdown, pointermove and pointerup on the canvas, for mouse and touch',
      gamepad: 'navigator.getGamepads() with the standard mapping. Button 0 is the main action',
      avoid: 'Do not require a mouse hover, a right click or a physical keyboard',
    },
    windowTilt: {
      note: 'window.tilt exists only inside the arcade, so guard every call with ?.',
      'window.tilt?.start()': 'on the first input of a run',
      'window.tilt?.score(points)': 'whenever the score changes, whole numbers',
      'window.tilt?.gameOver(points)': 'once, when the run ends',
      'window.tilt?.save(data)': "up to 16 KB, kept in the player's browser",
      'window.tilt?.saved': 'what save() stored, or null',
    },
    packaging: {
      archives: 'game.zip holds the contents of src/ and preview.zip the contents of preview/, without the folder name. Dot files are left out.',
      format: 'Deterministic ZIP: sorted names, UTF-8, timestamp 1980-01-01, deflate level 9 or stored. No ZIP64, encryption or duplicate names.',
      sha256: '64 lowercase hex characters, over the whole archive',
      release: 'tilt.json, game.zip and preview.zip are committed at the repository root, and the commit is tagged v<version> by a GitHub Release.',
    },
    publishing: {
      instantPlayUrl: playUrl(null),
      note: 'Plays the newest release of a public repository. It is labelled as unreviewed, has no network access and saves no score.',
      steps: releaseSteps(null),
      hall: 'For a cabinet in the 3D and VR hall the owner submits the game at https://tilt-arcade.com/?studio=1',
    },
  }
}
