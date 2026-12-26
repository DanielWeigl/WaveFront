# WaveFront

3D-Editor für Platten und Körper aus Wellen, Geflechten und sich wiederholenden Mustern. Das Ergebnis lässt sich als STL exportieren, zum CNC-Fräsen in Holz oder für den 3D-Druck. Alles läuft im Browser, ganz ohne Server-Backend.

**[WaveFront im Browser öffnen](https://danielweigl.github.io/WaveFront/)**

![Der Editor mit dem Beispiel Keltischer Knoten](docs/editor.png)

## Beispiele

| | | |
|---|---|---|
| ![Geflecht im Rahmen](docs/geflecht.png) | ![Kippende Wellen](docs/wellen.png) | ![Schuppen](docs/schuppen.png) |
| Geflecht im Rahmen | Kippende Wellen | Schuppen |
| ![Rosette](docs/rosette.png) | ![Geschwungene Lamellen](docs/lamellen.png) | ![Verdrehter Gitterturm](docs/gitterturm.png) |
| Rosette | Geschwungene Lamellen | Verdrehter Gitterturm |

Diese und weitere Entwürfe stehen in der App unter „Entwurf öffnen“.

## Was die App kann

- **Primitive:** Formelfläche, Extrusion, Kugel, Volumenformel, Geflecht und Zopf, Rahmen. Benannte Parameter in eigenen Formeln werden automatisch zu Reglern.
- **Operationen:** Boolean, Wiederholen, Kreismuster, Bewegen, Spiegeln, Verformen, Verdrehen, Negativ
- **Fräsprüfung:** färbt Stellen ein, die Zylinder- und Kugelfräser nicht erreichen. Schaft und Halter werden nicht berücksichtigt.
- **Speichern und Teilen:** lokal im Browser, als JSON-Datei oder als Link, der den ganzen Entwurf enthält (`#cfg=…`)

## Entwicklung

Benötigt Node.js 22.

```sh
npm ci
npm run dev     # Entwicklungsserver
npm test        # Tests
npm run build   # ergibt eine einzige Datei: dist/index.html
```

`dist/index.html` läuft auch offline per Doppelklick. Jeder Push auf `main` testet und baut die App und stellt sie auf GitHub Pages bereit. Dafür muss in den Repository-Einstellungen unter „Pages“ als Quelle „GitHub Actions“ gewählt sein.

| Datei | Inhalt |
|---|---|
| `src/model.ts` | Bausteine, Felder, Vorlagen und Beispiele |
| `src/geometry.ts` | Körper berechnen mit [Manifold](https://github.com/elalish/manifold), läuft in `src/worker.ts` |
| `src/formula.ts` | Formel-Compiler ohne `eval` |
| `src/mill.ts` | Fräsprüfung |
| `src/viewer.ts` | 3D-Ansicht mit [three.js](https://threejs.org) |
| `src/main.ts` | Bedienoberfläche |
