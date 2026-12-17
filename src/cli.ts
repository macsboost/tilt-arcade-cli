#!/usr/bin/env node
import { relative } from 'node:path'
import { parseArgs, type ParseArgsConfig } from 'node:util'
import { initGame } from './init.js'
import type { Issue } from './lint.js'
import { serveMcp } from './mcp.js'
import { packGame, validateGame, type ArchiveStats, type Validation } from './project.js'
import { GameError, messageOf, packageVersion } from './util.js'

const HELP = `tilt-arcade ${packageVersion}
Build HTML5 games for Tilt Arcade (https://tilt-arcade.com).

Usage: tilt-arcade <command> [options]

Commands:
  init [dir]       Create a working starter game
  validate [dir]   Check a game against the schema 3 rules
  pack [dir]       Build game.zip and preview.zip
  mcp              Run the MCP server on stdin and stdout

Options:
  -h, --help       Show help, also for one command
  -v, --version    Show the version

dir is the current directory by default.
Exit codes: 0 success, 1 invalid game or failure, 2 wrong usage.`

const COMMAND_HELP: Record<string, string> = {
  init: `Usage: tilt-arcade init [dir] [options]

Create a working starter game: tilt.json, src/, preview/, tools/, a README and
the GitHub release workflow. Fails if any of those files exist.

Options:
  --name <slug>    Repository slug, such as space-pinball (default: directory name)
  --title <title>  Title shown in the arcade, up to 36 characters (default: from the name)
  --force          Overwrite existing files
  --json           Print the result as JSON`,
  validate: `Usage: tilt-arcade validate [dir] [options]

Check tilt.json, src/ and preview/ against the Tilt Arcade schema 3 rules.
Exits with 0 when the game is valid and 1 when it is not. Warnings do not fail.

Options:
  --json           Print the result as JSON`,
  pack: `Usage: tilt-arcade pack [dir] [options]

Validate the game, then pack src/ into game.zip and preview/ into preview.zip.

Options:
  --out <dir>          Output directory, relative to the game (default: dist)
  --update-manifest    Write the sizes and SHA-256 digests into tilt.json
  --json               Print the result as JSON`,
  mcp: `Usage: tilt-arcade mcp

Run a Model Context Protocol server on stdin and stdout. MCP clients start it
with: npx -y tilt-arcade mcp`,
}

const print = (text: string) => { process.stdout.write(text + '\n') }
const printJson = (value: unknown) => print(JSON.stringify(value, null, 2))
const number = (value: number) => value.toLocaleString('en-US')

const formatIssues = (mark: string, issues: Issue[]): string[] => issues.map(({ file, line, message }) =>
  `  ${mark} ${file ? file + (line ? ':' + line : '') + '  ' : ''}${message}`)

function report({ errors, warnings }: Pick<Validation, 'errors' | 'warnings'>): string {
  return [
    ...(errors.length ? [`Errors (${errors.length}):`, ...formatIssues('✗', errors)] : []),
    ...(warnings.length ? [`Warnings (${warnings.length}):`, ...formatIssues('!', warnings)] : []),
  ].join('\n')
}

class UsageError extends Error {}

function parse<T extends NonNullable<ParseArgsConfig['options']>>(args: string[], options: T) {
  try {
    const parsed = parseArgs({ args, options, allowPositionals: true, strict: true })
    if (parsed.positionals.length > 1) throw new Error('Only one directory can be given.')
    return { values: parsed.values, dir: parsed.positionals[0] ?? '.' }
  } catch (error) { throw new UsageError(messageOf(error)) }
}

function init(args: string[]): number {
  const { values, dir } = parse(args, {
    name: { type: 'string' }, title: { type: 'string' }, force: { type: 'boolean' }, json: { type: 'boolean' },
  })
  const result = initGame(dir, values)
  if (values.json) { printJson(result); return 0 }
  const folder = relative(process.cwd(), result.dir)
  print(`Created ${result.title} in ${result.dir}

${result.files.map(file => '  ' + file).join('\n')}

Next:
${folder ? `  cd ${/^[\w./-]+$/.test(folder) ? folder : JSON.stringify(folder)}\n` : ''}  Open src/index.html in a browser to play
  npx tilt-arcade validate
  See README.md to publish it`)
  return 0
}

function validate(args: string[]): number {
  const { values, dir } = parse(args, { json: { type: 'boolean' } })
  const result = validateGame(dir)
  if (values.json) printJson(result)
  else {
    const size = (file: string, stats: ArchiveStats) =>
      `  ${file.padEnd(12)} ${stats.files} files, ${number(stats.uncompressedBytes)} bytes${stats.zipBytes === null ? '' : `, ${number(stats.zipBytes)} of ${number(stats.maxZipBytes)} packed`}`
    const issues = report(result)
    if (issues) print(issues + '\n')
    print(`${result.valid ? '✓ Valid' : '✗ Not valid'}: ${result.dir}
${size('game.zip', result.stats.game)}
${size('preview.zip', result.stats.preview)}
  ${'digests'.padEnd(12)} ${{ current: 'match tilt.json', different: 'differ from tilt.json (fine, the release workflow rewrites them)', missing: 'not in tilt.json yet (fine, the release workflow writes them)' }[result.stats.digests]}`)
  }
  return result.valid ? 0 : 1
}

function pack(args: string[]): number {
  const { values, dir } = parse(args, {
    out: { type: 'string' }, 'update-manifest': { type: 'boolean' }, json: { type: 'boolean' },
  })
  const result = packGame(dir, { out: values.out, updateManifest: values['update-manifest'] })
  if (values.json) { printJson(result); return 0 }
  if (result.warnings.length) print(report({ errors: [], warnings: result.warnings }) + '\n')
  const steps = (list: string[]) => list.map((step, i) => `  ${i + 1}. ${step}`).join('\n')
  print(`Packed ${result.name} ${result.version}

${[result.game, result.preview].map(archive => `  ${archive.path}\n    bytes   ${archive.bytes}\n    sha256  ${archive.sha256}`).join('\n')}

tilt.json was ${result.manifestUpdated ? 'updated with these sizes and digests.' : 'not changed. Use --update-manifest to write these sizes and digests.'}

Publish with the release workflow, which packs the game again by itself:
${steps(result.release.workflow)}

Or publish a GitHub Release by hand:
${steps(result.release.manual)}

Instant play: ${result.playUrl}`)
  return 0
}

async function main(argv: string[]): Promise<number> {
  const [command, ...args] = argv
  if (command === undefined || command === '--help' || command === '-h' || command === 'help') { print(HELP); return 0 }
  if (command === '--version' || command === '-v') { print(packageVersion); return 0 }
  const help = Object.hasOwn(COMMAND_HELP, command) ? COMMAND_HELP[command] : undefined
  if (help === undefined) throw new UsageError(`Unknown command: ${command}`)
  if (args.includes('--help') || args.includes('-h')) { print(help); return 0 }
  switch (command) {
    case 'init': return init(args)
    case 'validate': return validate(args)
    case 'pack': return pack(args)
    default:
      if (args.length) throw new UsageError('mcp takes no arguments.')
      await serveMcp()
      return 0
  }
}

const argv = process.argv.slice(2)
try { process.exitCode = await main(argv) } catch (error) {
  const usage = error instanceof UsageError
  const details = error instanceof GameError ? error.details : {}
  if (argv.includes('--json')) printJson({ ok: false, error: messageOf(error), ...details })
  else {
    const issues = Array.isArray(details.errors) ? report(details as unknown as Validation) : ''
    console.error(`${issues ? issues + '\n\n' : ''}${messageOf(error)}${usage ? '\nRun "tilt-arcade --help" for usage.' : ''}`)
  }
  process.exitCode = usage ? 2 : 1
}
