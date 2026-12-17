import { readFileSync } from 'node:fs'

/** An expected failure. The message is shown to the user without a stack trace. */
export class GameError extends Error {
  constructor(message: string, readonly details: Record<string, unknown> = {}) {
    super(message)
  }
}

export type JsonObject = Record<string, unknown>

export const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

export const packageVersion: string =
  (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version
