# Media URL Exporter

Media URL Exporter is a lightweight Chrome extension for extracting image and video URLs from the current page and exporting them as a text file.

It is useful when you need a clean list of direct media links for archiving, inspection, QA, research, or your own download workflow.

## Features

- Extracts image and video URLs from the active page
- Scans common sources such as `img`, `video`, `source`, `a`, `link`, `meta`, inline styles, `srcset`, and data attributes
- Runs across all frames on the current page
- Supports common media formats including JPG, PNG, WebP, AVIF, SVG, GIF, MP4, WebM, MOV, M3U8, MPD, and more
- Optionally checks whether discovered URLs are accessible before export
- Optionally keeps only the highest-quality variant for the same media file
- Exports results as `media-urls.txt`
- Can copy the latest result to the clipboard
- Can open all exported URLs in background tabs
- Can start downloads for all exported media URLs

## Installation

This extension is not packaged for the Chrome Web Store yet. You can install it manually in developer mode:

1. Download or clone this repository.
2. Open Chrome and go to `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select the project folder.

The extension icon should appear in the Chrome toolbar after installation.

## Usage

1. Open the webpage you want to scan.
2. Click the **Media URL Exporter** extension icon.
3. Choose whether to include videos, images, or both.
4. Choose whether to check URL availability and keep only the clearest version.
5. Click **Download All**, **Open All**, or **Export TXT**.

The exported text file includes the source page, export time, selected media types, candidate count, skipped missing URLs, removed lower-quality variants, and the final numbered URL list.

Downloaded media files are saved through Chrome's download manager under a `media-url-exporter/` folder.

## Permissions

The extension requests the following permissions:

- `activeTab`: access the current tab when you run the extension
- `scripting`: scan the current page for media URLs
- `downloads`: save the exported `.txt` file
- `clipboardWrite`: copy the latest export result to the clipboard
- `host_permissions` for `http://*/*` and `https://*/*`: verify discovered media URLs when availability checking is enabled

## Privacy

Media URL Exporter runs locally in your browser. It does not include analytics, tracking, remote logging, or any external backend service.

When URL availability checking is enabled, the extension sends `HEAD` or range `GET` requests to the discovered media URLs so it can filter out missing or inaccessible resources.

## Limitations

- It only exports direct HTTP or HTTPS media URLs.
- It skips `data:` and `blob:` URLs.
- Some websites may block media checks with CORS, authentication, anti-hotlinking, or short-lived signed URLs.
- Dynamic media loaded after the scan may require running the extension again.
- The extension does not download media files directly; it exports their URLs.

## Development

This is a Manifest V3 extension with no build step.

Key files:

- `manifest.json`: extension metadata, permissions, and entry points
- `popup.html`: popup UI
- `popup.js`: scanning, filtering, exporting, copying, and tab-opening logic
- `background.js`: service worker entry point
- `icons/`: extension icons

After editing the source, go to `chrome://extensions` and click the reload button for this extension.

## License

MIT License. See [LICENSE](LICENSE) for details.
