# Figma Community listing pack — ASCII Art Studio

Everything you paste into the Figma desktop publish form (Plugins → Publish).

## Listing fields

| Field | Value |
|---|---|
| **Name** | ASCII Art Studio |
| **Tagline** (short, one line) | Editable ASCII frames, pixel vectors, gradient grids and text highlights — live and adjustable in Figma. |
| **Category** | Productivity (fallback: Design) |
| **Support contact** | <your-email-or-link> ← replace before publishing |
| **Network access** | None — the plugin declares `networkAccess.allowedDomains: ["none"]`; state that in the description. |

Alternative names if you want something catchier: `ASCII Frames`, `Pixel & ASCII FX`. Renaming requires changing `name` in `manifest.json` (and re-importing the plugin in Figma).

## Description (English, paste into the form)

ASCII Art Studio turns text and images into editable, adjustable Figma layers — nothing is rasterized.

**ASCII frame text** — Generate a separate editable text layer with a border around your content. Four sides, top/bottom only or left/right only. Presets for `+ - |`, box-drawing and `#` styles, optional centered title, prefix/suffix decorations. Border widths are measured with Figma's real text engine, so frames stay aligned even with proportional fonts like Geist Pixel.

**Pixel image vectors** — Turn any image into two native vector layers: a noisy pixel fill and an offset outline. Subject extraction handles transparent, solid-color and busy backgrounds automatically. Adjustable pixel size, brightness threshold, noise, outline weight/offset, and independent outline grid settings. Parameters are remembered per group, so you can tweak and regenerate anytime; manual canvas edits are preserved.

**Text background blocks** — Generate black, white, highlight or custom color blocks behind any text, per line or as one block. Padding, corner radius, opacity and automatic text color inversion. Handles mixed CJK text and automatic line wraps. Batch-process a whole page.

**Pixel gradient grid** — Quantize any layer or a pure gradient field into an editable pixel grid. Four modes (luminance map, gradient field, source colors, percentage bar), a gradient-stop editor with presets, Bayer/random dithering and merged-vector or per-cell output. Up to 64 × 64 cells with live preview and in-place updates.

Works fully offline with live canvas updates while the plugin window is open.

## Images (already in `assets/`)

| File | Use |
|---|---|
| `cover.png` | Thumbnail / cover (1920×1080) |
| `icon-128.png` | Plugin icon (128×128) |
| `demo-text-bg.png` | Carousel image 1 |
| `demo-ascii-frames.png` | Carousel image 2 |
| `demo-pixel-images.png` | Carousel image 3 |

## How to publish

1. Install **Figma Desktop** and sign in with the account that should own the plugin (enable 2FA).
2. Make sure your Community profile exists (figma.com/@your-handle).
3. In Figma Desktop: **Plugins → Development → Import plugin from manifest…** → select this repo's `manifest.json`.
4. Run the plugin once on a test file (reviewers will do the same).
5. **Community → Publish → Plugins** → choose **ASCII Art Studio** → fill the form above → upload icon + cover + carousel images → Submit.
6. Figma reviews the listing (you'll see an "In review" badge); answer any reviewer questions by email.

## Before you publish — checklist

- [ ] Replace the support contact above
- [ ] Plugin name final (rename everywhere if changed: `manifest.json`, README, listing)
- [ ] Run all four features once in real Figma on your own files
- [ ] GitHub repo is public with this README
