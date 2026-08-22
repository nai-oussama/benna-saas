# Benna — بنّة

The product is **بنّة** in Arabic and **Benna** in French and English.
_Benna_ (also transliterated _banna_) is the Maghrebi word for the taste
a dish leaves you with — the reason you go back to a place.

## Palette

| Token     | Hex       | Used for                       |
| --------- | --------- | ------------------------------ |
| teal      | `#12707A` | Arabic wordmark, mark backdrop |
| teal deep | `#0E5A61` | Latin wordmark                 |
| gold      | `#C9973F` | cutlery in the lockup          |
| gold soft | `#E8C88A` | cutlery inside the teal mark   |
| olive     | `#5F8A4F` | sprig                          |
| cream     | `#F7EFE1` | background wash                |

The gold lifts to `#E8C88A` inside the mark because `#C9973F` on `#12707A`
falls under 3:1 — fine as flat art on cream, not fine as a 32px icon.

## Files

| File                                    | Use                                          |
| --------------------------------------- | -------------------------------------------- |
| `benna-logo.svg`                        | design source for the lockup — see note below |
| `benna-logo.png` / `benna-logo@800.png` | lockup, transparent                          |
| `benna-logo-cream.png`                  | lockup on cream, for print and decks         |
| `benna-mark.svg`                        | square app mark — the asset the UI imports   |
| `benna-mark-512.png` / `-192.png`       | raster mark for anything that can't take SVG |
| `benna-og.png`                          | 1200×630 link preview card                   |
| `benna-reference.png`                   | the original concept render this was drawn from |

`benna-logo.svg` sets both wordmarks as live text in system faces
(Baghdad, Didot), so it renders correctly only on a machine that has them —
treat it as the editable source and ship the PNGs. The mark is pure
geometry and is safe to use as SVG anywhere.

Regenerate every raster, plus `src/app/{icon,apple-icon,favicon}`, with:

```sh
node scripts/build-brand.mjs
```
