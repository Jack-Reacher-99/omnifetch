#!/bin/sh
# Keep the download engine current (sites change often), then start the server.
# yt-dlp is refreshed at start-up and every 24 hours while running.
update() { /opt/ytdlp/bin/pip install --quiet --no-cache-dir --upgrade "yt-dlp[default]" >/dev/null 2>&1 || true; }
update
( while sleep 86400; do update; done ) &
exec node /app/dist-server/server.mjs
