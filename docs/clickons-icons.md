# Clickons icon extraction

Offline extraction of the Clickons icon pack (Craftwork) into the pinboard web app.

| | |
|---|---|
| Pack | Clickons by Craftwork |
| Source | `/Users/solenoid/Downloads/clickons_extract/Clickons/Clickons.fig` (from `Clickons.zip`) |
| Icons extracted | **502** |
| Canvas | 24 × 24 px, paths baked into a `0 0 24 24` viewBox |
| Assets | `apps/web/public/icons/clickons/` |
| Manifest | `apps/web/public/icons/clickons/manifest.json` |
| Preview | `docs/clickons-preview.html` |
| License | `apps/web/public/icons/clickons/LICENSE.txt` and `LICENSE.pdf` |
| Wall mark | `apps/web/public/icons/clickons/wall.svg` (from `Layout10_solid`) |

## Parser

The `.fig` is a Kiwi binary archive:

```
prelude: fig-kiwi
version: 15
files:   9846 B schema (raw DEFLATE), 395955 B message (raw DEFLATE), 20511 B PNG preview
message: NODE_CHANGES
nodes:   2181
symbols: 546 (502 under Page 1 → Icons, 44 source components on Internal Only Canvas)
blobs:   2092
```

Extraction stack, all run locally (no Figma API or account):

- `fig-kiwi@0.0.1` — `FigmaArchiveParser` for the archive/header/chunks
- `kiwi-schema@0.4.7` — `decodeBinarySchema` + `compileSchema` for the Kiwi schema and message
- `openfig-core@0.4.1` — `resolveVectorNodePaths` to decode `fillGeometry.commandsBlob` paths

The `.fig` uses raw DEFLATE chunks, not zlib-wrapped ones; `inflateRaw` is required. Vector geometry is stored as command blobs (`0x01` move, `0x02` line, `0x04` cubic, `0x00` close) referenced by `fillGeometry[].commandsBlob`.

## Export rules

- Exported every `SYMBOL` child of the `Icons` frame on Page 1 (502 symbols).
- Resolved `INSTANCE` children through `symbolData.symbolID` to the 44 source components on the internal canvas.
- Applied each node's affine transform and baked the result into the SVG path coordinates; the output has no nested transform groups.
- Normalized the four source frames that were not 24 × 24 into the 24 × 24 box, preserving aspect ratio and centering without upscaling: `Share` (26 × 24), `Settings` (24 × 26), `Ask_solid` (22 × 22), and `Passport` (22 × 24). The manifest records each one's `nativeSize`.
- All geometry is filled (the pack has no `strokeGeometry` and no stroke paints). Black fills become `fill="currentColor"`; original white fills remain `#ffffff`.
- Names are lowercase kebab-case from the Figma layer name (`on\off` → `on-off`, `3D_solid` → `3d-solid`, Cyrillic `С` normalised to `C`).
- 27 names occur twice with different artwork; the second is suffixed `-2` (for example `user.svg` / `user-2.svg`). Exact duplicates were dropped.
- 63 icons contain white knockout/detail paths from the original pack.

## Validation

Every SVG was rendered with `@resvg/resvg-js` at 64 px: 503 files (502 icons + `wall.svg`), zero parse errors, zero blank renders. Total asset weight is about 435 KB.

The preview page renders every icon at 24, 32, and 48 px on light and dark samples, plus a filter box. Dark samples use CSS `invert(1)` so the black artwork stays visible while preserving the pack's white details.

## Wall mark

`wall.svg` is a direct copy of `layout10-solid.svg` (`Layout10_solid`, node `175:280`), a 3 × 3 tiled grid with rounded outer corners. It is the closest mark in the pack to a wall/brick/tile/grid texture, and reads cleanly at 24, 32, and 48 px.

`apps/web/app/icon.svg` was left unchanged by this extraction. A bare 24 px UI glyph has no tile background or safe area, so it is not a complete app icon; more importantly, an app icon/favicon is a brand mark, and the Craftwork license prohibits using pack assets as a logo or trademark. See the license notes below.

## Licensing caveats

The pack ships the Craftwork Commercial License (see `LICENSE.txt` and the original `LICENSE.pdf`). Icons may be used in interfaces, sites, apps, presentations, and print, and may be recoloured/resized. However, the license also says:

- Do **not** sell, share, or give away the asset files themselves. Publishing this repository with the SVGs would make them downloadable; review before making the repo public.
- Do **not** use an icon as a logo or trademark.
- Do **not** make an icon font, npm package, plugin, or icon library from the icons for others.
- Do **not** train AI models on the assets or use them to make look-alike assets.
- Products where the icons are a substantial part of what a buyer gets may require the Extended License.

The full current terms at <https://craftwork.design/license> govern.
