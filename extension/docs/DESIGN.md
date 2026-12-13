# AAI Lens design

The panel's design language is taken from the AAI launch on gtmagentcy.com (2026-12-14), so a person who scores their site on gtmagentcy.com/aai/ and then opens the extension sees the same product. This file records where each token comes from, the layout rules for the panel, and the visual assets with their sources and costs. Written 2026-12-13.

## Sources

| Source | What it gave |
|---|---|
| gtmagentcy.com design system §2 | Tokens: one accent, ink, mist, cloud, muted, radii, shadows, "light system only, no gradients outside the hero sky" |
| gtmagentcy.com `css/site.css` | The token block and Inter with `ss01`, `cv11`, letter-spacing −0.16px |
| gtmagentcy.com `css/aai.css`, `css/agent-ready.css` | The score ring (`.ar-ring`: number in the centre, small uppercase label), 6px bar tracks on `--mist`, dashed track for the untested dimension, the accent-washed "new" tile |
| gtmagentcy.com `img/mark.svg`, `img/favicon.svg` | The mark: ink chevron + accent chevron; favicon on an ink tile with heavier strokes. The extension icon follows the same rule |
| gtmagentcy.com `img/aai/s1..s4` and the live https://gtmagentcy.com/aai/ hero | The launch art: painterly teal sky into gold, cream clouds, a white glass pavilion with open doors, the small white drone agent with a green eye |
| `app/app.css` in this repo | Status colour for a failing check: warn amber, not red (`.chk.is-fail` uses `--warn`) |

## Tokens

```css
--accent:      #098969;  /* fills, rings, bars, dots. Never body text (4.38:1) */
--accent-text: #076b52;  /* every accent-coloured text (6.49:1) */
--accent-wash: rgba(9,137,105,.06);
--warn:        #b45309;  /* a failing check (5.0:1). There is no red */
--warn-wash:   rgba(180,83,9,.07);
--ink:         #08090a;  /* headings, the primary button, the SEO ring */
--muted:       #5b5f63;  /* secondary text (6.3:1) */
--cloud:       #dddddd;  /* idle dots, chevrons, dashed tracks */
--mist:        #f2f2f2;  /* hairlines, tracks, quiet fills */
--white:       #ffffff;
--r-sm: 4px;  --r: 10px;  --r-card: 16px;
--shadow-card: rgba(0,0,0,.05) 0 2px 4px;
```

- **One accent.** AAI is the accent (green ring, green bars). SEO is ink. Together they repeat the mark: an ink chevron and a green one.
- **Light only.** The brand has no dark content surfaces, so there is no dark theme.
- **Type.** Inter 400/500/600 (5.2.8, latin subset, SIL OFL 1.1, bundled in `src/fonts/`, no CDN). Panel body 13.5px/1.5, row titles 14px/500, verdict 16px/500, ring numbers 26px/600 tabular, eyebrows 11px/500 uppercase 0.06em in `--muted`. `font-feature-settings: "ss01", "cv11"` as on the site.
- **Spacing.** 4px base: 8, 12, 16, 20, 24. Cards pad 16px; rows 12px by 14px.
- **Motion.** Rings fill once on load (600ms ease-out), accordions open with a 200ms height transition (`::details-content` + `interpolate-size`), nothing loops. `prefers-reduced-motion` turns all of it off.

## Layout rules

1. **The first screen is calm.** A band of the launch art, then one card: the verdict sentence and two rings (SEO out of 100, AAI out of 75). Under it the five AAI dimensions as five small tiles. Nothing else is open.
2. **Every section is one line until asked.** Rows are `<details>`: a title, a one-line summary, and a "Deep dive" affordance on the right. Opening goes checks → why it matters → the fix → template and spec links (gtmagentcy.com/aai/#dim-…). Keyboard: Tab to a row, Enter or Space to open.
3. **One primary action.** "Copy fix list" is the only filled button. "Connect" sits beside it as a quiet ghost button, labelled optional, and does nothing until clicked.
4. **Status is shape and colour.** A filled green dot passes, an amber ring fails, a grey dashed ring is not scored. Each also has a text label for screen readers.
5. **Page text is text.** Everything read from a page is set with `textContent`; no innerHTML of page data.

## Assets

| File | What | Source |
|---|---|---|
| `icons/icon.svg`, `icons/icon16.svg` → `icon{16,32,48,128}.png` | Toolbar icon: an ink tile (as the favicon), a white lens, a green handle. The 16px drawing is separate, with heavier strokes, per the favicon rule | Hand-drawn SVG, rasterised by headless Chrome (`npm run icons`) |
| `src/panel/art/hero.jpg` | The panel band, 800x300 crop of the art | Cropped locally |
