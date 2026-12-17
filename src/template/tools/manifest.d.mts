export interface Archive { file: string; bytes: number; sha256: string }
export interface Manifest {
  schemaVersion: 3
  engine: 'tilt-v3'
  version: string
  name: string
  network: string[]
  cabinet: { form: string; model?: string; cockpit?: { model?: string }[] }
  controls: { layout: string; model?: string }
  preview: Archive
  game: Archive & { entry: string }
  attract?: Archive
}
export const MAX: { preview: number; game: number; attract: number; cabinet: number[]; screen: number; hosts: number }
export const FORMS: string[]
export const ENVELOPES: Record<string, number[]>
export const STYLES_BY_FORM: Record<string, string[]>
export const MOTION: Record<string, number>
export const PLATFORMS: Record<string, Record<string, number>>
export const LIGHTS: string[]
export const DISPLAYS: string[]
export const LAYOUTS: string[]
export const PARTS: string[]
export const RATINGS: string[]
export const PREVIEW_FILES: Record<string, { required?: boolean; max: number }>
export function parseManifest(input: unknown): Manifest
export function checkPreview(entries: { name: string; size: number }[], manifest: Manifest): void
export function checkGame(entries: { name: string; size: number }[], manifest: Manifest): void
