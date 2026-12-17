// Static checks for the usual reasons a game works locally but not in the arcade.
import { posix } from 'node:path'

export interface Issue {
  code: string
  message: string
  file?: string
  line?: number
}

export interface LintInput {
  /** Path inside src/ and contents of every packed file. */
  files: ReadonlyMap<string, Uint8Array>
  entry: string
  /** Host names the manifest asks for. */
  network: readonly string[]
}

const EXTERNAL = /^(?:(?:https?|wss?):)?\/\//i
const blank = (text: string): string => text.replace(/[^\n]/g, ' ')

/** Blank out comments but keep every offset, so line numbers stay right. */
export function stripJsComments(code: string): string {
  const out: string[] = []
  let copied = 0, at = 0, previous = ''
  while (at < code.length) {
    const char = code[at]!, next = code[at + 1]
    if (char === '/' && (next === '/' || next === '*')) {
      const close = next === '/' ? code.indexOf('\n', at) : code.indexOf('*/', at + 2)
      const end = close < 0 ? code.length : next === '/' ? close : close + 2
      out.push(code.slice(copied, at), blank(code.slice(at, end)))
      copied = at = end
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      at++
      while (at < code.length && code[at] !== char && (char === '`' || code[at] !== '\n')) at += code[at] === '\\' ? 2 : 1
      at++
      previous = char
      continue
    }
    // A slash after an operator or an opening bracket starts a regular expression.
    if (char === '/' && (previous === '' || '(,=:[!&|?{};+-*%<>~^'.includes(previous))) {
      let inClass = false
      at++
      while (at < code.length && code[at] !== '\n' && (inClass || code[at] !== '/')) {
        if (code[at] === '[') inClass = true
        else if (code[at] === ']') inClass = false
        at += code[at] === '\\' ? 2 : 1
      }
      at++
      previous = '/'
      continue
    }
    if (char > ' ') previous = char
    at++
  }
  out.push(code.slice(copied))
  return out.join('')
}

export function lintGame({ files, entry, network }: LintInput): { errors: Issue[]; warnings: Issue[] } {
  const errors: Issue[] = [], warnings: Issue[] = [], seen = new Set<string>()
  const allowed = new Set(network)
  let createsCanvas = false, animates = false, hasScript = false

  const report = (list: Issue[], code: string, message: string, file: string, text?: string, offset = 0) => {
    const key = code + '\0' + file + '\0' + message
    if (seen.has(key)) return
    seen.add(key)
    const issue: Issue = { code, message, file: 'src/' + file }
    if (text !== undefined) issue.line = text.slice(0, offset).split('\n').length
    list.push(issue)
  }
  const hostOf = (url: string): string => {
    try { return new URL(url.startsWith('//') ? 'https:' + url : url).hostname } catch { return url }
  }

  /** Check one URL the game loads. Returns the path inside src/ when it is a local file. */
  const reference = (value: string, file: string, text: string, offset: number): string | undefined => {
    const url = value.trim()
    if (EXTERNAL.test(url)) {
      const host = hostOf(url)
      if (!allowed.has(host)) report(errors, 'external-url', `Loads ${url.slice(0, 120)}. ${network.length
        ? `${host} is not listed in "network".`
        : 'The game has no network access ("network" is []), so bundle the file in src/.'}`, file, text, offset)
      return undefined
    }
    if (url.startsWith('/')) {
      report(errors, 'absolute-path', `Uses the absolute path ${url.slice(0, 120)}. Use a relative path such as .${url.slice(0, 120)}.`, file, text, offset)
      return undefined
    }
    if (url === '' || url.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(url)) return undefined
    let path = url.replace(/[?#].*$/s, '')
    try { path = decodeURIComponent(path) } catch { /* keep the raw text */ }
    return path && posix.normalize(posix.join(posix.dirname(file), path))
  }

  const script = (code: string, file: string, text: string, base: number) => {
    const js = stripJsComments(code)
    hasScript = true
    createsCanvas ||= /createElement(?:NS)?\s*\([^)]*["'`]canvas["'`]|new\s+OffscreenCanvas/.test(js)
    animates ||= /requestAnimationFrame|setAnimationLoop/.test(js)

    const loaders = /(?:\b(?:fetch|import|importScripts|sendBeacon|addModule|Worker|SharedWorker|WebSocket|EventSource|Audio|Request)\s*\(|\b(?:import|from)|\.src\s*=|\.open\s*\(\s*["'`]\w+["'`]\s*,)\s*["'`]([^"'`\n]*)/g
    const loaded = new Set<number>()
    for (const match of js.matchAll(loaders)) {
      const start = match.index + match[0].length - match[1]!.length
      loaded.add(start)
      reference(match[1]!, file, text, base + start)
    }

    // Any other URL may be a constant that is fetched later, or just a link in
    // a library's error message, so it is only a warning.
    const hosts = new Set<string>()
    let first = -1
    for (const match of js.matchAll(/["'`]((?:(?:https?|wss?):\/\/|\/\/(?=[\w-]+(?:\.[\w-]+)+))[^"'`\s]+)/gi)) {
      const host = hostOf(match[1]!)
      if (loaded.has(match.index + 1) || allowed.has(host) || host === 'www.w3.org') continue
      if (first < 0) first = match.index
      hosts.add(host)
    }
    if (hosts.size) report(warnings, 'external-url-string', `Contains URLs for ${[...hosts].slice(0, 5).join(', ')}${
      hosts.size > 5 ? ` and ${hosts.size - 5} more` : ''}. Requests to them fail in the arcade.`, file, text, base + first)

    for (const name of ['setInterval', 'setTimeout']) {
      const at = js.search(new RegExp('\\b' + name + '\\s*\\('))
      if (at >= 0) report(warnings, 'timer', `Calls ${name}. Drive the game with requestAnimationFrame, which the arcade uses to pause and step it.`, file, text, base + at)
    }
  }

  const styles = (code: string, file: string, text: string, base: number) => {
    const css = code.replace(/\/\*[\s\S]*?\*\//g, blank)
    for (const match of css.matchAll(/(?:url\(\s*["']?|@import\s*["'])([^"')\s]+)/gi))
      reference(match[1]!, file, text, base + match.index)
  }

  const html = (text: string, file: string) => {
    let page = text.replace(/<!--[\s\S]*?-->/g, blank)
    // Take scripts and styles out before looking for tags.
    page = page.replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(?=<\/\2)/gi, (_all, open: string, tag: string, body: string, offset: number) => {
      const base = offset + open.length
      const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(open)?.[1]?.toLowerCase() ?? ''
      if (tag.toLowerCase() === 'style') styles(body, file, text, base)
      else if (type === 'importmap') {
        for (const match of body.matchAll(/:\s*"((?:https?:)?\/[^"]*)"/g)) reference(match[1]!, file, text, base + match.index)
      } else if (body.trim() && (type === '' || type === 'module' || type.includes('javascript'))) script(body, file, text, base)
      return open + blank(body)
    })
    for (const tag of page.matchAll(/<([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)) {
      const name = tag[1]!.toLowerCase(), attributes = tag[2]!, base = tag.index + 1 + name.length
      if (name === 'iframe' || name === 'form')
        report(warnings, 'not-allowed', `Uses <${name}>. Frames and forms do not work in the arcade.`, file, text, tag.index)
      // These links describe the page. Nothing is loaded from them.
      if (name === 'link' && /\brel\s*=\s*["']?(?:canonical|author|license|me)\b/i.test(attributes)) continue
      for (const match of attributes.matchAll(/\s(src|href|xlink:href|poster|data|action|srcset|style)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
        const attribute = match[1]!.toLowerCase(), value = match[2] ?? match[3] ?? match[4] ?? '', offset = base + match.index + 1
        if (attribute === 'style') { styles(value, file, text, offset); continue }
        const urls = attribute === 'srcset' ? value.includes('data:') ? [] : value.split(',').map(part => part.trim().split(/\s+/)[0]!) : [value]
        for (const url of urls) {
          const local = reference(url, file, text, offset)
          if (local === undefined || name === 'a' || files.has(local)) continue
          report(name === 'script' ? errors : warnings, 'missing-file', `<${name}> loads ${url}, which is not in src/. Names are case-sensitive.`, file, text, offset)
        }
      }
    }
    return page
  }

  let entryPage = ''
  for (const [file, data] of files) {
    const kind = /\.(html?|[cm]?js|css)$/i.exec(file)?.[1]?.toLowerCase()
    if (!kind) continue
    const text = Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8')
    if (kind === 'css') styles(text, file, text, 0)
    else if (kind.endsWith('js')) script(text, file, text, 0)
    else {
      const page = html(text, file)
      if (file === entry) entryPage = page
    }
  }
  if (files.has(entry) && !/<canvas\b/i.test(entryPage)) {
    if (createsCanvas) report(warnings, 'missing-canvas', 'The entry page has no <canvas> tag. A script creates one: make sure the whole game is drawn into one main canvas.', entry)
    else report(errors, 'missing-canvas', 'The entry page has no <canvas>. The arcade copies the game\'s canvas onto the cabinet screen.', entry)
  }
  if (hasScript && !animates) report(warnings, 'no-animation-frame', 'No script calls requestAnimationFrame. The arcade pauses and steps the game through it.', entry)
  return { errors, warnings }
}
