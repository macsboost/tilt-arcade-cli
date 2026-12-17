# tilt-arcade

Create, check and pack HTML5 games for [Tilt Arcade](https://tilt-arcade.com), the free 3D and VR arcade in the browser. It works as a command line tool and as an MCP server for AI coding assistants.

- Follows the live schema 3 format. Manifests are checked by the arcade's own decoder, bundled unchanged.
- No runtime dependencies. Needs Node 22 or newer.

## Quick start

```sh
npx tilt-arcade init space-pinball
cd space-pinball
npx tilt-arcade validate
npx tilt-arcade pack
```

Open `src/index.html` in a browser to play the starter game, then make it yours. The rules for games are at [tilt-arcade.com/agents.md](https://tilt-arcade.com/agents.md).

## Commands

`[dir]` is the game directory, the one that holds `tilt.json`. It defaults to the current directory.

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | The game is not valid, or the command failed |
| 2 | Wrong usage, such as an unknown option |

With `--json` the result goes to stdout as one JSON object, including failures.

### `tilt-arcade init [dir]`

Creates a working game: `tilt.json`, `src/`, `preview/cover.webp`, the release workflow with the `tools/` it runs, a README and a `.gitignore`.

| Option | Meaning |
| --- | --- |
| `--name <slug>` | Repository slug, such as `space-pinball`. Default: the directory name |
| `--title <title>` | Title shown in the arcade, up to 36 characters. Default: from the name |
| `--force` | Overwrite existing files. Without it, `init` stops if any of its files exist |
| `--json` | Print JSON |

### `tilt-arcade validate [dir]`

Errors make the game invalid. Warnings do not.

| Checked | Result |
| --- | --- |
| Every `tilt.json` field, with all problems reported at once | Error |
| `src/`, the entry page and `preview/cover.webp` (at most 400 KB) | Error |
| `game.zip` over 50 MiB, `preview.zip` over 3 MiB, over 2,000 files or 200 MiB unpacked | Error |
| Files in `preview/` that the arcade does not support, and `.glb` models over its limits | Error |
| Absolute paths such as `src="/game.js"` | Error |
| Loading from another site that is not listed in `network` | Error |
| A script tag for a file that is not in `src/` | Error |
| No `<canvas>` in the entry page | Error, or a warning if a script creates one |
| Other URLs in scripts, `setTimeout`, `setInterval`, no `requestAnimationFrame`, frames and forms | Warning |

The source checks read the text of your files and do not run the game. They can miss a URL that is put together at run time, so also play the game before you publish.

| Option | Meaning |
| --- | --- |
| `--json` | Print `valid`, `errors`, `warnings` and `stats` as JSON |

### `tilt-arcade pack [dir]`

Validates the game, then writes `game.zip` (from `src/`) and `preview.zip` (from `preview/`). It prints their exact sizes, SHA-256 digests and the release steps.

| Option | Meaning |
| --- | --- |
| `--out <dir>` | Output directory, relative to the game. Default: `dist` |
| `--update-manifest` | Write the sizes and digests into `tilt.json`. Without it, `tilt.json` is not changed |
| `--json` | Print JSON |

The archives are the same as those from the arcade's `tools/pack.mjs` on the same machine. Another machine's zlib may compress the same files to a different size, so a digest from GitHub Actions can differ from yours.

### `tilt-arcade mcp`

Runs the [MCP server](#mcp-server) on stdin and stdout.

## Publish a game

The repository must be public, and so is everything in it.

```sh
git init -b main
git add -A && git commit -m "Build the game"
gh repo create space-pinball --public --source . --push
```

The **Release to Tilt Arcade** workflow runs on every push to `main` that changes `src/`, `preview/` or `tilt.json`. It picks the next free version, packs the game, commits the archives and publishes a GitHub Release. Then play it at:

```
https://tilt-arcade.com/p/<owner>/<repo>
```

This instant link always plays the newest release. It is labelled as unreviewed, has no network access and saves no score. For a cabinet in the 3D and VR hall, submit the repository in [Creator Studio](https://tilt-arcade.com/?studio=1).

The workflow commits back to `main`, so run `git pull --rebase` before your next push.

### Release by hand

The arcade reads `tilt.json`, `game.zip` and `preview.zip` from the root of the released commit. For version 1.0.0:

```sh
npx tilt-arcade pack --out . --update-manifest
git add -A
git commit -m "Release v1.0.0 [skip ci]"
git push origin main
gh release create "v1.0.0" --target "$(git rev-parse HEAD)" --title "v1.0.0" --notes "Packed with tilt-arcade."
```

Use the version in `tilt.json`, and raise it for each release. `[skip ci]` stops the workflow from publishing a second one.

## MCP server

| Tool | Arguments | Result |
| --- | --- | --- |
| `get_tilt_spec` | none | Manifest fields, layout, limits, `window.tilt` API, packaging and play URL |
| `init_tilt_game` | `dir`, `name?`, `title?`, `force?` | Creates a starter game |
| `validate_tilt_game` | `dir` | Errors, warnings and stats |
| `pack_tilt_game` | `dir`, `out?`, `updateManifest?` | Archives with sizes and SHA-256 digests |
| `get_play_url` | `owner`, `repo` | Instant-play URL and release checklist |

The server reads and writes files with your permissions, in the directories the assistant names.

### Claude Code

```sh
claude mcp add tilt-arcade -- npx -y tilt-arcade mcp
```

Or share it with a project in `.mcp.json`:

```json
{
  "mcpServers": {
    "tilt-arcade": {
      "command": "npx",
      "args": ["-y", "tilt-arcade", "mcp"]
    }
  }
}
```

### Cursor

In `.cursor/mcp.json` for one project, or `~/.cursor/mcp.json` for all:

```json
{
  "mcpServers": {
    "tilt-arcade": {
      "command": "npx",
      "args": ["-y", "tilt-arcade", "mcp"]
    }
  }
}
```

### Windsurf

In `~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "tilt-arcade": {
      "command": "npx",
      "args": ["-y", "tilt-arcade", "mcp"]
    }
  }
}
```

### Claude Desktop

In **Settings → Developer → Edit Config**, which opens `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "tilt-arcade": {
      "command": "npx",
      "args": ["-y", "tilt-arcade", "mcp"]
    }
  }
}
```

Restart the app afterwards. On Windows, if `npx` is not found, use `"command": "cmd"` with `"args": ["/c", "npx", "-y", "tilt-arcade", "mcp"]`.

## Development

```sh
npm install
npm run build
npm run typecheck
npm test
```

`src/template/tools/*.mjs` and the release workflow are unchanged copies from [tilt-game-template](https://github.com/macsboost/tilt-game-template). When the format changes, copy them again and run the tests.

## License

[MIT](LICENSE). Copyright (c) 2026 John McAlpine / MacsBoost. Games you build are yours.
