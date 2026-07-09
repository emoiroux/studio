/**
 * Orchestration d'un scan : pages → candidates → détection → liste 3D-only.
 * Tout vit en mémoire — aucun fichier persistant (spec §01 et §06).
 */
import crypto from "node:crypto";
import { discoverVideos } from "./crawler.js";
import { probeUrl } from "./detect.js";

const MAX_CANDIDATES_PER_PAGE = 12;

let currentJob = null;
const videoStore = new Map(); // id → entrée vidéo qualifiée (avec URLs de flux)

export function getVideo(id) {
  return videoStore.get(id) ?? null;
}

export function getJob() {
  return currentJob;
}

export function listVideos() {
  return currentJob?.videos ?? [];
}

function publicVideo(v) {
  // Version exposée au client : les URLs amont restent côté serveur,
  // le casque ne voit que /api/stream/:id.
  return {
    id: v.id,
    title: v.title,
    type: v.type,
    layout: v.layout,
    reason: v.reason,
    label: v.best?.label ?? null,
    width: v.width,
    height: v.height,
    duration: v.duration,
    sourcePage: v.sourcePage,
    stream: `/api/stream/${v.id}`,
  };
}

/**
 * Lance un scan (un seul à la fois — le nouveau remplace l'ancien).
 * @param {string[]} pages
 * @returns job (objet vivant, mis à jour au fil du crawl)
 */
export function startScan(pages) {
  const job = {
    id: crypto.randomUUID(),
    status: "running",
    startedAt: Date.now(),
    progress: { page: 0, totalPages: pages.length, currentUrl: null },
    videos: [], // versions publiques
    skipped2d: 0,
    errors: [],
  };
  currentJob = job;
  runScan(job, pages).catch((e) => {
    job.status = "error";
    job.errors.push(String(e?.message ?? e));
  });
  return job;
}

async function runScan(job, pages) {
  videoStore.clear();
  for (let i = 0; i < pages.length; i++) {
    if (currentJob !== job) return; // remplacé par un scan plus récent
    const page = pages[i];
    job.progress.page = i + 1;
    job.progress.currentUrl = page;

    let candidates = [];
    try {
      candidates = (await discoverVideos(page)).slice(0, MAX_CANDIDATES_PER_PAGE);
    } catch (e) {
      job.errors.push(`${page} : ${e.message}`);
      continue;
    }

    for (const url of candidates) {
      if (currentJob !== job) return;
      try {
        const result = await probeUrl(url);
        if (!result) continue;
        if (result.type === "2d") {
          // écartée avant la liste finale — jamais affichée, jamais streamée
          job.skipped2d++;
          continue;
        }
        const id = crypto.createHash("sha1").update(result.best.url).digest("hex").slice(0, 12);
        if (videoStore.has(id)) continue;
        const entry = { ...result, id, sourcePage: page };
        videoStore.set(id, entry);
        job.videos.push(publicVideo(entry));
      } catch (e) {
        job.errors.push(`${url} : ${e.message}`);
      }
    }
  }
  job.status = "done";
  job.progress.currentUrl = null;
}
