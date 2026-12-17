import { mkdirSync, readFileSync, statSync, lstatSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { checkManifest, templateManifest, templateUrl } from './manifest.js'
import { GameError, type JsonObject } from './util.js'
import { sha256, writeZip } from './zip.js'

export interface InitOptions { name?: string | undefined; title?: string | undefined; force?: boolean | undefined }

export interface InitResult {
  ok: true
  dir: string
  name: string
  title: string
  files: string[]
  overwritten: string[]
}

/** Path in the new game, and its source in the template when that differs. */
const FILES: [target: string, source?: string][] = [
  ['tilt.json'],
  ['src/index.html'],
  ['src/game.js'],
  ['preview/cover.webp'],
  // npm leaves .gitignore files out of packages, so dot names are stored without the dot.
  ['.github/workflows/release.yml', 'github/workflows/release.yml'],
  // The release workflow runs tools/release.mjs.
  ...['cockpit', 'glb', 'manifest', 'pack', 'release', 'zip'].map((tool): [string] => [`tools/${tool}.mjs`]),
  ['README.md'],
  ['.gitignore', 'gitignore'],
]

const SLUG = /^[a-z0-9][a-z0-9_-]{0,47}$/

const slugify = (text: string): string =>
  text.toLowerCase().replace(/[^a-z0-9_]+/g, '-').replace(/^[-_]+/, '').slice(0, 48).replace(/[-_]+$/, '') || 'my-arcade-game'

const titleize = (slug: string): string =>
  slug.split(/[-_]+/).filter(Boolean).map(word => word[0]!.toUpperCase() + word.slice(1)).join(' ').slice(0, 36).trim()

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function initGame(dir: string, options: InitOptions = {}): InitResult {
  const target = resolve(dir)
  const name = options.name ?? slugify(basename(target))
  if (!SLUG.test(name)) throw new GameError('--name must be 1 to 48 lowercase letters, digits, hyphens or underscores, such as space-pinball.')
  const title = (options.title ?? titleize(name)).trim()

  const manifest: JsonObject = { ...templateManifest(), name: title }
  const fill = (text: string, shown = title): string => text
    .replaceAll('{{SLUG}}', name)
    .replaceAll('{{PRIMARY}}', String(manifest.primary))
    .replaceAll('{{SECONDARY}}', String(manifest.secondary))
    .replaceAll('{{TITLE}}', () => shown)

  const contents = new Map<string, Buffer>()
  for (const [path, source = path] of FILES) {
    const data = readFileSync(templateUrl(source))
    contents.set(path, path.startsWith('src/') || path === 'README.md'
      ? Buffer.from(fill(data.toString('utf8'), path.endsWith('.html') ? escapeHtml(title) : title)) : data)
  }
  // Stamp real sizes and digests, so the new manifest is complete from the start.
  const stamp = (folder: string, file: string) => {
    const zip = writeZip([...contents].filter(([path]) => path.startsWith(folder))
      .map(([path, data]) => [path.slice(folder.length), data] as const).sort(([a], [b]) => a < b ? -1 : 1))
    return { file, bytes: zip.length, sha256: sha256(zip) }
  }
  manifest.preview = stamp('preview/', 'preview.zip')
  manifest.game = { ...stamp('src/', 'game.zip'), entry: 'index.html' }
  const { errors } = checkManifest(manifest)
  if (errors.length) throw new GameError('--title is not valid. ' + errors.join(' '))
  contents.set('tilt.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n'))

  if (statSync(target, { throwIfNoEntry: false })?.isDirectory() === false) throw new GameError(`${target} is not a directory.`)
  const existing = [...contents.keys()].filter(path => lstatSync(join(target, path), { throwIfNoEntry: false }))
  if (existing.length && !options.force)
    throw new GameError(`${target} already has ${existing.join(', ')}. Use --force to overwrite.`, { conflicts: existing })

  for (const [path, data] of contents) {
    mkdirSync(dirname(join(target, path)), { recursive: true })
    writeFileSync(join(target, path), data)
  }
  return { ok: true, dir: target, name, title, files: [...contents.keys()], overwritten: existing }
}
