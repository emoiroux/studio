/**
 * Bot de découverte — composant 1 de la spec.
 * Crawle chaque page listée et en extrait les URLs vidéo candidates.
 * La qualification (3D ou non) est faite ensuite par detect.js.
 */

const VIDEO_EXT_RE = /\.(mp4|m4v|webm|mkv|mov|m3u8|mpd)(\?[^"'\s<>]*)?$/i;
const EMBED_HOSTS_RE = /(youtube\.com\/(watch|embed|shorts)|youtu\.be\/|vimeo\.com\/\d|dailymotion\.com\/(video|embed))/i;

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 Quest3VideoBot/0.1";

export async function fetchPage(url, { timeoutMs = 20_000 } = {}) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "user-agent": UA, accept: "text/html,*/*" },
    redirect: "follow",
  });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (!/text\/html|application\/xhtml/.test(type)) return { html: null, contentType: type };
  return { html: await res.text(), contentType: type };
}

/**
 * Extraction pure (testable) des URLs vidéo candidates d'un document HTML.
 * @returns {string[]} URLs absolues, dédupliquées, dans l'ordre d'apparition
 */
export function extractVideoUrls(html, baseUrl) {
  const found = [];
  const push = (raw) => {
    if (!raw) return;
    let abs;
    try {
      abs = new URL(raw.replaceAll("&amp;", "&"), baseUrl).href;
    } catch {
      return;
    }
    if (!/^https?:/.test(abs)) return;
    if (!found.includes(abs)) found.push(abs);
  };

  // <video src> et <source src>
  for (const m of html.matchAll(/<(?:video|source)[^>]+src\s*=\s*["']([^"']+)["']/gi)) push(m[1]);
  // <meta property="og:video" / og:video:url / og:video:secure_url>
  for (const m of html.matchAll(
    /<meta[^>]+property\s*=\s*["']og:video(?::(?:secure_)?url)?["'][^>]+content\s*=\s*["']([^"']+)["']/gi
  )) push(m[1]);
  for (const m of html.matchAll(
    /<meta[^>]+content\s*=\s*["']([^"']+)["'][^>]+property\s*=\s*["']og:video(?::(?:secure_)?url)?["']/gi
  )) push(m[1]);
  // liens et iframes vers des fichiers vidéo ou des hébergeurs connus
  for (const m of html.matchAll(/<(?:a|iframe)[^>]+(?:href|src)\s*=\s*["']([^"']+)["']/gi)) {
    const u = m[1];
    if (VIDEO_EXT_RE.test(u.split("#")[0]) || EMBED_HOSTS_RE.test(u)) push(u);
  }
  // URLs de fichiers vidéo nues dans le JS/JSON inline
  for (const m of html.matchAll(/https?:\/\/[^"'\s<>\\]+\.(?:mp4|webm|mkv|m3u8|mpd)(?:\?[^"'\s<>\\]*)?/gi)) push(m[0]);

  return found;
}

export function looksLikeDirectVideo(url) {
  return VIDEO_EXT_RE.test(url.split("#")[0]);
}

/**
 * Découvre les vidéos d'une page. Si la page est elle-même une vidéo (fichier
 * direct ou page supportée par yt-dlp sans <video> extractible), elle est
 * renvoyée comme sa propre candidate.
 */
export async function discoverVideos(pageUrl) {
  if (looksLikeDirectVideo(pageUrl)) return [pageUrl];
  let page;
  try {
    page = await fetchPage(pageUrl);
  } catch {
    // page injoignable en HTTP simple — on laisse sa chance à yt-dlp
    return [pageUrl];
  }
  if (!page.html) return [pageUrl]; // la « page » servait directement un média
  const urls = extractVideoUrls(page.html, pageUrl);
  return urls.length > 0 ? urls : [pageUrl];
}
