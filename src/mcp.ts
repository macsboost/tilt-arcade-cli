// MCP server over stdio: JSON-RPC 2.0, one message per line. Only protocol
// messages go to stdout.
import { initGame } from './init.js'
import { packGame, validateGame } from './project.js'
import { parseRepository, playUrl, releaseSteps } from './release.js'
import { tiltSpec } from './spec.js'
import { GameError, isObject, messageOf, packageVersion, type JsonObject } from './util.js'

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

interface Property { type: 'string' | 'boolean'; description: string }
interface Tool {
  name: string
  title: string
  description: string
  properties: Record<string, Property>
  required: string[]
  annotations: JsonObject
  run(args: Record<string, any>): object
}

const DIR: Property = { type: 'string', description: 'Path of the game directory, the one that holds tilt.json. An absolute path is safest.' }
const READ_ONLY = { readOnlyHint: true, openWorldHint: false }

const TOOLS: Tool[] = [
  {
    name: 'get_tilt_spec',
    title: 'Get the Tilt Arcade spec',
    description: 'Get the Tilt Arcade schema 3 rules: tilt.json fields, directory layout, size limits, the window.tilt API, packaging and the instant-play URL. Read this before writing or changing a game.',
    properties: {}, required: [], annotations: READ_ONLY,
    run: () => tiltSpec(),
  },
  {
    name: 'init_tilt_game',
    title: 'Create a Tilt Arcade game',
    description: 'Create a working starter game (tilt.json, src/, preview/, tools/ and the release workflow) in a directory. Fails if any of those files exist, unless force is true.',
    properties: {
      dir: { type: 'string', description: 'Directory to create the game in. It is created if needed. An absolute path is safest.' },
      name: { type: 'string', description: 'Slug for the repository, such as space-pinball. Defaults to the directory name.' },
      title: { type: 'string', description: 'Title shown in the arcade, 1-36 characters. Defaults to the name in title case.' },
      force: { type: 'boolean', description: 'Overwrite existing starter files. Default false.' },
    },
    required: ['dir'], annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    run: args => initGame(args.dir, args),
  },
  {
    name: 'validate_tilt_game',
    title: 'Validate a Tilt Arcade game',
    description: 'Check a game against the schema 3 rules and for common mistakes. Returns valid, errors (which block packing), warnings and size stats. Writes nothing.',
    properties: { dir: DIR }, required: ['dir'], annotations: READ_ONLY,
    run: args => validateGame(args.dir),
  },
  {
    name: 'pack_tilt_game',
    title: 'Pack a Tilt Arcade game',
    description: 'Validate a game, then build game.zip and preview.zip. Returns their sizes, SHA-256 digests and the release steps.',
    properties: {
      dir: DIR,
      out: { type: 'string', description: 'Output directory, relative to dir. Default dist.' },
      updateManifest: { type: 'boolean', description: 'Also write the sizes and digests into tilt.json. Default false. The release workflow does this by itself.' },
    },
    required: ['dir'], annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run: args => packGame(args.dir, args),
  },
  {
    name: 'get_play_url',
    title: 'Get the instant-play URL',
    description: 'Get the instant-play URL of a public GitHub repository and the checklist for publishing a release. Does not check that the repository exists.',
    properties: {
      owner: { type: 'string', description: 'GitHub user or organization that owns the repository.' },
      repo: { type: 'string', description: 'GitHub repository name.' },
    },
    required: ['owner', 'repo'], annotations: READ_ONLY,
    run: args => {
      const repository = parseRepository(args.owner, args.repo)
      return { playUrl: playUrl(repository), ...repository, release: releaseSteps(repository) }
    },
  },
]

class RpcError extends Error {
  constructor(readonly code: number, message: string) { super(message) }
}

function checkArguments(tool: Tool, args: unknown): JsonObject {
  if (!isObject(args)) throw new GameError('arguments must be an object.')
  for (const name of tool.required) if (args[name] === undefined) throw new GameError(`Missing argument: ${name}.`)
  for (const [name, value] of Object.entries(args)) {
    const property = Object.hasOwn(tool.properties, name) ? tool.properties[name] : undefined
    if (!property) throw new GameError(`Unknown argument: ${name}.`)
    if (typeof value !== property.type || value === '') throw new GameError(`${name} must be a ${property.type === 'string' ? 'non-empty string' : 'boolean'}.`)
  }
  return args
}

function callTool(params: JsonObject): object {
  const tool = TOOLS.find(candidate => candidate.name === params.name)
  if (!tool) throw new RpcError(-32602, `Unknown tool: ${String(params.name)}`)
  // Failures go in the result, where the model can read them and try again.
  let result: object, isError = false
  try { result = tool.run(checkArguments(tool, params.arguments ?? {})) } catch (error) {
    if (!(error instanceof GameError)) console.error(error)
    isError = true
    result = { ok: false, error: messageOf(error), ...(error instanceof GameError ? error.details : {}) }
  }
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], structuredContent: result, isError }
}

function dispatch(method: string, params: JsonObject): object {
  switch (method) {
    case 'initialize': return {
      protocolVersion: PROTOCOLS.find(version => version === params.protocolVersion) ?? PROTOCOLS[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'tilt-arcade', title: 'Tilt Arcade', version: packageVersion },
      instructions: 'Build HTML5 games for Tilt Arcade. Call get_tilt_spec first, init_tilt_game to start a game, then validate_tilt_game after each change.',
    }
    case 'ping': return {}
    case 'tools/list': return {
      tools: TOOLS.map(({ name, title, description, properties, required, annotations }) => ({
        name, title, description, annotations,
        inputSchema: { type: 'object', properties, required, additionalProperties: false },
      })),
    }
    case 'tools/call': return callTool(params)
    default: throw new RpcError(-32601, `Method not found: ${method}`)
  }
}

const failure = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } })

/** The reply to one message, or undefined for a notification. */
function handle(message: unknown): object | undefined {
  if (!isObject(message) || message.jsonrpc !== '2.0') return failure(null, -32600, 'Invalid Request')
  const { id, method, params } = message
  if (method === undefined && ('result' in message || 'error' in message)) return undefined // a response; nothing was asked
  if (typeof method !== 'string' || (id !== undefined && typeof id !== 'string' && typeof id !== 'number'))
    return failure(null, -32600, 'Invalid Request')
  if (id === undefined) return undefined
  if (params !== undefined && !isObject(params)) return failure(id, -32602, 'params must be an object')
  try { return { jsonrpc: '2.0', id, result: dispatch(method, params ?? {}) } } catch (error) {
    if (error instanceof RpcError) return failure(id, error.code, error.message)
    console.error(error)
    return failure(id, -32603, 'Internal error')
  }
}

function handleLine(line: string): void {
  if (!line.trim()) return
  let reply: object | undefined
  try {
    const message: unknown = JSON.parse(line)
    if (Array.isArray(message) && message.length) {
      // Protocol 2025-03-26 allows batches.
      const replies = message.map(handle).filter(item => item !== undefined)
      if (replies.length) reply = replies
    } else reply = handle(message)
  } catch { reply = failure(null, -32700, 'Parse error') }
  if (reply) process.stdout.write(JSON.stringify(reply) + '\n')
}

/** Serve until stdin closes. */
export async function serveMcp(): Promise<void> {
  process.stdout.on('error', () => process.exit(0)) // the client went away
  process.stdin.setEncoding('utf8')
  // Split on \n only. node:readline also splits on U+2028, which is legal inside JSON.
  let pending = ''
  for await (const chunk of process.stdin) {
    const lines = (pending + chunk).split('\n')
    pending = lines.pop()!
    lines.forEach(handleLine)
  }
  handleLine(pending)
}
