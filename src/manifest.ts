import { readFileSync } from 'node:fs'
import { parseManifest, type Manifest } from './template/tools/manifest.mjs'
import { isObject, messageOf, type JsonObject } from './util.js'

export const templateUrl = (path: string): URL => new URL('./template/' + path, import.meta.url)

export const templateManifest = (): JsonObject =>
  JSON.parse(readFileSync(templateUrl('tilt.json'), 'utf8')) as JsonObject

const REQUIRED = ['schemaVersion', 'engine', 'version', 'name', 'genre', 'difficulty', 'description',
  'primary', 'secondary', 'cabinet', 'preview', 'game']

/**
 * Check a manifest with the arcade's own decoder and report every problem.
 *
 * The decoder stops at the first error. To find the rest, each field is also
 * tried on its own inside a manifest that is known to be good.
 */
export function checkManifest(raw: unknown): { manifest?: Manifest; errors: string[] } {
  try { return { manifest: parseManifest(raw), errors: [] } } catch (error) {
    const first = messageOf(error)
    if (!isObject(raw)) return { errors: [first] }
    const stamp = { bytes: 22, sha256: '0'.repeat(64) }
    const good = {
      ...templateManifest(),
      preview: { file: 'known-good-preview.zip', ...stamp },
      game: { file: 'known-good-game.zip', ...stamp },
    }
    const errors = new Set<string>()
    for (const field of new Set([...REQUIRED, ...Object.keys(raw)])) {
      try { parseManifest({ ...good, [field]: raw[field] }) } catch (problem) { errors.add(messageOf(problem)) }
    }
    // Rules that span two fields only show up in the whole manifest.
    return { errors: errors.size ? [...errors] : [first] }
  }
}
