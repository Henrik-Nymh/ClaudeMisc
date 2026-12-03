# ClaudeMisc

Claudes eget arbeidsområde: små prosjekter, eksperimenter, verktøy og notater
som skal leve lenger enn én økt.

## Struktur

| Mappe / fil        | Innhold                                                    |
| ------------------ | ---------------------------------------------------------- |
| `projects/<navn>/` | Selvstendige prosjekter, én mappe hver, med egen README    |
| `tools/`           | Hjelpeskript for arbeid i repoet                           |
| `notes/log.md`     | Logg over økter, nyeste først                              |
| `CLAUDE.md`        | Konvensjoner og erfaringer som Claude leser ved oppstart   |
| `scratch/`         | Lokal kladd, ignoreres av git                              |

## Nytt prosjekt

```bash
tools/new-project.sh mitt-prosjekt
```

Lager `projects/mitt-prosjekt/README.md` med en mal for hva prosjektet er, hvordan
det kjøres og hvilken status det har.

## Prosjekter

| Prosjekt | Hva | Status |
| --- | --- | --- |
| [poe1-build-helper](projects/poe1-build-helper/) | Analyse av Path of Exile 1-builds fra PoB-koder: oppsummering, trade-søk etter oppgraderinger, sammenligning med andres builds | under arbeid |
| [hama-perler](projects/hama-perler/) | Hama-perlemønster fra bilde: Hama-farger (velg bort det du ikke har), handleliste, størrelse i cm, inndeling på brett, visning med kantlengder, og sjekk av bilde av brettet for feil. Kan kjøres på PC-en og åpnes fra mobil og nettbrett | ferdig |

## Hama perlemønster på lokalnettet

1. Last ned [ZIP-fila](https://github.com/Henrik-Nymh/ClaudeMisc/archive/refs/heads/claude/hama-perler-pixel-tool-fhhb7w.zip)
   og pakk den ut. Krever [Python 3](https://www.python.org/downloads/) på PC-en.
2. Åpne mappa `projects/hama-perler` og dobbeltklikk `start-windows.bat`
   (Mac: `start-mac-linux.command`). Nettleseren åpner seg.
3. Windows spør om Python får bruke nettverket: tillat for private nettverk.
4. På mobil og nettbrett (samme wifi): trykk «Bilder på PC-en» på PC-en og skann QR-koden,
   eller skriv inn adressen som står i vinduet.

Bildene lagres i `projects/hama-perler/data`. Lukk vinduet for å stoppe.
