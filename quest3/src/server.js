/**
 * Serveur laptop — API locale + proxy de streaming + client statique.
 * Le Quest ne parle qu'à ce serveur (même origine), le proxy résout CORS ;
 * rien n'est écrit sur disque (spec §01 et §06).
 */
import express from "express";
import path from "node:path";
import { spawn } from "node:child_process";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import os from "node:os";
import { startScan, getJob, listVideos, getVideo } from "./scanner.js";
import { hasBinary } from "./exec.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8080);

const app = express();
app.use(express.json({ limit: "256kb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

// --- API -------------------------------------------------------------------

app.post("/api/scan", (req, res) => {
  const pages = (req.body?.pages ?? [])
    .map((p) => String(p).trim())
    .filter((p) => /^https?:\/\//i.test(p));
  if (pages.length === 0) {
    return res.status(400).json({ error: "aucune URL http(s) valide dans `pages`" });
  }
  const job = startScan(pages);
  res.json({ jobId: job.id });
});

app.get("/api/scan", (_req, res) => {
  const job = getJob();
  if (!job) return res.json({ status: "idle" });
  res.json({
    jobId: job.id,
    status: job.status,
    progress: job.progress,
    skipped2d: job.skipped2d,
    errors: job.errors,
    videos: job.videos,
  });
});

app.get("/api/videos", (_req, res) => {
  res.json({ videos: listVideos() });
});

// --- Proxy de streaming ------------------------------------------------------

app.get("/api/stream/:id", async (req, res) => {
  const video = getVideo(req.params.id);
  if (!video) return res.status(404).json({ error: "vidéo inconnue — relancez un scan" });
  const best = video.best;

  if (best.needsRemux) return streamViaFfmpeg(req, res, best);
  return proxyDirect(req, res, best);
});

/**
 * Passthrough HTTP avec support des requêtes Range (seek natif du <video>).
 * Aucune donnée n'est bufferisée au-delà du pipe, rien n'est écrit sur disque.
 */
async function proxyDirect(req, res, best) {
  const headers = { "user-agent": "Mozilla/5.0 Quest3VideoProxy/0.1" };
  if (req.headers.range) headers.range = req.headers.range;

  const controller = new AbortController();
  req.on("close", () => controller.abort());

  let upstream;
  try {
    upstream = await fetch(best.url, { headers, signal: controller.signal, redirect: "follow" });
  } catch (e) {
    if (!res.headersSent) res.status(502).json({ error: `amont injoignable : ${e.message}` });
    return;
  }
  if (!upstream.ok && upstream.status !== 206) {
    return res.status(502).json({ error: `amont HTTP ${upstream.status}` });
  }

  res.status(upstream.status);
  for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const v = upstream.headers.get(h);
    if (v) res.setHeader(h, v);
  }
  if (!upstream.headers.get("content-type")) res.setHeader("content-type", "video/mp4");

  Readable.fromWeb(upstream.body)
    .on("error", () => res.destroy())
    .pipe(res);
}

/**
 * Manifestes HLS/DASH et flux vidéo/audio séparés : remux ffmpeg → fMP4 en
 * pipe, copie de codecs (pas de réencodage). Pas de Range possible ; un
 * paramètre ?ss=<secondes> permet un seek grossier côté client.
 */
async function streamViaFfmpeg(req, res, best) {
  if (!(await hasBinary("ffmpeg"))) {
    return res.status(501).json({ error: "ffmpeg requis pour ce flux (manifeste HLS/DASH ou pistes séparées)" });
  }
  const ss = Math.max(0, Number(req.query.ss ?? 0) || 0);
  const args = ["-v", "error", "-nostdin"];
  if (ss > 0) args.push("-ss", String(ss));
  args.push("-i", best.url);
  if (best.audioUrl) {
    if (ss > 0) args.push("-ss", String(ss));
    args.push("-i", best.audioUrl, "-map", "0:v:0", "-map", "1:a:0");
  }
  args.push(
    "-c", "copy",
    "-movflags", "frag_keyframe+empty_moov+default_base_moof",
    "-f", "mp4",
    "pipe:1"
  );

  const ff = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  res.status(200);
  res.setHeader("content-type", "video/mp4");
  res.setHeader("accept-ranges", "none");
  ff.stdout.pipe(res);
  ff.stderr.on("data", () => {});
  const kill = () => ff.kill("SIGKILL");
  req.on("close", kill);
  res.on("close", kill);
  ff.on("close", () => res.end());
}

// --- Démarrage ---------------------------------------------------------------

app.listen(PORT, "0.0.0.0", async () => {
  const nets = Object.values(os.networkInterfaces()).flat().filter((n) => n && n.family === "IPv4" && !n.internal);
  console.log(`Quest 3 video browser — serveur démarré`);
  for (const n of nets) console.log(`  → sur le Quest, ouvrez : http://${n.address}:${PORT}`);
  console.log(`  → local : http://localhost:${PORT}`);
  for (const bin of ["yt-dlp", "ffprobe", "ffmpeg"]) {
    if (!(await hasBinary(bin))) console.warn(`  ⚠ ${bin} introuvable dans le PATH — détection/streaming dégradés`);
  }
});
