/**
 * Détection de format 3D — composant 2 de la spec.
 *
 * Deux couches :
 *  - fonctions pures (extractSignals / classify / pickBestFormat), testables sans binaire ;
 *  - probeUrl(), qui interroge yt-dlp + ffprobe puis délègue aux fonctions pures.
 *
 * Types retournés : 'vr180' | '360' | '360-stereo' | 'sbs' | '2d'
 * Layouts stéréo : 'mono' | 'sbs' | 'tb'
 */
import { run, hasBinary } from "./exec.js";

// --- Tags titre/URL (signaux de repli de la matrice de détection) ---------

const RE_180 = /vr[\s._-]?180|180[\s._-]?(vr|sbs|lr|3d)\b|\b(sbs|lr|3d)[\s._-]?180\b|(^|[^0-9])180°/i;
// "360" mais pas "360p" (résolution) ni un nombre plus long (ex: 1360)
const RE_360 = /(^|[^0-9])360(°|[\s._-]?(video|vr|degrees?))?($|[^0-9p])/i;
const RE_SBS = /\b(h?sbs|side[\s._-]?by[\s._-]?side|3[\s._-]?d)\b/i;
const RE_TB = /\b(h?ou|over[\s._-]?under|top[\s._-]?(and[\s._-]?)?bottom|tab)\b/i;

function tagText(info) {
  return `${info.title ?? ""} ${info.url ?? ""}`;
}

// --- Extraction de signaux depuis les métadonnées ffprobe / yt-dlp --------

/**
 * @param {object} p
 * @param {object|null} p.ffprobe  JSON de `ffprobe -show_streams -show_format`
 * @param {object|null} p.ytdlp    JSON de `yt-dlp -J`
 * @param {string} p.url
 * @returns signaux normalisés pour classify()
 */
export function extractSignals({ ffprobe = null, ytdlp = null, url = "" }) {
  const s = {
    url,
    title: ytdlp?.title ?? ffprobe?.format?.tags?.title ?? "",
    width: ytdlp?.width ?? null,
    height: ytdlp?.height ?? null,
    spherical: false, // sv3d/st3d (mp4) ou métadonnées spherical
    stereoMode: null, // 'sbs' | 'tb' | null — st3d, StereoMode (WebM/MKV) ou side data
  };

  const streams = ffprobe?.streams ?? [];
  for (const st of streams) {
    if (st.codec_type !== "video") continue;
    s.width = s.width ?? st.width ?? null;
    s.height = s.height ?? st.height ?? null;

    for (const sd of st.side_data_list ?? []) {
      const type = (sd.side_data_type ?? "").toLowerCase();
      if (type.includes("spherical")) s.spherical = true;
      if (type.includes("stereo 3d")) {
        const mode = (sd.type ?? sd.inverted ?? "").toString().toLowerCase();
        if (mode.includes("side by side")) s.stereoMode = "sbs";
        else if (mode.includes("top") || mode.includes("bottom")) s.stereoMode = "tb";
      }
    }

    // Matroska/WebM : élément StereoMode exposé comme tag par ffprobe
    const sm = (st.tags?.stereo_mode ?? st.tags?.STEREO_MODE ?? "").toLowerCase();
    if (sm) {
      if (sm.includes("left_right") || sm.includes("right_left") || sm.includes("sbs")) s.stereoMode = "sbs";
      else if (sm.includes("top_bottom") || sm.includes("bottom_top") || sm.includes("tb")) s.stereoMode = "tb";
    }

    // Spherical v1 (uuid XML) : ffprobe l'expose parfois en tags
    const tags = st.tags ?? {};
    for (const k of Object.keys(tags)) {
      if (/spherical/i.test(k) && /true|equirect/i.test(String(tags[k]))) s.spherical = true;
      if (/stereo_mode/i.test(k)) continue; // déjà traité
    }
  }

  const fmtTags = ffprobe?.format?.tags ?? {};
  for (const k of Object.keys(fmtTags)) {
    if (/spherical/i.test(k) && /true|equirect/i.test(String(fmtTags[k]))) s.spherical = true;
  }

  return s;
}

function ratio(s) {
  if (!s.width || !s.height) return null;
  return s.width / s.height;
}

function near(value, target, tolerance = 0.04) {
  return value !== null && Math.abs(value - target) / target <= tolerance;
}

/**
 * Classification suivant la matrice de la spec (section 02).
 * Toute vidéo sans signal 3D ressort en '2d' et sera écartée du pipeline.
 *
 * @param {ReturnType<typeof extractSignals>} s
 * @returns {{type:string, layout:string, reason:string}}
 */
export function classify(s) {
  const text = tagText(s);
  const r = ratio(s);
  const tag180 = RE_180.test(text);
  const tag360 = RE_360.test(text);
  const tagSbs = RE_SBS.test(text);
  const tagTb = RE_TB.test(text);

  // VR180 — signal principal : métadonnées sv3d (spherical + stéréo, demi-sphère)
  if (s.spherical && s.stereoMode && tag180) {
    return { type: "vr180", layout: s.stereoMode, reason: "métadonnées sv3d + tag 180" };
  }
  // 360° stéréo — st3d / StereoMode + spherical
  if (s.spherical && s.stereoMode) {
    return { type: "360-stereo", layout: s.stereoMode, reason: "métadonnées st3d/StereoMode + spherical" };
  }
  // 360° mono — métadonnées spherical seules
  if (s.spherical) {
    return { type: "360", layout: "mono", reason: "métadonnées spherical (st3d/sv3d)" };
  }

  // VR180 — repli : ratio + tag titre/URL
  if (tag180) {
    // VR180 SBS plein cadre : 2 yeux de 1:1 → ratio global ≈ 2:1 ; TB → 1:2… on fait confiance au tag
    const layout = tagTb ? "tb" : "sbs";
    return { type: "vr180", layout, reason: "tag titre/URL 180" + (r ? ` (ratio ${r.toFixed(2)})` : "") };
  }

  // 360° stéréo — repli : StereoMode sans spherical mais tag 360, ou tag 360 + ratio 1:1 (TB de 2:1)
  if (tag360 && (s.stereoMode || tagSbs || tagTb || near(r, 1.0))) {
    const layout = s.stereoMode ?? (tagSbs ? "sbs" : "tb");
    return { type: "360-stereo", layout, reason: "tag 360 + signal stéréo" };
  }
  // 360° mono — repli : tag 360, ou ratio exactement 2:1
  if (tag360) {
    return { type: "360", layout: "mono", reason: "tag titre/URL 360" };
  }
  if (near(r, 2.0, 0.01)) {
    return { type: "360", layout: "mono", reason: `ratio 2:1 (${s.width}×${s.height})` };
  }

  // SBS 3D plat — StereoMode sans spherical, ou tag titre/URL
  if (s.stereoMode) {
    return { type: "sbs", layout: s.stereoMode, reason: "StereoMode sans métadonnées sphériques" };
  }
  if (tagSbs || tagTb) {
    return { type: "sbs", layout: tagTb && !tagSbs ? "tb" : "sbs", reason: "tag titre/URL SBS/3D" };
  }

  return { type: "2d", layout: "mono", reason: "aucun signal 3D" };
}

// --- Sélection de résolution (yt-dlp) --------------------------------------

/**
 * Choisit explicitement le format à la plus haute résolution — jamais laissé
 * à l'adaptive bitrate du lecteur (spec §02).
 *
 * @param {object} info JSON yt-dlp
 * @returns {{url:string, height:number|null, width:number|null, protocol:string,
 *            isManifest:boolean, needsRemux:boolean, audioUrl:string|null,
 *            ext:string|null, label:string}|null}
 */
export function pickBestFormat(info) {
  const formats = (info?.formats ?? []).filter((f) => f.vcodec && f.vcodec !== "none" && f.url);
  if (formats.length === 0) {
    if (info?.url) {
      return {
        url: info.url,
        height: info.height ?? null,
        width: info.width ?? null,
        protocol: info.protocol ?? "https",
        isManifest: isManifestProtocol(info.protocol, info.url),
        needsRemux: isManifestProtocol(info.protocol, info.url),
        audioUrl: null,
        ext: info.ext ?? null,
        label: info.height ? `${info.height}p` : "source",
      };
    }
    return null;
  }

  const score = (f) => (f.height ?? 0) * 1_000_000 + Math.round(f.tbr ?? f.vbr ?? 0);
  const sorted = [...formats].sort((a, b) => score(b) - score(a));
  const bestAny = sorted[0];
  const bestProgressive = sorted.find((f) => f.acodec && f.acodec !== "none");

  // Format progressif (audio inclus) préféré tant qu'il ne sacrifie pas la hauteur.
  let chosen = bestAny;
  let audioUrl = null;
  if (bestProgressive && (bestProgressive.height ?? 0) >= (bestAny.height ?? 0)) {
    chosen = bestProgressive;
  } else {
    const audio = (info.formats ?? [])
      .filter((f) => f.acodec && f.acodec !== "none" && (!f.vcodec || f.vcodec === "none") && f.url)
      .sort((a, b) => (b.abr ?? b.tbr ?? 0) - (a.abr ?? a.tbr ?? 0))[0];
    audioUrl = audio?.url ?? null;
  }

  const isManifest = isManifestProtocol(chosen.protocol, chosen.url);
  return {
    url: chosen.url,
    height: chosen.height ?? null,
    width: chosen.width ?? null,
    protocol: chosen.protocol ?? "https",
    isManifest,
    // remux ffmpeg nécessaire : manifeste HLS/DASH, ou flux vidéo/audio séparés
    needsRemux: isManifest || audioUrl !== null,
    audioUrl,
    ext: chosen.ext ?? null,
    label: chosen.height ? `${chosen.height}p` : (chosen.format_note ?? "source"),
  };
}

export function isManifestProtocol(protocol, url = "") {
  if (protocol && /m3u8|dash|http_dash/i.test(protocol)) return true;
  return /\.(m3u8|mpd)(\?|$)/i.test(url);
}

// --- Sondes externes --------------------------------------------------------

const DIRECT_FILE_RE = /\.(mp4|m4v|webm|mkv|mov|m3u8|mpd)(\?|$)/i;

export async function ytdlpProbe(url, { timeoutMs = 90_000 } = {}) {
  const res = await run("yt-dlp", ["-J", "--no-warnings", "--no-playlist", url], { timeoutMs });
  if (!res.ok) return null;
  try {
    return JSON.parse(res.stdout);
  } catch {
    return null;
  }
}

export async function ffprobeUrl(url, { timeoutMs = 45_000 } = {}) {
  const res = await run(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", url],
    { timeoutMs }
  );
  if (!res.ok) return null;
  try {
    return JSON.parse(res.stdout);
  } catch {
    return null;
  }
}

/**
 * Repli SBS de dernier recours (spec : « symétrie des moitiés d'image ») :
 * extrait une frame en niveaux de gris et compare la moitié gauche à la droite.
 * Deux vues stéréo quasi identiques → erreur moyenne faible.
 */
export async function checkHalfSymmetry(url, { timeoutMs = 45_000, atSeconds = 5 } = {}) {
  const W = 64, H = 64;
  const res = await new Promise((resolve) => {
    import("node:child_process").then(({ execFile }) => {
      execFile(
        "ffmpeg",
        ["-v", "error", "-ss", String(atSeconds), "-i", url, "-frames:v", "1",
         "-vf", `scale=${W}:${H}`, "-pix_fmt", "gray", "-f", "rawvideo", "-"],
        { timeout: timeoutMs, maxBuffer: 1024 * 1024, encoding: "buffer" },
        (error, stdout) => resolve(error ? null : stdout)
      );
    });
  });
  if (!res || res.length < W * H) return null;

  // Uniquement gauche/droite (la spec ne prévoit ce repli que pour le SBS) :
  // la similarité haut/bas est un signal trop faible (ciels, dégradés…).
  let sumLR = 0, sumTB = 0, sum = 0;
  const half = W / 2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < half; x++) sumLR += Math.abs(res[y * W + x] - res[y * W + x + half]);
  }
  for (let y = 0; y < H / 2; y++) {
    for (let x = 0; x < W; x++) sumTB += Math.abs(res[y * W + x] - res[(y + H / 2) * W + x]);
  }
  for (let i = 0; i < W * H; i++) sum += res[i];
  const mean = sum / (W * H);
  let dev = 0;
  for (let i = 0; i < W * H; i++) dev += Math.abs(res[i] - mean);
  const mad = dev / (W * H); // contraste global de la frame
  const maeLR = sumLR / (half * H);
  const maeTB = sumTB / (W * (H / 2));

  // moitiés quasi identiques, nettement plus proches que le contraste global
  // et que la direction opposée — évite les faux positifs sur images planes
  if (maeLR < 8 && maeLR < 0.2 * mad && maeLR < 0.5 * maeTB) {
    return { layout: "sbs", mae: maeLR };
  }
  return null;
}

/**
 * Pipeline complet pour une URL candidate : sonde yt-dlp, ffprobe sur le flux
 * retenu, classification, sélection de résolution.
 *
 * @returns {Promise<{url, title, type, layout, reason, best, duration}|null>}
 *          null si la sonde échoue totalement.
 */
export async function probeUrl(url, { symmetryFallback = true } = {}) {
  const haveYtdlp = await hasBinary("yt-dlp");
  const haveFfprobe = await hasBinary("ffprobe");

  let ytdlp = null;
  if (haveYtdlp) ytdlp = await ytdlpProbe(url);

  const best = ytdlp ? pickBestFormat(ytdlp) : directFallbackFormat(url);
  if (!best) return null;

  // ffprobe sur le flux retenu (métadonnées sv3d/st3d/StereoMode) — les
  // manifestes HLS/DASH ne portent pas ces boîtes, on ne sonde que les fichiers.
  let ffprobe = null;
  if (haveFfprobe && !best.isManifest) {
    ffprobe = await ffprobeUrl(best.url);
  }

  const signals = extractSignals({ ffprobe, ytdlp, url });
  let verdict = classify(signals);

  const duration = ytdlp?.duration ?? (ffprobe?.format?.duration ? Number(ffprobe.format.duration) : null);

  // Dernier recours SBS : symétrie des moitiés d'image (spec §02)
  if (verdict.type === "2d" && symmetryFallback && (await hasBinary("ffmpeg")) && !best.isManifest) {
    // frame sondée vers 5 s, ramenée dans la vidéo si elle est plus courte
    const atSeconds = duration ? Math.min(5, Math.max(0.3, duration * 0.4)) : 5;
    const sym = await checkHalfSymmetry(best.url, { atSeconds }).catch(() => null);
    if (sym) {
      verdict = { type: "sbs", layout: sym.layout, reason: `symétrie des moitiés d'image (MAE ${sym.mae.toFixed(1)})` };
    }
  }

  return {
    url,
    title: signals.title || decodeURIComponent(url.split("/").pop()?.split("?")[0] ?? url),
    width: signals.width,
    height: signals.height,
    duration,
    ...verdict,
    best,
  };
}

function directFallbackFormat(url) {
  if (!DIRECT_FILE_RE.test(url)) return null;
  const manifest = isManifestProtocol(null, url);
  return {
    url,
    height: null,
    width: null,
    protocol: "https",
    isManifest: manifest,
    needsRemux: manifest,
    audioUrl: null,
    ext: url.match(DIRECT_FILE_RE)?.[1] ?? null,
    label: "source",
  };
}
