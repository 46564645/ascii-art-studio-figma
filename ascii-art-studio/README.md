# ASCII Art Studio

A Figma plugin for **ASCII art, pixel art and text highlights** — turns text and images into editable, adjustable layers. No rasterized exports. Four tools in one panel:

![Cover](assets/cover.png)

## Features

### 1. ASCII frame text

Generate a separate, fully editable TEXT layer with a border around your content.

- Sides: all four, top/bottom only, or left/right only
- Presets: `+ - |`, `┌─┐`, `╔═╗`, `#`, or custom characters
- Optional title embedded in the top border (centered or left)
- Prefix / suffix decorations (e.g. `# ... #`)
- Column width, CJK width, inner padding, gap to the source text
- Border widths are measured with Figma's real text engine, so alignment holds even with proportional fonts like **Geist Pixel**
- Optional automatic background via the Text background blocks tool
- The original text stays untouched; the frame layer follows edits live

![ASCII frames](assets/demo-ascii-frames.png)

### 2. Pixel image vectors

Turn any image into two native vector layers: a noisy pixel **fill** and an offset pixel **outline**.

- Subject extraction first: transparent background, solid background color, or brightness — with an **auto** mode that picks the right one
- Background tolerance, keep-or-remove same-colored interior pixels
- Pixel size, brightness threshold, invert, remove small islands
- Noise removal (amount, grain, seed, edge-focused), then fill + outline layers
- Outline: color, weight, X/Y offset, expand cells, independent grid settings
- Parameters are stored on the generated group — re-open the panel to tweak and the canvas updates live
- Manual edits made on canvas (colors, stroke weight, layer positions) are preserved

![Pixel images](assets/demo-pixel-images.png)

### 3. Text background blocks

Generate black, white, highlight-yellow or any custom color blocks behind your text — per line or as one whole block.

- Per-line or whole-block shapes, optional boolean merge
- Padding (X/Y, negative allowed), corner radius, opacity
- Automatic text color inversion for contrast
- Skips empty lines, handles manual and automatic line wraps, CJK mixed text
- Live updates while the plugin is open; batch mode for a whole page

![Text backgrounds](assets/demo-text-bg.png)

### 4. Pixel gradient grid

Quantize a selected layer — or a pure gradient field — into an editable pixel grid. Output is either one merged vector (one path per color) or individually editable cells.

- Four modes: **map** (image luminance onto your gradient), **spatial** (pure gradient fields: linear / radial / angular / diamond), **color** (source colors quantized directly), **bar** (two-color percentage split with a dithered edge)
- Gradient stop editor: double-click to add stops, drag out to delete, per-stop color/opacity/position, presets (GameBoy, dusk, cyber, vapor, mono), reverse
- Levels quantization with Bayer or random dithering; brightest level can be left empty; invert for a negative
- Up to 64 × 64 cells (4096 max); cell size and gap adjustable; rows can auto-follow the image aspect ratio
- Live preview follows the canvas selection while this tab is open; nearest-neighbor sampling for pixel-art sources
- "Update in place" replaces the previous output instead of creating a new one

## Install

1. Open **Figma Desktop** → menu → **Plugins** → **Development** → **Import plugin from manifest…**
2. Select this repository's `manifest.json`
3. Select a text layer or image, then open **Plugins → ASCII Art Studio**

Or clone and point Figma at the folder:

```bash
git clone https://github.com/<your-handle>/figma-text-block-bg-plugin.git
```

## Interface

Four tabs in one panel:

1. **Text backgrounds** — black/white/highlight blocks behind text, live-adjustable.
2. **ASCII frames** — a separate editable frame layer beside your text.
3. **Pixel images** — noisy pixel fill + offset outline as native vectors.
4. **Pixel grid** — gradient-mapped pixel mesh from any layer or pure gradient fields.

## Notes & limitations

- Pixel images are capped at roughly 200 × 200 cells to keep vector output manageable.
- Brightness-based fill works best on high-contrast subjects; busy backgrounds need the "remove background color" or a pre-cutout (transparent) image.
- The ASCII frame uses the border layer's own font for measurement; very unusual fonts may need a manual regenerate.
- "Live updates" only run while the plugin window is open.
- No network access, no external services — everything runs locally in Figma.

## License

MIT — see [LICENSE](LICENSE).
