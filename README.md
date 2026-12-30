# WaveFront

A 3D editor for plates and solids made of waves, weaves and repeating patterns. Export the result as STL for CNC milling in wood or for 3D printing. Everything runs in the browser, with no server backend.

**[Open WaveFront in your browser](https://danielweigl.github.io/WaveFront/)**

![The editor showing the Celtic Knot example](docs/editor.png)

## Examples

| | | |
|---|---|---|
| ![Framed Weave](docs/weave.png) | ![Leaning Waves](docs/waves.png) | ![Scales](docs/scales.png) |
| Framed Weave | Leaning Waves | Scales |
| ![Rosette](docs/rosette.png) | ![Curved Slats](docs/slats.png) | ![Twisted Lattice Tower](docs/tower.png) |
| Rosette | Curved Slats | Twisted Lattice Tower |

You can find these and many more designs in the app under "Open design", with a preview for each. The pictures are in [`public/examples`](public/examples).

## Features

- **Primitives:** formula surface, extrusion, sphere, volume formula, weaves (plain, twill, basket, three-way with hexagons, knitted, braid), space-filling curves (Hilbert, Moore, Peano, Gosper, Sierpiński), Voronoi cells, fractals (Mandelbrot and Julia reliefs, terrain, Koch snowflake, Sierpiński patterns, trees), Turing patterns (coral, zebra stripes, fingerprints), Kumiko lattice, carving (old door with rosette, leaves, corner pieces and notched border; rose with petals, gouge cuts and thorny leaves), frame. Named parameters in your own formulas become sliders automatically. Names that start with `$` are global: all formulas share them, and their sliders also appear in the design panel. Weaves can have two strand widths, and braids can run around the edge.
- **Operations:** boolean, repeat, circular pattern, sunflower spiral, parametric copy (formulas for position, scale and rotation of each copy), transform, mirror, warp, twist, height quantization, negative
- **Optimize mesh:** reduces the number of triangles and keeps the surface within a deviation you choose, for the view and the export or only for the export.
- **Milling check:** colors the spots that flat and ball end mills cannot reach. Shank and collet are not taken into account.
- **Display:** shadows, height tint and optional contact shading keep steps readable from any side. They never change the exported model.
- **Saving and sharing:** locally in the browser, as a JSON file, or as a link that contains the whole design, compressed (`#cfg=…`)
- **Languages:** English and German

## Development

Requires Node.js 22.

```sh
npm ci
npm run dev     # development server
npm test        # tests
npm run build   # produces dist/index.html, a single file that contains the whole app
```

`dist/index.html` also works offline with a double click. The previews of the examples lie next to it in `dist/examples`. Every push to `main` tests and builds the app and deploys it to GitHub Pages. This requires "GitHub Actions" as the source under "Pages" in the repository settings.

| File | Contents |
|---|---|
| `src/model.ts` | Item types, fields, presets and examples |
| `src/geometry.ts` | Builds the solids with [Manifold](https://github.com/elalish/manifold), runs in `src/worker.ts` |
| `src/formula.ts` | Formula compiler without `eval` |
| `src/mill.ts` | Milling check |
| `src/viewer.ts` | 3D view with [three.js](https://threejs.org) |
| `src/shade.ts` | Height tint and contact shading |
| `src/carving.ts` | Carvings |
| `src/turing.ts` | Turing patterns and sunflower spiral |
| `src/main.ts` | User interface |
| `src/i18n.ts` | Language selection and text lookup |
| `src/locales/*.json` | All texts, one file per language |

### Adding an example

Add it to `EXAMPLES` and `EXAMPLE_GROUPS` in `src/model.ts` and its texts to the language files. Then create its preview, which needs Playwright and sharp:

```sh
npm i --no-save playwright sharp
node scripts/previews.mjs my-example
```

### Adding a language

Copy `src/locales/en.json`, translate the values and register the file in `LANGS` in `src/i18n.ts`. The tests check that no key or placeholder is missing.
