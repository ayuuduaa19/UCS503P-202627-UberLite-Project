# Self-Hosted Vector Tile Infrastructure (Phase 3 Optional Extension)

## Overview
UberLite is configured by default to consume public vector tiles and style sheets from **OpenFreeMap** (`https://tiles.openfreemap.org/styles/positron`), which requires zero API keys, no registration, and no billing quotas.

For air-gapped deployments, private intranets, or high-throughput enterprise infrastructure, UberLite includes an optional self-hosted tile server profile in `docker-compose.yml`.

---

## How to Run

### 1. Launch with the Tile Profile
The tile server is marked with Docker profile `tiles`, meaning standard `docker compose up` will **not** start it by default.

To start the tile container:
```bash
docker compose --profile tiles up -d tile-server
```

### 2. Configure Environment Variable
In `code/frontend/.env` (or production environment):
```env
VITE_MAP_STYLE_URL=http://localhost:8080/styles/positron
VITE_MAP_STYLE_NIGHT_URL=http://localhost:8080/styles/dark
```

Rebuild the frontend client:
```bash
cd code/frontend
npm run build
```

---

## Technical Considerations & Known Limitations

1. **Storage & Data Extraction**:
   - The official OpenFreeMap tile server Docker image serves vector tiles from local `.mbtiles` archives.
   - A regional extract for India/Delhi NCR requires approximately **1.2 GB to 2.5 GB** of disk storage.
   - A full planet dataset requires **~110 GB** of disk space and SSD I/O throughput.
2. **Memory Requirements**:
   - The Docker container requires a minimum of **2 GB RAM** allocated in Docker Desktop or the host Linux kernel to maintain high-concurrency cache pools.
3. **External Public API Limitations**:
   - **Photon Autocomplete** (`photon.komoot.io`): Provided free by Komoot under standard OSM usage guidelines. Suitable for search-as-you-type autocomplete with 350ms debouncing.
   - **Nominatim Reverse Geocoding** (`nominatim.openstreetmap.org`): Strictly throttled in `geocoding.ts` to $\le 1$ request per second and triggered **only** on marker drag release (`dragend`), never during active movement. A custom `User-Agent` identifying the application is sent per OpenStreetMap Foundation policy.
