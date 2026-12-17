import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { list, read } from '../src/template/tools/zip.mjs'
import { zip as officialZip } from '../src/template/tools/pack.mjs'
import { writeZip } from '../dist/zip.js'
import { CLI, editManifest, game, readJson, run, temp } from './helpers.mjs'

const sha = data => createHash('sha256').update(data).digest('hex')
const codes = issues => issues.map(issue => issue.code)
const validate = dir => run(['validate', dir, '--json']).json
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8', stdio: 'pipe' })

test('help, version and usage errors', () => {
  for (const args of [['--help'], ['-h'], []]) {
    const { status, stdout } = run(args)
    assert.equal(status, 0)
    for (const command of ['init', 'validate', 'pack', 'mcp']) assert.match(stdout, new RegExp('^  ' + command, 'm'))
  }
  const { version } = readJson(new URL('../package.json', import.meta.url))
  for (const flag of ['--version', '-v']) assert.equal(run([flag]).stdout, version + '\n')
  assert.match(run(['pack', '--help']).stdout, /--update-manifest/)
  assert.equal(run(['nope']).status, 2)
  assert.equal(run(['validate', '--nope']).status, 2)
  assert.equal(run(['validate', 'a', 'b']).status, 2)
  assert.equal(run(['validate', '--nope', '--json']).json.ok, false)
})

test('the built CLI is executable', () => {
  assert.ok(statSync(CLI).mode & 0o111)
  assert.ok(readFileSync(CLI, 'utf8').startsWith('#!/usr/bin/env node\n'))
})

test('init creates a complete, valid game', t => {
  const dir = game(t)
  for (const file of ['tilt.json', 'src/index.html', 'src/game.js', 'preview/cover.webp', '.github/workflows/release.yml', 'tools/release.mjs', 'README.md', '.gitignore'])
    assert.ok(existsSync(join(dir, file)), file)
  const manifest = readJson(join(dir, 'tilt.json'))
  assert.equal(manifest.schemaVersion, 3)
  assert.equal(manifest.engine, 'tilt-v3')
  assert.equal(manifest.name, 'Space Pinball')
  assert.deepEqual(manifest.network, [])
  for (const file of ['src/index.html', 'src/game.js', 'README.md']) assert.doesNotMatch(readFileSync(join(dir, file), 'utf8'), /\{\{/)

  const result = validate(dir)
  assert.equal(result.valid, true)
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.warnings, [])
  assert.equal(result.stats.digests, 'current')
})

test('init uses --name and --title, and --json', t => {
  const dir = temp(t)
  const { status, json } = run(['init', '--name', 'my-slug', '--title', 'Rock & $& Roll', '--json'], { cwd: dir })
  assert.equal(status, 0)
  assert.equal(json.name, 'my-slug')
  assert.equal(readJson(join(dir, 'tilt.json')).name, 'Rock & $& Roll')
  assert.match(readFileSync(join(dir, 'src/index.html'), 'utf8'), /<title>Rock &amp; \$&amp; Roll<\/title>/)
  assert.match(readFileSync(join(dir, 'README.md'), 'utf8'), /\/OWNER\/my-slug`/)
})

test('init rejects bad names and titles without writing', t => {
  const dir = temp(t)
  assert.equal(run(['init', dir, '--name', 'Bad Name']).status, 1)
  assert.equal(run(['init', dir, '--title', '<b>x</b>']).status, 1)
  assert.equal(run(['init', dir, '--title', 'x'.repeat(37)]).status, 1)
  assert.deepEqual(readdirSync(dir), [])
})

test('init does not overwrite without --force', t => {
  const dir = temp(t)
  writeFileSync(join(dir, 'README.md'), 'mine')
  writeFileSync(join(dir, 'notes.txt'), 'keep')
  const refused = run(['init', dir, '--json'])
  assert.equal(refused.status, 1)
  assert.deepEqual(refused.json.conflicts, ['README.md'])
  assert.equal(readFileSync(join(dir, 'README.md'), 'utf8'), 'mine')
  assert.ok(!existsSync(join(dir, 'tilt.json')))

  const forced = run(['init', dir, '--force', '--json'])
  assert.equal(forced.status, 0)
  assert.deepEqual(forced.json.overwritten, ['README.md'])
  assert.notEqual(readFileSync(join(dir, 'README.md'), 'utf8'), 'mine')
  assert.equal(readFileSync(join(dir, 'notes.txt'), 'utf8'), 'keep')
  assert.match(run(['init', dir]).stderr, /already has tilt\.json/)
})

test('validate reports every manifest error at once', t => {
  const dir = game(t)
  editManifest(dir, m => {
    m.schemaVersion = 2
    m.difficulty = 'Hard'
    m.primary = 'blue'
    m.cabinet.form = 'box'
    m.controls.layout = 'joypad'
    m.vr = 'yes'
    m.display = 'window'
    m.network = ['https://x.com']
    m.game.entry = '../index.html'
    m.extra = 1
    delete m.genre
  })
  const { status, json } = run(['validate', dir, '--json'])
  assert.equal(status, 1)
  const messages = json.errors.filter(e => e.code === 'manifest').map(e => e.message).join('\n')
  for (const part of [/schemaVersion 3/, /difficulty/, /primary/, /cabinet\.form/, /controls\.layout/, /vr must/, /display must/, /network lists/, /game\.entry/, /extra/, /genre/])
    assert.match(messages, part)
  const human = run(['validate', dir])
  assert.equal(human.status, 1)
  assert.match(human.stdout, /✗ tilt\.json .*difficulty/)
})

test('validate reports rules that span two fields', t => {
  const dir = game(t)
  editManifest(dir, m => { m.preview.file = 'game.zip' })
  assert.deepEqual(validate(dir).errors.map(e => e.message), ['preview and game need different files.'])
})

test('validate accepts a manifest the packer has not stamped yet', t => {
  const dir = game(t)
  editManifest(dir, m => { for (const part of [m.game, m.preview]) { delete part.bytes; delete part.sha256 } })
  const result = validate(dir)
  assert.equal(result.valid, true)
  assert.equal(result.stats.digests, 'missing')
  editManifest(dir, m => { m.game.sha256 = 'ABC' })
  assert.match(validate(dir).errors[0].message, /game\.sha256/)
})

test('validate handles missing and broken files', t => {
  const dir = game(t)
  writeFileSync(join(dir, 'tilt.json'), '{')
  assert.deepEqual(codes(validate(dir).errors), ['manifest'])
  rmSync(join(dir, 'tilt.json'))
  rmSync(join(dir, 'src/index.html'))
  rmSync(join(dir, 'preview/cover.webp'))
  assert.deepEqual(codes(validate(dir).errors), ['missing-manifest', 'missing-entry', 'missing-cover'])
  rmSync(join(dir, 'src'), { recursive: true })
  rmSync(join(dir, 'preview'), { recursive: true })
  assert.deepEqual(codes(validate(dir).errors), ['missing-manifest', 'missing-folder', 'missing-folder'])
  assert.equal(run(['validate', join(dir, 'nowhere')]).status, 1)
})

test('validate checks the preview folder', t => {
  const dir = game(t), cover = join(dir, 'preview/cover.webp'), original = readFileSync(cover)
  writeFileSync(cover, Buffer.concat([original, Buffer.alloc(400 * 1024 - original.length)]))
  assert.equal(validate(dir).valid, true, 'exactly 400 KB is allowed')
  writeFileSync(cover, Buffer.concat([original, Buffer.alloc(400 * 1024 - original.length + 1)]))
  assert.deepEqual(codes(validate(dir).errors), ['cover-size'])
  writeFileSync(cover, 'not an image')
  assert.deepEqual(codes(validate(dir).warnings), ['cover-format'])
  writeFileSync(cover, original)
  writeFileSync(join(dir, 'preview/notes.txt'), 'x')
  assert.match(validate(dir).errors[0].message, /does not support notes\.txt/)
})

test('validate enforces both archive limits', t => {
  const dir = game(t)
  writeFileSync(join(dir, 'src/big.bin'), randomBytes(50 * 1024 * 1024))
  writeFileSync(join(dir, 'preview/big.bin'), randomBytes(3 * 1024 * 1024))
  const { errors, stats } = validate(dir)
  assert.deepEqual(errors.filter(e => e.code === 'too-large').map(e => e.file), ['src/', 'preview/'])
  assert.ok(stats.game.zipBytes > stats.game.maxZipBytes)
})

test('validate finds paths and URLs that fail in the arcade', t => {
  const dir = game(t), page = join(dir, 'src/index.html')
  const check = (html, js = 'requestAnimationFrame(() => {})') => {
    writeFileSync(page, '<canvas></canvas>\n' + html)
    writeFileSync(join(dir, 'src/game.js'), js)
    const { errors, warnings } = validate(dir)
    return [codes(errors).join(), codes(warnings).join()]
  }
  // HTML
  assert.deepEqual(check('<script src="/game.js"></script>'), ['absolute-path', ''])
  assert.deepEqual(check('<link rel=stylesheet href=/a.css>'), ['absolute-path', ''])
  assert.deepEqual(check('<script src="https://cdn.example.com/a.js"></script>'), ['external-url', ''])
  assert.deepEqual(check('<script src="//cdn.example.com/a.js"></script>'), ['external-url', ''])
  assert.deepEqual(check('<script type="importmap">{"imports":{"three":"https://unpkg.com/three"}}</script>'), ['external-url', ''])
  assert.deepEqual(check('<style>@import "https://fonts.example.com/x.css"; body{background:url(/bg.png)}</style>'), ['external-url,absolute-path', ''])
  assert.deepEqual(check('<script src="Game.js"></script>'), ['missing-file', ''])
  assert.deepEqual(check('<img src="gone.png">'), ['', 'missing-file'])
  assert.deepEqual(check('<iframe src="game.js"></iframe>'), ['', 'not-allowed'])
  assert.deepEqual(check('<!-- <script src="https://cdn.example.com/a.js"></script> -->'), ['', ''])
  assert.deepEqual(check('<link rel="canonical" href="https://example.com"><a href="#top">x</a><img src="data:image/png;base64,AA==">'), ['', ''])
  assert.deepEqual(check('<script src="./game.js?v=1"></script>'), ['', ''])
  // JavaScript
  const js = code => check('', code + '\nrequestAnimationFrame(() => {})')
  assert.deepEqual(js('fetch("https://api.example.com/x")'), ['external-url', ''])
  assert.deepEqual(js('import * as THREE from "https://cdn.example.com/three.js"'), ['external-url', ''])
  assert.deepEqual(js('img.src = "/hero.png"'), ['absolute-path', ''])
  assert.deepEqual(js('const api = "https://api.example.com"'), ['', 'external-url-string'])
  assert.deepEqual(js('const ns = "http://www.w3.org/2000/svg"'), ['', ''])
  assert.deepEqual(js('// see fetch("https://example.com")\n/* setTimeout( */'), ['', ''])
  assert.deepEqual(js('const quote = /["\']/g; // fetch("https://example.com")'), ['', ''])
  assert.deepEqual(js('setInterval(tick, 16); setTimeout(tick, 16)'), ['', 'timer,timer'])
  assert.deepEqual(check('', 'draw()'), ['', 'no-animation-frame'])

  writeFileSync(page, '<canvas></canvas>\n\n<script src="/x.js"></script>')
  const [issue] = validate(dir).errors
  assert.equal(issue.file, 'src/index.html')
  assert.equal(issue.line, 3)
})

test('validate allows hosts listed in network', t => {
  const dir = game(t)
  editManifest(dir, m => { m.network = ['api.example.com'] })
  writeFileSync(join(dir, 'src/game.js'), 'fetch("https://api.example.com/x"); fetch("https://other.example.com/x"); requestAnimationFrame(f)')
  const { errors, warnings } = validate(dir)
  assert.equal(errors.length, 1)
  assert.match(errors[0].message, /other\.example\.com/)
  assert.deepEqual(codes(warnings), ['network'])
})

test('validate requires a canvas', t => {
  const dir = game(t)
  writeFileSync(join(dir, 'src/index.html'), '<!-- <canvas> --><script src="game.js"></script>')
  assert.deepEqual(codes(validate(dir).errors), ['missing-canvas'])
  writeFileSync(join(dir, 'src/game.js'), 'document.body.append(document.createElement("canvas")); requestAnimationFrame(f)')
  const result = validate(dir)
  assert.equal(result.valid, true)
  assert.deepEqual(codes(result.warnings), ['missing-canvas'])
})

test('pack writes readable archives with correct sizes and digests', async t => {
  const dir = game(t), before = readFileSync(join(dir, 'tilt.json'), 'utf8')
  mkdirSync(join(dir, 'src/levels'))
  writeFileSync(join(dir, 'src/levels/één.json'), '{}')
  writeFileSync(join(dir, 'src/.hidden'), 'x')
  const { status, json } = run(['pack', dir, '--json'])
  assert.equal(status, 0)
  assert.equal(json.manifestUpdated, false)
  assert.equal(readFileSync(join(dir, 'tilt.json'), 'utf8'), before)

  for (const [kind, folder, names] of [['game', 'src', ['game.js', 'index.html', 'levels/één.json']], ['preview', 'preview', ['cover.webp']]]) {
    const path = join(dir, 'dist', kind + '.zip'), bytes = readFileSync(path)
    assert.equal(json[kind].path, path)
    assert.equal(json[kind].bytes, bytes.length)
    assert.equal(json[kind].sha256, sha(bytes))
    const entries = list(bytes)
    assert.deepEqual(entries.map(e => e.name), names)
    for (const entry of entries) assert.deepEqual(Buffer.from(await read(bytes, entry)), readFileSync(join(dir, folder, entry.name)))
    // An independent reader also checks the CRCs.
    const unzip = spawnSync('unzip', ['-tq', path])
    if (!unzip.error) assert.equal(unzip.status, 0, String(unzip.stdout))
  }
  const again = run(['pack', dir, '--json']).json
  assert.equal(again.game.sha256, json.game.sha256)
})

test('the archives match the official packer byte for byte', t => {
  const files = [['a.txt', Buffer.from('hello '.repeat(500))], ['b/é.bin', randomBytes(5000)], ['empty', Buffer.alloc(0)]]
  assert.deepEqual(writeZip(files), officialZip(files))

  const ours = game(t), theirs = join(temp(t), 'copy')
  editManifest(ours, m => { m.name = 'Edited' })
  writeFileSync(join(ours, 'src/extra.txt'), 'x'.repeat(1000))
  cpSync(ours, theirs, { recursive: true })
  assert.equal(run(['pack', ours, '--out', '.', '--update-manifest']).status, 0)
  execFileSync(process.execPath, ['tools/pack.mjs', '.'], { cwd: theirs })
  for (const file of ['game.zip', 'preview.zip', 'tilt.json']) assert.deepEqual(readFileSync(join(ours, file)), readFileSync(join(theirs, file)), file)
  execFileSync(process.execPath, ['tools/pack.mjs', '.', '--check'], { cwd: ours })
})

test('the release workflow command works in a new game', t => {
  const dir = game(t)
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'x')
  git(dir, 'tag', 'v1.0.0')
  const output = join(temp(t), 'output')
  execFileSync(process.execPath, ['tools/release.mjs'], { cwd: dir, env: { ...process.env, GITHUB_OUTPUT: output } })
  assert.equal(readFileSync(output, 'utf8'), 'version=1.0.1\n')
  git(dir, 'add', 'tilt.json', 'preview.zip', 'game.zip') // fails if .gitignore covers them
})

test('pack --out and --update-manifest', t => {
  const dir = game(t)
  writeFileSync(join(dir, 'src/new.txt'), 'new')
  writeFileSync(join(dir, 'attract.webm'), 'clip')
  const { json } = run(['pack', dir, '--out', 'build/zips', '--update-manifest', '--json'])
  assert.equal(json.out, join(dir, 'build/zips'))
  assert.ok(!existsSync(join(dir, 'dist')))
  const manifest = readJson(join(dir, 'tilt.json'))
  for (const kind of ['game', 'preview']) {
    const bytes = readFileSync(join(dir, 'build/zips', kind + '.zip'))
    assert.equal(manifest[kind].bytes, bytes.length)
    assert.equal(manifest[kind].sha256, sha(bytes))
  }
  assert.equal(manifest.game.entry, 'index.html')
  assert.deepEqual(manifest.attract, { file: 'attract.webm', bytes: 4, sha256: sha('clip') })
  assert.equal(validate(dir).stats.digests, 'current')
  for (const out of ['src', 'src/out', 'preview']) assert.equal(run(['pack', dir, '--out', out]).status, 1)
})

test('pack refuses an invalid game', t => {
  const dir = game(t)
  editManifest(dir, m => { m.engine = 'v2' })
  const human = run(['pack', dir])
  assert.equal(human.status, 1)
  assert.match(human.stderr, /engine tilt-v3/)
  const { status, json } = run(['pack', dir, '--json'])
  assert.equal(status, 1)
  assert.equal(json.valid, false)
  assert.equal(json.errors.length, 1)
  assert.ok(!existsSync(join(dir, 'dist')))
})

test('pack prints the instant-play URL and release steps', t => {
  const dir = game(t)
  assert.match(run(['pack', dir]).stdout, /https:\/\/tilt-arcade\.com\/p\/<owner>\/<repo>/)
  git(dir, 'init', '-q')
  git(dir, 'remote', 'add', 'origin', 'x')
  for (const url of ['https://github.com/ada/space.pinball.git', 'git@github.com:ada/space.pinball.git', 'ssh://git@github.com/ada/space.pinball', 'https://token@github.com/ada/space.pinball/']) {
    git(dir, 'remote', 'set-url', 'origin', url)
    const { stdout } = run(['pack', dir])
    assert.match(stdout, /https:\/\/tilt-arcade\.com\/p\/ada\/space\.pinball\n/, url)
    assert.match(stdout, /gh release create "v1\.0\.0"/)
    assert.doesNotMatch(stdout, /token/)
  }
  git(dir, 'remote', 'set-url', 'origin', 'https://gitlab.com/ada/x.git')
  assert.equal(run(['pack', dir, '--json']).json.repository, null)

  // The remote of an outer repository is not the game's.
  git(dir, 'remote', 'set-url', 'origin', 'https://github.com/ada/outer.git')
  run(['init', join(dir, 'inner')])
  assert.equal(run(['pack', join(dir, 'inner'), '--json']).json.repository, null)
})
