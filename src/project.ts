import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { lintGame, type Issue } from './lint.js'
import { checkManifest } from './manifest.js'
import { playUrl, releaseSteps, remoteRepository, type ReleaseSteps, type Repository } from './release.js'
import { inspectGlb } from './template/tools/glb.mjs'
import { checkGame, checkPreview, MAX, PREVIEW_FILES, type Archive, type Manifest } from './template/tools/manifest.mjs'
import { limits, list } from './template/tools/zip.mjs'
import { GameError, isObject, messageOf, type JsonObject } from './util.js'
import { sha256, writeZip } from './zip.js'

export type { Issue } from './lint.js'

export interface ArchiveStats {
  files: number
  uncompressedBytes: number
  /** Size of the packed archive, or null when it could not be built. */
  zipBytes: number | null
  maxZipBytes: number
}

export interface Validation {
  valid: boolean
  dir: string
  errors: Issue[]
  warnings: Issue[]
  stats: {
    game: ArchiveStats
    preview: ArchiveStats
    /** bytes and sha256 in tilt.json against a build made here. Another machine's zlib may compress differently, so "different" is not a problem. */
    digests: 'current' | 'different' | 'missing'
  }
}

interface Built { files: Map<string, Uint8Array>; stats: ArchiveStats; zip?: Buffer }

interface Inspection {
  validation: Validation
  source?: JsonObject
  manifest?: Manifest
  game: Built
  preview: Built
  attract?: Archive
}

const COVER_MAX = PREVIEW_FILES['cover.webp']!.max
const mib = (bytes: number): string => (bytes / 1048576).toFixed(1) + ' MiB'
const isDirectory = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false
const isFile = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/** Files in the order the arcade's packer uses. Dot files are left out. */
function walk(root: string): { name: string; path: string; size: number }[] {
  const found: { name: string; path: string; size: number }[] = []
  const visit = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (name.startsWith('.')) continue
      const path = join(dir, name), stat = statSync(path)
      if (stat.isDirectory()) { visit(path); continue }
      if (!stat.isFile()) throw new Error(relative(root, path) + ' is not a regular file.')
      found.push({ name: relative(root, path).split(sep).join('/'), path, size: stat.size })
      if (found.length > limits.files) throw new Error(`There are more than ${limits.files} files.`)
    }
  }
  visit(root)
  return found
}

function build(project: string, kind: 'game' | 'preview', errors: Issue[]): Built {
  const folder = kind === 'game' ? 'src' : 'preview', max = MAX[kind]
  const built: Built = { files: new Map(), stats: { files: 0, uncompressedBytes: 0, zipBytes: null, maxZipBytes: max } }
  const fail = (code: string, message: string) => errors.push({ code, message, file: folder + '/' })
  if (!isDirectory(join(project, folder))) {
    fail('missing-folder', `The ${folder}/ folder is missing.`)
    return built
  }
  try {
    const files = walk(join(project, folder))
    built.stats.files = files.length
    built.stats.uncompressedBytes = files.reduce((total, file) => total + file.size, 0)
    if (built.stats.uncompressedBytes > limits.expanded) {
      fail('too-large', `${folder}/ holds ${mib(built.stats.uncompressedBytes)}. An archive may expand to at most ${mib(limits.expanded)}.`)
      return built
    }
    for (const file of files) built.files.set(file.name, readFileSync(file.path))
    const zip = writeZip([...built.files])
    list(zip) // the arcade's reader also rejects duplicate and unsafe names
    built.stats.zipBytes = zip.length
    if (zip.length > max) fail('too-large', `${kind}.zip would be ${mib(zip.length)}. The limit is ${mib(max)}.`)
    else built.zip = zip
  } catch (error) { fail('unreadable', `${folder}/ cannot be packed. ${messageOf(error)}`) }
  return built
}

/** The optional attract clip sits beside tilt.json and is only stamped, not packed. */
function stampAttract(project: string, source: JsonObject, errors: Issue[]): Archive | undefined {
  const listed = isObject(source.attract) ? source.attract.file : undefined
  if (source.attract !== undefined && (typeof listed !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}\.(?:mp4|webm)$/.test(listed)))
    return undefined // the manifest check reports it
  const file = listed as string | undefined ?? ['attract.mp4', 'attract.webm'].find(name => isFile(join(project, name)))
  if (file === undefined) return undefined
  const size = statSync(join(project, file), { throwIfNoEntry: false })?.size
  if (size === undefined) errors.push({ code: 'missing-file', message: `tilt.json lists ${file} but the file is missing.`, file })
  else if (size > MAX.attract) errors.push({ code: 'too-large', message: `${file} is ${mib(size)}. The limit is ${mib(MAX.attract)}.`, file })
  else {
    const bytes = readFileSync(join(project, file))
    return { file, bytes: bytes.length, sha256: sha256(bytes) }
  }
  return undefined
}

function inspect(dir: string): Inspection {
  const project = resolve(dir)
  if (!isDirectory(project)) throw new GameError(`${project} is not a directory.`)
  const errors: Issue[] = [], warnings: Issue[] = []
  const game = build(project, 'game', errors), preview = build(project, 'preview', errors)
  const validation: Validation = {
    valid: false, dir: project, errors, warnings,
    stats: { game: game.stats, preview: preview.stats, digests: 'missing' },
  }
  const result: Inspection = { validation, game, preview }

  let source: JsonObject | undefined
  const path = join(project, 'tilt.json')
  if (!isFile(path)) errors.unshift({ code: 'missing-manifest', message: 'tilt.json is missing. Run "tilt-arcade init" to create a game.', file: 'tilt.json' })
  else try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (isObject(parsed)) source = parsed
    else errors.unshift({ code: 'manifest', message: 'tilt.json must be a JSON object.', file: 'tilt.json' })
  } catch (error) {
    errors.unshift({ code: 'manifest', message: 'tilt.json is not valid JSON. ' + messageOf(error), file: 'tilt.json' })
  }

  if (source) {
    result.source = source
    // The packer writes sizes and digests, so they may be absent until then.
    const stamp = (built: Built) => ({ bytes: built.zip?.length ?? 22, sha256: built.zip ? sha256(built.zip) : '0'.repeat(64) })
    const stamps = {
      preview: { file: 'preview.zip', ...stamp(preview) },
      game: { file: 'game.zip', ...stamp(game), entry: 'index.html' },
    }
    const attract = stampAttract(project, source, errors)
    if (attract) result.attract = attract
    const fill = (section: unknown, defaults: object) => section === undefined ? defaults : isObject(section) ? { ...defaults, ...section } : section
    const { manifest, errors: problems } = checkManifest({
      ...source,
      preview: fill(source.preview, stamps.preview),
      game: fill(source.game, stamps.game),
      ...(source.attract === undefined ? {} : { attract: fill(source.attract, attract ?? { bytes: 22, sha256: '0'.repeat(64) }) }),
    })
    errors.unshift(...problems.map(message => ({ code: 'manifest', message, file: 'tilt.json' })))
    if (manifest) result.manifest = manifest

    const digests = (['preview', 'game'] as const).map(kind => {
      const section = source[kind]
      if (!isObject(section) || section.bytes === undefined || section.sha256 === undefined) return 'missing'
      return section.bytes === stamps[kind].bytes && section.sha256 === stamps[kind].sha256 ? 'current' : 'different'
    })
    validation.stats.digests = digests.includes('missing') ? 'missing' : digests.includes('different') ? 'different' : 'current'
  }

  const { manifest } = result
  const listedEntry = isObject(source?.game) ? source.game.entry : undefined
  const entry = manifest?.game.entry ?? (typeof listedEntry === 'string' ? listedEntry : 'index.html')
  if (game.stats.zipBytes !== null) {
    if (!game.files.has(entry)) errors.push({ code: 'missing-entry', message: `The entry page src/${entry} is missing.`, file: 'src/' + entry })
    else if (manifest) attempt(errors, 'src/', () => checkGame(entriesOf(game), manifest))
  }

  if (isDirectory(join(project, 'preview'))) {
    const cover = preview.files.get('cover.webp'), file = 'preview/cover.webp'
    if (!cover) {
      // Nothing was read if the folder was too large or unreadable.
      if (!isFile(join(project, file))) errors.push({ code: 'missing-cover', message: 'preview/cover.webp is missing.', file })
    } else if (cover.length === 0 || cover.length > COVER_MAX)
      errors.push({ code: 'cover-size', message: `preview/cover.webp is ${cover.length} bytes. It must be 1 to ${COVER_MAX} bytes (400 KB).`, file })
    else {
      if (Buffer.from(cover.subarray(0, 4)).toString('latin1') !== 'RIFF' || Buffer.from(cover.subarray(8, 12)).toString('latin1') !== 'WEBP')
        warnings.push({ code: 'cover-format', message: 'preview/cover.webp does not look like a WebP image.', file })
      if (manifest) attempt(errors, 'preview/', () => checkPreview(entriesOf(preview), manifest))
    }
    for (const [name, data] of preview.files)
      if (name.endsWith('.glb')) attempt(errors, 'preview/' + name, () => inspectGlb(data, name))
  }

  const network = manifest?.network ?? []
  const found = lintGame({ files: game.files, entry, network })
  errors.push(...found.errors)
  warnings.push(...found.warnings)
  if (network.length) warnings.push({ code: 'network', message: 'The instant link never gets network access, so the game must also work without the hosts in "network".', file: 'tilt.json' })
  validation.valid = errors.length === 0
  return result
}

const entriesOf = (built: Built) => [...built.files].map(([name, data]) => ({ name, size: data.length }))

function attempt(errors: Issue[], file: string, run: () => unknown): void {
  try { run() } catch (error) { errors.push({ code: 'archive', message: messageOf(error), file }) }
}

export const validateGame = (dir: string): Validation => inspect(dir).validation

export interface PackOptions { out?: string | undefined; updateManifest?: boolean | undefined }

export interface PackResult {
  ok: true
  dir: string
  out: string
  name: string
  version: string
  game: Archive & { path: string }
  preview: Archive & { path: string }
  manifestUpdated: boolean
  repository: Repository | null
  playUrl: string
  release: ReleaseSteps
  warnings: Issue[]
}

export function packGame(dir: string, options: PackOptions = {}): PackResult {
  const { validation, source, manifest, game, preview, attract } = inspect(dir)
  if (!validation.valid || !source || !manifest || !game.zip || !preview.zip)
    throw new GameError('The game is not valid, so nothing was packed.', { ...validation })

  const project = validation.dir, out = resolve(project, options.out ?? 'dist')
  for (const folder of ['src', 'preview']) {
    const inside = relative(join(project, folder), out)
    if (inside === '' || !(inside === '..' || inside.startsWith('..' + sep) || resolve(inside) === inside))
      throw new GameError(`--out cannot be inside ${folder}/, because the archives would be packed into themselves.`)
  }

  const archives = {
    preview: { file: manifest.preview.file, bytes: preview.zip.length, sha256: sha256(preview.zip) },
    game: { file: manifest.game.file, bytes: game.zip.length, sha256: sha256(game.zip) },
  }
  const paths = { preview: join(out, archives.preview.file), game: join(out, archives.game.file) }
  mkdirSync(out, { recursive: true })
  writeFileSync(paths.preview, preview.zip)
  writeFileSync(paths.game, game.zip)
  if (options.updateManifest) {
    const next = { ...source, preview: archives.preview, game: { ...archives.game, entry: manifest.game.entry }, ...(attract ? { attract } : {}) }
    writeFileSync(join(project, 'tilt.json'), JSON.stringify(next, null, 2) + '\n')
  }

  const repository = remoteRepository(project)
  return {
    ok: true, dir: project, out, name: manifest.name, version: manifest.version,
    game: { ...archives.game, path: paths.game },
    preview: { ...archives.preview, path: paths.preview },
    manifestUpdated: options.updateManifest === true,
    repository, playUrl: playUrl(repository),
    release: releaseSteps(repository, manifest.version, existsSync(join(project, '.github/workflows/release.yml'))),
    warnings: validation.warnings,
  }
}
