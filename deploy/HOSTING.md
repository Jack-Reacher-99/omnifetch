# Hosting the OmniFetch website

This puts the homepage and the web app on your own domain (set up here for
**sydicate99.com**). Visitors paste a link, your server downloads it, and their
browser saves the file. One small server runs everything, with HTTPS that sets
itself up and renews itself.

## What you need

- **A server (VPS)** running Ubuntu 24.04, with at least 2 GB of memory and 40 GB of disk.
  For example Hetzner CX22 (about €4/month, 20 TB traffic included) or a DigitalOcean
  Basic Droplet (about $6/month). Traffic matters: every download goes *into* your
  server and back *out* to the visitor.
- **Your domain** (sydicate99.com) and access to its DNS settings at the company you
  bought it from.

## 1. Point the domain at the server

In your domain's DNS settings, add two records using the server's IP address
(shown in your hosting provider's dashboard):

| Type | Name | Value |
| --- | --- | --- |
| A | `@` | your server's IP address |
| A | `www` | your server's IP address |

It can take from a few minutes to a few hours before the domain points at the server.

## 2. Install Docker on the server

Connect to the server (`ssh root@your-server-ip`) and run:

```bash
curl -fsSL https://get.docker.com | sh
```

## 3. Get OmniFetch and configure it

```bash
git clone https://github.com/Jack-Reacher-99/omnifetch.git
```

```bash
cd omnifetch && cp deploy/.env.example .env
```

Open `.env` (`nano .env`) and check `DOMAIN`. Setting `CONTACT_EMAIL` is
recommended: it is shown on the Terms page for copyright requests.

## 4. Start it

```bash
docker compose up -d --build
```

The first start takes a few minutes. Then open https://sydicate99.com. The
HTTPS certificate is created automatically on the first visit after the domain
points at the server.

## Updating

```bash
cd omnifetch && git pull && docker compose up -d --build
```

The download engine (yt-dlp) also updates itself every day without a rebuild.

## Limits you can change in `.env`

| Setting | Default | Meaning |
| --- | --- | --- |
| `MAX_JOBS` | 4 | Downloads the server runs at the same time |
| `MAX_JOBS_PER_VISITOR` | 10 | Queued and running downloads per visitor |
| `MAX_FILE_SIZE` | 2G | Largest file the web version will fetch |
| `LIVE_MINUTES` | 60 | Live recordings stop and save after this long |
| `KEEP_MINUTES` | 60 | Finished files are deleted after this long |
| `MIN_FREE_GB` | 3 | New downloads are refused when disk space falls below this |

After changing `.env`, run `docker compose up -d`.

## How the server protects itself and visitors

- Each visitor sees only their own downloads; files are deleted after an hour.
- Visitors cannot pass options to the download engine; only the choices on the page are accepted.
- Links to private or internal addresses are refused, and all of the engine's
  traffic goes through a filter that blocks them, so a link cannot reach your
  server's internal network or your cloud provider's metadata service.
- Requests are rate-limited per visitor, and cross-site requests are refused.
- The web version never asks visitors for passwords or sign-ins.

## Things to know before going public

- **YouTube and server addresses.** YouTube often treats downloads from data
  centres with suspicion and answers "Sign in to confirm you're not a bot".
  If that happens a lot, you can give the server the cookies of a *spare*
  YouTube account: export `cookies.txt` from a browser signed in to it, copy it
  to the server's data volume, and set `COOKIES_FILE=/data/cookies.txt` in `.env`.
  That account may get restricted.
- **Copyright complaints.** A public download site can receive DMCA notices,
  which your hosting provider forwards to you as the site's owner. Keep a
  working `CONTACT_EMAIL`, act on genuine notices, and read your provider's
  acceptable-use policy. Some providers do not allow download services.
- **Costs grow with traffic.** If the site becomes popular, watch your
  provider's traffic allowance and lower `MAX_JOBS` or `MAX_FILE_SIZE` if needed.

## Checking on it

```bash
docker compose logs -f omnifetch
```

`https://sydicate99.com/healthz` shows whether the server is up and how many downloads are running.
