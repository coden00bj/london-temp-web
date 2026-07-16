# london-temp-web

Multi-page static site for the **London climate report** — live at
**https://climate.coffeeandnoobcode.com**. No login; rate-limited for basic abuse
protection. Companion to the private `london-temp-analysis` pipeline (which
generates the pages + charts), mirroring the `mstr-btc-analysis` → `mstr-btc-web`
split.

## What it is
A small Express server that serves the pre-built `public/` directory:
- **Pages:** Overview (`/`), Averages, Extremes, Heatwaves, Method — shared sticky nav.
- **Rate limiting:** `express-rate-limit`, 150 requests/min per IP, keyed on the
  `CF-Connecting-IP` header (real client IP behind the Cloudflare tunnel).
- **Security:** `helmet` (CSP, HSTS, nosniff), `compression`, no `x-powered-by`.
- Charts are static PNGs under `public/charts/`.

## Hosting (plain Docker + Cloudflare tunnel, NOT Coolify)
Runs as a standalone container on the Pi (like Home Assistant), **not** behind
Coolify/Traefik. `public/` is bind-mounted so content refreshes need no rebuild —
important for the planned weekly data updates.

```bash
docker build -t london-temp-web:latest .
docker run -d --name climate-web -p 8470:3000 \
  -v /home/wern/atomRepos/london-temp-web/public:/app/public:ro \
  --restart unless-stopped london-temp-web:latest
```

The Cloudflare tunnel (`~/.cloudflared/config.yml`) routes
`climate.coffeeandnoobcode.com` → `http://localhost:8470`.

## Regenerating the site
The pages + charts are produced by the analysis repo:
```bash
cd ../london-temp-analysis
./venv/bin/python scripts/build_web.py      # writes into ../london-temp-web/public/
```
Because `public/` is a live bind-mount, the running container serves the new
content immediately — no image rebuild or restart required.

## Layout
```
server.js        # Express: static + rate limit + helmet + 404
Dockerfile       # node:22-alpine
public/          # generated site (committed): *.html, style.css, charts/
```
