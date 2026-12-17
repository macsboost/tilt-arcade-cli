import { createHash } from 'node:crypto'
import { deflateRawSync } from 'node:zlib'
import { safePath } from './template/tools/zip.mjs'

// node:zlib has crc32 only from Node 22.2, and this package supports 22.0.
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export const sha256 = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex')

/**
 * Deterministic ZIP writer: fixed timestamp, UTF-8 names, deflate level 9, or
 * stored when that is smaller. Byte for byte the output of the arcade's
 * tools/pack.mjs, which the tests check.
 */
export function writeZip(files: readonly (readonly [name: string, data: Uint8Array])[]): Buffer {
  const parts: Uint8Array[] = [], directory: Uint8Array[] = []
  let offset = 0
  for (const [name, data] of files) {
    if (!safePath(name)) throw new Error('Unsafe file name ' + name)
    const label = Buffer.from(name, 'utf8')
    const deflated = deflateRawSync(data, { level: 9 })
    const stored = deflated.length >= data.length
    const body = stored ? data : deflated

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0) // local file header
    local.writeUInt16LE(20, 4) // version needed
    local.writeUInt16LE(0x0800, 6) // UTF-8 names
    local.writeUInt16LE(stored ? 0 : 8, 8)
    local.writeUInt16LE(0, 10) // 00:00
    local.writeUInt16LE(0x21, 12) // 1980-01-01
    local.writeUInt32LE(crc32(data), 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(label.length, 26)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0) // central directory header
    central.writeUInt16LE(20, 4) // version made by
    central.writeUInt16LE(20, 6) // version needed
    local.copy(central, 8, 6, 30) // flags through name length are the same
    central.writeUInt32LE(offset, 42)

    parts.push(local, label, body)
    directory.push(central, label)
    offset += local.length + label.length + body.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0) // end of central directory
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(directory.reduce((total, part) => total + part.length, 0), 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, ...directory, end])
}
