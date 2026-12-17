import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url))

export function run(args, options = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', ...options })
  return { status, stdout, stderr, get json() { return JSON.parse(stdout) } }
}

/** A temporary directory that is removed after the test. */
export function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'tilt-arcade-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** A fresh starter game. */
export function game(t) {
  const dir = join(temp(t), 'space-pinball')
  const result = run(['init', dir])
  if (result.status !== 0) throw new Error(result.stderr)
  return dir
}

export const readJson = path => JSON.parse(readFileSync(path, 'utf8'))

export function editManifest(dir, edit) {
  const path = join(dir, 'tilt.json'), manifest = readJson(path)
  edit(manifest)
  writeFileSync(path, JSON.stringify(manifest, null, 2))
}
