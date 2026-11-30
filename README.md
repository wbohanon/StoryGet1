# StoryGet1

A story scraper with a web UI: save stories from web pages, then search, read, group and export them.

## Run with Docker

```sh
docker compose up -d --build
```

Then open http://localhost:3000.

The database lives in the `storyget-data` volume at `/data/stories.db`. On first start it is seeded with the bundled `stories.db`, and after that your data survives rebuilds and restarts. To start from an empty database instead, delete the volume (`docker compose down -v`) and remove `stories.db` before building.

Without Compose:

```sh
docker build -t storyget .
docker run -d -p 3000:3000 --shm-size=1g -v storyget-data:/data storyget
```

## Run without Docker

Needs Node.js 20.18.1 or later.

```sh
npm ci
node server.js
```

## Settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port the web server listens on |
| `DB_PATH` | `stories.db` (`/data/stories.db` in Docker) | SQLite database file |
| `PUPPETEER_EXECUTABLE_PATH` | Puppeteer's own Chrome (`/usr/bin/chromium` in Docker) | Browser used for scraping |
| `PUPPETEER_NO_SANDBOX` | unset (`1` in Docker) | Set to run Chromium without its sandbox, which is needed as root or in most containers |
