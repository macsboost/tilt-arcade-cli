// Minimal ZIP reader shared by the play shell, the packer and tests. Reads
// stored and deflated entries from a complete archive held in memory. Runs
// in browsers and Node 20+ with no dependencies.
export const limits = { files: 2000, expanded: 200 * 1024 * 1024, name: 240 }

const u16 = (v, o) => v.getUint16(o, true)
const u32 = (v, o) => v.getUint32(o, true)

// A path a game may address: relative, forward slashes, no dot segments.
export function safePath(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= limits.name &&
    !/^[/\\]|\\|\0|[\u0000-\u001f]|^[a-zA-Z]:/.test(name) &&
    name.split('/').every(part => part !== '' && part !== '.' && part !== '..')
}

// Returns [{name, method, size, packed, offset}] for regular files.
export function list(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--)
    if (u32(view, i) === 0x06054b50) { end = i; break }
  if (end < 0) throw new Error('Not a ZIP archive')
  const count = u16(view, end + 10), size = u32(view, end + 12), start = u32(view, end + 16)
  if (count === 0xffff || start === 0xffffffff || u16(view, end + 4) !== 0 || u16(view, end + 6) !== 0)
    throw new Error('ZIP64 and multi-part archives are not supported')
  if (count > limits.files) throw new Error('Too many files in archive')
  if (start + size > end) throw new Error('Damaged ZIP directory')
  const entries = [], seen = new Set()
  let at = start, total = 0
  for (let n = 0; n < count; n++) {
    if (at + 46 > end || u32(view, at) !== 0x02014b50) throw new Error('Damaged ZIP directory')
    const flags = u16(view, at + 8), method = u16(view, at + 10)
    const packed = u32(view, at + 20), full = u32(view, at + 24)
    const nameLength = u16(view, at + 28), extra = u16(view, at + 30), comment = u16(view, at + 32)
    const local = u32(view, at + 42)
    const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(at + 46, at + 46 + nameLength))
    at += 46 + nameLength + extra + comment
    if (name.endsWith('/')) continue
    if (flags & 1) throw new Error('Encrypted archives are not supported')
    if (method !== 0 && method !== 8) throw new Error('Unsupported compression in ' + name)
    if (!safePath(name)) throw new Error('Unsafe path in archive')
    const key = name.toLowerCase()
    if (seen.has(key)) throw new Error('Duplicate path in archive: ' + name)
    seen.add(key)
    total += full
    if (total > limits.expanded) throw new Error('Archive expands beyond the limit')
    if (local + 30 > bytes.length || u32(view, local) !== 0x04034b50) throw new Error('Damaged entry ' + name)
    const offset = local + 30 + u16(view, local + 26) + u16(view, local + 28)
    if (offset + packed > start) throw new Error('Damaged entry ' + name)
    entries.push({ name, method, size: full, packed, offset })
  }
  return entries
}

// Inflate one entry. The stated size is enforced while reading.
export async function read(bytes, entry) {
  const packed = bytes.subarray(entry.offset, entry.offset + entry.packed)
  if (entry.method === 0) {
    if (entry.packed !== entry.size) throw new Error('Damaged entry ' + entry.name)
    return packed.slice()
  }
  const out = new Uint8Array(entry.size)
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  let at = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (at + value.length > entry.size) { await reader.cancel(); throw new Error('Entry larger than stated: ' + entry.name) }
    out.set(value, at)
    at += value.length
  }
  if (at !== entry.size) throw new Error('Entry smaller than stated: ' + entry.name)
  return out
}

export async function sha256(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), v => v.toString(16).padStart(2, '0')).join('')
}
