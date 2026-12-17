import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { CLI, editManifest, temp } from './helpers.mjs'

/** A minimal MCP client. Every line on stdout must be a JSON-RPC message. */
function connect(t) {
  const child = spawn(process.execPath, [CLI, 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] })
  t.after(() => child.kill())
  const exited = new Promise(resolve => child.once('exit', resolve))
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  const client = {
    child, exited,
    raw: text => child.stdin.write(text),
    async next() {
      const { value, done } = await lines.next()
      assert.ok(!done, 'server closed stdout')
      const message = JSON.parse(value)
      for (const item of [message].flat()) assert.equal(item.jsonrpc, '2.0')
      return message
    },
    notify: (method, params) => client.raw(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n'),
    async request(method, params) {
      client.raw(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n')
      const reply = await client.next()
      assert.equal(reply.id, id)
      return reply
    },
    async call(name, args) {
      const { result } = await client.request('tools/call', { name, arguments: args })
      assert.equal(result.content[0].type, 'text')
      assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
      return { isError: result.isError, data: result.structuredContent }
    },
  }
  return client
}

test('MCP round trip through all five tools', { timeout: 30000 }, async t => {
  const client = connect(t), dir = join(temp(t), 'star-hopper')

  const { result: hello } = await client.request('initialize', {
    protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' },
  })
  assert.equal(hello.protocolVersion, '2025-06-18')
  assert.equal(hello.serverInfo.name, 'tilt-arcade')
  assert.ok(hello.capabilities.tools)
  client.notify('notifications/initialized')
  // The next reply belongs to ping, so the notification got none.
  assert.deepEqual((await client.request('ping')).result, {})

  const { result: { tools } } = await client.request('tools/list')
  assert.deepEqual(tools.map(tool => tool.name), ['get_tilt_spec', 'init_tilt_game', 'validate_tilt_game', 'pack_tilt_game', 'get_play_url'])
  for (const tool of tools) {
    assert.ok(tool.description)
    assert.equal(tool.inputSchema.type, 'object')
    for (const name of tool.inputSchema.required) assert.ok(tool.inputSchema.properties[name])
  }

  const spec = await client.call('get_tilt_spec', {})
  assert.equal(spec.isError, false)
  assert.equal(spec.data.schemaVersion, 3)
  assert.equal(spec.data.limits.gameZipBytes, 50 * 1024 * 1024)
  assert.equal(spec.data.limits.previewZipBytes, 3 * 1024 * 1024)
  assert.equal(spec.data.limits.previewFiles['cover.webp'].max, 400 * 1024)
  assert.equal(spec.data.publishing.instantPlayUrl, 'https://tilt-arcade.com/p/<owner>/<repo>')
  assert.ok(spec.data.windowTilt['window.tilt?.gameOver(points)'])

  const created = await client.call('init_tilt_game', { dir, title: 'Star Hopper!' })
  assert.equal(created.isError, false)
  assert.equal(created.data.name, 'star-hopper')
  assert.ok(existsSync(join(dir, 'tilt.json')))
  const refused = await client.call('init_tilt_game', { dir })
  assert.equal(refused.isError, true)
  assert.ok(refused.data.conflicts.includes('tilt.json'))
  assert.equal((await client.call('init_tilt_game', { dir, force: true, name: 'hopper' })).isError, false)

  const valid = await client.call('validate_tilt_game', { dir })
  assert.equal(valid.data.valid, true)
  assert.equal(valid.data.stats.game.files, 2)

  const packed = await client.call('pack_tilt_game', { dir, out: 'out', updateManifest: true })
  assert.equal(packed.isError, false)
  const bytes = readFileSync(join(dir, 'out/game.zip'))
  assert.equal(packed.data.game.bytes, bytes.length)
  assert.equal(packed.data.game.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.equal(JSON.parse(readFileSync(join(dir, 'tilt.json'), 'utf8')).game.sha256, packed.data.game.sha256)

  editManifest(dir, m => { m.primary = 'red' })
  const invalid = await client.call('validate_tilt_game', { dir })
  assert.equal(invalid.isError, false)
  assert.equal(invalid.data.valid, false)
  const failed = await client.call('pack_tilt_game', { dir })
  assert.equal(failed.isError, true)
  assert.match(failed.data.errors[0].message, /primary/)

  const play = await client.call('get_play_url', { owner: 'ada', repo: 'space-pinball' })
  assert.equal(play.data.playUrl, 'https://tilt-arcade.com/p/ada/space-pinball')
  assert.ok(play.data.release.workflow.length && play.data.release.manual.length)
  assert.equal((await client.call('get_play_url', { owner: 'a/b', repo: 'x' })).isError, true)

  client.child.stdin.end()
  assert.equal(await client.exited, 0)
})

test('MCP protocol errors', { timeout: 30000 }, async t => {
  const client = connect(t)
  client.raw('not json\n')
  assert.equal((await client.next()).error.code, -32700)
  client.raw('{"id":1}\n')
  assert.equal((await client.next()).error.code, -32600)
  client.raw('[]\n')
  assert.equal((await client.next()).error.code, -32600)
  assert.equal((await client.request('nope')).error.code, -32601)
  assert.equal((await client.request('tools/call', { name: 'nope' })).error.code, -32602)
  assert.equal((await client.call('validate_tilt_game', {})).isError, true)
  assert.equal((await client.call('validate_tilt_game', { dir: 5 })).isError, true)
  assert.equal((await client.call('validate_tilt_game', { dir: '/', toString: 'x' })).isError, true)
  assert.equal((await client.request('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25')

  // A batch, a message split across writes, and a line separator inside a string.
  client.raw('[{"jsonrpc":"2.0","id":"a","method":"ping"},{"jsonrpc":"2.0","method":"notifications/initialized"}]\n')
  assert.deepEqual(await client.next(), [{ jsonrpc: '2.0', id: 'a', result: {} }])
  client.raw('{"jsonrpc":"2.0","id":"b",')
  await new Promise(resolve => setTimeout(resolve, 50))
  client.raw('"method":"ping","params":{"x":"\u2028"}}\r\n')
  assert.equal((await client.next()).id, 'b')
})
