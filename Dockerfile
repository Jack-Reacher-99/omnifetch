# OmniFetch web service: the homepage, the web app and the download API in one image.

# ---- build the website and the server
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
# The desktop app's binary downloads and Electron itself are not needed here.
RUN ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build:web && npm run build:server

# ---- runtime: node, ffmpeg and yt-dlp
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv ca-certificates tini \
 && rm -rf /var/lib/apt/lists/* \
 && python3 -m venv /opt/ytdlp \
 && /opt/ytdlp/bin/pip install --no-cache-dir --upgrade "yt-dlp[default]" \
 && chown -R node:node /opt/ytdlp
WORKDIR /app
COPY --from=build /src/dist-web ./dist-web
COPY --from=build /src/dist-server ./dist-server
COPY deploy/start.sh ./start.sh
RUN mkdir -p /data && chown node:node /data && chmod +x start.sh
USER node
ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    PUBLIC_DIR=/app/dist-web \
    YTDLP_PATH=/opt/ytdlp/bin/yt-dlp \
    FFMPEG_LOCATION=/usr/bin
EXPOSE 8080
VOLUME /data
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["./start.sh"]
