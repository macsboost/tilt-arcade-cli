// Copy the game template into dist. Type declarations are only for the build.
import { cpSync } from 'node:fs'

cpSync('src/template', 'dist/template', { recursive: true, filter: path => !path.endsWith('.d.mts') })
