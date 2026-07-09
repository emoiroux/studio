/**
 * Page de liste (2D, hors immersion) — spec §03.
 * Lance le bot, affiche la file 3D-only, et entre en immersif au clic vignette.
 */
import { enterImmersive, xrAvailable } from "./player.js";

const $ = (id) => document.getElementById(id);
const TYPE_LABELS = { vr180: "VR180", "360": "360°", "360-stereo": "360° stéréo", sbs: "SBS 3D" };
const PROJECTIONS = {
  vr180: "demi-sphère stéréo",
  "360": "sphère complète",
  "360-stereo": "sphère, texture stéréo",
  sbs: "plan stéréo (yeux séparés)",
};

let videos = [];
let pollTimer = null;

if (!xrAvailable()) $("noxr").style.display = "block";

const savedPages = localStorage.getItem("quest3.pages");
if (savedPages) $("pages").value = savedPages;

$("bot-btn").addEventListener("click", startScan);

async function startScan() {
  const pages = $("pages").value.split("\n").map((p) => p.trim()).filter(Boolean);
  if (pages.length === 0) return;
  localStorage.setItem("quest3.pages", $("pages").value);
  $("bot-btn").disabled = true;
  $("errors").textContent = "";
  try {
    const res = await fetch("/api/scan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pages }),
    });
    if (!res.ok) throw new Error((await res.json()).error ?? `HTTP ${res.status}`);
    poll();
  } catch (e) {
    $("status").textContent = `Erreur : ${e.message}`;
    $("bot-btn").disabled = false;
  }
}

function poll() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(async () => {
    let job;
    try {
      job = await (await fetch("/api/scan")).json();
    } catch {
      return poll();
    }
    videos = job.videos ?? [];
    render();
    if (job.status === "running") {
      const p = job.progress;
      $("status").textContent = `Bot en cours — page ${p.page}/${p.totalPages}${p.currentUrl ? " · " + p.currentUrl : ""}`;
      return poll();
    }
    $("bot-btn").disabled = false;
    if (job.status === "done") {
      $("status").textContent = `Bot terminé — ${job.progress.totalPages} page(s) explorée(s)`;
      $("summary").textContent =
        `${videos.length} vidéo(s) 3D retenue(s) (${job.skipped2d} vidéo(s) 2D ignorée(s)), résolution max sélectionnée`;
    } else {
      $("status").textContent = "Bot en erreur";
    }
    if (job.errors?.length) $("errors").textContent = job.errors.join("\n");
  }, 700);
}

function render() {
  const list = $("list");
  list.innerHTML = "";
  videos.forEach((v, i) => {
    const row = document.createElement("div");
    row.className = "row";
    const res = v.label ?? (v.height ? `${v.height}p` : "—");
    row.innerHTML = `
      <div class="meta">
        <p class="title"></p>
        <p class="sub">${escapeHtml(v.reason)} · ${escapeHtml(res)} · ${PROJECTIONS[v.type] ?? ""}</p>
      </div>
      <span class="badge">${TYPE_LABELS[v.type] ?? v.type}</span>`;
    row.querySelector(".title").textContent = v.title;
    // entrée immersive directe — pas d'écran intermédiaire (spec §04.1)
    row.addEventListener("click", () => openImmersive(i));
    list.appendChild(row);
  });
}

async function openImmersive(index) {
  try {
    await enterImmersive(videos, index, () => {
      $("status").textContent = "Session immersive terminée — retour à la liste";
    });
  } catch (e) {
    $("status").textContent = `Immersif impossible : ${e.message}`;
  }
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// au chargement, récupère la dernière liste si un scan a déjà tourné
(async () => {
  try {
    const { videos: v } = await (await fetch("/api/videos")).json();
    if (v?.length) {
      videos = v;
      render();
      $("summary").textContent = `${v.length} vidéo(s) 3D en file (scan précédent)`;
    }
  } catch { /* serveur pas encore prêt */ }
})();
