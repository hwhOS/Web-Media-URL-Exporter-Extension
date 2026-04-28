const statusEl = document.getElementById("status");
const exportButton = document.getElementById("export");
const openAllButton = document.getElementById("open-all");
const downloadAllButton = document.getElementById("download-all");
const copyButton = document.getElementById("copy");
const includeVideosEl = document.getElementById("include-videos");
const includeImagesEl = document.getElementById("include-images");
const checkExistingEl = document.getElementById("check-existing");
const bestOnlyEl = document.getElementById("best-only");

const VIDEO_EXTENSIONS = ["mp4", "m4v", "mov", "webm", "ogv", "ogg", "avi", "mkv", "m3u8", "mpd", "ts"];
const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "gif", "webp", "avif", "heic", "heif", "svg", "bmp", "tif", "tiff"];

let lastContent = "";
let lastUrls = [];
let busy = false;

includeVideosEl.addEventListener("change", resetCachedResult);
includeImagesEl.addEventListener("change", resetCachedResult);
checkExistingEl.addEventListener("change", resetCachedResult);
bestOnlyEl.addEventListener("change", resetCachedResult);

exportButton.addEventListener("click", async () => {
  try {
    setBusy(true);
    statusEl.textContent = "Scanning page...";
    lastContent = "";
    lastUrls = [];
    updateActionButtons();

    const exportResult = await buildExportContent();

    if (!exportResult) {
      return;
    }

    lastContent = exportResult.content;
    lastUrls = exportResult.urls;

    const dataUrl =
      "data:text/plain;charset=utf-8," + encodeURIComponent(lastContent);

    await startDownload({
      filename: "media-urls.txt",
      saveAs: true,
      url: dataUrl
    });

    statusEl.textContent = [
      `Exported ${exportResult.urls.length} URLs.`,
      `Candidates: ${exportResult.candidateCount}. Skipped missing: ${exportResult.missingCount}. Removed lower-quality variants: ${exportResult.removedLowerQualityCount}.`
    ].join("\n");
  } catch (err) {
    statusEl.textContent = "Error:\n" + err.message;
    console.error(err);
  } finally {
    setBusy(false);
  }
});

openAllButton.addEventListener("click", async () => {
  try {
    setBusy(true);
    statusEl.textContent = "Preparing exported URLs...";

    let urls = lastUrls;

    if (!urls.length) {
      const exportResult = await buildExportContent();

      if (!exportResult) {
        return;
      }

      lastContent = exportResult.content;
      lastUrls = exportResult.urls;
      urls = exportResult.urls;
      updateActionButtons();
    }

    statusEl.textContent = `Opening ${urls.length} tabs...`;
    await openUrlsInTabs(urls);
    statusEl.textContent = `Opened ${urls.length} tabs.`;
  } catch (err) {
    statusEl.textContent = "Open failed:\n" + err.message;
    console.error(err);
  } finally {
    setBusy(false);
  }
});

downloadAllButton.addEventListener("click", async () => {
  try {
    setBusy(true);
    statusEl.textContent = "Preparing media downloads...";

    let urls = lastUrls;

    if (!urls.length) {
      const exportResult = await buildExportContent();

      if (!exportResult) {
        return;
      }

      lastContent = exportResult.content;
      lastUrls = exportResult.urls;
      urls = exportResult.urls;
      updateActionButtons();
    }

    await downloadUrls(urls, (downloaded, total) => {
      statusEl.textContent = `Starting downloads... ${downloaded}/${total}`;
    });
    statusEl.textContent = `Started ${urls.length} media downloads.`;
  } catch (err) {
    statusEl.textContent = "Download failed:\n" + err.message;
    console.error(err);
  } finally {
    setBusy(false);
  }
});

copyButton.addEventListener("click", async () => {
  try {
    if (!lastContent) {
      statusEl.textContent = "Export or scan URLs before copying the result.";
      return;
    }

    await navigator.clipboard.writeText(lastContent);
    statusEl.textContent = "Copied to clipboard.";
    copyButton.disabled = false;
  } catch (err) {
    statusEl.textContent = "Copy failed:\n" + err.message;
    console.error(err);
  }
});

async function buildExportContent() {
  const mediaOptions = getSelectedMediaOptions();

  if (!mediaOptions) {
    return null;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
    func: scanPageMedia,
    args: [mediaOptions]
  });

  const candidates = [...new Set(results.flatMap(r => r.result || []))].sort();

  if (!candidates.length) {
    statusEl.textContent = "No media URLs found.";
    return null;
  }

  let urls = candidates;
  const mediaInfoByUrl = new Map();
  let missingCount = 0;

  if (checkExistingEl.checked) {
    statusEl.textContent = `Found ${candidates.length} candidate URLs. Verifying availability...`;

    urls = await filterExistingMediaUrls(
      candidates,
      mediaOptions,
      mediaInfoByUrl,
      (checked, total) => {
        statusEl.textContent = `Verifying availability... ${checked}/${total}`;
      }
    );

    missingCount = candidates.length - urls.length;

    if (!urls.length) {
      statusEl.textContent = "Candidate URLs were found, but none were verified as accessible media.";
      return null;
    }
  }

  const beforeQualityFilterCount = urls.length;

  if (bestOnlyEl.checked) {
    urls = keepBestQualityPerMedia(urls, mediaInfoByUrl, mediaOptions);
  }

  const numberedUrls = urls.flatMap((url, index) => [
    `${index + 1}. ${url}`,
    ""
  ]);

  const content = [
    `Source page: ${tab.url}`,
    `Exported at: ${new Date().toISOString()}`,
    `Media types: ${getMediaTypeLabel(mediaOptions)}`,
    `Exported URLs: ${urls.length}`,
    `Candidate URLs: ${candidates.length}`,
    `Skipped missing URLs: ${missingCount}`,
    `Removed lower-quality variants: ${beforeQualityFilterCount - urls.length}`,
    "",
    ...numberedUrls
  ].join("\n");

  return {
    candidateCount: candidates.length,
    content,
    missingCount,
    removedLowerQualityCount: beforeQualityFilterCount - urls.length,
    urls
  };
}

function getSelectedMediaOptions() {
  const includeVideos = includeVideosEl.checked;
  const includeImages = includeImagesEl.checked;

  if (!includeVideos && !includeImages) {
    statusEl.textContent = "Select at least one media type.";
    return null;
  }

  return {
    imageExtensions: includeImages ? IMAGE_EXTENSIONS : [],
    includeImages,
    includeVideos,
    videoExtensions: includeVideos ? VIDEO_EXTENSIONS : []
  };
}

function getMediaTypeLabel(mediaOptions) {
  if (mediaOptions.includeVideos && mediaOptions.includeImages) {
    return "videos, images";
  }

  return mediaOptions.includeVideos ? "videos" : "images";
}

function setBusy(isBusy) {
  busy = isBusy;
  includeVideosEl.disabled = busy;
  includeImagesEl.disabled = busy;
  checkExistingEl.disabled = busy;
  bestOnlyEl.disabled = busy;
  updateActionButtons();
}

function updateActionButtons() {
  exportButton.disabled = busy;
  openAllButton.disabled = busy;
  downloadAllButton.disabled = busy;
  copyButton.disabled = busy || !lastContent;
}

function resetCachedResult() {
  lastContent = "";
  lastUrls = [];
  updateActionButtons();
}

async function openUrlsInTabs(urls) {
  for (const url of urls) {
    await new Promise((resolve, reject) => {
      chrome.tabs.create({ active: false, url }, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }

        resolve();
      });
    });
  }
}

async function downloadUrls(urls, onProgress) {
  const total = urls.length;

  for (const [index, url] of urls.entries()) {
    const filename = buildDownloadFilename(url, index);

    await startDownload({
      conflictAction: "uniquify",
      filename,
      saveAs: false,
      url
    });

    onProgress?.(index + 1, total);
  }
}

function startDownload(options) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download(options, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      resolve();
    });
  });
}

function buildDownloadFilename(url, index) {
  const fallbackName = `media-${String(index + 1).padStart(3, "0")}`;

  try {
    const parsed = new URL(url);
    const rawName = decodeURIComponent(parsed.pathname.split("/").pop() || fallbackName);
    const cleanName = sanitizeFilename(rawName) || fallbackName;

    return `media-url-exporter/${String(index + 1).padStart(3, "0")}-${cleanName}`;
  } catch {
    return `media-url-exporter/${fallbackName}`;
  }
}

function sanitizeFilename(filename) {
  return filename
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^\.+$/, "")
    .trim()
    .slice(0, 180);
}

async function filterExistingMediaUrls(urls, mediaOptions, mediaInfoByUrl, onProgress) {
  const total = urls.length;
  const concurrency = 8;
  let nextIndex = 0;
  let checked = 0;
  const existing = [];

  async function worker() {
    while (nextIndex < total) {
      const index = nextIndex++;
      const url = urls[index];

      const mediaInfo = await getMediaUrlInfo(url, mediaOptions);

      if (mediaInfo.exists) {
        mediaInfoByUrl.set(url, mediaInfo);
        existing.push({ index, url });
      }

      checked++;
      onProgress?.(checked, total);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, total) }, () => worker())
  );

  return existing
    .sort((a, b) => a.index - b.index)
    .map(item => item.url);
}

async function getMediaUrlInfo(url, mediaOptions) {
  if (!/^https?:\/\//i.test(url)) {
    return { contentLength: 0, exists: false };
  }

  const headResult = await checkUrl(url, mediaOptions, { method: "HEAD" });

  if (headResult.exists || headResult.definitelyMissing) {
    return headResult;
  }

  const getResult = await checkUrl(url, mediaOptions, {
    method: "GET",
    headers: { Range: "bytes=0-0" }
  });

  return getResult;
}

async function checkUrl(url, mediaOptions, options) {
  try {
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "follow",
      ...options
    });

    if (response.status === 404 || response.status === 410) {
      return { contentLength: 0, exists: false, definitelyMissing: true };
    }

    if (!response.ok && response.status !== 206) {
      return { contentLength: 0, exists: false, definitelyMissing: false };
    }

    const contentType = response.headers.get("content-type") || "";
    const contentLength = getResponseContentLength(response);
    const looksLikeMedia = responseLooksLikeMedia(response.url, contentType, mediaOptions);

    return { contentLength, exists: looksLikeMedia, definitelyMissing: false };
  } catch {
    return { contentLength: 0, exists: false, definitelyMissing: false };
  }
}

function getResponseContentLength(response) {
  const contentRange = response.headers.get("content-range") || "";
  const rangeMatch = contentRange.match(/\/(\d+)$/);

  if (rangeMatch) {
    return Number(rangeMatch[1]) || 0;
  }

  return Number(response.headers.get("content-length")) || 0;
}

function responseLooksLikeMedia(url, contentType, mediaOptions) {
  if (mediaOptions.includeVideos && isVideoContentType(contentType)) {
    return true;
  }

  if (mediaOptions.includeImages && /^image\//i.test(contentType)) {
    return true;
  }

  return isSupportedMediaUrl(url, mediaOptions);
}

function isVideoContentType(contentType) {
  return (
    /^video\//i.test(contentType) ||
    /application\/(vnd\.apple\.mpegurl|x-mpegurl|mpegurl|dash\+xml)/i.test(contentType)
  );
}

function keepBestQualityPerMedia(urls, mediaInfoByUrl, mediaOptions) {
  const bestByGroup = new Map();

  urls.forEach((url, index) => {
    const variant = getQualityVariant(url, mediaOptions);
    const current = bestByGroup.get(variant.groupKey);
    const contentLength = mediaInfoByUrl.get(url)?.contentLength || 0;
    const next = {
      index,
      score: contentLength || variant.score,
      url
    };

    if (!current || next.score > current.score) {
      bestByGroup.set(variant.groupKey, next);
    }
  });

  return [...bestByGroup.values()]
    .sort((a, b) => a.index - b.index)
    .map(item => item.url);
}

function getQualityVariant(url, mediaOptions) {
  const parsed = parseMediaUrl(url, mediaOptions);

  if (!parsed) {
    return { groupKey: url, score: 0 };
  }

  const normalizedBase = normalizeQualityBaseName(parsed.baseName);

  return {
    groupKey: `${parsed.directory}${normalizedBase || "*"}*.${parsed.extension}`,
    score: getQualityScore(parsed.baseName)
  };
}

function normalizeQualityBaseName(baseName) {
  let normalized = baseName.toLowerCase();

  normalized = normalized.replace(/(?:[@_-]?[1-4]x)$/i, "");
  normalized = normalized.replace(/(?:[-_])?\d{2,5}x\d{2,5}$/i, "");

  let previous = "";

  while (previous !== normalized) {
    previous = normalized;
    normalized = normalized.replace(
      /(?:^|[-_])(small|medium|large|xlarge|xxlarge|xs|sm|md|lg|xl|xxl|mobile|tablet|desktop|wide|retina|hd|fhd|qhd|uhd|4k|5k|6k|8k)$/i,
      ""
    );
  }

  return normalized.replace(/[-_]+$/g, "");
}

function getQualityScore(baseName) {
  const lowerName = baseName.toLowerCase();
  const sizeRanks = {
    xs: 1,
    small: 1,
    sm: 1,
    medium: 2,
    md: 2,
    large: 3,
    lg: 3,
    xlarge: 4,
    xl: 4,
    xxlarge: 5,
    xxl: 5,
    hd: 6,
    fhd: 7,
    qhd: 8,
    uhd: 9,
    "4k": 10,
    "5k": 11,
    "6k": 12,
    "8k": 13
  };

  let score = 0;

  for (const [name, rank] of Object.entries(sizeRanks)) {
    if (new RegExp(`(?:^|[-_])${name}(?:$|[-_])`, "i").test(lowerName)) {
      score = Math.max(score, rank * 100);
    }
  }

  const scaleMatch = lowerName.match(/(?:@|[-_])([1-4])x$/);

  if (scaleMatch) {
    score += Number(scaleMatch[1]) * 10;
  }

  const dimensionMatch = lowerName.match(/(?:^|[-_])(\d{2,5})x(\d{2,5})(?:$|[-_])/);

  if (dimensionMatch) {
    score = Math.max(score, Number(dimensionMatch[1]) * Number(dimensionMatch[2]));
  }

  return score;
}

function parseMediaUrl(url, mediaOptions) {
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname;
    const extension = getSupportedExtension(pathname, mediaOptions);

    if (!extension) {
      return null;
    }

    const slashIndex = pathname.lastIndexOf("/");
    const directory = `${parsed.origin}${pathname.slice(0, slashIndex + 1)}`;
    const fileName = pathname.slice(slashIndex + 1);
    const baseName = fileName.slice(0, fileName.length - extension.length - 1);

    return { baseName, directory, extension };
  } catch {
    return null;
  }
}

function getSupportedExtension(pathOrUrl, mediaOptions) {
  const path = pathOrUrl.split(/[?#]/)[0].toLowerCase();
  const match = path.match(/\.([a-z0-9]+)$/);

  if (!match) {
    return "";
  }

  const extension = match[1];

  if (mediaOptions.videoExtensions.includes(extension) || mediaOptions.imageExtensions.includes(extension)) {
    return extension;
  }

  return "";
}

function isSupportedMediaUrl(url, mediaOptions) {
  try {
    const parsed = new URL(url);

    return (
      /^https?:$/.test(parsed.protocol) &&
      Boolean(getSupportedExtension(parsed.pathname, mediaOptions))
    );
  } catch {
    return false;
  }
}

function scanPageMedia(mediaOptions) {
  const found = new Set();
  const extensions = [...mediaOptions.videoExtensions, ...mediaOptions.imageExtensions];
  const extensionPattern = extensions.map(escapeRegex).join("|");

  function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function getSupportedExtension(pathOrUrl) {
    const path = pathOrUrl.split(/[?#]/)[0].toLowerCase();
    const match = path.match(/\.([a-z0-9]+)$/);

    if (!match) {
      return "";
    }

    const extension = match[1];

    if (mediaOptions.videoExtensions.includes(extension) || mediaOptions.imageExtensions.includes(extension)) {
      return extension;
    }

    return "";
  }

  function normalizeQualityBaseName(baseName) {
    let normalized = baseName.toLowerCase();

    normalized = normalized.replace(/(?:[@_-]?[1-4]x)$/i, "");
    normalized = normalized.replace(/(?:[-_])?\d{2,5}x\d{2,5}$/i, "");

    let previous = "";

    while (previous !== normalized) {
      previous = normalized;
      normalized = normalized.replace(
        /(?:^|[-_])(small|medium|large|xlarge|xxlarge|xs|sm|md|lg|xl|xxl|mobile|tablet|desktop|wide|retina|hd|fhd|qhd|uhd|4k|5k|6k|8k)$/i,
        ""
      );
    }

    return normalized.replace(/[-_]+$/g, "");
  }

  function parseMediaUrl(url) {
    try {
      const parsed = new URL(url);
      const pathname = parsed.pathname;
      const extension = getSupportedExtension(pathname);

      if (!extension) {
        return null;
      }

      const slashIndex = pathname.lastIndexOf("/");
      const directory = `${parsed.origin}${pathname.slice(0, slashIndex + 1)}`;
      const fileName = pathname.slice(slashIndex + 1);
      const baseName = fileName.slice(0, fileName.length - extension.length - 1);

      return { baseName, directory, extension };
    } catch {
      return null;
    }
  }

  function expandQualityVariants(urls) {
    const expanded = new Set(urls);
    const sizeNames = [
      "small",
      "medium",
      "large",
      "xlarge",
      "xxlarge",
      "small_2x",
      "medium_2x",
      "large_2x",
      "xlarge_2x",
      "xxlarge_2x"
    ];

    for (const url of urls) {
      const parsed = parseMediaUrl(url);

      if (!parsed) {
        continue;
      }

      const normalizedBase = normalizeQualityBaseName(parsed.baseName);
      const hasKnownVariantName = normalizedBase !== parsed.baseName.toLowerCase();

      if (!hasKnownVariantName && parsed.baseName) {
        continue;
      }

      for (const size of sizeNames) {
        const nextBaseName = normalizedBase ? `${normalizedBase}_${size}` : size;
        expanded.add(`${parsed.directory}${nextBaseName}.${parsed.extension}`);
      }
    }

    return [...expanded];
  }

  const add = (url) => {
    if (!url) return;

    const decodedUrl = String(url)
      .trim()
      .replace(/&amp;/g, "&")
      .replace(/^url\((["']?)(.*?)\1\)$/i, "$2");

    if (!decodedUrl || decodedUrl.startsWith("data:") || decodedUrl.startsWith("blob:")) {
      return;
    }

    try {
      const parsed = new URL(decodedUrl, document.baseURI);
      parsed.hash = "";

      if (
        /^https?:$/.test(parsed.protocol) &&
        getSupportedExtension(parsed.pathname)
      ) {
        found.add(parsed.href);
      }
    } catch {}
  };

  const addSrcset = (srcset) => {
    if (!srcset) return;

    for (const candidate of String(srcset).split(",")) {
      add(candidate.trim().split(/\s+/)[0]);
    }
  };

  document.querySelectorAll("img, picture source, video, source, a, link, meta, [style]").forEach((el) => {
    add(el.currentSrc);
    add(el.src);
    add(el.href);
    add(el.poster);
    add(el.content);

    add(el.getAttribute("src"));
    add(el.getAttribute("href"));
    add(el.getAttribute("poster"));
    add(el.getAttribute("content"));
    add(el.getAttribute("data-src"));
    add(el.getAttribute("data-href"));
    add(el.getAttribute("data-url"));
    add(el.getAttribute("data-video-src"));
    add(el.getAttribute("data-image-src"));
    add(el.getAttribute("data-background-image"));

    addSrcset(el.srcset);
    addSrcset(el.getAttribute("srcset"));
    addSrcset(el.getAttribute("data-srcset"));

    const style = el.getAttribute("style");

    if (style) {
      const styleUrlRegex = /url\((["']?)(.*?)\1\)/gi;

      for (const match of style.matchAll(styleUrlRegex)) {
        add(match[2]);
      }
    }
  });

  if (extensionPattern) {
    const html = document.documentElement.innerHTML;
    const mediaUrlRegex = new RegExp(
      `((?:(?:https?:)?//|/)[^'"\\\\\\s<>)]*?\\.(?:${extensionPattern})(?:\\?[^'"\\\\\\s<>)]*)?(?:#[^'"\\\\\\s<>)]*)?)`,
      "gi"
    );

    for (const match of html.matchAll(mediaUrlRegex)) {
      add(match[1]);
    }
  }

  return expandQualityVariants([...found]);
}
