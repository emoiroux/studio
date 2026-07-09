# Navigateur vidéo 3D immersif — Quest 3

Coller une liste de pages, laisser le bot y découvrir les vidéos 3D, et les lire
en immersif sur le casque — sans jamais télécharger de fichier, toujours à la
meilleure résolution disponible. Implémentation de la spec `docs/spec.html`.

## Architecture

- **Serveur (laptop Windows)** — Node.js : bot de découverte (crawl des pages),
  détection de format (`yt-dlp` + `ffprobe` + heuristiques), filtrage 3D-only,
  sélection explicite de la meilleure résolution, proxy de streaming
  (aucun fichier persistant — tout passe en pipe).
- **Client (navigateur du Quest 3)** — page de liste 2D + player WebXR
  (Three.js vendorisé), `referenceSpace: 'local'` imposé en dur, projection
  choisie selon la classification, barre de contrôle en immersif
  (seek, lecture/pause, suivant, quitter), enchaînement automatique.

## Prérequis (laptop Windows)

1. [Node.js](https://nodejs.org) ≥ 18
2. [yt-dlp](https://github.com/yt-dlp/yt-dlp/releases) dans le `PATH`
3. [ffmpeg](https://www.gyan.dev/ffmpeg/builds/) (inclut `ffprobe`) dans le `PATH`

Sans yt-dlp/ffprobe, la détection retombe sur les seuls tags titre/URL ;
sans ffmpeg, les flux HLS/DASH et les pistes vidéo/audio séparées ne sont pas
streamables.

## Démarrage

```bash
cd quest3
npm install
npm start
```

Le serveur affiche l'adresse locale, par exemple `http://192.168.1.20:8080`.
Le laptop et le casque doivent être sur le **même réseau WiFi** (autoriser
Node dans le pare-feu Windows, réseau privé). Ouvrir cette adresse dans le
**navigateur du Quest 3**, coller les pages, lancer le bot, cliquer une
vignette → entrée immersive directe.

## Étape 1 du plan — détection seule (CLI)

Pour valider les heuristiques sur de vraies URLs et mesurer les faux
positifs/négatifs avant de passer au bot :

```bash
node src/cli.js https://exemple.com/video1 https://exemple.com/page2
node src/cli.js --json <url>   # sortie machine
```

## Matrice de détection (spec §02)

| Format | Signal principal | Repli | Projection |
|---|---|---|---|
| VR180 | métadonnées `sv3d` (mp4) | ratio + tag titre/URL | demi-sphère stéréo |
| 360° mono | métadonnées `st3d`/spherical | ratio 2:1 | sphère complète |
| 360° stéréo | `StereoMode` (WebM/MKV) | ratio + tag titre | sphère, texture top-bottom |
| SBS 3D | tag titre/URL | symétrie des moitiés d'image (ffmpeg) | plan, UV gauche/droite |
| 2D | aucun signal | — | **écartée du pipeline** |

## API locale

- `POST /api/scan` `{ "pages": ["https://…"] }` — lance le bot
- `GET /api/scan` — progression + liste courante
- `GET /api/videos` — dernière liste 3D-only
- `GET /api/stream/:id` — proxy de streaming (Range passthrough pour les
  fichiers directs ; remux ffmpeg → fMP4 pour HLS/DASH et pistes séparées,
  seek grossier via `?ss=<secondes>`)

Le casque ne voit jamais les URLs amont : tout passe par le proxy, ce qui
règle aussi CORS.

## Tests

```bash
npm test
```

21 tests : heuristiques de classification, sélection de résolution, extraction
du crawler, et un bout-en-bout (scan → filtrage 3D-only → proxy Range) sur un
site fixture local.

## Limites connues (spec §07)

- **DRM** (Widevine…) : hors scope, aucun contournement.
- **Heuristiques** : les layouts exotiques sans métadonnées ni tag peuvent être
  mal classés ; le champ `reason` de chaque vidéo indique le signal utilisé.
- **HLS/DASH remuxés** : pas de requêtes Range → la seek bar est limitée
  (durée inconnue côté `<video>`).
