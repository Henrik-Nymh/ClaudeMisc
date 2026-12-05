# hama-perler

**Status:** done (local-network version) · **Started:** 2026-12-03

## What

A browser tool for Hama bead projects: upload a picture and get a bead pattern in the
colours Hama actually sells, with a shopping list, finished size in cm and the pattern
split over pegboards. A viewer outlines a clicked colour and labels each straight side
of the outline with its length in beads. A photo of the board in progress can be checked
against the pattern to find beads in the wrong place.

## Run

On the local network (pictures saved on the PC, opened from phones and tablets):

```bash
python3 server.py              # Windows: double-click start-windows.bat
                               # macOS/Linux: start-mac-linux.command
```

It prints the address for this PC and the one for phones/tablets on the same Wi-Fi, and opens
the browser. Options: `--port 8080`, `--data DIR` (default `./data`, gitignored),
`--host 127.0.0.1` (this PC only), `--no-browser`. Python 3.8+, standard library only.

Without the server, `index.html` also works on its own (pictures are then only remembered in
that browser).

```bash
node --test test/*.test.js                            # logic tests (Node 18+)
python3 -m unittest discover -s test -p 'test_*.py'   # server API tests
```

## Local network mode

When the page is served by `server.py` it finds `api/info` and switches on project storage:

- Every uploaded picture becomes a project on the PC: `data/<id>/image.*`, `meta.json`
  (name, settings incl. enabled colours, stats) and `thumb.png` (pattern preview).
- "Bilder på PC-en" lists the projects with thumbnails; rename, open or delete them
  (deleted projects are moved to `data/.trash/`). It also shows the LAN address as a QR
  code (own encoder in `js/qr.js`, checked against OpenCV's decoder) that opens the
  current pattern on a phone or tablet.
- Settings changes are saved (debounced) and other devices poll every 4 s, so a tablet next
  to the pegboard follows changes made on the PC. Last write wins.
- No login: anyone on the same network can open and change the projects. Windows asks
  once whether Python may accept connections; allow it on private networks.

API: `GET /api/info`, `GET|POST /api/projects`, `GET|PUT|DELETE /api/projects/<id>`,
`GET /api/projects/<id>/image`, `GET /api/projects/<id>/thumb`. Static serving is limited
to the app's own `.html/.css/.js` files.

## Features

- **Conversion:** "Tegning / pikselkunst" takes the most common colour in each cell (sharp
  edges), "Foto" the average in linear light. Matching uses CIEDE2000. Optional
  Floyd–Steinberg dithering, a colour limit, brightness/contrast/saturation, background
  removal (flood fill of the main border colour) and cleanup of lone beads.
- **Beskjær / klipp ut:** crop the picture, draw around a figure to keep only it, and remove
  the background (the edge colour) or any area with a tap, with a colour tolerance. *Fest til
  figuren* shrinks a rough line to the figure: the main colours just inside the line count as
  background and are flood-filled away (not across sharp edges), then lone specks go too. The
  editor zooms (scroll wheel, buttons, keys + − 0, pinch) and pans (right mouse button,
  space + drag, two fingers). The
  pattern then covers just the figure; pixel art keeps one bead per pixel. Stored as
  fractions of the picture, so it follows the project to other devices.
- **Omriss:** a ring of 1 or 2 beads in a chosen colour around the figure (diagonals
  included so it holds together when ironed).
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
