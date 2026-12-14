# Halphy brand assets

The Halphy logo is a robot crow in a yellow hard hat. Two teal eyes look out through a dark visor, and a dark crow bill runs from between the eyes down to the chin, inside the face. The full usage guide (clear space, minimum sizes, colour versions, do and don't, where each file goes) is [`guide.html`](guide.html). Open it in a browser.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="svg/halphy-lockup-dark.svg">
  <img src="svg/halphy-lockup.svg" alt="Halphy" width="240">
</picture>

## Quick rules

- **Lockup** where there is room for the name. **Mark** alone for square or tiny spaces. **Wordmark** alone only when the crow is already on screen.
- Full colour on mist `#F4F3FA` or white. On night `#15131F` use the `-dark` files. One-colour versions are `-mono` and `-mono-white`.
- Clear space is **x** on every side, where x is the visor height (33% of the mark’s height).
- Minimum size: lockup 96 px wide (25 mm in print), mark 24 px. At 16 px use only `svg/favicon.svg` or `favicon.ico`.
- Never stretch, rotate, recolour, add effects, or retype the wordmark (Nunito ExtraBold, outlined).

## Palette

| Role | Hex |
|---|---|
| Crow indigo (head) | `#3B3FB8` |
| Indigo on dark (head on night) | `#5B60E0` |
| Hard-hat yellow (hat) | `#FFC93C` |
| Ink (visor, bill shadow, wordmark) / bill slate (lit side) | `#1E1B2E` / `#4A4666` |
| Visor teal (eyes) | `#7BD3C4` |
| Mist / Night grounds | `#F4F3FA` / `#15131F` |

## Files

| File | Use |
|---|---|
| `svg/halphy-lockup.svg`, `-dark`, `-mono`, `-mono-white` | Mark + name: README header, site header, docs |
| `svg/halphy-mark.svg`, `-dark`, `-mono`, `-mono-white` | Mark alone |
| `svg/halphy-wordmark.svg`, `-white` | Name alone |
| `svg/favicon.svg`, `favicon.ico` (16/32/48) | Browser tab icons, tighter crop |
| `png/halphy-mark-{16…512}.png` | Raster mark; 180 is the Apple touch icon, 192/512 for a web manifest |
| `png/halphy-app-icon-512.png`, `svg/halphy-app-icon.svg` | Plugin / marketplace / avatar icon (mark on a mist tile) |
| `png/halphy-social-1280x640.png` | GitHub social preview (Settings › General › Social preview) |
| `png/halphy-og-1200x630.png` | `og:image` for the site |
| `png/halphy-lockup-800.png`, `-dark-800.png` | Raster lockup for places that can't take SVG |

The illustrated crows in `docs/assets/halphy/` (building, celebrating) stay as mascot art, not logos. `docs/assets/halphy/head.svg` and `docs/favicon.*` are the previous head and will be replaced when the site switches over.
