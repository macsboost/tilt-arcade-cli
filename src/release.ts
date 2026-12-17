import { execFileSync } from 'node:child_process'
import { GameError } from './util.js'

export interface Repository { owner: string; repo: string }

export interface ReleaseSteps {
  /** Let the release workflow pack and publish. */
  workflow: string[]
  /** Publish by hand, doing what the workflow does. */
  manual: string[]
}

const OWNER = /^[a-z\d](?:[a-z\d-]{0,38})$/i
const REPO = /^(?!\.{1,2}$)[\w.-]{1,100}$/

export function parseRepository(owner: string, repo: string): Repository {
  const name = repo.replace(/\.git$/, '')
  if (!OWNER.test(owner)) throw new GameError('owner must be a GitHub user or organization name.')
  if (!REPO.test(name)) throw new GameError('repo must be a GitHub repository name.')
  return { owner, repo: name }
}

/** The GitHub repository of the project's origin remote, if it has one. */
export function remoteRepository(project: string): Repository | null {
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', project, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  try {
    // A game in a subfolder would pick up the remote of some unrelated outer repository.
    if (git('rev-parse', '--show-prefix') !== '') return null
    const match = /^(?:(?:https?|ssh|git):\/\/(?:[^@/]+@)?github\.com(?::\d+)?\/|(?:[^@/]+@)?github\.com:)([^/]+)\/([^/]+?)(?:\.git)?\/?$/i
      .exec(git('remote', 'get-url', 'origin'))
    return match ? parseRepository(match[1]!, match[2]!) : null
  } catch { return null }
}

export const playUrl = (repository: Repository | null): string =>
  `https://tilt-arcade.com/p/${repository?.owner ?? '<owner>'}/${repository?.repo ?? '<repo>'}`

export function releaseSteps(repository: Repository | null, version?: string, hasWorkflow = true): ReleaseSteps {
  const slug = repository ? `${repository.owner}/${repository.repo}` : '<owner>/<repo>'
  const tag = 'v' + (version ?? '<version>')
  const play = `Play the newest release at ${playUrl(repository)}`
  return {
    workflow: [
      `Make sure https://github.com/${slug} is public and has Actions enabled`,
      ...(hasWorkflow ? [] : ['Add .github/workflows/release.yml and tools/ from https://github.com/macsboost/tilt-game-template']),
      'git add -A && git commit -m "Build the game"',
      'git pull --rebase && git push origin main',
      'Wait for the "Release to Tilt Arcade" workflow (gh run list). It packs the game, commits the archives and publishes the release',
      play,
    ],
    manual: [
      'npx tilt-arcade pack --out . --update-manifest',
      'git add -A',
      `git commit -m "Release ${tag} [skip ci]"`,
      'git push origin main',
      `gh release create "${tag}" --target "$(git rev-parse HEAD)" --title "${tag}" --notes "Packed with tilt-arcade."`,
      play,
    ],
  }
}
