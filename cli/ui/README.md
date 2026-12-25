# The animated terminal report

`aai <site>` draws the scan with [Ink](https://github.com/vadimdemedes/ink) (React for terminals).

- `timeline.js`: what shows when. Pure functions; `station()` maps a request to a dimension.
- `art.js`: the mark, the score digits and the bars, on a half-block pixel grid.
- `agent.js`: the drone from the launch film. Its eye is green, or amber when a request hits a wall.
- `welcome.js`: the opening scene. The lint starts when it ends, so the requests shown are live.
- `theme.js`: the palette, the same tokens as `app/app.css`. `AAI_THEME=dark|light` picks one.
- `scan.jsx`: the components. `index.jsx`: `scanWithUi(target, { lint })`.

The requests on screen are the ones the lint really makes: `watchFetch` wraps the `fetch` that
`lint()` accepts, so `cli/lint.mjs` knows nothing about the interface.

`npm run build:ui` bundles this folder, Ink and React into `cli/dist/ui.mjs` (not committed; `npm pack`
builds it), so the published package still installs nothing. The plain report prints instead when the
bundle is missing, when output is piped, in CI, with `--no-motion`, on Node 20 (Ink needs 22), or in a
terminal under 64 columns or 24 rows.
