# OmniFetch

A free, open-source app that downloads video and audio from the web, trims and splits media, and converts files between formats. Windows, macOS and Linux, plus an Android app for downloading.

Everything runs on your own computer. No account, no ads, no uploads.

The interface is styled as a tape deck: keys that press down, an LCD status display, cassette reels that wind as files download. Six colourways (Graphite, Cream ’84, Arcade, Mint Pop, Atomic, Ink & Paper) or match-the-device, chosen in Settings, with a calmer-animations switch.

## What it does

**Download**
- Paste a link from YouTube, Facebook, Instagram, TikTok, X and 1,000+ other sites (powered by [yt-dlp](https://github.com/yt-dlp/yt-dlp)), or type words to search YouTube.
- Build a list: paste many links at once, import them from a text file, or add playlists and tick the items you want. Each item downloads as its own job, optionally into a numbered folder per playlist.
- Video (MP4, MKV, WEBM, MOV, AVI, FLV, WMV, MPG, M4V, 3GP, TS, OGV) up to 8K, or audio (MP3, M4A, AAC, WAV, FLAC, OGG, OPUS, WMA, AIFF, AC3, MKA, ALAC) at a chosen bitrate.
- "Plays everywhere" mode (H.264 + AAC) is the default, so files open in ordinary players; switch to "Best picture" for 4K/8K.
- One-tap presets, frame-rate cap, codec choice, subtitles (embedded or separate, with auto captions), trimming, cover art, tags, chapter markers, one file per chapter, thumbnail and description files, SponsorBlock (cut or mark), live streams from the start.
- Settings for speed limit, parallel connections, retries, proxy, browser sign-in or cookies file, file name pattern, skipping files you already have, and extra yt-dlp options.
- Live streams: record from now or from the beginning, wait for scheduled streams to start, and Stop & save at any time (what was recorded is kept). Replays of finished streams download like any video.
- Sign in to YouTube, Instagram, Facebook, TikTok, X, Reddit, Twitch, Vimeo, Patreon, Bilibili or any other site from inside the app, to download what your account can watch: age-restricted (18+), private or members-only videos. Or use your browser's sign-in (desktop) or import a cookies.txt file. Videos marked 18+ ask you to confirm your age first (can be turned off in Settings).
- Built-in player for finished files, retry for failed downloads, completion notifications, clipboard link detection, and automatic engine updates.

**Trim & Split**
- Preview the file, then cut one or more segments, optionally joined into a single file.
- Split into equal parts, into parts of a fixed length, or by chapters.
- Fast lossless mode (cuts at keyframes) or frame-accurate mode (re-encodes).

**Convert**
- Video and audio: between all the formats above, plus video → GIF and video → audio.
- Images: JPG, PNG, WebP, AVIF, TIFF, GIF, BMP, ICO (reads HEIC and SVG too), with resize and quality options.
- Documents: PDF → Word / text / HTML / Markdown / images; Word → PDF / HTML / text; Markdown, HTML and text → PDF / Word.
- Spreadsheets and data: XLSX, CSV, TSV, JSON, YAML, HTML, PDF.
- Merge images and PDFs into one PDF.
- With the free [LibreOffice](https://www.libreoffice.org) installed, also DOC, ODT, RTF, EPUB, XLS, ODS, PPT, PPTX and ODP.

**Android**
- Download video (MP4, MKV, WEBM) and audio (MP3, M4A, OPUS, OGG, FLAC, WAV, AAC, ALAC) with the same list, search, preset and option set as the desktop app.
- Share a link to OmniFetch from YouTube, a browser or any other app.
- Files are saved to `Downloads/OmniFetch`. Requires Android 7 or newer.
- Trim & Split and Convert are desktop-only for now. Keep the app open while a download is running.

### Good to know

- Google sometimes refuses sign-in from inside apps ("This browser or app may not be secure"). If that happens, use your browser's sign-in on desktop, or import a cookies.txt file.
- On Linux, OmniFetch uses an installed FFmpeg when there is one (the `.deb` recommends it), because the bundled Linux build cannot read live streams on some machines.

- PDF → Word extracts the text, headings and page breaks. Complex layouts, tables and images are not reproduced, and scanned PDFs have no text to extract (convert those to images instead).
- Sites change frequently. If downloads stop working, use **Settings → Engines → Update** to get the newest yt-dlp.
- Only download content you own, that is freely licensed, or that you have permission to save.

**Website**
- A homepage with downloads for every platform, and a web version of the downloader: visitors paste a link, the server fetches it, the browser saves it.
- Runs on any small server with Docker; HTTPS for your domain is set up automatically. See [deploy/HOSTING.md](deploy/HOSTING.md).

## Install

Download the installer for your system from the **Releases** page of this repository:

| System | File |
| --- | --- |
| Windows | `OmniFetch-Setup-<version>-x64.exe` (installer) or `OmniFetch-Portable-<version>-x64.exe` |
| macOS (Apple silicon) | `OmniFetch-<version>-mac-arm64.dmg` |
| Linux | `.AppImage` or `.deb` |
| Android | `OmniFetch-<version>-android.apk` (allow "install unknown apps" when asked) |

The builds are not code-signed, so Windows SmartScreen and macOS Gatekeeper will warn on first launch. On Windows choose **More info → Run anyway**; on macOS right-click the app and choose **Open**.

## Build from source

Requires Node.js 22+.

```bash
npm install
```

```bash
npm run fetch-binaries
```

```bash
npm run dev
```

### Android

Requires the Android SDK and JDK 21. The web interface is shared with the desktop app; the native side lives in `android/`.

```bash
npm run android:sync
```

```bash
cd android && ./gradlew assembleDebug
```

To produce installers for the system you are on (output in `release/`):

```bash
npm run dist
```

### Publishing a release

Push a version tag and GitHub Actions builds the Windows, macOS and Linux installers and attaches them to a GitHub Release:

```bash
git tag v0.1.0
```

```bash
git push origin v0.1.0
```

## How it is built

| Part | Technology |
| --- | --- |
| App shell | Electron, electron-vite |
| Interface | React, TypeScript, Tailwind CSS |
| Downloads | yt-dlp (bundled, updatable from the app) |
| Media | FFmpeg and ffprobe (bundled) |
| Images | sharp, heic-convert |
| Documents | pdf.js, pdf-lib, mammoth, docx, html-to-docx, marked, ExcelJS; LibreOffice when installed |

```
src/main        Electron main process: job queue, downloader, media, converters
src/preload     Safe bridge between the interface and the main process
src/renderer    React interface
src/shared      Types and format tables used by both sides
scripts         Collects the bundled command-line engines
```

## Roadmap

- Trim, split and convert on Android
- Background downloads and recordings on Android
- Signed Android releases (the APK is currently debug-signed, so updating means reinstalling)
- Automatic app updates
- Intel Mac build
- OCR for scanned PDFs

## License

MIT for the OmniFetch source code (see [LICENSE](LICENSE)). The bundled engines keep their own licenses: yt-dlp (Unlicense) and FFmpeg (GPL).
