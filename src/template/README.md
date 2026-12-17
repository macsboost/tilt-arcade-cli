# {{TITLE}}

A web game for [Tilt Arcade](https://tilt-arcade.com), scaffolded with `npx tilt-arcade init`.

**Play the latest release:** `https://tilt-arcade.com/p/OWNER/{{SLUG}}`

Replace `OWNER` with the GitHub user or organization that owns this repository, and `{{SLUG}}` too if the repository has another name.

## Layout

| Path | Purpose |
| --- | --- |
| `src/` | The whole game. `src/index.html` is the entry page. Use relative paths and bundle everything. |
| `preview/cover.webp` | The listing image, at most 400 KB. Replace it with your own. |
| `tilt.json` | The manifest and listing. The packer writes `bytes` and `sha256`. |
| `tools/` | The arcade's packer, run by the release workflow. Do not edit. |
| `.github/workflows/release.yml` | Packs the game and publishes a release on every push to `main`. Do not edit. |

Rules for people and AI assistants: <https://tilt-arcade.com/agents.md>

## Check

Open `src/index.html` in a browser to play, then run:

```sh
npx tilt-arcade validate
npx tilt-arcade pack
```

## Publish

The repository and the game are public.

```sh
git init -b main
git add -A && git commit -m "Build the game"
gh repo create {{SLUG}} --public --source . --push
```

Every push to `main` that changes `src/`, `preview/` or `tilt.json` publishes a release. The workflow commits back to `main`, so run `git pull --rebase` before the next push.

## License

`tools/` and the release workflow come from [tilt-game-template](https://github.com/macsboost/tilt-game-template), MIT License, Copyright (c) 2026 John McAlpine / MacsBoost. Your game is yours.
