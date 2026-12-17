export interface ZipEntry { name: string; method: number; size: number; packed: number; offset: number }
export const limits: { files: number; expanded: number; name: number }
export function safePath(name: string): boolean
export function list(bytes: Uint8Array): ZipEntry[]
