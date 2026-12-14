# Halphy brand assets

The Halphy logo is a crow in a yellow hard hat, carrying a wrench in its bill. Feathers are black on light backgrounds and indigo on dark ones. The full usage guide (clear space, minimum sizes, colour versions, do and don't, where each file goes) is [`guide.html`](guide.html). Open it in a browser.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="svg/halphy-lockup-dark.svg">
  <img src="svg/halphy-lockup.svg" alt="Halphy" width="280">
</picture>

## Quick rules

- **Lockup** (crow + name) where there is room. **Crow** alone as a large emblem. **Head** (`halphy-mark`) for square or small spaces. **Wordmark** alone only when the crow is already on screen.
- Full colour on mist `#F4F3FA` or white. On night `#15131F` use the `-dark` files (indigo crow, pale bill). One-colour versions are `-mono` and `-mono-white`.
- Clear space is **x** on every side of the lockup, where x is the height of the capital H. For the crow or head alone, a quarter of its height.
- Minimum size: lockup 140 px wide (35 mm in print), crow 48 px tall. Below that use the compact lockup (96 px) or the head (20 px). At 16 px use only `svg/favicon.svg` or `favicon.ico`.
- Never stretch, rotate, recolour, add effects, shorten the bill, or retype the wordmark (Nunito ExtraBold, outlined).

## Palette

| Role | Hex |
|---|---|
| Crow black (body, head) / Ink (wing, tail, legs, wordmark) | `#2B2840` / `#1E1B2E` |
| Hard-hat yellow (hat, wrench) | `#FFC93C` |
| Goggle teal (eye) | `#7BD3C4` |
| Bill, upper / lower | `#3A3650` / `#5C5878` |
| On dark: body / wing | `#5B60E0` / `#3B3FB8` |
| On dark: bill upper / lower and legs | `#D6D3E6` / `#9A96B5` |
| Mist / Night grounds | `#F4F3FA` / `#15131F` |

## Files

| File | Use |
|---|---|
| `svg/halphy-lockup.svg`, `-dark`, `-mono`, `-mono-white` | Crow + name: README header, docs, covers |
| `svg/halphy-lockup-compact.svg`, `-dark` | Head + name: narrow headers (site, task board) |
| `svg/halphy-crow.svg`, `-dark`, `-mono`, `-mono-white` | Full crow alone |
| `svg/halphy-mark.svg`, `-dark`, `-mono`, `-mono-white` | Head alone: small icon |
| `svg/halphy-wordmark.svg`, `-white` | Name alone |
| `svg/favicon.svg`, `favicon.ico` (16/32/48) | Browser tab icons, tighter crop of the head |
| `png/halphy-mark-{16…512}.png` | Raster head; 180 is the Apple touch icon, 192/512 for a web manifest |
| `png/halphy-crow-512.png`, `-1024.png`, `-dark-512.png` | Raster crow |
| `png/halphy-app-icon-512.png`, `svg/halphy-app-icon.svg` | Plugin / marketplace / avatar icon (head on a mist tile) |
| `png/halphy-social-1280x640.png` | GitHub social preview (Settings › General › Social preview) |
| `png/halphy-og-1200x630.png` | `og:image` for the site |
| `png/halphy-lockup-800.png`, `-dark-800.png` | Raster lockup for places that can't take SVG |

The illustrated robot crows in `docs/assets/halphy/` and `docs/favicon.*` are the previous identity and are still what the site uses until it is switched over.
