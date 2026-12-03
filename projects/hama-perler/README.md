# hama-perler

**Status:** done (first version) · **Started:** 2026-12-03

## What

A browser tool for Hama bead projects: upload a picture and get a bead pattern in the
colours Hama actually sells, with a shopping list, finished size in cm and the pattern
split over pegboards. A viewer outlines a clicked colour and labels each straight side
of the outline with its length in beads. A photo of the board in progress can be checked
against the pattern to find beads in the wrong place.

## Run

Open `index.html` in a browser (plain scripts, no build step, no dependencies), or serve
the folder:

```bash
python3 -m http.server 8000   # then open http://localhost:8000
node --test test/*.test.js    # logic tests (Node 18+)
```

## Features

- **Conversion:** "Tegning / pikselkunst" takes the most common colour in each cell (sharp
  edges), "Foto" the average in linear light. Matching uses CIEDE2000. Optional
  Floyd–Steinberg dithering, a colour limit, brightness/contrast/saturation, background
  removal (flood fill of the main border colour) and cleanup of lone beads.
- **Palette:** Hama Midi (92 colours), Mini and Maxi. Colours can be switched off one by one
  or by group; the choice is remembered in `localStorage`.
- **Boards:** Midi large square board 29 × 29 (default) or small 14 × 14, custom sizes,
  pattern optionally centred. Boards are named A1, A2, B1 … (row letter, column number); the
  rulers show row/column on each board. Per-board bead counts.
- **Viewer:** draws beads as vectors at the current zoom, so zooming never blurs. Wheel,
  pinch, drag, double-click, keys `+ - 0` and arrows. Clicking a bead outlines its colour and
  its region; the region's outline is labelled with each side's length ("3 bortover, 1 ned,
  3 bortover"), or the runs per row/column.
- **Photo check:** pick a board, take a photo, drag four markers onto the corner beads. A
  homography maps the grid onto the photo, colours are sampled on a ring around each bead
  hole, an affine colour correction is fitted robustly against the expected colours (most
  beads are right), and beads clearly closer to another colour are flagged. All 8 rotations
  and mirrorings are tried, so the corner order or an ironed piece seen from the back does
  not matter.
- **Export:** PNG with colour numbers, rulers and a legend; shopping list copied as text.

## Notes

- Colour values: [maxcleme/beadcolors](https://github.com/maxcleme/beadcolors) (MIT). Mini and
  Maxi use the same values as Midi. Norwegian colour names are our own translations.
- Board sizes: Midi large square = 841 pegs (29 × 29), small square = 196 (14 × 14). The Mini
  (57 × 57) and Maxi (8 × 8) presets are less certain; a custom size can be typed in.
- Size in cm = beads × peg pitch (Midi 5 mm, Mini 2.5 mm, Maxi 10 mm); ironing shrinks it a little.
- Published as a Claude artifact (slug `1614e523-ad83-4f91-93e1-5755a4b46b5e`; republish with
  `publish_files`, same file paths). In the artifact frame, downloads need the `downloads`
  capability; elsewhere the page falls back to a normal `<a download>`.
