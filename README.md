# OmniFetch

A free, open-source desktop app that downloads video and audio from the web, trims and splits media, and converts files between formats. Windows, macOS and Linux.

Everything runs on your own computer. No account, no ads, no uploads.

## What it does

**Download**
- Paste a link from YouTube, Facebook, Instagram, TikTok, X and 1,000+ other sites (powered by [yt-dlp](https://github.com/yt-dlp/yt-dlp)).
- Save as video (MP4, MKV, WEBM, MOV, AVI, FLV, WMV, MPG, M4V, 3GP, TS, OGV) at any available quality up to 8K.
- Save as audio (MP3, M4A, AAC, WAV, FLAC, OGG, OPUS, WMA, AIFF, AC3, MKA, ALAC) at a chosen bitrate.
- Playlists (pick the items you want), several links at once, subtitles, and downloading only a section of a video.
- Queue with progress, speed, time left, cancel, and history.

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

### Good to know

- PDF → Word extracts the text, headings and page breaks. Complex layouts, tables and images are not reproduced, and scanned PDFs have no text to extract (convert those to images instead).
- Sites change frequently. If downloads stop working, use **Settings → Engines → Update** to get the newest yt-dlp.
- Only download content you own, that is freely licensed, or that you have permission to save.

## Install

Download the installer for your system from the **Releases** page of this repository:

| System | File |
| --- | --- |
| Windows | `OmniFetch-Setup-<version>-x64.exe` (installer) or `OmniFetch-Portable-<version>-x64.exe` |
| macOS (Apple silicon) | `OmniFetch-<version>-mac-arm64.dmg` |
| Linux | `.AppImage` or `.deb` |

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

- Android app
- Automatic app updates
- Intel Mac build
- OCR for scanned PDFs

## License

MIT for the OmniFetch source code (see [LICENSE](LICENSE)). The bundled engines keep their own licenses: yt-dlp (Unlicense) and FFmpeg (GPL).
