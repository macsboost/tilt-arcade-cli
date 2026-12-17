#!/usr/bin/env node
// Pick the next free version, write it to tilt.json and pack both archives.
// The release workflow runs this on every push. Run it yourself with
//   node tools/release.mjs
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { pack } from './pack.mjs'

const root = process.argv[2] ?? '.'
const path = root + '/tilt.json'
const manifest = JSON.parse(readFileSync(path, 'utf8'))
const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(manifest.version ?? '')
if (!parts) { console.error('tilt.json needs a version such as 1.0.0'); process.exit(1) }
const tags = new Set(execFileSync('git', ['-C', root, 'tag', '--list', 'v*'], { encoding: 'utf8' }).split('\n').filter(Boolean))
let [major, minor, patch] = parts.slice(1).map(Number)
// A version is released once. Keep the major and minor you chose and move the patch.
while (tags.has(`v${major}.${minor}.${patch}`)) patch++
manifest.version = `${major}.${minor}.${patch}`
writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n')
try {
  const packed = pack(root)
  console.log(`Packed ${packed.name} ${packed.version} · game ${packed.game.bytes.toLocaleString('en-US')} bytes`)
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${manifest.version}\n`)
